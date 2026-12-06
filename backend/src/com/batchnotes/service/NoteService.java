package com.batchnotes.service;

import com.batchnotes.config.AppConfig;
import com.batchnotes.model.ModuleInfo;
import com.batchnotes.model.NoteContribution;
import com.batchnotes.model.Student;
import com.batchnotes.model.Subject;
import com.batchnotes.store.FileDataStore;
import com.batchnotes.util.MultipartUtil;
import com.batchnotes.util.PdfTextExtractor;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Manages subjects, syllabus modules, student PDF contributions, and stats.
 */
public final class NoteService {

    private static final SecureRandom RNG = new SecureRandom();
    private final FileDataStore store;
    private final List<Subject> subjects;

    public NoteService(FileDataStore store) {
        this.store = store;
        this.subjects = buildSubjects();
    }

    private static List<Subject> buildSubjects() {
        return List.of(
                new Subject(
                        "physics",
                        "PHY-101",
                        "Engineering Physics",
                        "Physics",
                        "Mechanics, optics, wave propagation, quantum fundamentals, and semiconductor physics for CSE.",
                        List.of(
                                new ModuleInfo(1, "Oscillations, Waves & Optics"),
                                new ModuleInfo(2, "Interference, Diffraction & Polarization"),
                                new ModuleInfo(3, "Laser & Fiber Optics"),
                                new ModuleInfo(4, "Quantum Mechanics Fundamentals"),
                                new ModuleInfo(5, "Semiconductor & Solid-State Physics")
                        )
                ),
                new Subject(
                        "maths",
                        "MAT-101",
                        "Engineering Mathematics",
                        "Maths",
                        "Calculus, linear algebra, differential equations, matrices, and multivariable analysis.",
                        List.of(
                                new ModuleInfo(1, "Matrices & Linear Algebra"),
                                new ModuleInfo(2, "Differential Calculus & Mean Value Theorems"),
                                new ModuleInfo(3, "Multivariable Calculus & Partial Derivatives"),
                                new ModuleInfo(4, "Integral Calculus & Beta/Gamma Functions"),
                                new ModuleInfo(5, "First & Higher Order Differential Equations")
                        )
                ),
                new Subject(
                        "english",
                        "ENG-101",
                        "Technical English & Communication",
                        "English",
                        "Academic writing, technical documentation, grammar precision, comprehension, and presentations.",
                        List.of(
                                new ModuleInfo(1, "Vocabulary, Word Formation & Grammar Precision"),
                                new ModuleInfo(2, "Sentence Structure & Technical Style"),
                                new ModuleInfo(3, "Reading Comprehension & Precis Writing"),
                                new ModuleInfo(4, "Formal Reports, Emails & Proposals"),
                                new ModuleInfo(5, "Oral Communication & Presentation Skills")
                        )
                ),
                new Subject(
                        "bee",
                        "BEE-101",
                        "Basic Electrical Engineering",
                        "Basic Electrical Engg.",
                        "DC/AC circuits, network theorems, transformers, electrical machines, and domestic safety.",
                        List.of(
                                new ModuleInfo(1, "DC Circuits & Network Theorems"),
                                new ModuleInfo(2, "Single-Phase AC Circuits & Phasors"),
                                new ModuleInfo(3, "Three-Phase Systems & Magnetic Circuits"),
                                new ModuleInfo(4, "Single-Phase Transformers"),
                                new ModuleInfo(5, "DC Machines, Induction Motors & Electrical Safety")
                        )
                )
        );
    }

    public List<Subject> getSubjects() {
        return subjects;
    }

    public Subject getSubjectById(String subjectId) {
        if (subjectId == null) return null;
        for (Subject s : subjects) {
            if (s.id.equalsIgnoreCase(subjectId.trim())) return s;
        }
        return null;
    }

    public AuthService.ServiceResult createContribution(
            Student user,
            String subjectId,
            int moduleNumber,
            String topic,
            String section,
            String description,
            String sourceText,
            MultipartUtil.FilePart pdfPart
    ) {
        if (user == null) return AuthService.ServiceResult.fail(401, "Authentication required.");
        if (user.studentId == null || user.studentId.isBlank() || !AppConfig.SECTIONS.contains(user.section)) {
            return AuthService.ServiceResult.fail(400, "Complete your student profile before uploading notes.");
        }

        Subject subject = getSubjectById(subjectId);
        if (subject == null) return AuthService.ServiceResult.fail(400, "Please choose a valid subject.");

        ModuleInfo mod = subject.getModule(moduleNumber);
        if (mod == null) return AuthService.ServiceResult.fail(400, "Please select a valid module (1 to 5).");

        String cleanTopic = topic == null ? "" : topic.trim();
        if (cleanTopic.length() < 3) {
            return AuthService.ServiceResult.fail(400, "Please enter a topic title (at least 3 characters).");
        }

        String cleanSection = (section == null || section.isBlank()) ? user.section : section.trim();
        if (!AppConfig.SECTIONS.contains(cleanSection)) {
            return AuthService.ServiceResult.fail(400, "Please select a valid section (CSE 1 to CSE 5).");
        }

        if (pdfPart == null || pdfPart.data == null || pdfPart.data.length == 0) {
            return AuthService.ServiceResult.fail(400, "Please attach a non-empty PDF file.");
        }
        if (pdfPart.data.length > AppConfig.MAX_UPLOAD_BYTES) {
            return AuthService.ServiceResult.fail(413, "PDF exceeds maximum allowed size (25 MB).");
        }
        String rawFileName = pdfPart.filename == null ? "" : pdfPart.filename;
        int slash = Math.max(rawFileName.lastIndexOf('/'), rawFileName.lastIndexOf('\\'));
        String cleanFileName = (slash >= 0 ? rawFileName.substring(slash + 1) : rawFileName)
                .replaceAll("[\\r\\n\\t\\x00-\\x1f\"]", "_")
                .trim();
        String lowerName = cleanFileName.toLowerCase(Locale.ROOT);
        if (!lowerName.endsWith(".pdf")) {
            return AuthService.ServiceResult.fail(400, "Only .pdf files are accepted.");
        }

        String noteId = "note_" + System.currentTimeMillis() + "_" + String.format("%04x", RNG.nextInt(0x10000));
        String storageRelPath;
        try {
            storageRelPath = store.storePdf(subject.id, mod.number, cleanSection, noteId, cleanFileName, pdfPart.data);
        } catch (IOException e) {
            return AuthService.ServiceResult.fail(500, "Failed to store uploaded PDF on server.");
        }

        String extractedText = PdfTextExtractor.extractText(pdfPart.data);
        String now = Instant.now().toString();

        NoteContribution note = new NoteContribution();
        note.id = noteId;
        note.subjectId = subject.id;
        note.subjectCode = subject.code;
        note.subjectName = subject.name;
        note.moduleNumber = mod.number;
        note.moduleTitle = mod.title;
        note.topic = cleanTopic;
        note.description = description == null ? "" : description.trim();
        note.sourceText = sourceText == null ? "" : sourceText.trim();
        note.extractedPdfText = extractedText;
        note.fileName = cleanFileName;
        note.fileSizeBytes = pdfPart.data.length;
        note.fileType = pdfPart.contentType != null && !pdfPart.contentType.isBlank()
                ? pdfPart.contentType
                : "application/pdf";
        note.storageRelPath = storageRelPath;
        note.hasFileOnDisk = true;
        note.contributorId = user.id;
        note.contributorName = user.fullName;
        note.contributorStudentId = user.studentId;
        note.contributorSection = cleanSection;
        note.aiStatus = AppConfig.STATUS_PENDING;
        note.aiReview = null;
        note.createdAt = now;
        note.updatedAt = now;

        synchronized (store.getLock()) {
            List<NoteContribution> notes = store.loadNotes();
            notes.add(0, note);
            store.saveNotes(notes);
        }

        Map<String, Object> body = new LinkedHashMap<>();
        body.put("note", note.toMap());
        return AuthService.ServiceResult.created(body);
    }

    public List<NoteContribution> listContributions(
            String query,
            String subjectId,
            String section,
            int moduleNumber,
            String aiStatus,
            String contributorId
    ) {
        String q = query == null ? "" : query.trim().toLowerCase(Locale.ROOT);
        List<NoteContribution> notes = store.loadNotes();
        List<NoteContribution> filtered = new ArrayList<>();

        for (NoteContribution n : notes) {
            if (subjectId != null && !subjectId.isBlank() && !n.subjectId.equalsIgnoreCase(subjectId.trim())) continue;
            if (section != null && !section.isBlank() && !n.contributorSection.equalsIgnoreCase(section.trim())) continue;
            if (moduleNumber > 0 && n.moduleNumber != moduleNumber) continue;
            if (aiStatus != null && !aiStatus.isBlank() && !n.aiStatus.equalsIgnoreCase(aiStatus.trim())) continue;
            if (contributorId != null && !contributorId.isBlank() && !n.contributorId.equals(contributorId.trim())) continue;

            if (!q.isEmpty()) {
                String haystack = (n.topic + " " + n.subjectName + " " + n.moduleTitle + " " +
                        n.description + " " + n.fileName + " " + n.contributorName + " " +
                        n.contributorSection + " " + n.sourceText + " " + n.extractedPdfText)
                        .toLowerCase(Locale.ROOT);
                if (!haystack.contains(q)) continue;
            }
            filtered.add(n);
        }
        return filtered;
    }

    public NoteContribution getContributionById(String id) {
        if (id == null || id.isBlank()) return null;
        for (NoteContribution n : store.loadNotes()) {
            if (n.id.equals(id)) return n;
        }
        return null;
    }

    public Path resolveDownloadFile(String noteId) {
        NoteContribution n = getContributionById(noteId);
        if (n == null || !n.hasFileOnDisk) return null;
        Path path = store.resolvePdfPath(n.storageRelPath);
        if (path != null && Files.exists(path)) return path;
        return null;
    }

    public AuthService.ServiceResult deleteContribution(String noteId, Student currentUser) {
        if (currentUser == null) return AuthService.ServiceResult.fail(401, "Unauthorized.");
        synchronized (store.getLock()) {
            List<NoteContribution> notes = store.loadNotes();
            NoteContribution target = null;
            for (NoteContribution n : notes) {
                if (n.id.equals(noteId)) {
                    target = n;
                    break;
                }
            }
            if (target == null) return AuthService.ServiceResult.fail(404, "Contribution not found.");
            if (!target.contributorId.equals(currentUser.id)) {
                return AuthService.ServiceResult.fail(403, "Only the original contributor can delete this note.");
            }
            notes.remove(target);
            store.saveNotes(notes);
            store.deletePdfIfExists(target.storageRelPath);
            return AuthService.ServiceResult.ok(Map.of("deleted", true, "id", noteId));
        }
    }

    public Map<String, Object> getStats(Student user) {
        List<NoteContribution> notes = store.loadNotes();
        int verified = 0;
        int correction = 0;
        int review = 0;
        int pending = 0;
        int mine = 0;

        Map<String, Integer> bySubject = new LinkedHashMap<>();
        for (Subject s : subjects) bySubject.put(s.id, 0);

        Map<String, Integer> bySection = new LinkedHashMap<>();
        for (String sec : AppConfig.SECTIONS) bySection.put(sec, 0);

        for (NoteContribution n : notes) {
            if (AppConfig.STATUS_VERIFIED.equals(n.aiStatus)) verified++;
            else if (AppConfig.STATUS_CORRECTION.equals(n.aiStatus)) correction++;
            else if (AppConfig.STATUS_NEEDS_REVIEW.equals(n.aiStatus)) review++;
            else pending++;

            if (user != null && user.id.equals(n.contributorId)) mine++;
            bySubject.computeIfPresent(n.subjectId, (k, v) -> v + 1);
            bySection.computeIfPresent(n.contributorSection, (k, v) -> v + 1);
        }

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("totalNotes", notes.size());
        out.put("myContributions", mine);
        out.put("verifiedCount", verified);
        out.put("correctionCount", correction);
        out.put("reviewCount", review);
        out.put("pendingCount", pending);
        out.put("subjectCount", subjects.size());
        out.put("sectionCount", AppConfig.SECTIONS.size());
        out.put("bySubject", bySubject);
        out.put("bySection", bySection);
        return out;
    }
}
