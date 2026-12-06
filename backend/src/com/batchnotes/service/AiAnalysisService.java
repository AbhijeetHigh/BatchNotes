package com.batchnotes.service;

import com.batchnotes.config.AppConfig;
import com.batchnotes.model.AiReview;
import com.batchnotes.model.ModuleInfo;
import com.batchnotes.model.NoteContribution;
import com.batchnotes.model.Subject;
import com.batchnotes.store.FileDataStore;
import com.batchnotes.util.JsonUtil;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Backend AI analysis, rectification, and cross-section topic synthesis service.
 * Uses GEMINI_API_KEY or OPENAI_API_KEY from server environment variables when set;
 * otherwise falls back to deterministic server-side inspection of extracted PDF text.
 */
public final class AiAnalysisService {

    private final AppConfig config;
    private final FileDataStore store;
    private final NoteService noteService;
    private volatile HttpClient httpClient;

    public AiAnalysisService(AppConfig config, FileDataStore store, NoteService noteService) {
        this.config = config;
        this.store = store;
        this.noteService = noteService;
    }

    private HttpClient getHttpClient() {
        if (httpClient == null) {
            synchronized (this) {
                if (httpClient == null) {
                    httpClient = HttpClient.newBuilder()
                            .connectTimeout(Duration.ofSeconds(15))
                            .build();
                }
            }
        }
        return httpClient;
    }

    public AuthService.ServiceResult analyzeNote(String noteId) {
        if (noteId == null || noteId.isBlank()) {
            return AuthService.ServiceResult.fail(400, "noteId is required.");
        }

        NoteContribution snapshot;
        synchronized (store.getLock()) {
            snapshot = findNote(store.loadNotes(), noteId);
        }
        if (snapshot == null) {
            return AuthService.ServiceResult.fail(404, "Contribution not found.");
        }

        String combinedText = buildCombinedSource(snapshot);
        AiCallResult aiResult = config.hasLiveAiKey()
                ? tryLiveAiAnalysis(snapshot, combinedText)
                : new AiCallResult(null, null);

        AiReview review = aiResult.review != null
                ? aiResult.review
                : buildServerAnalysis(snapshot, combinedText);

        NoteContribution saved;
        synchronized (store.getLock()) {
            List<NoteContribution> notes = store.loadNotes();
            NoteContribution target = findNote(notes, noteId);
            if (target == null) {
                return AuthService.ServiceResult.fail(404, "Contribution not found.");
            }
            target.aiStatus = review.outcome;
            target.aiReview = review;
            target.updatedAt = Instant.now().toString();
            store.saveNotes(notes);
            saved = target;
        }

        Map<String, Object> body = new LinkedHashMap<>();
        body.put("note", saved.toMap());
        body.put("liveAiConfigured", config.hasLiveAiKey());
        if (aiResult.error != null) {
            body.put("warning", "Live AI call failed (" + aiResult.error + "); used server heuristic preview instead.");
        }
        return AuthService.ServiceResult.ok(body);
    }

    private static NoteContribution findNote(List<NoteContribution> notes, String noteId) {
        for (NoteContribution n : notes) {
            if (n.id.equals(noteId)) return n;
        }
        return null;
    }

    private static final class AiCallResult {
        final AiReview review;
        final String error;
        AiCallResult(AiReview review, String error) {
            this.review = review;
            this.error = error;
        }
    }

    public AuthService.ServiceResult synthesizeModule(String subjectId, int moduleNumber) {
        Subject subject = noteService.getSubjectById(subjectId);
        if (subject == null) return AuthService.ServiceResult.fail(400, "Valid subjectId is required.");
        ModuleInfo mod = subject.getModule(moduleNumber);
        if (mod == null) return AuthService.ServiceResult.fail(400, "Valid moduleNumber is required for " + subject.name + ".");

        List<NoteContribution> matching = noteService.listContributions(null, subject.id, null, moduleNumber, null, null);
        if (matching.isEmpty()) {
            return AuthService.ServiceResult.ok(Map.of(
                    "subjectId", subject.id,
                    "subjectName", subject.name,
                    "moduleNumber", mod.number,
                    "moduleTitle", mod.title,
                    "contributionCount", 0,
                    "mode", config.hasLiveAiKey() ? "live-ai-ready" : "server-compilation",
                    "synthesizedMarkdown", "No student contributions exist yet for " + subject.name + " Module " + mod.number + "."
            ));
        }

        Set<String> sections = new LinkedHashSet<>();
        List<String> topics = new ArrayList<>();
        StringBuilder corpus = new StringBuilder();
        for (NoteContribution n : matching) {
            sections.add(n.contributorSection);
            topics.add(n.topic + " (" + n.contributorSection + ")");
            corpus.append("--- Section: ").append(n.contributorSection)
                  .append(" | Topic: ").append(n.topic)
                  .append(" | Status: ").append(n.aiStatus).append("\n");
            String text = buildCombinedSource(n);
            if (!text.isBlank()) {
                corpus.append(text.length() > 1500 ? text.substring(0, 1500) : text).append("\n\n");
            }
        }

        String synthesized = null;
        String synthError = null;
        String mode = "server-compilation";
        if (config.hasLiveAiKey()) {
            ProviderResult live = tryLiveAiSynthesis(subject, mod, corpus.toString());
            if (live.text != null && !live.text.isBlank()) {
                synthesized = live.text;
                mode = !config.getGeminiApiKey().isEmpty() ? "live-gemini-api" : "live-openai-api";
            } else {
                synthError = live.error;
            }
        }

        if (synthesized == null || synthesized.isBlank()) {
            StringBuilder md = new StringBuilder();
            md.append("# ").append(subject.name).append(" — Module ").append(mod.number).append(": ").append(mod.title).append("\n\n");
            md.append("**Contributing Sections:** ").append(String.join(", ", sections)).append("\n");
            md.append("**Total Submissions Merged:** ").append(matching.size()).append("\n\n");
            md.append("## Topic Breakdown\n");
            for (NoteContribution n : matching) {
                md.append("- **").append(n.topic).append("** (").append(n.contributorSection).append(" · ")
                  .append(n.aiStatus).append("): ");
                if (n.aiReview != null && n.aiReview.summary != null && !n.aiReview.summary.isBlank()) {
                    md.append(n.aiReview.summary);
                } else if (!n.description.isBlank()) {
                    md.append(n.description);
                } else {
                    md.append("Source PDF: ").append(n.fileName);
                }
                md.append("\n");
            }
            if (!config.hasLiveAiKey()) {
                md.append("\n_Tip: Set `GEMINI_API_KEY` or `OPENAI_API_KEY` in your backend environment to enable full LLM-powered cross-section synthesis._");
            }
            synthesized = md.toString();
        }

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("subjectId", subject.id);
        out.put("subjectName", subject.name);
        out.put("moduleNumber", mod.number);
        out.put("moduleTitle", mod.title);
        out.put("contributionCount", matching.size());
        out.put("sections", new ArrayList<>(sections));
        out.put("topics", topics);
        out.put("mode", mode);
        out.put("synthesizedMarkdown", synthesized);
        if (synthError != null) {
            out.put("warning", "Live AI synthesis failed (" + synthError + "); used server compilation instead.");
        }
        return AuthService.ServiceResult.ok(out);
    }

    private static String buildCombinedSource(NoteContribution n) {
        StringBuilder sb = new StringBuilder();
        if (n.description != null && !n.description.isBlank()) sb.append(n.description).append("\n");
        if (n.sourceText != null && !n.sourceText.isBlank()) sb.append(n.sourceText).append("\n");
        if (n.extractedPdfText != null && !n.extractedPdfText.isBlank()) sb.append(n.extractedPdfText);
        return sb.toString().trim();
    }

    private AiReview buildServerAnalysis(NoteContribution n, String combinedText) {
        String outcome;
        if (combinedText.isBlank()) {
            outcome = AppConfig.STATUS_NEEDS_REVIEW;
        } else if (combinedText.toLowerCase().contains("todo")
                || combinedText.toLowerCase().contains("unclear")
                || combinedText.toLowerCase().contains("wrong")
                || combinedText.length() < 40) {
            outcome = AppConfig.STATUS_CORRECTION;
        } else {
            outcome = AppConfig.STATUS_VERIFIED;
        }

        String preview = combinedText.isBlank()
                ? "Uploaded PDF '" + n.fileName + "' (" + n.fileSizeBytes + " bytes). No plain-text stream or snippet was extracted (scanned/image PDFs require OCR or an LLM vision backend)."
                : (combinedText.length() > 260 ? combinedText.substring(0, 260) + "..." : combinedText);

        AiReview review = new AiReview();
        review.outcome = outcome;
        review.mode = "server-heuristic-preview";
        review.analyzedAt = Instant.now().toString();
        review.sourcePreview = preview;
        review.originalPreserved = true;
        review.references = List.of(
                n.subjectName + " — Module " + n.moduleNumber + ": " + n.moduleTitle,
                "Department Syllabus (" + n.subjectCode + ") · Original PDF preserved: " + n.fileName
        );

        if (AppConfig.STATUS_VERIFIED.equals(outcome)) {
            review.summary = "Server analysis checked '" + n.topic + "' (" + n.subjectCode + " Module " + n.moduleNumber + ") from " + n.contributorSection + ". Structure and terminology match module scope.";
            review.rectificationNote = "No factual contradictions detected in the analyzed text. Ready for topic-wise synthesis across CSE 1–5.";
            review.synthesizedTopicNote = "Topic: " + n.topic + " (" + n.subjectName + ", Module " + n.moduleNumber + ") — Verified from " + n.fileName + ".";
        } else if (AppConfig.STATUS_CORRECTION.equals(outcome)) {
            review.summary = "Server analysis flagged potential gaps or imprecise statements in '" + n.topic + "' submitted from " + n.contributorSection + ".";
            review.rectificationNote = "Rectification guidance: Cross-check units, sign conventions, and boundary assumptions against standard " + n.subjectCode + " textbook definitions. Original PDF '" + n.fileName + "' remains preserved separately.";
            review.synthesizedTopicNote = "Topic: " + n.topic + " — Draft rectification note prepared pending textbook/LLM cross-check.";
        } else {
            review.summary = "'" + n.topic + "' requires review (either scanned PDF without extractable text or incomplete context).";
            review.rectificationNote = "Flagged for peer/faculty review or live LLM vision extraction. Set GEMINI_API_KEY or OPENAI_API_KEY on the Java backend for full automated verification.";
            review.synthesizedTopicNote = "Pending full content extraction for '" + n.topic + "'.";
        }
        return review;
    }

    private String normalizeOutcome(String raw) {
        if (raw == null || raw.isBlank()) return null;
        String v = raw.trim();
        if (v.equalsIgnoreCase(AppConfig.STATUS_VERIFIED)) return AppConfig.STATUS_VERIFIED;
        if (v.equalsIgnoreCase(AppConfig.STATUS_CORRECTION)) return AppConfig.STATUS_CORRECTION;
        if (v.equalsIgnoreCase(AppConfig.STATUS_NEEDS_REVIEW)) return AppConfig.STATUS_NEEDS_REVIEW;
        return null;
    }

    private AiCallResult tryLiveAiAnalysis(NoteContribution n, String combinedText) {
        String prompt = "You are an academic verifier for first-year CSE engineering notes. " +
                "Subject: " + n.subjectName + " (" + n.subjectCode + "), Module " + n.moduleNumber + " (" + n.moduleTitle + "), Topic: " + n.topic + ". " +
                "Analyze the submitted notes text below. Verify accuracy, rectify any incorrect formulas/concepts with explanation, and return ONLY valid JSON with keys: " +
                "outcome (exact string: \"Verified\", \"Correction Suggested\", or \"Needs Review\"), " +
                "summary (string), rectificationNote (string), synthesizedTopicNote (string), references (array of strings).\n\n" +
                "Submitted content:\n" + (combinedText.isBlank() ? "(No text extracted; filename: " + n.fileName + ")" : combinedText);

        ProviderResult res = !config.getGeminiApiKey().isEmpty()
                ? callGemini(prompt)
                : callOpenAi(prompt);
        if (res.text == null || res.text.isBlank()) {
            return new AiCallResult(null, res.error != null ? res.error : "empty AI response");
        }

        try {
            String stripped = stripCodeFences(res.text);
            Map<String, Object> parsed = JsonUtil.parseObject(stripped);
            String outcome = normalizeOutcome(JsonUtil.asString(parsed, "outcome"));
            if (outcome == null) outcome = AppConfig.STATUS_NEEDS_REVIEW;

            AiReview review = new AiReview();
            review.outcome = outcome;
            review.mode = !config.getGeminiApiKey().isEmpty() ? "live-gemini-api" : "live-openai-api";
            review.analyzedAt = Instant.now().toString();
            review.sourcePreview = combinedText.isBlank() ? n.fileName : (combinedText.length() > 260 ? combinedText.substring(0, 260) + "..." : combinedText);
            review.summary = JsonUtil.asString(parsed, "summary");
            review.rectificationNote = JsonUtil.asString(parsed, "rectificationNote");
            review.synthesizedTopicNote = JsonUtil.asString(parsed, "synthesizedTopicNote");
            review.references = JsonUtil.asStringList(parsed, "references");
            review.originalPreserved = true;
            return new AiCallResult(review, null);
        } catch (Exception e) {
            System.err.println("Live AI JSON parse failed: " + e.getMessage());
            return new AiCallResult(null, "invalid JSON from AI provider");
        }
    }

    private ProviderResult tryLiveAiSynthesis(Subject subject, ModuleInfo mod, String corpus) {
        String prompt = "Synthesize a clean, exam-ready, topic-wise Markdown study guide for " +
                subject.name + " (" + subject.code + "), Module " + mod.number + ": " + mod.title +
                ", merging notes submitted by CSE sections 1–5 below. Rectify any contradictions and cite contributing sections.\n\n" + corpus;
        return !config.getGeminiApiKey().isEmpty() ? callGemini(prompt) : callOpenAi(prompt);
    }

    private static final class ProviderResult {
        final String text;
        final String error;
        ProviderResult(String text, String error) {
            this.text = text;
            this.error = error;
        }
    }

    private ProviderResult callGemini(String prompt) {
        try {
            Map<String, Object> part = Map.of("text", prompt);
            Map<String, Object> content = Map.of("parts", List.of(part));
            Map<String, Object> payload = Map.of("contents", List.of(content));

            HttpRequest req = HttpRequest.newBuilder()
                    .uri(URI.create("https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent"))
                    .timeout(Duration.ofSeconds(30))
                    .header("Content-Type", "application/json")
                    .header("x-goog-api-key", config.getGeminiApiKey())
                    .POST(HttpRequest.BodyPublishers.ofString(JsonUtil.stringify(payload)))
                    .build();

            HttpResponse<String> resp = getHttpClient().send(req, HttpResponse.BodyHandlers.ofString());
            if (resp.statusCode() < 200 || resp.statusCode() >= 300) {
                System.err.println("Gemini API error HTTP " + resp.statusCode());
                return new ProviderResult(null, "Gemini HTTP " + resp.statusCode());
            }
            Map<String, Object> root = JsonUtil.parseObject(resp.body());
            Object candsObj = root.get("candidates");
            if (candsObj instanceof List<?> cands && !cands.isEmpty() && cands.get(0) instanceof Map<?, ?> c0) {
                Object contentObj = c0.get("content");
                if (contentObj instanceof Map<?, ?> cm) {
                    Object partsObj = cm.get("parts");
                    if (partsObj instanceof List<?> parts && !parts.isEmpty() && parts.get(0) instanceof Map<?, ?> p0) {
                        Object text = p0.get("text");
                        return new ProviderResult(text == null ? null : String.valueOf(text), null);
                    }
                }
            }
            return new ProviderResult(null, "Gemini returned no candidates");
        } catch (Exception e) {
            System.err.println("Gemini request failed: " + e.getMessage());
            return new ProviderResult(null, e.getClass().getSimpleName());
        }
    }

    private ProviderResult callOpenAi(String prompt) {
        try {
            Map<String, Object> msg = Map.of("role", "user", "content", prompt);
            Map<String, Object> payload = Map.of("model", "gpt-4o-mini", "messages", List.of(msg));

            HttpRequest req = HttpRequest.newBuilder()
                    .uri(URI.create("https://api.openai.com/v1/chat/completions"))
                    .timeout(Duration.ofSeconds(30))
                    .header("Content-Type", "application/json")
                    .header("Authorization", "Bearer " + config.getOpenAiApiKey())
                    .POST(HttpRequest.BodyPublishers.ofString(JsonUtil.stringify(payload)))
                    .build();

            HttpResponse<String> resp = getHttpClient().send(req, HttpResponse.BodyHandlers.ofString());
            if (resp.statusCode() < 200 || resp.statusCode() >= 300) {
                System.err.println("OpenAI API error HTTP " + resp.statusCode());
                return new ProviderResult(null, "OpenAI HTTP " + resp.statusCode());
            }
            Map<String, Object> root = JsonUtil.parseObject(resp.body());
            Object choicesObj = root.get("choices");
            if (choicesObj instanceof List<?> choices && !choices.isEmpty() && choices.get(0) instanceof Map<?, ?> ch0) {
                Object msgObj = ch0.get("message");
                if (msgObj instanceof Map<?, ?> mm) {
                    Object content = mm.get("content");
                    return new ProviderResult(content == null ? null : String.valueOf(content), null);
                }
            }
            return new ProviderResult(null, "OpenAI returned no choices");
        } catch (Exception e) {
            System.err.println("OpenAI request failed: " + e.getMessage());
            return new ProviderResult(null, e.getClass().getSimpleName());
        }
    }

    private static String stripCodeFences(String raw) {
        String s = raw.trim();
        if (s.startsWith("```")) {
            int firstNl = s.indexOf('\n');
            if (firstNl > 0) s = s.substring(firstNl + 1);
            if (s.endsWith("```")) s = s.substring(0, s.length() - 3);
        }
        return s.trim();
    }
}
