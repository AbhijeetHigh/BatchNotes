package com.batchnotes.util;

import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Parses RFC 7578 multipart/form-data request bodies without external libraries.
 */
public final class MultipartUtil {

    private MultipartUtil() {}

    public static final class FilePart {
        public final String filename;
        public final String contentType;
        public final byte[] data;

        public FilePart(String filename, String contentType, byte[] data) {
            this.filename = filename;
            this.contentType = contentType;
            this.data = data;
        }
    }

    public static final class MultipartResult {
        public final Map<String, String> fields = new LinkedHashMap<>();
        public final Map<String, FilePart> files = new LinkedHashMap<>();
    }

    public static String extractBoundary(String contentType) {
        if (contentType == null) return null;
        for (String param : contentType.split(";")) {
            String trimmed = param.trim();
            if (trimmed.toLowerCase().startsWith("boundary=")) {
                String b = trimmed.substring("boundary=".length()).trim();
                if (b.startsWith("\"") && b.endsWith("\"") && b.length() >= 2) {
                    b = b.substring(1, b.length() - 1);
                }
                return b;
            }
        }
        return null;
    }

    public static MultipartResult parse(byte[] body, String boundary) {
        MultipartResult result = new MultipartResult();
        if (body == null || boundary == null || boundary.isEmpty()) {
            return result;
        }

        byte[] delim = ("--" + boundary).getBytes(StandardCharsets.ISO_8859_1);
        int pos = indexOf(body, delim, 0);
        if (pos < 0) return result;

        while (pos >= 0) {
            pos += delim.length;
            // End boundary "--boundary--"
            if (pos + 1 < body.length && body[pos] == '-' && body[pos + 1] == '-') {
                break;
            }
            // Skip CRLF after boundary
            if (pos + 1 < body.length && body[pos] == '\r' && body[pos + 1] == '\n') {
                pos += 2;
            } else if (pos < body.length && body[pos] == '\n') {
                pos += 1;
            }

            int nextBoundary = indexOf(body, delim, pos);
            if (nextBoundary < 0) break;

            // Trim trailing CRLF before next boundary
            int partEnd = nextBoundary;
            if (partEnd >= 2 && body[partEnd - 2] == '\r' && body[partEnd - 1] == '\n') {
                partEnd -= 2;
            } else if (partEnd >= 1 && body[partEnd - 1] == '\n') {
                partEnd -= 1;
            }

            int headerEnd = indexOf(body, new byte[]{'\r', '\n', '\r', '\n'}, pos);
            int sepLen = 4;
            if (headerEnd < 0 || headerEnd > partEnd) {
                headerEnd = indexOf(body, new byte[]{'\n', '\n'}, pos);
                sepLen = 2;
            }
            if (headerEnd >= 0 && headerEnd < partEnd) {
                String headersBlock = new String(body, pos, headerEnd - pos, StandardCharsets.UTF_8);
                byte[] content = Arrays.copyOfRange(body, headerEnd + sepLen, partEnd);
                handlePart(headersBlock, content, result);
            }

            pos = nextBoundary;
        }
        return result;
    }

    private static void handlePart(String headersBlock, byte[] content, MultipartResult result) {
        String name = null;
        String filename = null;
        String contentType = "application/octet-stream";

        for (String line : headersBlock.split("\\r?\\n")) {
            String lower = line.toLowerCase();
            if (lower.startsWith("content-disposition:")) {
                name = extractParam(line, "name");
                filename = extractParam(line, "filename");
            } else if (lower.startsWith("content-type:")) {
                contentType = line.substring("content-type:".length()).trim();
            }
        }

        if (name == null) return;
        if (filename != null && !filename.isEmpty()) {
            // Strip any directory path sent by older browsers
            int slash = Math.max(filename.lastIndexOf('/'), filename.lastIndexOf('\\'));
            String cleanName = slash >= 0 ? filename.substring(slash + 1) : filename;
            result.files.put(name, new FilePart(cleanName, contentType, content));
        } else {
            result.fields.put(name, new String(content, StandardCharsets.UTF_8));
        }
    }

    private static String extractParam(String header, String paramName) {
        String key = paramName + "=\"";
        int idx = 0;
        while ((idx = header.indexOf(key, idx)) >= 0) {
            if (idx == 0 || Character.isWhitespace(header.charAt(idx - 1)) || header.charAt(idx - 1) == ';') {
                int start = idx + key.length();
                int end = header.indexOf('"', start);
                return end < 0 ? null : header.substring(start, end);
            }
            idx += key.length();
        }
        return null;
    }

    private static int indexOf(byte[] haystack, byte[] needle, int from) {
        outer:
        for (int i = from; i <= haystack.length - needle.length; i++) {
            for (int j = 0; j < needle.length; j++) {
                if (haystack[i + j] != needle[j]) continue outer;
            }
            return i;
        }
        return -1;
    }
}
