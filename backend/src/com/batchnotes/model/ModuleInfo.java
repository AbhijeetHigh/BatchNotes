package com.batchnotes.model;

import java.util.LinkedHashMap;
import java.util.Map;

public class ModuleInfo {
    public final int number;
    public final String title;

    public ModuleInfo(int number, String title) {
        this.number = number;
        this.title = title;
    }

    public Map<String, Object> toMap() {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("number", number);
        m.put("title", title);
        return m;
    }
}
