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
                        "maths",
                        "26-BS-M101",
                        "Mathematics – I",
                        "Maths – I",
                        "Theory",
                        "Both groups · Sem I · 3 Credits",
                        "Differential and integral calculus of one and several variables, multiple integrals, matrices and linear algebra.",
                        List.of(
                                new ModuleInfo(1, "Calculus of a Single Variable"),
                                new ModuleInfo(2, "Calculus of Several Variables"),
                                new ModuleInfo(3, "Multiple Integrals"),
                                new ModuleInfo(4, "Matrices and Linear Algebra")
                        )
                ),
                new Subject(
                        "physics",
                        "26-BS-PH101",
                        "Physics",
                        "Physics",
                        "Theory",
                        "CSE & allied (Sem I) / Others (Sem II) · 3 Credits",
                        "Oscillations and waves, wave optics, electromagnetism, quantum physics, and solid-state physics.",
                        List.of(
                                new ModuleInfo(1, "Oscillations and Waves"),
                                new ModuleInfo(2, "Wave Optics"),
                                new ModuleInfo(3, "Electromagnetism"),
                                new ModuleInfo(4, "Quantum Physics"),
                                new ModuleInfo(5, "Solid-State and Modern Physics")
                        )
                ),
                new Subject(
                        "chemistry",
                        "26-BS-CH101",
                        "Chemistry",
                        "Chemistry",
                        "Theory",
                        "Others (Sem I) / CSE & allied (Sem II) · 3 Credits",
                        "Atomic and molecular structure, thermodynamics, electrochemistry and corrosion, engineering materials, water and spectroscopy.",
                        List.of(
                                new ModuleInfo(1, "Atomic and Molecular Structure"),
                                new ModuleInfo(2, "Thermodynamics, Equilibrium and Kinetics"),
                                new ModuleInfo(3, "Electrochemistry and Corrosion"),
                                new ModuleInfo(4, "Engineering Materials and Water"),
                                new ModuleInfo(5, "Instrumental Methods of Analysis")
                        )
                ),
                new Subject(
                        "bee",
                        "26-ES-EE101",
                        "Basic Electrical and Electronics Engineering",
                        "Basic Electrical & Electronics",
                        "Theory",
                        "Both groups · Sem I · 4 Credits",
                        "Electrical wiring and safety, DC & AC circuits, transformers, rotating machines, semiconductors, diodes, BJT/FET, and op-amps.",
                        List.of(
                                new ModuleInfo(1, "Basics of Electrical Wiring and Safety"),
                                new ModuleInfo(2, "Direct-Current Circuits"),
                                new ModuleInfo(3, "Alternating-Current Circuits"),
                                new ModuleInfo(4, "Transformers and Rotating Machines"),
                                new ModuleInfo(5, "Semiconductor Fundamentals and Diode Applications"),
                                new ModuleInfo(6, "Transistors and Operational Amplifiers")
                        )
                ),
                new Subject(
                        "english",
                        "26-AEC-101",
                        "English for Communication Skills",
                        "English",
                        "Theory",
                        "Both groups · Sem I · 2 Credits",
                        "Grammar and vocabulary of technical English, reading comprehension, technical writing, listening, speaking and employability.",
                        List.of(
                                new ModuleInfo(1, "The Grammar and Vocabulary of Technical English"),
                                new ModuleInfo(2, "Reading and Comprehension"),
                                new ModuleInfo(3, "Technical Writing"),
                                new ModuleInfo(4, "Listening, Speaking and Employability")
                        )
                ),
                new Subject(
                        "physics-lab",
                        "26-BS-PH191",
                        "Physics Laboratory",
                        "Physics Lab",
                        "Practical / Lab",
                        "CSE & allied (Sem I) / Others (Sem II) · 1.5 Credits",
                        "Ten laboratory experiments covering pendulum, spring constant, Newton's rings, spectrometer, bridges, diode/thermistor, optical fibre and Planck constant.",
                        List.of(
                                new ModuleInfo(1, "Exp 1: Acceleration due to gravity (Bar / Kater's pendulum)"),
                                new ModuleInfo(2, "Exp 2: Spring constant & g by helical spring"),
                                new ModuleInfo(3, "Exp 3: Wavelength of light by Newton's rings"),
                                new ModuleInfo(4, "Exp 4: Wavelength of spectral lines (diffraction grating)"),
                                new ModuleInfo(5, "Exp 5: Refractive index of prism by spectrometer"),
                                new ModuleInfo(6, "Exp 6: Unknown resistance by Carey Foster bridge"),
                                new ModuleInfo(7, "Exp 7: p-n junction diode / thermistor characteristics"),
                                new ModuleInfo(8, "Exp 8: Specific resistance of wire by metre bridge"),
                                new ModuleInfo(9, "Exp 9: Numerical aperture of optical fibre / laser wavelength"),
                                new ModuleInfo(10, "Exp 10: Planck constant using LEDs")
                        )
                ),
                new Subject(
                        "chemistry-lab",
                        "26-BS-CH191",
                        "Chemistry Laboratory",
                        "Chemistry Lab",
                        "Practical / Lab",
                        "Others (Sem I) / CSE & allied (Sem II) · 1.5 Credits",
                        "Eleven volumetric, titrimetric, conductometric, pH-metric, colorimetric, viscosity, and polymer synthesis experiments.",
                        List.of(
                                new ModuleInfo(1, "Exp 1: Lab safety, standard solution & uncertainty"),
                                new ModuleInfo(2, "Exp 2: Hardness of water by EDTA method"),
                                new ModuleInfo(3, "Exp 3: Carbonate-bicarbonate mixture titration"),
                                new ModuleInfo(4, "Exp 4: Iron estimation by redox titration"),
                                new ModuleInfo(5, "Exp 5: Rate constant of acid-catalysed ester hydrolysis"),
                                new ModuleInfo(6, "Exp 6: Acid strength by conductometric titration"),
                                new ModuleInfo(7, "Exp 7: Weak acid dissociation constant (pH-metric)"),
                                new ModuleInfo(8, "Exp 8: Beer-Lambert law & colorimetry"),
                                new ModuleInfo(9, "Exp 9: Viscosity of liquid vs concentration"),
                                new ModuleInfo(10, "Exp 10: Cell constant & equivalent conductance"),
                                new ModuleInfo(11, "Exp 11: Polymer or metal complex preparation")
                        )
                ),
                new Subject(
                        "bee-lab",
                        "26-ES-EE191",
                        "Basic Electrical and Electronics Engineering Laboratory",
                        "BEEE Lab",
                        "Practical / Lab",
                        "Both groups · Sem I · 1.5 Credits",
                        "Twelve experiments verifying KVL/KCL, network theorems, RLC resonance, transformers/DC machines, diodes, BJT, JFET, and op-amp.",
                        List.of(
                                new ModuleInfo(1, "Exp 1: Electrical safety, multimeter, CRO & function generator"),
                                new ModuleInfo(2, "Exp 2: Verification of KVL and KCL"),
                                new ModuleInfo(3, "Exp 3: Verification of superposition theorem"),
                                new ModuleInfo(4, "Exp 4: Thevenin, Norton & maximum power transfer"),
                                new ModuleInfo(5, "Exp 5: Series RLC circuit resonance & Q-factor"),
                                new ModuleInfo(6, "Exp 6: AC power, power factor & capacitor improvement"),
                                new ModuleInfo(7, "Exp 7: Single-phase transformer OC/SC test or DC machine"),
                                new ModuleInfo(8, "Exp 8: p-n junction diode & Zener diode characteristics"),
                                new ModuleInfo(9, "Exp 9: Half/full-wave rectifier & Zener regulator"),
                                new ModuleInfo(10, "Exp 10: BJT input & output characteristics (CE)"),
                                new ModuleInfo(11, "Exp 11: JFET characteristics"),
                                new ModuleInfo(12, "Exp 12: Operational amplifier inverting & non-inverting modes")
                        )
                ),
                new Subject(
                        "graphics",
                        "26-ES-ME191",
                        "Engineering Graphics and Design",
                        "Engg. Graphics & Design",
                        "Practical / Lab",
                        "CSE & allied (Sem I) / Others (Sem II) · 2 Credits",
                        "Twelve drawing & CAD exercises covering BIS SP 46, conic sections, orthographic/isometric projections, sections, development, and 2D/3D CAD.",
                        List.of(
                                new ModuleInfo(1, "Ex 1: Drawing instruments, BIS SP 46, lettering & scales"),
                                new ModuleInfo(2, "Ex 2: Conic sections, cycloid & involute"),
                                new ModuleInfo(3, "Ex 3: Orthographic projection of points & lines"),
                                new ModuleInfo(4, "Ex 4: Projection of planes"),
                                new ModuleInfo(5, "Ex 5: Projection of solids (prism, pyramid, cylinder, cone)"),
                                new ModuleInfo(6, "Ex 6: Section of solids & true shape"),
                                new ModuleInfo(7, "Ex 7: Development of surfaces"),
                                new ModuleInfo(8, "Ex 8: Isometric projection & isometric view"),
                                new ModuleInfo(9, "Ex 9: Pictorial to orthographic conversion"),
                                new ModuleInfo(10, "Ex 10: Introduction to CAD commands"),
                                new ModuleInfo(11, "Ex 11: 2D engineering drawing in CAD with dimensioning"),
                                new ModuleInfo(12, "Ex 12: Introduction to 3D CAD part modelling")
                        )
                ),
                new Subject(
                        "workshop",
                        "26-ES-ME192",
                        "Workshop Practice",
                        "Workshop Practice",
                        "Practical / Lab",
                        "Others (Sem I) / CSE & allied (Sem II) · 2 Credits",
                        "Eight fabrication and manufacturing exercises in fitting, carpentry, sheet metal, welding, lathe machining, foundry/smithy, and 3D printing/CNC.",
                        List.of(
                                new ModuleInfo(1, "Ex 1: Workshop safety & engineering materials"),
                                new ModuleInfo(2, "Ex 2: Fitting shop job"),
                                new ModuleInfo(3, "Ex 3: Carpentry joint"),
                                new ModuleInfo(4, "Ex 4: Sheet-metal article"),
                                new ModuleInfo(5, "Ex 5: Arc & gas welding joint"),
                                new ModuleInfo(6, "Ex 6: Lathe machining (plain & step turning)"),
                                new ModuleInfo(7, "Ex 7: Foundry / smithy mould or forging"),
                                new ModuleInfo(8, "Ex 8: Modern manufacturing (3D printing / CNC demo)")
                        )
                ),
                new Subject(
                        "constitution",
                        "26-MC-181",
                        "Indian Constitution",
                        "Indian Constitution",
                        "Mandatory (Non-Credit)",
                        "CSE & allied (Sem I) / Others (Sem II) · Non-Credit",
                        "Making of the Constitution, fundamental rights/duties, directive principles, Union & State governance, and local bodies.",
                        List.of(
                                new ModuleInfo(1, "The Making and Framework of the Constitution"),
                                new ModuleInfo(2, "Fundamental Rights, Duties and Directive Principles"),
                                new ModuleInfo(3, "The Union and the States"),
                                new ModuleInfo(4, "Local Government and Constitutional Bodies")
                        )
                ),
                new Subject(
                        "iks",
                        "26-MC-182",
                        "Indian Knowledge System",
                        "Indian Knowledge System",
                        "Mandatory (Non-Credit)",
                        "Others (Sem I) / CSE & allied (Sem II) · Non-Credit",
                        "Indian knowledge traditions, mathematics & astronomy, metallurgy/architecture/water systems, and health & sustainability.",
                        List.of(
                                new ModuleInfo(1, "Introduction to the Indian Knowledge System"),
                                new ModuleInfo(2, "Mathematics and Astronomy"),
                                new ModuleInfo(3, "Materials, Construction and Technology"),
                                new ModuleInfo(4, "Health, Environment and the Engineering Connection")
                        )
                ),
                new Subject(
                        "vac",
                        "26-VAC-181",
                        "NCC / NSS / Yoga and Sports",
                        "NCC / NSS / Yoga",
                        "Sessional",
                        "Both groups · Sem I · 2 Credits",
                        "Stream-based activity log and reflective report for NCC, NSS, or Yoga and Sports.",
                        List.of(
                                new ModuleInfo(1, "NCC Stream — Drill, Discipline & Camp Activity"),
                                new ModuleInfo(2, "NSS Stream — Community Service & Special Camp"),
                                new ModuleInfo(3, "Yoga and Sports Stream — Asana, Pranayama & Sport"),
                                new ModuleInfo(4, "Semester Activity Log & Reflective Report")
                        )
                ),
                new Subject(
                        "sec",
                        "26-SEC-181",
                        "Skill Enhancement Course — MOOCs / Skills",
                        "SEC (MOOCs / Skills)",
                        "Sessional",
                        "Both groups · Sem I · 1 Credit",
                        "Approved SWAYAM/NPTEL/Future Skills Prime course completion, applied artefact, and reflective note.",
                        List.of(
                                new ModuleInfo(1, "Published Basket Course Selection & Study"),
                                new ModuleInfo(2, "MOOC / Institutional Skill Assessment Notes"),
                                new ModuleInfo(3, "Applied Task / Mini-Project Artefact"),
                                new ModuleInfo(4, "Reflective Note & Employability Mapping")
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
        if (mod == null) return AuthService.ServiceResult.fail(400, "Please select a valid module for " + subject.name + ".");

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
