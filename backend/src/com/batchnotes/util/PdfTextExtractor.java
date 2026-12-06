package com.batchnotes.util;

import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.Inflater;

/**
 * Lightweight pure-Java PDF text extractor supporting uncompressed and FlateDecode streams.
 */
public final class PdfTextExtractor {

    private static final int MAX_EXTRACTED_CHARS = 12000;
    private static final Pattern PAREN_TEXT = Pattern.compile("\\(([^()\\\\]*(?:\\\\.[^()\\\\]*)*)\\)\\s*(?:Tj|'|\\\")");
    private static final Pattern TJ_ARRAY = Pattern.compile("\\[(.*?)\\]\\s*TJ", Pattern.DOTALL);
    private static final Pattern INNER_PAREN = Pattern.compile("\\(([^()\\\\]*(?:\\\\.[^()\\\\]*)*)\\)");

    private PdfTextExtractor() {}

    public static String extractText(byte[] pdfBytes) {
        if (pdfBytes == null || pdfBytes.length == 0) return "";

        String raw = new String(pdfBytes, StandardCharsets.ISO_8859_1);
        StringBuilder extracted = new StringBuilder();

        // 1. Scan all stream ... endstream blocks
        int idx = 0;
        while (idx < raw.length() && extracted.length() < MAX_EXTRACTED_CHARS) {
            int streamStart = raw.indexOf("stream", idx);
            if (streamStart < 0) break;

            boolean validBefore = streamStart == 0
                    || Character.isWhitespace(raw.charAt(streamStart - 1))
                    || raw.charAt(streamStart - 1) == '>';
            int afterKeyword = streamStart + 6;
            boolean validAfter = afterKeyword < raw.length()
                    && (raw.charAt(afterKeyword) == '\r' || raw.charAt(afterKeyword) == '\n');
            if (!validBefore || !validAfter) {
                idx = afterKeyword;
                continue;
            }

            int dictStart = Math.max(0, streamStart - 300);
            String dict = raw.substring(dictStart, streamStart);
            boolean flate = dict.contains("/FlateDecode");

            int dataStart = afterKeyword;
            if (dataStart < raw.length() && raw.charAt(dataStart) == '\r') dataStart++;
            if (dataStart < raw.length() && raw.charAt(dataStart) == '\n') dataStart++;

            int streamEnd = raw.indexOf("endstream", dataStart);
            if (streamEnd < 0) break;

            int dataEnd = streamEnd;
            while (dataEnd > dataStart && (raw.charAt(dataEnd - 1) == '\n' || raw.charAt(dataEnd - 1) == '\r')) {
                dataEnd--;
            }

            if (dataEnd > dataStart) {
                byte[] slice = Arrays.copyOfRange(pdfBytes, dataStart, dataEnd);
                String content = flate ? inflate(slice) : new String(slice, StandardCharsets.ISO_8859_1);
                if (!content.isEmpty()) {
                    extractOperators(content, extracted);
                }
            }

            idx = streamEnd + 9;
        }

        // Fallback if no streams matched (e.g., plain text inside raw PDF body)
        if (extracted.isEmpty()) {
            extractOperators(raw, extracted);
        }

        String cleaned = extracted.toString().replaceAll("\\s+", " ").trim();
        if (cleaned.length() > MAX_EXTRACTED_CHARS) {
            cleaned = cleaned.substring(0, MAX_EXTRACTED_CHARS);
        }
        return cleaned;
    }

    private static String inflate(byte[] compressed) {
        Inflater inflater = new Inflater();
        try {
            inflater.setInput(compressed);
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[4096];
            int guard = 0;
            while (!inflater.finished() && guard++ < 512) {
                int count = inflater.inflate(buf);
                if (count == 0) {
                    if (inflater.needsInput() || inflater.needsDictionary()) break;
                } else {
                    out.write(buf, 0, count);
                }
            }
            return out.toString(StandardCharsets.ISO_8859_1);
        } catch (Exception e) {
            return "";
        } finally {
            inflater.end();
        }
    }

    private static void extractOperators(String content, StringBuilder out) {
        Matcher m1 = PAREN_TEXT.matcher(content);
        while (m1.find() && out.length() < MAX_EXTRACTED_CHARS) {
            String t = unescapePdfString(m1.group(1));
            if (!t.isBlank()) out.append(t).append(' ');
        }
        Matcher m2 = TJ_ARRAY.matcher(content);
        while (m2.find() && out.length() < MAX_EXTRACTED_CHARS) {
            Matcher inner = INNER_PAREN.matcher(m2.group(1));
            while (inner.find() && out.length() < MAX_EXTRACTED_CHARS) {
                String t = unescapePdfString(inner.group(1));
                if (!t.isBlank()) out.append(t);
            }
            out.append(' ');
        }
    }

    private static String unescapePdfString(String s) {
        return s.replace("\\(", "(")
                .replace("\\)", ")")
                .replace("\\\\", "\\")
                .replace("\\n", "\n")
                .replace("\\r", " ")
                .replace("\\t", " ");
    }
}
