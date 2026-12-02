package com.batchnotes.store;

import com.batchnotes.config.AppConfig;
import com.batchnotes.model.NoteContribution;
import com.batchnotes.model.SessionToken;
import com.batchnotes.model.Student;
import com.batchnotes.util.JsonUtil;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Thread-safe JSON + file persistence store under backend/data and backend/uploads.
 * Initializes with empty collections (zero fabricated sample data).
 */
public final class FileDataStore {

    private final AppConfig config;
    private final Path usersFile;
    private final Path sessionsFile;
    private final Path notesFile;
    private final Object lock = new Object();

    public FileDataStore(AppConfig config) throws IOException {
        this.config = config;
        Files.createDirectories(config.getDataDir());
        Files.createDirectories(config.getUploadsDir());
        this.usersFile = config.getDataDir().resolve("users.json");
        this.sessionsFile = config.getDataDir().resolve("sessions.json");
        this.notesFile = config.getDataDir().resolve("notes.json");
        ensureFile(usersFile);
        ensureFile(sessionsFile);
        ensureFile(notesFile);
    }

    private void ensureFile(Path file) throws IOException {
        if (!Files.exists(file)) {
            Files.writeString(file, "[]", StandardCharsets.UTF_8);
        }
    }

    public List<Student> loadUsers() {
        synchronized (lock) {
            List<Student> list = new ArrayList<>();
            for (Map<String, Object> m : readList(usersFile)) {
                list.add(Student.fromMap(m));
            }
            return list;
        }
    }

    public void saveUsers(List<Student> users) {
        synchronized (lock) {
            List<Map<String, Object>> out = new ArrayList<>();
            for (Student u : users) out.add(u.toStorageMap());
            writeList(usersFile, out);
        }
    }

    public List<SessionToken> loadSessions() {
        synchronized (lock) {
            List<SessionToken> list = new ArrayList<>();
            for (Map<String, Object> m : readList(sessionsFile)) {
                list.add(SessionToken.fromMap(m));
            }
            return list;
        }
    }

    public void saveSessions(List<SessionToken> sessions) {
        synchronized (lock) {
            List<Map<String, Object>> out = new ArrayList<>();
            for (SessionToken t : sessions) out.add(t.toMap());
            writeList(sessionsFile, out);
        }
    }

    public List<NoteContribution> loadNotes() {
        synchronized (lock) {
            List<NoteContribution> list = new ArrayList<>();
            for (Map<String, Object> m : readList(notesFile)) {
                list.add(NoteContribution.fromMap(m));
            }
            return list;
        }
    }

    public void saveNotes(List<NoteContribution> notes) {
        synchronized (lock) {
            List<Map<String, Object>> out = new ArrayList<>();
            for (NoteContribution n : notes) out.add(n.toMapForStorage());
            writeList(notesFile, out);
        }
    }

    public String storePdf(String subjectId, int moduleNumber, String section, String noteId, String fileName, byte[] data)
            throws IOException {
        String safeSection = section.replaceAll("[^a-zA-Z0-9_-]", "_");
        String safeName = fileName.replaceAll("[^a-zA-Z0-9._-]", "_");
        Path relDir = Path.of(subjectId, "module-" + moduleNumber, safeSection);
        Path targetDir = config.getUploadsDir().resolve(relDir).normalize();
        if (!targetDir.startsWith(config.getUploadsDir())) {
            throw new SecurityException("Invalid storage path");
        }
        Files.createDirectories(targetDir);
        String finalName = noteId + "-" + safeName;
        Path targetFile = targetDir.resolve(finalName).normalize();
        if (!targetFile.startsWith(targetDir)) {
            throw new SecurityException("Invalid filename");
        }
        Files.write(targetFile, data);
        return relDir.resolve(finalName).toString().replace('\\', '/');
    }

    public Path resolvePdfPath(String storageRelPath) {
        if (storageRelPath == null || storageRelPath.isBlank()) return null;
        Path resolved = config.getUploadsDir().resolve(storageRelPath).normalize();
        if (!resolved.startsWith(config.getUploadsDir())) return null;
        return resolved;
    }

    public void deletePdfIfExists(String storageRelPath) {
        Path p = resolvePdfPath(storageRelPath);
        if (p != null) {
            try {
                Files.deleteIfExists(p);
            } catch (IOException ignored) {}
        }
    }

    public Object getLock() {
        return lock;
    }

    @SuppressWarnings("unchecked")
    private List<Map<String, Object>> readList(Path file) {
        try {
            String raw = Files.readString(file, StandardCharsets.UTF_8);
            if (raw == null || raw.isBlank()) return new ArrayList<>();
            Object parsed = JsonUtil.parse(raw);
            if (parsed instanceof List<?> list) {
                List<Map<String, Object>> out = new ArrayList<>();
                for (Object item : list) {
                    if (item instanceof Map<?, ?> m) {
                        out.add((Map<String, Object>) m);
                    }
                }
                return out;
            }
        } catch (Exception ignored) {}
        return new ArrayList<>();
    }

    private void writeList(Path file, List<Map<String, Object>> list) {
        try {
            Files.writeString(file, JsonUtil.stringifyPretty(list), StandardCharsets.UTF_8);
        } catch (IOException e) {
            throw new RuntimeException("Failed to persist " + file.getFileName(), e);
        }
    }
}
