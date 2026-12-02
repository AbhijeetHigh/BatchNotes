package com.batchnotes.model;

import com.batchnotes.util.JsonUtil;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

public class AiReview {
    public String outcome;
    public String mode;
    public String analyzedAt;
    public String sourcePreview;
    public String summary;
    public String rectificationNote;
    public String synthesizedTopicNote;
    public List<String> references = new ArrayList<>();
    public boolean originalPreserved = true;

    public Map<String, Object> toMap() {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("outcome", outcome);
        m.put("mode", mode);
        m.put("analyzedAt", analyzedAt);
        m.put("sourcePreview", sourcePreview);
        m.put("summary", summary);
        m.put("rectificationNote", rectificationNote);
        m.put("synthesizedTopicNote", synthesizedTopicNote);
        m.put("references", references);
        m.put("originalPreserved", originalPreserved);
        return m;
    }

    public static AiReview fromMap(Map<String, Object> m) {
        if (m == null) return null;
        AiReview r = new AiReview();
        r.outcome = JsonUtil.asString(m, "outcome");
        r.mode = JsonUtil.asString(m, "mode");
        r.analyzedAt = JsonUtil.asString(m, "analyzedAt");
        r.sourcePreview = JsonUtil.asString(m, "sourcePreview");
        r.summary = JsonUtil.asString(m, "summary");
        r.rectificationNote = JsonUtil.asString(m, "rectificationNote");
        r.synthesizedTopicNote = JsonUtil.asString(m, "synthesizedTopicNote");
        r.references = JsonUtil.asStringList(m, "references");
        r.originalPreserved = JsonUtil.asBoolean(m, "originalPreserved", true);
        return r;
    }
}
