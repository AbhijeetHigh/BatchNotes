package com.batchnotes.model;

import com.batchnotes.util.JsonUtil;
import java.util.LinkedHashMap;
import java.util.Map;

public class SessionToken {
    public String token;
    public String userId;
    public String createdAt;
    public String expiresAt;

    public Map<String, Object> toMap() {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("token", token);
        m.put("userId", userId);
        m.put("createdAt", createdAt);
        m.put("expiresAt", expiresAt);
        return m;
    }

    public static SessionToken fromMap(Map<String, Object> m) {
        SessionToken t = new SessionToken();
        t.token = JsonUtil.asString(m, "token");
        t.userId = JsonUtil.asString(m, "userId");
        t.createdAt = JsonUtil.asString(m, "createdAt");
        t.expiresAt = JsonUtil.asString(m, "expiresAt");
        return t;
    }
}
