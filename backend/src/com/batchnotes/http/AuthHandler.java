package com.batchnotes.http;

import com.batchnotes.model.Student;
import com.batchnotes.service.AuthService;
import com.batchnotes.util.JsonUtil;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpHandler;

import java.io.IOException;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Handles /api/v1/auth/me for Firebase-authenticated student profiles.
 */
public final class AuthHandler implements HttpHandler {

    private final AuthService authService;

    public AuthHandler(AuthService authService) {
        this.authService = authService;
    }

    @Override
    public void handle(HttpExchange exchange) throws IOException {
        if (HttpSupport.handlePreflight(exchange)) return;

        String path = exchange.getRequestURI().getPath();
        String method = exchange.getRequestMethod().toUpperCase();

        try {
            if ("/api/v1/auth/me".equals(path) && ("GET".equals(method) || "PUT".equals(method))) {
                Student user = HttpSupport.requireUser(exchange, authService);
                if (user == null) return;

                if ("GET".equals(method)) {
                    Map<String, Object> res = new LinkedHashMap<>();
                    res.put("ok", true);
                    res.put("user", user.toPublicMap());
                    res.put("needsProfileCompletion", authService.needsProfileCompletion(user));
                    HttpSupport.sendJson(exchange, 200, res);
                    return;
                }

                Map<String, Object> body = HttpSupport.readJsonBody(exchange);
                AuthService.ServiceResult res = authService.upsertProfile(
                        user,
                        JsonUtil.asString(body, "fullName"),
                        JsonUtil.asString(body, "studentId"),
                        JsonUtil.asString(body, "section")
                );
                HttpSupport.sendServiceResult(exchange, res);
                return;
            }

            HttpSupport.sendError(exchange, 404, "Auth endpoint not found.");
        } catch (IllegalArgumentException e) {
            HttpSupport.sendError(exchange, 400, e.getMessage());
        } catch (Exception e) {
            HttpSupport.sendError(exchange, 500, "Internal server error in auth handler.");
        }
    }
}
