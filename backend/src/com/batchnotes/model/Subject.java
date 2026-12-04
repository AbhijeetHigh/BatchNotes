package com.batchnotes.model;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

public class Subject {
    public final String id;
    public final String code;
    public final String name;
    public final String shortName;
    public final String category;
    public final String semesterNote;
    public final String description;
    public final List<ModuleInfo> modules;

    public Subject(String id, String code, String name, String shortName, String description, List<ModuleInfo> modules) {
        this(id, code, name, shortName, "Theory", "Both groups", description, modules);
    }

    public Subject(
            String id,
            String code,
            String name,
            String shortName,
            String category,
            String semesterNote,
            String description,
            List<ModuleInfo> modules
    ) {
        this.id = id;
        this.code = code;
        this.name = name;
        this.shortName = shortName;
        this.category = category;
        this.semesterNote = semesterNote;
        this.description = description;
        this.modules = modules;
    }

    public ModuleInfo getModule(int number) {
        for (ModuleInfo m : modules) {
            if (m.number == number) return m;
        }
        return null;
    }

    public Map<String, Object> toMap() {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("id", id);
        map.put("code", code);
        map.put("name", name);
        map.put("shortName", shortName);
        map.put("category", category);
        map.put("semesterNote", semesterNote);
        map.put("description", description);
        List<Map<String, Object>> modList = new ArrayList<>();
        for (ModuleInfo mod : modules) modList.add(mod.toMap());
        map.put("modules", modList);
        return map;
    }
}
