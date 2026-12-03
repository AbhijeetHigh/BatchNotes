package com.batchnotes;

import com.batchnotes.config.AppConfig;
import com.batchnotes.model.NoteContribution;
import com.batchnotes.model.Student;
import com.batchnotes.service.AiAnalysisService;
import com.batchnotes.service.AuthService;
import com.batchnotes.service.NoteService;
import com.batchnotes.store.FileDataStore;
import com.batchnotes.util.JsonUtil;
import com.batchnotes.util.MultipartUtil;
import com.batchnotes.util.PdfTextExtractor;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;

public final class BackendSelfTest {

    public static void main(String[] args) throws Exception {
        Path tempRoot = Files.createTempDirectory("batchnotes-test-");
        Path backendDir = tempRoot.resolve("backend");
        Path frontendDir = tempRoot.resolve("frontend");
        Files.createDirectories(frontendDir);

        AppConfig config = new AppConfig(0, backendDir, frontendDir);
        FileDataStore store = new FileDataStore(config);
        AuthService auth = new AuthService(store);
        NoteService notes = new NoteService(store);
        AiAnalysisService ai = new AiAnalysisService(config, store, notes);

        // 1. JSON round-trip
        String sampleJson = JsonUtil.stringify(Map.of("ok", true, "name", "A \"test\"\nline", "nums", List.of(1, 2, 3)));
        Map<String, Object> parsed = JsonUtil.parseObject(sampleJson);
        assertTrue(Boolean.TRUE.equals(parsed.get("ok")), "JsonUtil boolean");
        assertTrue("A \"test\"\nline".equals(parsed.get("name")), "JsonUtil escaping");

        // 2. Email registration (all fields at once) & duplicate Student ID guard
        AuthService.ServiceResult reg = auth.registerWithEmail("Aarav Sen", "aarav@example.com", "secret123", "24CSE010", "CSE 2");
        assertTrue(reg.ok, "Register succeeds");
        String emailToken = String.valueOf(reg.data.get("token"));
        assertTrue(Boolean.FALSE.equals(reg.data.get("needsProfileCompletion")), "Email register completes profile");

        AuthService.ServiceResult dupId = auth.registerWithEmail("Other User", "other@example.com", "secret123", "24CSE010", "CSE 3");
        assertTrue(!dupId.ok && dupId.status == 409, "Duplicate Student ID rejected");

        // 3. Google login -> immediate profile completion prompt -> completion
        AuthService.ServiceResult g1 = auth.googleSignIn("Meera Das", "meera@gmail.com");
        assertTrue(g1.ok && Boolean.TRUE.equals(g1.data.get("needsProfileCompletion")), "New Google user needs profile completion");
        String gToken = String.valueOf(g1.data.get("token"));

        AuthService.ServiceResult cp = auth.completeGoogleProfile(gToken, "24CSE011", "CSE 4");
        assertTrue(cp.ok && Boolean.FALSE.equals(cp.data.get("needsProfileCompletion")), "Google profile completed");

        AuthService.ServiceResult g2 = auth.googleSignIn("Meera Das", "meera@gmail.com");
        assertTrue(g2.ok && Boolean.FALSE.equals(g2.data.get("needsProfileCompletion")), "Returning Google user skips onboarding");

        // 4. Multipart parser + PDF text extraction + contribution creation
        byte[] pdfBytes = ("%PDF-1.4\n1 0 obj<<>>endobj\nstream\nBT (Kirchhoff Voltage Law Notes) Tj ET\nendstream\n%%EOF")
                .getBytes(StandardCharsets.US_ASCII);
        String boundary = "----BatchNotesBoundary";
        byte[] mpBytes = buildMultipart(boundary, "bee", "1", "KVL & Mesh Analysis", "CSE 2", "mesh.pdf", pdfBytes);
        MultipartUtil.MultipartResult mp = MultipartUtil.parse(mpBytes, boundary);
        assertTrue("bee".equals(mp.fields.get("subjectId")), "Multipart field");
        assertTrue(mp.files.containsKey("file") && mp.files.get("file").data.length == pdfBytes.length, "Multipart file");

        Student aarav = auth.authenticateToken(emailToken);
        AuthService.ServiceResult created = notes.createContribution(
                aarav,
                mp.fields.get("subjectId"),
                Integer.parseInt(mp.fields.get("moduleNumber")),
                mp.fields.get("topic"),
                mp.fields.get("section"),
                "Lecture notes",
                "Sum of voltages around a closed loop equals zero.",
                mp.files.get("file")
        );
        assertTrue(created.ok, "Create contribution succeeds");
        @SuppressWarnings("unchecked")
        Map<String, Object> noteMap = (Map<String, Object>) created.data.get("note");
        String noteId = String.valueOf(noteMap.get("id"));
        assertTrue(String.valueOf(noteMap.get("extractedPdfText")).contains("Kirchhoff Voltage Law"), "PDF text extracted");

        Path dl = notes.resolveDownloadFile(noteId);
        assertTrue(dl != null && Files.readAllBytes(dl).length == pdfBytes.length, "PDF persisted on disk");

        // 5. AI analysis + module synthesis
        AuthService.ServiceResult aiRes = ai.analyzeNote(noteId, "");
        assertTrue(aiRes.ok, "AI analysis succeeds");
        NoteContribution updated = notes.getContributionById(noteId);
        assertTrue(AppConfig.STATUS_VERIFIED.equals(updated.aiStatus), "Note status updated to Verified");

        AuthService.ServiceResult synth = ai.synthesizeModule("bee", 1);
        assertTrue(synth.ok && Integer.valueOf(1).equals(synth.data.get("contributionCount")), "Module synthesis succeeds");

        // 6. Delete cleanup
        AuthService.ServiceResult del = notes.deleteContribution(noteId, aarav);
        assertTrue(del.ok && !Files.exists(dl), "Note and PDF deleted cleanly");

        // 7. Verify prototype Google sign-in is blocked when GOOGLE_CLIENT_ID is configured
        assertTrue(config.hasGoogleOAuth(), "Default Google Client ID configured");
        AuthService strictAuth = new AuthService(config, store);
        AuthService.ServiceResult blockedProto = strictAuth.googleSignIn("Spoof", "spoof@gmail.com");
        assertTrue(!blockedProto.ok && blockedProto.status == 401, "Prototype Google login blocked when OAuth active");

        System.out.println("BackendSelfTest: ALL ASSERTIONS PASSED.");
    }

    private static byte[] buildMultipart(String boundary, String subjectId, String module, String topic, String section, String filename, byte[] fileData) {
        StringBuilder sb = new StringBuilder();
        appendField(sb, boundary, "subjectId", subjectId);
        appendField(sb, boundary, "moduleNumber", module);
        appendField(sb, boundary, "topic", topic);
        appendField(sb, boundary, "section", section);
        sb.append("--").append(boundary).append("\r\n");
        sb.append("Content-Disposition: form-data; name=\"file\"; filename=\"").append(filename).append("\"\r\n");
        sb.append("Content-Type: application/pdf\r\n\r\n");
        byte[] head = sb.toString().getBytes(StandardCharsets.UTF_8);
        byte[] tail = ("\r\n--" + boundary + "--\r\n").getBytes(StandardCharsets.UTF_8);
        byte[] all = new byte[head.length + fileData.length + tail.length];
        System.arraycopy(head, 0, all, 0, head.length);
        System.arraycopy(fileData, 0, all, head.length, fileData.length);
        System.arraycopy(tail, 0, all, head.length + fileData.length, tail.length);
        return all;
    }

    private static void appendField(StringBuilder sb, String boundary, String name, String val) {
        sb.append("--").append(boundary).append("\r\n");
        sb.append("Content-Disposition: form-data; name=\"").append(name).append("\"\r\n\r\n");
        sb.append(val).append("\r\n");
    }

    private static void assertTrue(boolean cond, String msg) {
        if (!cond) throw new AssertionError("Assertion failed: " + msg);
    }
}
