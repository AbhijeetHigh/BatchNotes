package com.batchnotes.service;

import com.batchnotes.config.AppConfig;
import com.batchnotes.model.SessionToken;
import com.batchnotes.model.Student;
import com.batchnotes.store.FileDataStore;
import com.batchnotes.util.FirebaseTokenVerifier;
import com.batchnotes.util.JsonUtil;
import com.batchnotes.util.PasswordUtil;

import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Handles student authentication, Google OAuth token verification, Google
 * post-login onboarding, unique Student ID validation, and profile updates.
 */
public final class AuthService {

    private final AppConfig config;
    private final FileDataStore store;
    private final FirebaseTokenVerifier firebaseVerifier;
    private final SecureRandom rng = new SecureRandom();
    private volatile HttpClient httpClient;

    public AuthService(FileDataStore store) {
        this(null, store);
    }

    public AuthService(AppConfig config, FileDataStore store) {
        this.config = config;
        this.store = store;
        this.firebaseVerifier = (config != null && config.hasFirebaseAuth())
                ? new FirebaseTokenVerifier(config.getFirebaseProjectId())
                : null;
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

    public ServiceResult registerWithEmail(String fullName, String email, String password, String studentId, String section) {
        String cleanName = trim(fullName);
        String cleanEmail = normalizeEmail(email);
        String cleanId = normalizeStudentId(studentId);
        String cleanSection = trim(section);

        if (cleanName.length() < 2) return ServiceResult.fail(400, "Please enter your full name.");
        if (!isValidEmail(cleanEmail)) return ServiceResult.fail(400, "Please enter a valid email address.");
        if (password == null || password.length() < 6) {
            return ServiceResult.fail(400, "Password must be at least 6 characters.");
        }
        if (cleanId.length() < 3) return ServiceResult.fail(400, "Please enter a valid Student ID.");
        if (!AppConfig.SECTIONS.contains(cleanSection)) {
            return ServiceResult.fail(400, "Please select a valid section (CSE 1 to CSE 5).");
        }

        synchronized (store.getLock()) {
            List<Student> users = store.loadUsers();
            for (Student u : users) {
                if (normalizeEmail(u.email).equals(cleanEmail)) {
                    return ServiceResult.fail(409, "An account with this email already exists. Please sign in.");
                }
                if (normalizeStudentId(u.studentId).equals(cleanId)) {
                    return ServiceResult.fail(409, "This Student ID is already registered.");
                }
            }

            String now = Instant.now().toString();
            Student s = new Student();
            s.id = "usr_" + System.currentTimeMillis() + "_" + randomHex(4);
            s.provider = "email";
            s.fullName = cleanName;
            s.email = cleanEmail;
            s.passwordHash = PasswordUtil.hashPassword(password);
            s.studentId = cleanId;
            s.section = cleanSection;
            s.profileCompleted = true;
            s.createdAt = now;
            s.updatedAt = now;
            s.lastLoginAt = now;

            users.add(s);
            store.saveUsers(users);
            SessionToken token = issueTokenLocked(s.id);

            Map<String, Object> body = new LinkedHashMap<>();
            body.put("token", token.token);
            body.put("user", s.toPublicMap());
            body.put("needsProfileCompletion", false);
            return ServiceResult.created(body);
        }
    }

    public ServiceResult loginWithEmail(String email, String password) {
        String cleanEmail = normalizeEmail(email);
        if (cleanEmail.isEmpty() || password == null || password.isEmpty()) {
            return ServiceResult.fail(400, "Please enter both email and password.");
        }

        synchronized (store.getLock()) {
            List<Student> users = store.loadUsers();
            for (Student u : users) {
                if (normalizeEmail(u.email).equals(cleanEmail)) {
                    if ("google".equals(u.provider) && (u.passwordHash == null || u.passwordHash.isBlank())) {
                        return ServiceResult.fail(400, "This email uses Google sign-in. Please continue with Google.");
                    }
                    if (!PasswordUtil.verifyPassword(password, u.passwordHash)) {
                        return ServiceResult.fail(401, "Incorrect email or password.");
                    }
                    u.lastLoginAt = Instant.now().toString();
                    store.saveUsers(users);
                    SessionToken token = issueTokenLocked(u.id);
                    Map<String, Object> body = new LinkedHashMap<>();
                    body.put("token", token.token);
                    body.put("user", u.toPublicMap());
                    body.put("needsProfileCompletion", needsProfileCompletion(u));
                    return ServiceResult.ok(body);
                }
            }
            return ServiceResult.fail(401, "No account found for this email. Register first.");
        }
    }

    public ServiceResult googleSignInWithIdToken(String idToken) {
        if (config == null || !config.hasGoogleOAuth()) {
            return ServiceResult.fail(400, "Google OAuth Client ID is not configured on the backend.");
        }
        String token = trim(idToken);
        if (token.isEmpty()) {
            return ServiceResult.fail(400, "Missing Google ID token.");
        }

        try {
            String url = "https://oauth2.googleapis.com/tokeninfo?id_token="
                    + URLEncoder.encode(token, StandardCharsets.UTF_8);
            HttpRequest req = HttpRequest.newBuilder()
                    .uri(URI.create(url))
                    .timeout(Duration.ofSeconds(10))
                    .GET()
                    .build();
            HttpResponse<String> resp = getHttpClient().send(req, HttpResponse.BodyHandlers.ofString());
            if (resp.statusCode() != 200) {
                return ServiceResult.fail(401, "Google ID token verification failed.");
            }

            Map<String, Object> claims = JsonUtil.parseObject(resp.body());
            String aud = JsonUtil.asString(claims, "aud");
            String email = normalizeEmail(JsonUtil.asString(claims, "email"));
            boolean emailVerified = "true".equalsIgnoreCase(JsonUtil.asString(claims, "email_verified"))
                    || Boolean.TRUE.equals(claims.get("email_verified"));
            String name = trim(JsonUtil.asString(claims, "name"));

            if (!config.getGoogleClientId().equals(aud)) {
                return ServiceResult.fail(401, "Google token audience does not match this app's Client ID.");
            }
            if (!emailVerified || !isValidEmail(email)) {
                return ServiceResult.fail(401, "Google account email is missing or unverified.");
            }
            if (name.isEmpty()) {
                int at = email.indexOf('@');
                name = at > 0 ? email.substring(0, at) : "Student";
            }

            return upsertGoogleUser(name, email);
        } catch (Exception e) {
            return ServiceResult.fail(502, "Could not verify Google token with Google servers.");
        }
    }

    public ServiceResult googleSignIn(String name, String email) {
        if (config != null && config.hasGoogleOAuth()) {
            return ServiceResult.fail(401, "Prototype Google login is disabled while GOOGLE_CLIENT_ID is active.");
        }
        String cleanName = trim(name);
        String cleanEmail = normalizeEmail(email);

        if (cleanName.isEmpty()) return ServiceResult.fail(400, "Please enter your Google display name.");
        if (!isValidEmail(cleanEmail)) return ServiceResult.fail(400, "Please enter a valid Google email.");

        return upsertGoogleUser(cleanName, cleanEmail);
    }

    private ServiceResult upsertGoogleUser(String cleanName, String cleanEmail) {
        synchronized (store.getLock()) {
            List<Student> users = store.loadUsers();
            Student existing = null;
            for (Student u : users) {
                if (normalizeEmail(u.email).equals(cleanEmail)) {
                    existing = u;
                    break;
                }
            }

            String now = Instant.now().toString();
            if (existing != null) {
                if (existing.fullName == null || existing.fullName.isBlank()) existing.fullName = cleanName;
                existing.lastLoginAt = now;
                store.saveUsers(users);
                SessionToken token = issueTokenLocked(existing.id);

                Map<String, Object> body = new LinkedHashMap<>();
                body.put("token", token.token);
                body.put("user", existing.toPublicMap());
                body.put("needsProfileCompletion", needsProfileCompletion(existing));
                return ServiceResult.ok(body);
            }

            Student created = new Student();
            created.id = "usr_" + System.currentTimeMillis() + "_" + randomHex(4);
            created.provider = "google";
            created.fullName = cleanName;
            created.email = cleanEmail;
            created.passwordHash = null;
            created.studentId = "";
            created.section = "";
            created.profileCompleted = false;
            created.createdAt = now;
            created.updatedAt = now;
            created.lastLoginAt = now;

            users.add(created);
            store.saveUsers(users);
            SessionToken token = issueTokenLocked(created.id);

            Map<String, Object> body = new LinkedHashMap<>();
            body.put("token", token.token);
            body.put("user", created.toPublicMap());
            body.put("needsProfileCompletion", true);
            return ServiceResult.created(body);
        }
    }

    public ServiceResult completeGoogleProfile(String tokenValue, String studentId, String section) {
        Student current = authenticateToken(tokenValue);
        if (current == null) {
            return ServiceResult.fail(401, "Invalid or expired session. Please sign in again.");
        }

        String cleanId = normalizeStudentId(studentId);
        String cleanSection = trim(section);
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
            if (target == null) return ServiceResult.fail(404, "Student account not found.");

            target.studentId = cleanId;
            target.section = cleanSection;
            target.profileCompleted = true;
            target.updatedAt = Instant.now().toString();
            store.saveUsers(users);

            Map<String, Object> body = new LinkedHashMap<>();
            body.put("user", target.toPublicMap());
            body.put("needsProfileCompletion", false);
            return ServiceResult.ok(body);
        }
    }

    public ServiceResult updateProfile(String tokenValue, String fullName, String email, String studentId, String section) {
        Student current = authenticateToken(tokenValue);
        if (current == null) return ServiceResult.fail(401, "Unauthorized.");

        String cleanName = trim(fullName);
        String cleanEmail = normalizeEmail(email);
        String cleanId = normalizeStudentId(studentId);
        String cleanSection = trim(section);

        if (cleanName.length() < 2) return ServiceResult.fail(400, "Full name cannot be empty.");
        if (!isValidEmail(cleanEmail)) return ServiceResult.fail(400, "Valid email is required.");
        if (cleanId.length() < 3) return ServiceResult.fail(400, "Valid Student ID is required.");
        if (!AppConfig.SECTIONS.contains(cleanSection)) {
            return ServiceResult.fail(400, "Please choose a valid section (CSE 1 to CSE 5).");
        }

        synchronized (store.getLock()) {
            List<Student> users = store.loadUsers();
            Student target = null;
            for (Student u : users) {
                if (u.id.equals(current.id)) {
                    target = u;
                } else {
                    if (normalizeEmail(u.email).equals(cleanEmail)) {
                        return ServiceResult.fail(409, "Another student account already uses this email.");
                    }
                    if (normalizeStudentId(u.studentId).equals(cleanId)) {
                        return ServiceResult.fail(409, "Another student account already uses this Student ID.");
                    }
                }
            }
            if (target == null) return ServiceResult.fail(404, "Student profile not found.");

            target.fullName = cleanName;
            target.email = cleanEmail;
            target.studentId = cleanId;
            target.section = cleanSection;
            target.profileCompleted = true;
            target.updatedAt = Instant.now().toString();
            store.saveUsers(users);

            Map<String, Object> body = new LinkedHashMap<>();
            body.put("user", target.toPublicMap());
            return ServiceResult.ok(body);
        }
    }

    public ServiceResult syncFirebaseProfile(String tokenValue, String fullName, String email, String studentId, String section) {
        Student current = authenticateToken(tokenValue);
        if (current == null) {
            return ServiceResult.fail(401, "Invalid or expired Firebase session. Please sign in again.");
        }
        String resolvedName = trim(fullName).isEmpty() ? current.fullName : trim(fullName);
        String resolvedEmail = trim(email).isEmpty() ? current.email : normalizeEmail(email);
        if (resolvedName.length() < 2) resolvedName = "Student";
        return updateProfile(tokenValue, resolvedName, resolvedEmail, studentId, section);
    }

    public Student authenticateToken(String tokenValue) {
        if (tokenValue == null || tokenValue.isBlank()) return null;

        if (firebaseVerifier != null && FirebaseTokenVerifier.looksLikeJwt(tokenValue)) {
            FirebaseTokenVerifier.VerifiedUser fbUser = firebaseVerifier.verify(tokenValue);
            if (fbUser == null) return null;
            return findOrCreateFirebaseStudent(fbUser);
        }

        synchronized (store.getLock()) {
            List<SessionToken> sessions = store.loadSessions();
            Instant now = Instant.now();
            String userId = null;
            boolean changed = false;

            for (int i = sessions.size() - 1; i >= 0; i--) {
                SessionToken s = sessions.get(i);
                Instant exp = parseInstantSafe(s.expiresAt);
                if (exp == null || exp.isBefore(now)) {
                    sessions.remove(i);
                    changed = true;
                } else if (s.token.equals(tokenValue)) {
                    userId = s.userId;
                }
            }
            if (changed) store.saveSessions(sessions);
            if (userId == null) return null;

            for (Student u : store.loadUsers()) {
                if (u.id.equals(userId)) return u;
            }
            return null;
        }
    }

    private Student findOrCreateFirebaseStudent(FirebaseTokenVerifier.VerifiedUser fbUser) {
        synchronized (store.getLock()) {
            List<Student> users = store.loadUsers();
            String now = Instant.now().toString();
            for (Student u : users) {
                if (u.id.equals(fbUser.uid)
                        || (!fbUser.email.isEmpty() && normalizeEmail(u.email).equals(fbUser.email))) {
                    if ((u.fullName == null || u.fullName.isBlank()) && !fbUser.name.isEmpty()) {
                        u.fullName = fbUser.name;
                    }
                    u.lastLoginAt = now;
                    store.saveUsers(users);
                    return u;
                }
            }

            Student created = new Student();
            created.id = fbUser.uid;
            created.provider = fbUser.signInProvider;
            created.fullName = fbUser.name;
            created.email = fbUser.email;
            created.passwordHash = null;
            created.studentId = "";
            created.section = "";
            created.profileCompleted = false;
            created.createdAt = now;
            created.updatedAt = now;
            created.lastLoginAt = now;
            users.add(created);
            store.saveUsers(users);
            return created;
        }
    }

    public void revokeToken(String tokenValue) {
        if (tokenValue == null || tokenValue.isBlank()) return;
        synchronized (store.getLock()) {
            List<SessionToken> sessions = store.loadSessions();
            if (sessions.removeIf(s -> s.token.equals(tokenValue))) {
                store.saveSessions(sessions);
            }
        }
    }

    public boolean needsProfileCompletion(Student s) {
        return s == null
                || !s.profileCompleted
                || s.studentId == null
                || s.studentId.isBlank()
                || !AppConfig.SECTIONS.contains(s.section);
    }

    private SessionToken issueTokenLocked(String userId) {
        List<SessionToken> sessions = store.loadSessions();
        byte[] bytes = new byte[24];
        rng.nextBytes(bytes);

        SessionToken token = new SessionToken();
        token.token = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        token.userId = userId;
        token.createdAt = Instant.now().toString();
        token.expiresAt = Instant.now().plus(14, ChronoUnit.DAYS).toString();
        sessions.add(token);
        store.saveSessions(sessions);
        return token;
    }

    private static Instant parseInstantSafe(String iso) {
        try {
            return Instant.parse(iso);
        } catch (Exception e) {
            return null;
        }
    }

    private String randomHex(int bytes) {
        byte[] buf = new byte[bytes];
        rng.nextBytes(buf);
        StringBuilder sb = new StringBuilder();
        for (byte b : buf) sb.append(String.format("%02x", b));
        return sb.toString();
    }

    private static String trim(String s) { return s == null ? "" : s.trim(); }
    private static String normalizeEmail(String s) { return trim(s).toLowerCase(); }
    private static String normalizeStudentId(String s) { return trim(s).toUpperCase(); }
    private static boolean isValidEmail(String email) {
        int at = email.indexOf('@');
        return at > 0 && email.indexOf('.', at) > at + 1 && !email.contains(" ");
    }
}
