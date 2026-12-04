package com.batchnotes.util;

import java.io.ByteArrayInputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.PublicKey;
import java.security.Signature;
import java.security.cert.CertificateFactory;
import java.security.cert.X509Certificate;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Pure-Java RS256 verifier for Firebase Authentication JWT ID tokens.
 * Fetches and caches Google's X.509 public signing certificates.
 */
public final class FirebaseTokenVerifier {

    private static final String CERTS_URL =
            "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";
    private static final Pattern MAX_AGE = Pattern.compile("max-age=(\\d+)");

    private final String projectId;
    private volatile HttpClient httpClient;
    private final Object certLock = new Object();
    private Map<String, PublicKey> cachedKeys = new LinkedHashMap<>();
    private long cacheExpiresAtEpochSec = 0L;

    public FirebaseTokenVerifier(String projectId) {
        this.projectId = projectId == null ? "" : projectId.trim();
    }

    public static final class VerifiedUser {
        public final String uid;
        public final String email;
        public final String name;
        public final boolean emailVerified;
        public final String signInProvider;

        public VerifiedUser(String uid, String email, String name, boolean emailVerified, String signInProvider) {
            this.uid = uid;
            this.email = email;
            this.name = name;
            this.emailVerified = emailVerified;
            this.signInProvider = signInProvider;
        }
    }

    public static boolean looksLikeJwt(String token) {
        if (token == null || token.isBlank()) return false;
        int firstDot = token.indexOf('.');
        if (firstDot <= 0) return false;
        int secondDot = token.indexOf('.', firstDot + 1);
        if (secondDot <= firstDot + 1) return false;
        return token.indexOf('.', secondDot + 1) == -1;
    }

    @SuppressWarnings("unchecked")
    public VerifiedUser verify(String idToken) {
        if (projectId.isEmpty() || !looksLikeJwt(idToken)) return null;

        try {
            String[] parts = idToken.split("\\.");
            if (parts.length != 3) return null;

            byte[] headerBytes = Base64.getUrlDecoder().decode(parts[0]);
            byte[] payloadBytes = Base64.getUrlDecoder().decode(parts[1]);
            byte[] sigBytes = Base64.getUrlDecoder().decode(parts[2]);

            Map<String, Object> header = JsonUtil.parseObject(new String(headerBytes, StandardCharsets.UTF_8));
            if (!"RS256".equals(JsonUtil.asString(header, "alg"))) return null;
            String kid = JsonUtil.asString(header, "kid");
            if (kid.isEmpty()) return null;

            PublicKey key = getPublicKey(kid);
            if (key == null) return null;

            Signature verifier = Signature.getInstance("SHA256withRSA");
            verifier.initVerify(key);
            verifier.update((parts[0] + "." + parts[1]).getBytes(StandardCharsets.US_ASCII));
            if (!verifier.verify(sigBytes)) return null;

            Map<String, Object> claims = JsonUtil.parseObject(new String(payloadBytes, StandardCharsets.UTF_8));
            long now = Instant.now().getEpochSecond();
            long exp = JsonUtil.asLong(claims, "exp", 0L);
            long iat = JsonUtil.asLong(claims, "iat", 0L);
            if (exp <= now - 60 || iat > now + 300) return null;

            String expectedIssuer = "https://securetoken.google.com/" + projectId;
            if (!projectId.equals(JsonUtil.asString(claims, "aud"))) return null;
            if (!expectedIssuer.equals(JsonUtil.asString(claims, "iss"))) return null;

            String uid = JsonUtil.asString(claims, "sub");
            if (uid.isEmpty()) return null;

            String email = JsonUtil.asString(claims, "email").trim().toLowerCase();
            String name = JsonUtil.asString(claims, "name").trim();
            boolean emailVerified = JsonUtil.asBoolean(claims, "email_verified", false);

            String provider = "password";
            Object firebaseClaim = claims.get("firebase");
            if (firebaseClaim instanceof Map<?, ?> fbMap) {
                Object signInProvider = fbMap.get("sign_in_provider");
                if (signInProvider != null && String.valueOf(signInProvider).contains("google")) {
                    provider = "google";
                }
            }

            if (name.isEmpty()) {
                int at = email.indexOf('@');
                name = at > 0 ? email.substring(0, at) : "Student";
            }

            return new VerifiedUser(uid, email, name, emailVerified, provider);
        } catch (Exception e) {
            return null;
        }
    }

    private HttpClient getHttpClient() {
        if (httpClient == null) {
            synchronized (this) {
                if (httpClient == null) {
                    httpClient = HttpClient.newBuilder()
                            .connectTimeout(Duration.ofSeconds(10))
                            .build();
                }
            }
        }
        return httpClient;
    }

    private PublicKey getPublicKey(String kid) {
        synchronized (certLock) {
            long now = Instant.now().getEpochSecond();
            if (now < cacheExpiresAtEpochSec && cachedKeys.containsKey(kid)) {
                return cachedKeys.get(kid);
            }
            refreshCertsLocked();
            return cachedKeys.get(kid);
        }
    }

    private void refreshCertsLocked() {
        try {
            HttpRequest req = HttpRequest.newBuilder()
                    .uri(URI.create(CERTS_URL))
                    .timeout(Duration.ofSeconds(10))
                    .GET()
                    .build();
            HttpResponse<String> resp = getHttpClient().send(req, HttpResponse.BodyHandlers.ofString());
            if (resp.statusCode() != 200) return;

            Map<String, Object> raw = JsonUtil.parseObject(resp.body());
            CertificateFactory cf = CertificateFactory.getInstance("X.509");
            Map<String, PublicKey> parsedKeys = new LinkedHashMap<>();

            for (Map.Entry<String, Object> entry : raw.entrySet()) {
                if (entry.getValue() == null) continue;
                String pem = String.valueOf(entry.getValue());
                try (ByteArrayInputStream bais = new ByteArrayInputStream(pem.getBytes(StandardCharsets.UTF_8))) {
                    X509Certificate cert = (X509Certificate) cf.generateCertificate(bais);
                    parsedKeys.put(entry.getKey(), cert.getPublicKey());
                }
            }

            long maxAgeSec = 3600L;
            Optional<String> cc = resp.headers().firstValue("cache-control");
            if (cc.isPresent()) {
                Matcher m = MAX_AGE.matcher(cc.get());
                if (m.find()) {
                    try {
                        maxAgeSec = Math.max(60L, Long.parseLong(m.group(1)));
                    } catch (NumberFormatException ignored) {}
                }
            }

            if (!parsedKeys.isEmpty()) {
                this.cachedKeys = parsedKeys;
                this.cacheExpiresAtEpochSec = Instant.now().getEpochSecond() + maxAgeSec;
            }
        } catch (Exception ignored) {}
    }
}
