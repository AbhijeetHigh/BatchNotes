package com.batchnotes.model;

import com.batchnotes.util.JsonUtil;
import java.util.LinkedHashMap;
import java.util.Map;

public class Student {
    public String id;
    public String provider; // "google" or "email"
    public String fullName;
    public String email;
    public String passwordHash; // null for Google accounts
    public String studentId;
    public String section; // CSE 1 .. CSE 5
    public boolean profileCompleted;
    public String createdAt;
    public String updatedAt;
    public String lastLoginAt;

    public Map<String, Object> toPublicMap() {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", id);
        m.put("provider", provider);
        m.put("fullName", fullName);
        m.put("email", email);
        m.put("studentId", studentId == null ? "" : studentId);
        m.put("section", section == null ? "" : section);
        m.put("profileCompleted", profileCompleted);
        m.put("createdAt", createdAt);
        m.put("updatedAt", updatedAt);
        m.put("lastLoginAt", lastLoginAt);
        return m;
    }

    public Map<String, Object> toStorageMap() {
        Map<String, Object> m = toPublicMap();
        m.put("passwordHash", passwordHash);
        return m;
    }

    public static Student fromMap(Map<String, Object> m) {
        Student s = new Student();
        s.id = JsonUtil.asString(m, "id");
        s.provider = JsonUtil.asString(m, "provider");
        s.fullName = JsonUtil.asString(m, "fullName");
        s.email = JsonUtil.asString(m, "email");
        s.passwordHash = m.get("passwordHash") == null ? null : String.valueOf(m.get("passwordHash"));
        s.studentId = JsonUtil.asString(m, "studentId");
        s.section = JsonUtil.asString(m, "section");
        s.profileCompleted = JsonUtil.asBoolean(m, "profileCompleted", false);
        s.createdAt = JsonUtil.asString(m, "createdAt");
        s.updatedAt = JsonUtil.asString(m, "updatedAt");
        s.lastLoginAt = JsonUtil.asString(m, "lastLoginAt");
        return s;
    }
}
