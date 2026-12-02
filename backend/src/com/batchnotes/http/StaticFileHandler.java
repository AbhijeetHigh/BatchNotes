package com.batchnotes.http;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpHandler;

import java.io.IOException;
import java.io.OutputStream;
import java.nio.file.Files;
import java.nio.file.Path;

/**
 * Serves the segregated frontend/ static assets cleanly from the Java server.
 */
public final class StaticFileHandler implements HttpHandler {

    private final Path frontendRoot;

    public StaticFileHandler(Path frontendRoot) {
        this.frontendRoot = frontendRoot.toAbsolutePath().normalize();
    }

    @Override
    public void handle(HttpExchange exchange) throws IOException {
        if (!"GET".equalsIgnoreCase(exchange.getRequestMethod()) && !"HEAD".equalsIgnoreCase(exchange.getRequestMethod())) {
            HttpSupport.sendError(exchange, 405, "Method not allowed.");
            return;
        }

        String reqPath = exchange.getRequestURI().getPath();
        if (reqPath == null || reqPath.equals("/") || reqPath.isBlank()) {
            reqPath = "/index.html";
        }

        String rel = reqPath.startsWith("/") ? reqPath.substring(1) : reqPath;
        Path target = frontendRoot.resolve(rel).normalize();
        if (!target.startsWith(frontendRoot) || !Files.exists(target) || Files.isDirectory(target)) {
            HttpSupport.sendError(exchange, 404, "File not found: " + reqPath);
            return;
        }

        byte[] data = Files.readAllBytes(target);
        exchange.getResponseHeaders().set("Content-Type", contentTypeFor(target.getFileName().toString()));
        exchange.sendResponseHeaders(200, data.length);
        if (!"HEAD".equalsIgnoreCase(exchange.getRequestMethod())) {
            try (OutputStream os = exchange.getResponseBody()) {
                os.write(data);
            }
        } else {
            exchange.close();
        }
    }

    private static String contentTypeFor(String filename) {
        String lower = filename.toLowerCase();
        if (lower.endsWith(".html")) return "text/html; charset=utf-8";
        if (lower.endsWith(".css")) return "text/css; charset=utf-8";
        if (lower.endsWith(".js")) return "application/javascript; charset=utf-8";
        if (lower.endsWith(".json")) return "application/json; charset=utf-8";
        if (lower.endsWith(".svg")) return "image/svg+xml";
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".pdf")) return "application/pdf";
        if (lower.endsWith(".md")) return "text/markdown; charset=utf-8";
        return "application/octet-stream";
    }
}
