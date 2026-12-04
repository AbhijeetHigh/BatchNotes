package com.batchnotes.http;

import com.batchnotes.config.AppConfig;
import com.batchnotes.model.Student;
import com.batchnotes.service.AuthService;
import com.batchnotes.util.JsonUtil;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpHandler;

import java.io.IOException;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Handles /api/v1/auth/* endpoints.
 */
public final class AuthHandler implements HttpHandler {

    private final AppConfig config;
    private final AuthService authService;

    public AuthHandler(AppConfig config, AuthService authService) {
        this.config = config;
        this.authService = authService;
    }

    @Override
    public void handle(HttpExchange exchange) throws IOException {
        if (HttpSupport.handlePreflight(exchange)) return;

        String path = exchange.getRequestURI().getPath();
        String method = exchange.getRequestMethod().toUpperCase();

        try {
            if (path.endsWith("/config") && "GET".equals(method)) {
                Map<String, Object> res = new LinkedHashMap<>();
                res.put("ok", true);
                res.put("googleOAuthEnabled", config != null && config.hasGoogleOAuth());
                res.put("googleClientId", config != null ? config.getGoogleClientId() : "");
                HttpSupport.sendJson(exchange, 200, res);
                return;
            }
            if (path.endsWith("/register") && "POST".equals(method)) {
                Map<String, Object> body = HttpSupport.readJsonBody(exchange);
                AuthService.ServiceResult res = authService.registerWithEmail(
                        JsonUtil.asString(body, "fullName"),
                        JsonUtil.asString(body, "email"),
                        JsonUtil.asString(body, "password"),
                        JsonUtil.asString(body, "studentId"),
                        JsonUtil.asString(body, "section")
                );
                HttpSupport.sendServiceResult(exchange, res);
                return;
            }

            if (path.endsWith("/login") && "POST".equals(method)) {
                Map<String, Object> body = HttpSupport.readJsonBody(exchange);
                AuthService.ServiceResult res = authService.loginWithEmail(
                        JsonUtil.asString(body, "email"),
                        JsonUtil.asString(body, "password")
                );
                HttpSupport.sendServiceResult(exchange, res);
                return;
            }

            if (path.endsWith("/google") && "POST".equals(method)) {
                Map<String, Object> body = HttpSupport.readJsonBody(exchange);
                String idToken = JsonUtil.asString(body, "idToken");
                AuthService.ServiceResult res = !idToken.isBlank()
                        ? authService.googleSignInWithIdToken(idToken)
                        : authService.googleSignIn(
                                JsonUtil.asString(body, "name"),
                                JsonUtil.asString(body, "email")
                        );
                HttpSupport.sendServiceResult(exchange, res);
                return;
            }

            if (path.endsWith("/complete-profile") && "POST".equals(method)) {
                Map<String, Object> body = HttpSupport.readJsonBody(exchange);
                String token = HttpSupport.extractBearerToken(exchange);
                AuthService.ServiceResult res = authService.completeGoogleProfile(
                        token,
                        JsonUtil.asString(body, "studentId"),
                        JsonUtil.asString(body, "section")
                );
                HttpSupport.sendServiceResult(exchange, res);
                return;
            }

            if (path.endsWith("/firebase-sync") && "POST".equals(method)) {
                String token = HttpSupport.extractBearerToken(exchange);
                Map<String, Object> body = HttpSupport.readJsonBody(exchange);
                AuthService.ServiceResult res = authService.syncFirebaseProfile(
                        token,
                        JsonUtil.asString(body, "fullName"),
                        JsonUtil.asString(body, "email"),
                        JsonUtil.asString(body, "studentId"),
                        JsonUtil.asString(body, "section")
                );
                HttpSupport.sendServiceResult(exchange, res);
                return;
            }

            if (path.endsWith("/me") && "GET".equals(method)) {
                Student user = HttpSupport.requireUser(exchange, authService);
                if (user == null) return;
                Map<String, Object> res = new LinkedHashMap<>();
                res.put("ok", true);
                res.put("user", user.toPublicMap());
                res.put("needsProfileCompletion", authService.needsProfileCompletion(user));
                HttpSupport.sendJson(exchange, 200, res);
                return;
            }

            if (path.endsWith("/me") && "PUT".equals(method)) {
                String token = HttpSupport.extractBearerToken(exchange);
                Map<String, Object> body = HttpSupport.readJsonBody(exchange);
                AuthService.ServiceResult res = authService.updateProfile(
                        token,
                        JsonUtil.asString(body, "fullName"),
                        JsonUtil.asString(body, "email"),
                        JsonUtil.asString(body, "studentId"),
                        JsonUtil.asString(body, "section")
                );
                HttpSupport.sendServiceResult(exchange, res);
                return;
            }

            if (path.endsWith("/logout") && "POST".equals(method)) {
                String token = HttpSupport.extractBearerToken(exchange);
                authService.revokeToken(token);
                HttpSupport.sendJson(exchange, 200, Map.of("ok", true));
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
