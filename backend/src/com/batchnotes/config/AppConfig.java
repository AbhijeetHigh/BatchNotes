package com.batchnotes.config;

import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.List;

/**
 * Central backend configuration.
 * Reads optional overrides from environment variables (PORT, GEMINI_API_KEY, OPENAI_API_KEY).
 */
public final class AppConfig {

    public static final int DEFAULT_PORT = 8080;
    public static final long MAX_UPLOAD_BYTES = 25L * 1024L * 1024L; // 25 MB
    public static final String DEFAULT_FIREBASE_PROJECT_ID = "batchnotes-c3d9f";

    public static final List<String> SECTIONS = List.of("CSE 1", "CSE 2", "CSE 3", "CSE 4", "CSE 5");

    public static final String STATUS_PENDING = "Pending AI Analysis";
    public static final String STATUS_VERIFIED = "Verified";
    public static final String STATUS_CORRECTION = "Correction Suggested";
    public static final String STATUS_NEEDS_REVIEW = "Needs Review";

    private final int port;
    private final Path backendDir;
    private final Path dataDir;
    private final Path uploadsDir;
    private final Path frontendDir;
    private final String geminiApiKey;
    private final String openAiApiKey;
    private final String firebaseProjectId;

    public AppConfig(int port, Path backendDir, Path frontendDir) {
        this.port = port;
        this.backendDir = backendDir.toAbsolutePath().normalize();
        this.dataDir = this.backendDir.resolve("data");
        this.uploadsDir = this.backendDir.resolve("uploads");
        this.frontendDir = frontendDir.toAbsolutePath().normalize();
        this.geminiApiKey = env("GEMINI_API_KEY");
        this.openAiApiKey = env("OPENAI_API_KEY");
        String envProjectId = env("FIREBASE_PROJECT_ID");
        this.firebaseProjectId = envProjectId.isEmpty() ? DEFAULT_FIREBASE_PROJECT_ID : envProjectId;
    }

    public static AppConfig fromEnvironment() {
        int port = DEFAULT_PORT;
        String envPort = env("PORT");
        if (!envPort.isEmpty()) {
            try {
                port = Integer.parseInt(envPort);
            } catch (NumberFormatException ignored) {}
        }

        Path cwd = Paths.get("").toAbsolutePath().normalize();
        Path backendDir = cwd.getFileName() != null && cwd.getFileName().toString().equalsIgnoreCase("backend")
                ? cwd
                : cwd.resolve("backend");
        Path frontendDir = backendDir.getParent() != null
                ? backendDir.getParent().resolve("frontend")
                : cwd.resolve("frontend");

        String customFrontend = env("BATCHNOTES_FRONTEND_DIR");
        if (!customFrontend.isEmpty()) {
            frontendDir = Paths.get(customFrontend).toAbsolutePath().normalize();
        }
        String customBackend = env("BATCHNOTES_BACKEND_DIR");
        if (!customBackend.isEmpty()) {
            backendDir = Paths.get(customBackend).toAbsolutePath().normalize();
        }

        return new AppConfig(port, backendDir, frontendDir);
    }

    private static String env(String key) {
        String val = System.getenv(key);
        return val == null ? "" : val.trim();
    }

    public int getPort() { return port; }
    public Path getBackendDir() { return backendDir; }
    public Path getDataDir() { return dataDir; }
    public Path getUploadsDir() { return uploadsDir; }
    public Path getFrontendDir() { return frontendDir; }
    public String getGeminiApiKey() { return geminiApiKey; }
    public String getOpenAiApiKey() { return openAiApiKey; }
    public String getFirebaseProjectId() { return firebaseProjectId; }
    public boolean hasLiveAiKey() { return !geminiApiKey.isEmpty() || !openAiApiKey.isEmpty(); }
}
