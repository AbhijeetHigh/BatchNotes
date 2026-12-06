package com.batchnotes.http;

import com.batchnotes.model.Student;
import com.batchnotes.service.AuthService;
import com.batchnotes.util.JsonUtil;
import com.sun.net.httpserver.Headers;
import com.sun.net.httpserver.HttpExchange;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Shared HTTP utilities: CORS, JSON responses, query parsing, and Bearer authentication.
 */
public final class HttpSupport {

    private HttpSupport() {}

    public static void addCorsHeaders(HttpExchange exchange) {
        Headers h = exchange.getResponseHeaders();
        h.set("Access-Control-Allow-Origin", "*");
        h.set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
        h.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
        h.set("Access-Control-Expose-Headers", "Content-Disposition");
    }

    public static boolean handlePreflight(HttpExchange exchange) throws IOException {
        addCorsHeaders(exchange);
        if ("OPTIONS".equalsIgnoreCase(exchange.getRequestMethod())) {
            exchange.sendResponseHeaders(204, -1);
            exchange.close();
            return true;
        }
        return false;
    }

    public static void sendJson(HttpExchange exchange, int status, Object payload) throws IOException {
        addCorsHeaders(exchange);
        byte[] bytes = JsonUtil.stringify(payload).getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().set("Content-Type", "application/json; charset=utf-8");
        exchange.sendResponseHeaders(status, bytes.length);
        try (OutputStream os = exchange.getResponseBody()) {
            os.write(bytes);
        }
    }

    public static void sendError(HttpExchange exchange, int status, String message) throws IOException {
        Map<String, Object> err = new LinkedHashMap<>();
        err.put("ok", false);
        err.put("error", message);
        sendJson(exchange, status, err);
    }

    public static void sendServiceResult(HttpExchange exchange, AuthService.ServiceResult result) throws IOException {
        if (!result.ok) {
            sendError(exchange, result.status, result.error);
            return;
        }
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("ok", true);
        if (result.data != null) body.putAll(result.data);
        sendJson(exchange, result.status, body);
    }

    public static byte[] readBodyBytes(HttpExchange exchange, long maxBytes) throws IOException {
        try (InputStream is = exchange.getRequestBody()) {
            ByteArrayOutputStream baos = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            long total = 0;
            int read;
            while ((read = is.read(buf)) != -1) {
                total += read;
                if (total > maxBytes) {
                    throw new IllegalArgumentException("Request body exceeds maximum size limit.");
                }
                baos.write(buf, 0, read);
            }
            return baos.toByteArray();
        }
    }

    public static Map<String, Object> readJsonBody(HttpExchange exchange) throws IOException {
        byte[] raw = readBodyBytes(exchange, 2L * 1024L * 1024L);
        String str = new String(raw, StandardCharsets.UTF_8);
        if (str.isBlank()) return new LinkedHashMap<>();
        return JsonUtil.parseObject(str);
    }

    public static String extractBearerToken(HttpExchange exchange) {
        String auth = exchange.getRequestHeaders().getFirst("Authorization");
        if (auth != null && auth.regionMatches(true, 0, "Bearer ", 0, 7)) {
            return auth.substring(7).trim();
        }
        return "";
    }

    public static Student requireUser(HttpExchange exchange, AuthService authService) throws IOException {
        String token = extractBearerToken(exchange);
        Student user = authService.authenticateToken(token);
        if (user == null) {
            sendError(exchange, 401, "Authentication required. Please sign in.");
            return null;
        }
        return user;
    }

    public static Map<String, String> parseQuery(String rawQuery) {
        Map<String, String> map = new LinkedHashMap<>();
        if (rawQuery == null || rawQuery.isBlank()) return map;
        for (String pair : rawQuery.split("&")) {
            int eq = pair.indexOf('=');
            if (eq >= 0) {
                String k = URLDecoder.decode(pair.substring(0, eq), StandardCharsets.UTF_8);
                String v = URLDecoder.decode(pair.substring(eq + 1), StandardCharsets.UTF_8);
                map.put(k, v);
            } else if (!pair.isBlank()) {
                map.put(URLDecoder.decode(pair, StandardCharsets.UTF_8), "");
            }
        }
        return map;
    }
}
