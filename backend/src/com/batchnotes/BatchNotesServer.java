package com.batchnotes;

import com.batchnotes.config.AppConfig;
import com.batchnotes.http.AiHandler;
import com.batchnotes.http.AuthHandler;
import com.batchnotes.http.HttpSupport;
import com.batchnotes.http.NoteHandler;
import com.batchnotes.http.StaticFileHandler;
import com.batchnotes.http.SubjectHandler;
import com.batchnotes.service.AiAnalysisService;
import com.batchnotes.service.AuthService;
import com.batchnotes.service.NoteService;
import com.batchnotes.store.FileDataStore;
import com.sun.net.httpserver.HttpServer;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.file.Files;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * BatchNotes Java 21 Backend Server.
 * Exposes REST endpoints (/api/v1/*) and serves the segregated frontend/.
 */
public final class BatchNotesServer {

    private final HttpServer server;
    private final AppConfig config;
    private final ExecutorService executor;

    public BatchNotesServer(AppConfig config) throws IOException {
        this(config, null, null);
    }

    public BatchNotesServer(AppConfig config, FileDataStore customStore, AuthService customAuthService) throws IOException {
        this.config = config;
        FileDataStore store = customStore != null ? customStore : new FileDataStore(config);
        AuthService authService = customAuthService != null ? customAuthService : new AuthService(config, store);
        NoteService noteService = new NoteService(store);
        AiAnalysisService aiService = new AiAnalysisService(config, store, noteService);

        this.server = HttpServer.create(new InetSocketAddress(config.getPort()), 0);
        this.executor = Executors.newFixedThreadPool(8);
        this.server.setExecutor(this.executor);

        this.server.createContext("/api/v1/health", exchange -> {
            if (HttpSupport.handlePreflight(exchange)) return;
            HttpSupport.sendJson(exchange, 200, Map.of(
                    "ok", true,
                    "service", "batchnotes-java-backend",
                    "port", config.getPort(),
                    "liveAiConfigured", config.hasLiveAiKey()
            ));
        });

        this.server.createContext("/api/v1/auth", new AuthHandler(authService));
        this.server.createContext("/api/v1/subjects", new SubjectHandler(noteService));
        this.server.createContext("/api/v1/notes", new NoteHandler(authService, noteService));
        this.server.createContext("/api/v1/ai", new AiHandler(config, authService, aiService));

        if (Files.isDirectory(config.getFrontendDir())) {
            this.server.createContext("/", new StaticFileHandler(config.getFrontendDir()));
        }
    }

    public void start() {
        server.start();
    }

    public void stop() {
        server.stop(0);
        executor.shutdownNow();
    }

    public int getPort() {
        return server.getAddress().getPort();
    }

    public static void main(String[] args) throws Exception {
        AppConfig config = AppConfig.fromEnvironment();
        BatchNotesServer app = new BatchNotesServer(config);
        app.start();

        System.out.println("====================================================");
        System.out.println(" BatchNotes Java Backend running on port " + app.getPort());
        System.out.println(" Open Frontend:  http://localhost:" + app.getPort() + "/");
        System.out.println(" API Health:     http://localhost:" + app.getPort() + "/api/v1/health");
        System.out.println(" Data Folder:    " + config.getDataDir());
        System.out.println(" Uploads Folder: " + config.getUploadsDir());
        System.out.println(" Live AI Key:    " + (config.hasLiveAiKey() ? "Configured" : "Not set (server preview mode)"));
        System.out.println("====================================================");
    }
}
