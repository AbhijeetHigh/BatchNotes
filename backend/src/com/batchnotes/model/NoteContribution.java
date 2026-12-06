package com.batchnotes.model;

import com.batchnotes.util.JsonUtil;
import java.util.LinkedHashMap;
import java.util.Map;

public class NoteContribution {
    public String id;
    public String subjectId;
    public String subjectCode;
    public String subjectName;
    public int moduleNumber;
    public String moduleTitle;
    public String topic;
    public String description;
    public String sourceText;
    public String extractedPdfText;
    public String fileName;
    public long fileSizeBytes;
    public String fileType;
    public String storageRelPath;
    public boolean hasFileOnDisk;
    public String contributorId;
    public String contributorName;
    public String contributorStudentId;
    public String contributorSection;
    public String aiStatus;
    public AiReview aiReview;
    public String createdAt;
    public String updatedAt;

    public Map<String, Object> toMap() {
        return toMap(true);
    }

    public Map<String, Object> toMap(boolean includeExtractedText) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", id);
        m.put("subjectId", subjectId);
        m.put("subjectCode", subjectCode);
        m.put("subjectName", subjectName);
        m.put("moduleNumber", moduleNumber);
        m.put("moduleTitle", moduleTitle);
        m.put("topic", topic);
        m.put("description", description == null ? "" : description);
        m.put("sourceText", sourceText == null ? "" : sourceText);
        if (includeExtractedText) {
            m.put("extractedPdfText", extractedPdfText == null ? "" : extractedPdfText);
        }
        m.put("fileName", fileName);
        m.put("fileSizeBytes", fileSizeBytes);
        m.put("fileType", fileType);
        m.put("hasFileOnDisk", hasFileOnDisk);
        m.put("downloadUrl", hasFileOnDisk ? "/api/v1/notes/" + id + "/download" : "");
        m.put("contributorId", contributorId);
        m.put("contributorName", contributorName);
        m.put("contributorStudentId", contributorStudentId);
        m.put("contributorSection", contributorSection);
        m.put("aiStatus", aiStatus);
        m.put("aiReview", aiReview == null ? null : aiReview.toMap());
        m.put("createdAt", createdAt);
        m.put("updatedAt", updatedAt);
        return m;
    }

    public Map<String, Object> toMapForStorage() {
        Map<String, Object> m = toMap();
        m.put("storageRelPath", storageRelPath == null ? "" : storageRelPath);
        return m;
    }

    @SuppressWarnings("unchecked")
    public static NoteContribution fromMap(Map<String, Object> m) {
        NoteContribution n = new NoteContribution();
        n.id = JsonUtil.asString(m, "id");
        n.subjectId = JsonUtil.asString(m, "subjectId");
        n.subjectCode = JsonUtil.asString(m, "subjectCode");
        n.subjectName = JsonUtil.asString(m, "subjectName");
        n.moduleNumber = JsonUtil.asInt(m, "moduleNumber", 1);
        n.moduleTitle = JsonUtil.asString(m, "moduleTitle");
        n.topic = JsonUtil.asString(m, "topic");
        n.description = JsonUtil.asString(m, "description");
        n.sourceText = JsonUtil.asString(m, "sourceText");
        n.extractedPdfText = JsonUtil.asString(m, "extractedPdfText");
        n.fileName = JsonUtil.asString(m, "fileName");
        n.fileSizeBytes = JsonUtil.asLong(m, "fileSizeBytes", 0);
        n.fileType = JsonUtil.asString(m, "fileType");
        n.storageRelPath = JsonUtil.asString(m, "storageRelPath");
        n.hasFileOnDisk = JsonUtil.asBoolean(m, "hasFileOnDisk", false);
        n.contributorId = JsonUtil.asString(m, "contributorId");
        n.contributorName = JsonUtil.asString(m, "contributorName");
        n.contributorStudentId = JsonUtil.asString(m, "contributorStudentId");
        n.contributorSection = JsonUtil.asString(m, "contributorSection");
        n.aiStatus = JsonUtil.asString(m, "aiStatus");
        Object rawReview = m.get("aiReview");
        if (rawReview instanceof Map<?, ?> rm) {
            n.aiReview = AiReview.fromMap((Map<String, Object>) rm);
        }
        n.createdAt = JsonUtil.asString(m, "createdAt");
        n.updatedAt = JsonUtil.asString(m, "updatedAt");
        return n;
    }
}
