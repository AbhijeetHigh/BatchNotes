package com.batchnotes.http;

import com.batchnotes.config.AppConfig;
import com.batchnotes.model.NoteContribution;
import com.batchnotes.model.Student;
import com.batchnotes.service.AuthService;
import com.batchnotes.service.NoteService;
import com.batchnotes.util.JsonUtil;
import com.batchnotes.util.MultipartUtil;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpHandler;

import java.io.IOException;
import java.io.OutputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Handles /api/v1/notes endpoints including multipart PDF upload and PDF download.
 */
public final class NoteHandler implements HttpHandler {

    private final AuthService authService;
    private final NoteService noteService;

    public NoteHandler(AuthService authService, NoteService noteService) {
        this.authService = authService;
        this.noteService = noteService;
    }

    @Override
    public void handle(HttpExchange exchange) throws IOException {
        if (HttpSupport.handlePreflight(exchange)) return;

        String path = exchange.getRequestURI().getPath();
        String method = exchange.getRequestMethod().toUpperCase();

        try {
            if ("/api/v1/notes/stats".equals(path) && "GET".equals(method)) {
                Student user = HttpSupport.requireUser(exchange, authService);
                if (user == null) return;
                Map<String, Object> res = new LinkedHashMap<>();
                res.put("ok", true);
                res.put("stats", noteService.getStats(user));
                HttpSupport.sendJson(exchange, 200, res);
                return;
            }

            if ("/api/v1/notes".equals(path) && "GET".equals(method)) {
                Student user = HttpSupport.requireUser(exchange, authService);
                if (user == null) return;
                Map<String, String> q = HttpSupport.parseQuery(exchange.getRequestURI().getRawQuery());
                int moduleNum = 0;
                if (q.containsKey("module") && !q.get("module").isBlank()) {
                    try {
                        moduleNum = Integer.parseInt(q.get("module").trim());
                    } catch (NumberFormatException ignored) {}
                }
                List<NoteContribution> notes = noteService.listContributions(
                        q.get("query"),
                        q.get("subjectId"),
                        q.get("section"),
                        moduleNum,
                        q.get("aiStatus"),
                        q.get("contributorId")
                );
                List<Map<String, Object>> serialized = new ArrayList<>();
                for (NoteContribution n : notes) serialized.add(n.toMap(false));
                Map<String, Object> res = new LinkedHashMap<>();
                res.put("ok", true);
                res.put("notes", serialized);
                HttpSupport.sendJson(exchange, 200, res);
                return;
            }

            if ("/api/v1/notes".equals(path) && "POST".equals(method)) {
                Student user = HttpSupport.requireUser(exchange, authService);
                if (user == null) return;
                handleCreateNote(exchange, user);
                return;
            }

            if (path.startsWith("/api/v1/notes/")) {
                String rest = path.substring("/api/v1/notes/".length());
                if (rest.endsWith("/download") && "GET".equals(method)) {
                    Student user = HttpSupport.requireUser(exchange, authService);
                    if (user == null) return;
                    String noteId = rest.substring(0, rest.length() - "/download".length());
                    handleDownload(exchange, noteId);
                    return;
                }

                if (!rest.contains("/")) {
                    Student user = HttpSupport.requireUser(exchange, authService);
                    if (user == null) return;
                    if ("GET".equals(method)) {
                        NoteContribution note = noteService.getContributionById(rest);
                        if (note == null) {
                            HttpSupport.sendError(exchange, 404, "Contribution not found.");
                        } else {
                            HttpSupport.sendJson(exchange, 200, Map.of("ok", true, "note", note.toMap()));
                        }
                        return;
                    }
                    if ("DELETE".equals(method)) {
                        AuthService.ServiceResult res = noteService.deleteContribution(rest, user);
                        HttpSupport.sendServiceResult(exchange, res);
                        return;
                    }
                }
            }

            HttpSupport.sendError(exchange, 404, "Notes endpoint not found.");
        } catch (IllegalArgumentException e) {
            HttpSupport.sendError(exchange, 400, e.getMessage());
        } catch (Exception e) {
            HttpSupport.sendError(exchange, 500, "Internal server error in notes handler.");
        }
    }

    private void handleCreateNote(HttpExchange exchange, Student user) throws IOException {
        String contentType = exchange.getRequestHeaders().getFirst("Content-Type");
        if (contentType != null && contentType.toLowerCase().contains("multipart/form-data")) {
            String boundary = MultipartUtil.extractBoundary(contentType);
            if (boundary == null) {
                HttpSupport.sendError(exchange, 400, "Missing multipart boundary.");
                return;
            }
            byte[] body = HttpSupport.readBodyBytes(exchange, AppConfig.MAX_UPLOAD_BYTES + 1024L * 1024L);
            MultipartUtil.MultipartResult mp = MultipartUtil.parse(body, boundary);

            String subjectId = mp.fields.getOrDefault("subjectId", "");
            int moduleNumber = parseIntSafe(mp.fields.get("moduleNumber"), 0);
            String topic = mp.fields.getOrDefault("topic", "");
            String section = mp.fields.getOrDefault("section", user.section);
            String description = mp.fields.getOrDefault("description", "");
            String sourceText = mp.fields.getOrDefault("sourceText", "");
            MultipartUtil.FilePart filePart = mp.files.get("file");

            AuthService.ServiceResult res = noteService.createContribution(
                    user, subjectId, moduleNumber, topic, section, description, sourceText, filePart
            );
            HttpSupport.sendServiceResult(exchange, res);
            return;
        }

        // JSON with base64 PDF fallback
        Map<String, Object> json = HttpSupport.readJsonBody(exchange);
        String subjectId = JsonUtil.asString(json, "subjectId");
        int moduleNumber = JsonUtil.asInt(json, "moduleNumber", 0);
        String topic = JsonUtil.asString(json, "topic");
        String section = JsonUtil.asString(json, "section");
        String description = JsonUtil.asString(json, "description");
        String sourceText = JsonUtil.asString(json, "sourceText");
        String fileName = JsonUtil.asString(json, "fileName");
        String fileBase64 = JsonUtil.asString(json, "fileBase64");

        MultipartUtil.FilePart filePart = null;
        if (!fileName.isBlank() && !fileBase64.isBlank()) {
            byte[] decoded = Base64.getDecoder().decode(fileBase64);
            filePart = new MultipartUtil.FilePart(fileName, "application/pdf", decoded);
        }

        AuthService.ServiceResult res = noteService.createContribution(
                user, subjectId, moduleNumber, topic, section, description, sourceText, filePart
        );
        HttpSupport.sendServiceResult(exchange, res);
    }

    private void handleDownload(HttpExchange exchange, String noteId) throws IOException {
        NoteContribution note = noteService.getContributionById(noteId);
        Path pdfPath = noteService.resolveDownloadFile(noteId);
        if (note == null || pdfPath == null) {
            HttpSupport.sendError(exchange, 404, "PDF file not found on server.");
            return;
        }

        byte[] bytes = Files.readAllBytes(pdfPath);
        HttpSupport.addCorsHeaders(exchange);
        exchange.getResponseHeaders().set("Content-Type", "application/pdf");
        String safeHeaderName = (note.fileName == null ? "note.pdf" : note.fileName).replaceAll("[\\r\\n\"]", "_");
        exchange.getResponseHeaders().set("Content-Disposition", "attachment; filename=\"" + safeHeaderName + "\"");
        exchange.sendResponseHeaders(200, bytes.length);
        try (OutputStream os = exchange.getResponseBody()) {
            os.write(bytes);
        }
    }

    private static int parseIntSafe(String raw, int fallback) {
        if (raw == null || raw.isBlank()) return fallback;
        try {
            return Integer.parseInt(raw.trim());
        } catch (NumberFormatException e) {
            return fallback;
        }
    }
}
