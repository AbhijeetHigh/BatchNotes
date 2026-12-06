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

import java.io.ByteArrayOutputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.PrivateKey;
import java.security.Signature;
import java.time.Instant;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.zip.Deflater;

public final class BackendSelfTest {

    public static void main(String[] args) throws Exception {
        Path tempRoot = Files.createTempDirectory("batchnotes-test-");
        try {
            runAll(tempRoot);
        } finally {
            deleteRecursively(tempRoot);
        }
    }

    private static void runAll(Path tempRoot) throws Exception {
        Path backendDir = tempRoot.resolve("backend");
        Path frontendDir = tempRoot.resolve("frontend");
        Files.createDirectories(frontendDir);

        KeyPairGenerator kpg = KeyPairGenerator.getInstance("RSA");
        kpg.initialize(2048);
        KeyPair kp = kpg.generateKeyPair();
        String kid = "test-key-1";

        AppConfig config = new AppConfig(0, backendDir, frontendDir);
        FileDataStore store = new FileDataStore(config);
        AuthService auth = new AuthService(config, store, Map.of(kid, kp.getPublic()));
        NoteService notes = new NoteService(store);
        AiAnalysisService ai = new AiAnalysisService(config, store, notes);

        // 1. JSON round-trip
        String sampleJson = JsonUtil.stringify(Map.of("ok", true, "name", "A \"test\"\nline", "nums", List.of(1, 2, 3)));
        Map<String, Object> parsed = JsonUtil.parseObject(sampleJson);
        assertTrue(Boolean.TRUE.equals(parsed.get("ok")), "JsonUtil boolean");
        assertTrue("A \"test\"\nline".equals(parsed.get("name")), "JsonUtil escaping");

        // 2. Firebase RS256 JWT verification & profile completion + duplicate Student ID guard
        long now = Instant.now().getEpochSecond();
        String aaravJwt = signJwt(kp.getPrivate(), kid, config.getFirebaseProjectId(), "uid-aarav", "aarav@example.com", "Aarav Sen", now + 3600, now - 10);
        String meeraJwt = signJwt(kp.getPrivate(), kid, config.getFirebaseProjectId(), "uid-meera", "meera@gmail.com", "Meera Das", now + 3600, now - 10);
        String expiredJwt = signJwt(kp.getPrivate(), kid, config.getFirebaseProjectId(), "uid-aarav", "aarav@example.com", "Aarav Sen", now - 60, now - 120);
        String wrongAudJwt = signJwt(kp.getPrivate(), kid, "other-project", "uid-aarav", "aarav@example.com", "Aarav Sen", now + 3600, now - 10);
        String tamperedJwt = aaravJwt.substring(0, aaravJwt.length() - 4) + "AAAA";

        assertTrue(auth.authenticateToken(expiredJwt) == null, "Expired JWT rejected");
        assertTrue(auth.authenticateToken(wrongAudJwt) == null, "Wrong audience JWT rejected");
        assertTrue(auth.authenticateToken(tamperedJwt) == null, "Tampered JWT rejected");

        Student aaravStub = auth.authenticateToken(aaravJwt);
        assertTrue(aaravStub != null && auth.needsProfileCompletion(aaravStub), "New Firebase user needs profile completion");
        AuthService.ServiceResult aaravSave = auth.upsertProfile(aaravStub, "Aarav Sen", "24CSE010", "CSE 2");
        assertTrue(aaravSave.ok && Boolean.FALSE.equals(aaravSave.data.get("needsProfileCompletion")), "Profile saved");

        Student meeraStub = auth.authenticateToken(meeraJwt);
        AuthService.ServiceResult dupId = auth.upsertProfile(meeraStub, "Meera Das", "24CSE010", "CSE 4");
        assertTrue(!dupId.ok && dupId.status == 409, "Duplicate Student ID rejected");
        AuthService.ServiceResult meeraSave = auth.upsertProfile(meeraStub, "Meera Das", "24CSE011", "CSE 4");
        assertTrue(meeraSave.ok, "Unique Student ID accepted");

        Student aarav = auth.authenticateToken(aaravJwt);
        Student meera = auth.authenticateToken(meeraJwt);
        assertTrue(aarav != null && !auth.needsProfileCompletion(aarav), "Returning user skips onboarding");

        // 3. FlateDecode + uncompressed PDF extraction + truncation cap
        byte[] compressedPdf = buildFlatePdf("BT (Thevenin Equivalent Resistance Theorem) Tj ET");
        assertTrue(PdfTextExtractor.extractText(compressedPdf).contains("Thevenin Equivalent Resistance"), "FlateDecode PDF extracted");

        String longText = "A".repeat(13000);
        byte[] longPdf = ("%PDF-1.4\nstream\nBT (" + longText + ") Tj ET\nendstream\n%%EOF").getBytes(StandardCharsets.US_ASCII);
        assertTrue(PdfTextExtractor.extractText(longPdf).length() == 12000, "PDF extraction capped at 12000 chars");

        // 4. Verify MAKAUT 2026 14-course catalog + multipart parser + contribution creation
        assertTrue(notes.getSubjects().size() == 14, "14 MAKAUT 2026 courses loaded");
        byte[] pdfBytes = ("%PDF-1.4\n1 0 obj<<>>endobj\nstream\nBT (Kirchhoff Voltage Law Notes) Tj ET\nendstream\n%%EOF")
                .getBytes(StandardCharsets.US_ASCII);
        String boundary = "----BatchNotesBoundary";
        byte[] mpBytes = buildMultipart(boundary, "bee", "1", "KVL & Mesh Analysis", "CSE 2", "mesh.pdf", pdfBytes);
        MultipartUtil.MultipartResult mp = MultipartUtil.parse(mpBytes, boundary);
        assertTrue("bee".equals(mp.fields.get("subjectId")), "Multipart field");
        assertTrue(mp.files.containsKey("file") && mp.files.get("file").data.length == pdfBytes.length, "Multipart file");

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

        AuthService.ServiceResult nonOwnerDel = notes.deleteContribution(noteId, meera);
        assertTrue(!nonOwnerDel.ok && nonOwnerDel.status == 403, "Non-owner delete rejected with 403");

        // 5. HTTP server end-to-end tests (auth, list vs detail, upload, download, AI)
        BatchNotesServer server = new BatchNotesServer(config, store, auth);
        server.start();
        try {
            String base = "http://localhost:" + server.getPort() + "/api/v1";
            HttpClient client = HttpClient.newHttpClient();

            HttpResponse<String> health = client.send(
                    HttpRequest.newBuilder(URI.create(base + "/health")).GET().build(),
                    HttpResponse.BodyHandlers.ofString());
            assertTrue(health.statusCode() == 200 && health.body().contains("\"ok\":true"), "HTTP health 200");

            HttpResponse<String> unauth = client.send(
                    HttpRequest.newBuilder(URI.create(base + "/notes")).GET().build(),
                    HttpResponse.BodyHandlers.ofString());
            assertTrue(unauth.statusCode() == 401, "HTTP /notes rejects missing token");

            HttpResponse<String> listResp = client.send(
                    HttpRequest.newBuilder(URI.create(base + "/notes"))
                            .header("Authorization", "Bearer " + aaravJwt)
                            .GET().build(),
                    HttpResponse.BodyHandlers.ofString());
            assertTrue(listResp.statusCode() == 200 && !listResp.body().contains("extractedPdfText"), "HTTP /notes omits extractedPdfText");

            HttpResponse<String> detailResp = client.send(
                    HttpRequest.newBuilder(URI.create(base + "/notes/" + noteId))
                            .header("Authorization", "Bearer " + aaravJwt)
                            .GET().build(),
                    HttpResponse.BodyHandlers.ofString());
            assertTrue(detailResp.statusCode() == 200 && detailResp.body().contains("extractedPdfText"), "HTTP /notes/{id} includes extractedPdfText");

            HttpResponse<byte[]> dlResp = client.send(
                    HttpRequest.newBuilder(URI.create(base + "/notes/" + noteId + "/download"))
                            .header("Authorization", "Bearer " + aaravJwt)
                            .GET().build(),
                    HttpResponse.BodyHandlers.ofByteArray());
            assertTrue(dlResp.statusCode() == 200 && dlResp.body().length == pdfBytes.length, "HTTP PDF download works");

            // Attempt to spoof Needs Review via outcome field -> ignored by backend
            HttpResponse<String> aiHttp = client.send(
                    HttpRequest.newBuilder(URI.create(base + "/ai/analyze"))
                            .header("Authorization", "Bearer " + meeraJwt)
                            .header("Content-Type", "application/json")
                            .POST(HttpRequest.BodyPublishers.ofString("{\"noteId\":\"" + noteId + "\",\"outcome\":\"Needs Review\"}"))
                            .build(),
                    HttpResponse.BodyHandlers.ofString());
            assertTrue(aiHttp.statusCode() == 200, "HTTP AI analyze succeeds");
            NoteContribution analyzed = notes.getContributionById(noteId);
            assertTrue(AppConfig.STATUS_VERIFIED.equals(analyzed.aiStatus), "Forced outcome ignored; real status Verified");
        } finally {
            server.stop();
        }

        // 6. Module synthesis + delete cleanup
        AuthService.ServiceResult synth = ai.synthesizeModule("bee", 1);
        assertTrue(synth.ok && Integer.valueOf(1).equals(synth.data.get("contributionCount")), "Module synthesis succeeds");

        Path dl = notes.resolveDownloadFile(noteId);
        AuthService.ServiceResult del = notes.deleteContribution(noteId, aarav);
        assertTrue(del.ok && !Files.exists(dl), "Note and PDF deleted cleanly");

        // 7. FileDataStore fails loudly on corrupted JSON rather than silently wiping data
        Files.writeString(config.getDataDir().resolve("notes.json"), "{broken json", StandardCharsets.UTF_8);
        FileDataStore freshStore = new FileDataStore(config);
        boolean threw = false;
        try {
            freshStore.loadNotes();
        } catch (IllegalStateException expected) {
            threw = true;
        }
        assertTrue(threw, "Corrupted JSON throws instead of returning empty list");

        System.out.println("BackendSelfTest: ALL ASSERTIONS PASSED.");
    }

    private static String signJwt(
            PrivateKey privateKey, String kid, String projectId, String uid,
            String email, String name, long exp, long iat
    ) throws Exception {
        Base64.Encoder enc = Base64.getUrlEncoder().withoutPadding();
        String h = enc.encodeToString(JsonUtil.stringify(Map.of("alg", "RS256", "kid", kid, "typ", "JWT")).getBytes(StandardCharsets.UTF_8));
        String p = enc.encodeToString(JsonUtil.stringify(Map.of(
                "aud", projectId,
                "iss", "https://securetoken.google.com/" + projectId,
                "sub", uid,
                "email", email,
                "name", name,
                "exp", exp,
                "iat", iat
        )).getBytes(StandardCharsets.UTF_8));
        Signature sig = Signature.getInstance("SHA256withRSA");
        sig.initSign(privateKey);
        sig.update((h + "." + p).getBytes(StandardCharsets.US_ASCII));
        return h + "." + p + "." + enc.encodeToString(sig.sign());
    }

    private static byte[] buildFlatePdf(String streamText) throws Exception {
        Deflater deflater = new Deflater();
        deflater.setInput(streamText.getBytes(StandardCharsets.ISO_8859_1));
        deflater.finish();
        ByteArrayOutputStream compressed = new ByteArrayOutputStream();
        byte[] buf = new byte[256];
        while (!deflater.finished()) {
            int n = deflater.deflate(buf);
            compressed.write(buf, 0, n);
        }
        deflater.end();
        ByteArrayOutputStream pdf = new ByteArrayOutputStream();
        pdf.write("%PDF-1.4\n1 0 obj<</Filter/FlateDecode>>\nstream\n".getBytes(StandardCharsets.US_ASCII));
        pdf.write(compressed.toByteArray());
        pdf.write("\nendstream\n%%EOF".getBytes(StandardCharsets.US_ASCII));
        return pdf.toByteArray();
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

    private static void deleteRecursively(Path root) throws Exception {
        if (!Files.exists(root)) return;
        try (var stream = Files.walk(root)) {
            stream.sorted((a, b) -> b.compareTo(a)).forEach(p -> {
                try { Files.deleteIfExists(p); } catch (Exception ignored) {}
            });
        }
    }
}
