package com.batchnotes.service;

import com.batchnotes.config.AppConfig;
import com.batchnotes.model.Student;
import com.batchnotes.store.FileDataStore;
import com.batchnotes.util.JsonUtil;

import java.io.ByteArrayInputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.PublicKey;
import java.security.Signature;
import java.security.cert.CertificateFactory;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Verifies Firebase ID tokens (RS256) and persists student profiles (Student ID, Section)
 * with server-side uniqueness checks.
 */
public final class AuthService {

    private static final String FIREBASE_CERTS_URL =
            "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";
    private static final Pattern MAX_AGE_PATTERN = Pattern.compile("max-age=(\\d+)");

    private final AppConfig config;
    private final FileDataStore store;
    private final Map<String, PublicKey> fixedKeys;
    private volatile HttpClient httpClient;
    private Map<String, PublicKey> cachedKeys = Map.of();
    private Instant keysExpiresAt = Instant.EPOCH;
    private Instant lastFetchAt = Instant.EPOCH;

    public AuthService(AppConfig config, FileDataStore store) {
        this(config, store, null);
    }

    public AuthService(AppConfig config, FileDataStore store, Map<String, PublicKey> fixedKeys) {
        this.config = config;
        this.store = store;
        this.fixedKeys = fixedKeys;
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

    public static final class ServiceResult {
        public final boolean ok;
        public final int status;
        public final String error;
        public final Map<String, Object> data;

        private ServiceResult(boolean ok, int status, String error, Map<String, Object> data) {
            this.ok = ok;
            this.status = status;
            this.error = error;
            this.data = data;
        }

        public static ServiceResult ok(Map<String, Object> data) {
            return new ServiceResult(true, 200, null, data);
        }

        public static ServiceResult created(Map<String, Object> data) {
            return new ServiceResult(true, 201, null, data);
        }

        public static ServiceResult fail(int status, String error) {
            return new ServiceResult(false, status, error, null);
        }
    }

    public Student authenticateToken(String tokenValue) {
        if (tokenValue == null || tokenValue.isBlank()) return null;
        Map<String, Object> claims = verifyFirebaseToken(tokenValue);
        if (claims == null) return null;

        String uid = JsonUtil.asString(claims, "sub").trim();
        if (uid.isEmpty()) return null;
        String email = normalizeEmail(JsonUtil.asString(claims, "email"));
        String name = trim(JsonUtil.asString(claims, "name"));
        if (name.isEmpty() && email.contains("@")) {
            name = email.substring(0, email.indexOf('@'));
        }
        String provider = extractProvider(claims);

        for (Student u : store.loadUsers()) {
            if (u.id.equals(uid)) {
                if ((u.email == null || u.email.isBlank()) && !email.isEmpty()) u.email = email;
                if ((u.fullName == null || u.fullName.isBlank()) && !name.isEmpty()) u.fullName = name;
                return u;
            }
        }

        Student stub = new Student();
        stub.id = uid;
        stub.provider = provider;
        stub.fullName = name.isEmpty() ? "Student" : name;
        stub.email = email;
        stub.studentId = "";
        stub.section = "";
        stub.profileCompleted = false;
        return stub;
    }

    public ServiceResult upsertProfile(Student current, String fullName, String studentId, String section) {
        if (current == null) return ServiceResult.fail(401, "Unauthorized.");

        String cleanName = trim(fullName);
        if (cleanName.isEmpty()) cleanName = trim(current.fullName);
        String cleanId = normalizeStudentId(studentId);
        String cleanSection = trim(section);

        if (cleanName.length() < 2) return ServiceResult.fail(400, "Please enter your full name.");
        if (cleanId.length() < 3) return ServiceResult.fail(400, "Please enter a valid Student ID (at least 3 characters).");
        if (!AppConfig.SECTIONS.contains(cleanSection)) {
            return ServiceResult.fail(400, "Please select a valid section (CSE 1 to CSE 5).");
        }

        synchronized (store.getLock()) {
            List<Student> users = store.loadUsers();
            Student target = null;
            for (Student u : users) {
                if (u.id.equals(current.id)) {
                    target = u;
                } else if (normalizeStudentId(u.studentId).equals(cleanId)) {
                    return ServiceResult.fail(409, "This Student ID is already registered to another student.");
                }
            }

            String now = Instant.now().toString();
            if (target == null) {
                target = new Student();
                target.id = current.id;
                target.provider = current.provider;
                target.email = current.email;
                target.createdAt = now;
                users.add(target);
            }

            target.fullName = cleanName;
            if ((target.email == null || target.email.isBlank()) && current.email != null) {
                target.email = current.email;
            }
            target.studentId = cleanId;
            target.section = cleanSection;
            target.profileCompleted = true;
            target.updatedAt = now;
            target.lastLoginAt = now;
            store.saveUsers(users);

            Map<String, Object> body = new LinkedHashMap<>();
            body.put("user", target.toPublicMap());
            body.put("needsProfileCompletion", false);
            return ServiceResult.ok(body);
        }
    }

    public boolean needsProfileCompletion(Student s) {
        return s == null
                || !s.profileCompleted
                || s.studentId == null
                || s.studentId.isBlank()
                || !AppConfig.SECTIONS.contains(s.section);
    }

    private Map<String, Object> verifyFirebaseToken(String token) {
        String projectId = config != null ? config.getFirebaseProjectId() : AppConfig.DEFAULT_FIREBASE_PROJECT_ID;
        Instant now = Instant.now();
        Map<String, PublicKey> keys = getPublicKeys(false);
        Map<String, Object> claims = verifyFirebaseJwt(token, keys, projectId, now);
        if (claims == null && fixedKeys == null) {
            keys = getPublicKeys(true);
            claims = verifyFirebaseJwt(token, keys, projectId, now);
        }
        return claims;
    }

    public static Map<String, Object> verifyFirebaseJwt(
            String token,
            Map<String, PublicKey> keys,
            String projectId,
            Instant now
    ) {
        if (token == null || keys == null || keys.isEmpty() || projectId == null || projectId.isBlank()) {
            return null;
        }
        String[] parts = token.split("\\.", -1);
        if (parts.length != 3) return null;

        try {
            Base64.Decoder urlDec = Base64.getUrlDecoder();
            Map<String, Object> header = JsonUtil.parseObject(new String(urlDec.decode(parts[0]), StandardCharsets.UTF_8));
            if (!"RS256".equals(JsonUtil.asString(header, "alg"))) return null;
            String kid = JsonUtil.asString(header, "kid");
            PublicKey key = keys.get(kid);
            if (key == null) return null;

            byte[] signedBytes = (parts[0] + "." + parts[1]).getBytes(StandardCharsets.US_ASCII);
            byte[] sigBytes = urlDec.decode(parts[2]);
            Signature verifier = Signature.getInstance("SHA256withRSA");
            verifier.initVerify(key);
            verifier.update(signedBytes);
            if (!verifier.verify(sigBytes)) return null;

            Map<String, Object> claims = JsonUtil.parseObject(new String(urlDec.decode(parts[1]), StandardCharsets.UTF_8));
            String expectedIssuer = "https://securetoken.google.com/" + projectId;
            if (!projectId.equals(JsonUtil.asString(claims, "aud"))) return null;
            if (!expectedIssuer.equals(JsonUtil.asString(claims, "iss"))) return null;
            if (JsonUtil.asString(claims, "sub").isBlank()) return null;

            long nowSec = now.getEpochSecond();
            long exp = JsonUtil.asLong(claims, "exp", 0L);
            long iat = JsonUtil.asLong(claims, "iat", 0L);
            if (exp <= nowSec) return null;
            if (iat <= 0 || iat > nowSec + 300) return null;

            return claims;
        } catch (Exception e) {
            return null;
        }
    }

    private synchronized Map<String, PublicKey> getPublicKeys(boolean forceRefresh) {
        if (fixedKeys != null) return fixedKeys;
        Instant now = Instant.now();
        boolean expired = cachedKeys.isEmpty() || now.isAfter(keysExpiresAt);
        boolean canRefresh = forceRefresh && Duration.between(lastFetchAt, now).getSeconds() >= 60;
        if (!expired && !canRefresh) return cachedKeys;

        try {
            HttpRequest req = HttpRequest.newBuilder()
                    .uri(URI.create(FIREBASE_CERTS_URL))
                    .timeout(Duration.ofSeconds(10))
                    .GET()
                    .build();
            HttpResponse<String> resp = getHttpClient().send(req, HttpResponse.BodyHandlers.ofString());
            if (resp.statusCode() != 200) return cachedKeys;

            Map<String, Object> rawCerts = JsonUtil.parseObject(resp.body());
            CertificateFactory cf = CertificateFactory.getInstance("X.509");
            Map<String, PublicKey> parsed = new LinkedHashMap<>();
            for (Map.Entry<String, Object> entry : rawCerts.entrySet()) {
                if (entry.getValue() instanceof String pem) {
                    var cert = cf.generateCertificate(new ByteArrayInputStream(pem.getBytes(StandardCharsets.UTF_8)));
                    parsed.put(entry.getKey(), cert.getPublicKey());
                }
            }
            if (!parsed.isEmpty()) {
                cachedKeys = parsed;
                lastFetchAt = now;
                long maxAge = 3600;
                String cc = resp.headers().firstValue("Cache-Control").orElse("");
                Matcher m = MAX_AGE_PATTERN.matcher(cc);
                if (m.find()) {
                    maxAge = Math.max(60, Long.parseLong(m.group(1)));
                }
                keysExpiresAt = now.plusSeconds(maxAge);
            }
        } catch (Exception e) {
            System.err.println("Failed to refresh Firebase public keys: " + e.getMessage());
        }
        return cachedKeys;
    }

    private static String extractProvider(Map<String, Object> claims) {
        Object fb = claims.get("firebase");
        if (fb instanceof Map<?, ?> fbMap) {
            Object p = fbMap.get("sign_in_provider");
            if ("google.com".equals(String.valueOf(p))) return "google";
        }
        return "password";
    }

    private static String trim(String s) { return s == null ? "" : s.trim(); }
    private static String normalizeEmail(String s) { return trim(s).toLowerCase(); }
    private static String normalizeStudentId(String s) { return trim(s).toUpperCase(); }
}
