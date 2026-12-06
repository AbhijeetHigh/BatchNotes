package com.batchnotes.store;

import com.batchnotes.config.AppConfig;
import com.batchnotes.model.NoteContribution;
import com.batchnotes.model.Student;
import com.batchnotes.util.JsonUtil;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * Thread-safe JSON + file persistence store under backend/data and backend/uploads.
 * Uses atomic temp-file writes and fails loudly if existing data files are unreadable.
 */
public final class FileDataStore {

    private final AppConfig config;
    private final Path usersFile;
    private final Path notesFile;
    private final Object lock = new Object();
    private List<Student> usersCache;
    private List<NoteContribution> notesCache;

    public FileDataStore(AppConfig config) throws IOException {
        this.config = config;
        Files.createDirectories(config.getDataDir());
        Files.createDirectories(config.getUploadsDir());
        this.usersFile = config.getDataDir().resolve("users.json");
        this.notesFile = config.getDataDir().resolve("notes.json");
        ensureFile(usersFile);
        ensureFile(notesFile);
    }

    private void ensureFile(Path file) throws IOException {
        if (!Files.exists(file)) {
            Files.writeString(file, "[]", StandardCharsets.UTF_8);
        }
    }

    public List<Student> loadUsers() {
        synchronized (lock) {
            if (usersCache == null) {
                usersCache = new ArrayList<>();
                for (Map<String, Object> m : readList(usersFile)) {
                    usersCache.add(Student.fromMap(m));
                }
            }
            return new ArrayList<>(usersCache);
        }
    }

    public void saveUsers(List<Student> users) {
        synchronized (lock) {
            List<Map<String, Object>> out = new ArrayList<>();
            for (Student u : users) out.add(u.toPublicMap());
            writeList(usersFile, out);
            usersCache = new ArrayList<>(users);
        }
    }

    public List<NoteContribution> loadNotes() {
        synchronized (lock) {
            if (notesCache == null) {
                notesCache = new ArrayList<>();
                for (Map<String, Object> m : readList(notesFile)) {
                    notesCache.add(NoteContribution.fromMap(m));
                }
            }
            return new ArrayList<>(notesCache);
        }
    }

    public void saveNotes(List<NoteContribution> notes) {
        synchronized (lock) {
            List<Map<String, Object>> out = new ArrayList<>();
            for (NoteContribution n : notes) out.add(n.toMapForStorage());
            writeList(notesFile, out);
            notesCache = new ArrayList<>(notes);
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
            if (!Files.exists(file)) return new ArrayList<>();
            String raw = Files.readString(file, StandardCharsets.UTF_8);
            if (raw == null || raw.isBlank()) return new ArrayList<>();
            Object parsed = JsonUtil.parse(raw);
            if (!(parsed instanceof List<?> list)) {
                throw new IllegalStateException("Expected JSON array in " + file.getFileName());
            }
            List<Map<String, Object>> out = new ArrayList<>();
            for (Object item : list) {
                if (item instanceof Map<?, ?> m) {
                    out.add((Map<String, Object>) m);
                }
            }
            return out;
        } catch (IOException | RuntimeException e) {
            throw new IllegalStateException("Failed to read data file " + file.getFileName(), e);
        }
    }

    private void writeList(Path file, List<Map<String, Object>> list) {
        Path tmp = file.resolveSibling(file.getFileName() + ".tmp");
        try {
            Files.writeString(tmp, JsonUtil.stringifyPretty(list), StandardCharsets.UTF_8);
            try {
                Files.move(tmp, file, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
            } catch (AtomicMoveNotSupportedException ignored) {
                Files.move(tmp, file, StandardCopyOption.REPLACE_EXISTING);
            }
        } catch (IOException e) {
            try {
                Files.deleteIfExists(tmp);
            } catch (IOException ignored) {}
            throw new RuntimeException("Failed to persist " + file.getFileName(), e);
        }
    }
}
