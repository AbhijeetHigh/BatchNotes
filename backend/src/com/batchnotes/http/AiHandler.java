package com.batchnotes.http;

import com.batchnotes.config.AppConfig;
import com.batchnotes.model.Student;
import com.batchnotes.service.AiAnalysisService;
import com.batchnotes.service.AuthService;
import com.batchnotes.util.JsonUtil;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpHandler;

import java.io.IOException;
import java.util.Map;

/**
 * Handles /api/v1/ai/* endpoints for verification, rectification, and topic synthesis.
 */
public final class AiHandler implements HttpHandler {

    private final AppConfig config;
    private final AuthService authService;
    private final AiAnalysisService aiService;

    public AiHandler(AppConfig config, AuthService authService, AiAnalysisService aiService) {
        this.config = config;
        this.authService = authService;
        this.aiService = aiService;
    }

    @Override
    public void handle(HttpExchange exchange) throws IOException {
        if (HttpSupport.handlePreflight(exchange)) return;

        String path = exchange.getRequestURI().getPath();
        String method = exchange.getRequestMethod().toUpperCase();

        try {
            if ("/api/v1/ai/status".equals(path) && "GET".equals(method)) {
                HttpSupport.sendJson(exchange, 200, Map.of(
                        "ok", true,
                        "liveAiConfigured", config.hasLiveAiKey(),
                        "provider", !config.getGeminiApiKey().isEmpty()
                                ? "gemini"
                                : (!config.getOpenAiApiKey().isEmpty() ? "openai" : "server-heuristic-preview")
                ));
                return;
            }

            Student user = HttpSupport.requireUser(exchange, authService);
            if (user == null) return;

            if ("/api/v1/ai/analyze".equals(path) && "POST".equals(method)) {
                Map<String, Object> body = HttpSupport.readJsonBody(exchange);
                String noteId = JsonUtil.asString(body, "noteId");
                String outcome = JsonUtil.asString(body, "outcome");
                AuthService.ServiceResult res = aiService.analyzeNote(noteId, outcome);
                HttpSupport.sendServiceResult(exchange, res);
                return;
            }

            if ("/api/v1/ai/synthesize".equals(path) && "POST".equals(method)) {
                Map<String, Object> body = HttpSupport.readJsonBody(exchange);
                String subjectId = JsonUtil.asString(body, "subjectId");
                int moduleNumber = JsonUtil.asInt(body, "moduleNumber", 0);
                AuthService.ServiceResult res = aiService.synthesizeModule(subjectId, moduleNumber);
                HttpSupport.sendServiceResult(exchange, res);
                return;
            }

            HttpSupport.sendError(exchange, 404, "AI endpoint not found.");
        } catch (IllegalArgumentException e) {
            HttpSupport.sendError(exchange, 400, e.getMessage());
        } catch (Exception e) {
            HttpSupport.sendError(exchange, 500, "Internal server error in AI handler.");
        }
    }
}
