package com.batchnotes.http;

import com.batchnotes.model.Subject;
import com.batchnotes.service.NoteService;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpHandler;

import java.io.IOException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Handles GET /api/v1/subjects.
 */
public final class SubjectHandler implements HttpHandler {

    private final NoteService noteService;

    public SubjectHandler(NoteService noteService) {
        this.noteService = noteService;
    }

    @Override
    public void handle(HttpExchange exchange) throws IOException {
        if (HttpSupport.handlePreflight(exchange)) return;

        if (!"GET".equalsIgnoreCase(exchange.getRequestMethod())) {
            HttpSupport.sendError(exchange, 405, "Method not allowed.");
            return;
        }

        List<Map<String, Object>> list = new ArrayList<>();
        for (Subject s : noteService.getSubjects()) {
            list.add(s.toMap());
        }
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("ok", true);
        body.put("subjects", list);
        HttpSupport.sendJson(exchange, 200, body);
    }
}
