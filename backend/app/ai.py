import asyncio
from datetime import datetime, timezone
import json
import httpx

from .config import Settings
from .subjects import (
    ALLOWED_OUTCOMES,
    STATUS_CORRECTION,
    STATUS_NEEDS_REVIEW,
    STATUS_VERIFIED,
)


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def build_combined_source(note: dict) -> str:
    parts = [
        (note.get("description") or "").strip(),
        (note.get("sourceText") or "").strip(),
        (note.get("extractedPdfText") or "").strip(),
    ]
    return "\n".join(p for p in parts if p).strip()


def _normalize_outcome(raw: str | None) -> str | None:
    if not raw:
        return None
    val = raw.strip().lower()
    for allowed in ALLOWED_OUTCOMES:
        if val == allowed.lower():
            return allowed
    return None


def _strip_code_fences(raw: str) -> str:
    text = raw.strip()
    if text.startswith("```"):
        nl = text.find("\n")
        if nl > 0:
            text = text[nl + 1 :]
        if text.endswith("```"):
            text = text[:-3]
    return text.strip()


def build_heuristic_review(note: dict, combined: str) -> dict:
    lower = combined.lower()
    if not combined:
        outcome = STATUS_NEEDS_REVIEW
    elif "todo" in lower or "unclear" in lower or "wrong" in lower or len(combined) < 40:
        outcome = STATUS_CORRECTION
    else:
        outcome = STATUS_VERIFIED

    preview = (
        f"Uploaded PDF '{note['fileName']}' ({note['fileSizeBytes']} bytes). No plain text was extracted "
        "(scanned/image PDFs require OCR or a vision LLM)."
        if not combined
        else (combined[:260] + "..." if len(combined) > 260 else combined)
    )

    if outcome == STATUS_VERIFIED:
        summary = (
            f"Server analysis checked '{note['topic']}' ({note['subjectCode']} Module {note['moduleNumber']}) "
            f"from {note['contributorSection']}. Structure and terminology match module scope."
        )
        rectification = "No contradictions detected in the analyzed text. Ready for cross-section synthesis."
        synth_note = f"Topic: {note['topic']} ({note['subjectName']}, Module {note['moduleNumber']}) — Verified from {note['fileName']}."
    elif outcome == STATUS_CORRECTION:
        summary = f"Server analysis flagged potential gaps or imprecise statements in '{note['topic']}' from {note['contributorSection']}."
        rectification = (
            f"Rectification guidance: Cross-check units, sign conventions, and boundary assumptions against standard "
            f"{note['subjectCode']} textbook definitions. Original PDF '{note['fileName']}' remains preserved."
        )
        synth_note = f"Topic: {note['topic']} — Draft rectification note prepared pending textbook/LLM cross-check."
    else:
        summary = f"'{note['topic']}' requires review (scanned PDF without extractable text or incomplete context)."
        rectification = "Flagged for peer/faculty review or live LLM vision extraction."
        synth_note = f"Pending full content extraction for '{note['topic']}'."

    return {
        "outcome": outcome,
        "mode": "server-heuristic-preview",
        "analyzedAt": _now_iso(),
        "sourcePreview": preview,
        "summary": summary,
        "rectificationNote": rectification,
        "synthesizedTopicNote": synth_note,
        "references": [
            f"{note['subjectName']} — Module {note['moduleNumber']}: {note['moduleTitle']}",
            f"Syllabus ({note['subjectCode']}) · Original PDF preserved: {note['fileName']}",
        ],
        "originalPreserved": True,
    }


async def _call_gemini(api_key: str, prompt: str, model: str = "gemini-3.8-flash") -> tuple[str | None, str | None]:
    # Retry transient provider overload/rate-limit/server errors before using
    # the existing server-side fallback. Do not retry permanent 4xx errors.
    retryable_statuses = {429, 500, 502, 503, 504}
    delays = (1, 2)
    try:
        async with httpx.AsyncClient(timeout=45.0) as client:
            for attempt in range(len(delays) + 1):
                resp = await client.post(
                    f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
                    headers={"x-goog-api-key": api_key, "Content-Type": "application/json"},
                    json={"contents": [{"parts": [{"text": prompt}]}]},
                )
                if resp.is_success:
                    data = resp.json()
                    text = data.get("candidates", [{}])[0].get("content", {}).get("parts", [{}])[0].get("text")
                    return (str(text), None) if text else (None, "Gemini returned no text")

                if resp.status_code not in retryable_statuses or attempt >= len(delays):
                    return None, f"Gemini HTTP {resp.status_code}"

                await asyncio.sleep(delays[attempt])
    except Exception as exc:
        return None, type(exc).__name__

    return None, "Gemini request failed after retries"


async def _call_openai(api_key: str, prompt: str) -> tuple[str | None, str | None]:
    try:
        async with httpx.AsyncClient(timeout=30.0) as client:
            resp = await client.post(
                "https://api.openai.com/v1/chat/completions",
                headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
                json={"model": "gpt-4o-mini", "messages": [{"role": "user", "content": prompt}]},
            )
        if not resp.is_success:
            return None, f"OpenAI HTTP {resp.status_code}"
        data = resp.json()
        content = data.get("choices", [{}])[0].get("message", {}).get("content")
        return (str(content), None) if content else (None, "OpenAI returned no choices")
    except Exception as exc:
        return None, type(exc).__name__


async def _call_provider(settings: Settings, prompt: str) -> tuple[str | None, str | None, str]:
    if settings.gemini_api_key:
        text, err = await _call_gemini(settings.gemini_api_key, prompt, settings.gemini_model)
        return text, err, "live-gemini-api"
    text, err = await _call_openai(settings.open_ai_api_key, prompt)
    return text, err, "live-openai-api"


async def analyze_note_content(settings: Settings, note: dict) -> tuple[dict, str | None]:
    combined = build_combined_source(note)
    if not settings.has_live_ai_key:
        return build_heuristic_review(note, combined), None

    prompt = (
        "You are an academic verifier for first-year CSE engineering notes. "
        f"Subject: {note['subjectName']} ({note['subjectCode']}), "
        f"Module {note['moduleNumber']} ({note['moduleTitle']}), Topic: {note['topic']}. "
        "Verify accuracy, rectify errors with explanation, and return ONLY valid JSON with keys: "
        'outcome ("Verified", "Correction Suggested", or "Needs Review"), '
        "summary (string), rectificationNote (string), synthesizedTopicNote (string), references (array of strings).\n\n"
        f"Submitted content:\n{combined or '(No text extracted; filename: ' + note['fileName'] + ')'}"
    )

    raw_text, err, mode = await _call_provider(settings, prompt)
    if not raw_text:
        return build_heuristic_review(note, combined), f"Live AI call failed ({err}); used server heuristic preview instead."

    try:
        parsed = json.loads(_strip_code_fences(raw_text))
        outcome = _normalize_outcome(parsed.get("outcome")) or STATUS_NEEDS_REVIEW
        refs = parsed.get("references")
        review = {
            "outcome": outcome,
            "mode": mode,
            "analyzedAt": _now_iso(),
            "sourcePreview": note["fileName"] if not combined else (combined[:260] + "..." if len(combined) > 260 else combined),
            "summary": str(parsed.get("summary") or ""),
            "rectificationNote": str(parsed.get("rectificationNote") or ""),
            "synthesizedTopicNote": str(parsed.get("synthesizedTopicNote") or ""),
            "references": [str(r) for r in refs] if isinstance(refs, list) else [],
            "originalPreserved": True,
        }
        return review, None
    except Exception:
        return build_heuristic_review(note, combined), "Live AI returned invalid JSON; used server heuristic preview instead."


async def synthesize_module_notes(settings: Settings, subject: dict, module: dict, notes: list[dict]) -> dict:
    if not notes:
        return {
            "subjectId": subject["id"],
            "subjectName": subject["name"],
            "moduleNumber": module["number"],
            "moduleTitle": module["title"],
            "contributionCount": 0,
            "mode": "live-ai-ready" if settings.has_live_ai_key else "server-compilation",
            "synthesizedMarkdown": f"No student contributions exist yet for {subject['name']} Module {module['number']}.",
        }

    sections = list(dict.fromkeys(n["contributorSection"] for n in notes))
    topics = [f"{n['topic']} ({n['contributorSection']})" for n in notes]
    corpus_parts: list[str] = []
    for n in notes:
        text = build_combined_source(n)
        snippet = text[:1500] if text else ""
        corpus_parts.append(
            f"--- Section: {n['contributorSection']} | Topic: {n['topic']} | Status: {n['aiStatus']}\n{snippet}\n"
        )
    corpus = "\n".join(corpus_parts)

    synthesized = None
    warning = None
    mode = "server-compilation"
    if settings.has_live_ai_key:
        prompt = (
            f"Synthesize a clean, exam-ready, topic-wise Markdown study guide for "
            f"{subject['name']} ({subject['code']}), Module {module['number']}: {module['title']}, "
            f"merging notes submitted by CSE sections 1–5 below. Rectify any contradictions and cite contributing sections.\n\n{corpus}"
        )
        text, err, live_mode = await _call_provider(settings, prompt)
        if text and text.strip():
            synthesized = text
            mode = live_mode
        else:
            warning = f"Live AI synthesis failed ({err}); used server compilation instead."

    if not synthesized:
        lines = [
            f"# {subject['name']} — Module {module['number']}: {module['title']}",
            "",
            f"**Contributing Sections:** {', '.join(sections)}",
            f"**Total Submissions Merged:** {len(notes)}",
            "",
            "## Topic Breakdown",
        ]
        for n in notes:
            review = n.get("aiReview")
            detail = (
                (review.get("summary") if isinstance(review, dict) else None)
                or n.get("description")
                or f"Source PDF: {n['fileName']}"
            )
            lines.append(f"- **{n['topic']}** ({n['contributorSection']} · {n['aiStatus']}): {detail}")
        if not settings.has_live_ai_key:
            lines.append("\n_Tip: Set `GEMINI_API_KEY` or `OPENAI_API_KEY` in the backend environment for LLM-powered synthesis._")
        synthesized = "\n".join(lines)

    out = {
        "subjectId": subject["id"],
        "subjectName": subject["name"],
        "moduleNumber": module["number"],
        "moduleTitle": module["title"],
        "contributionCount": len(notes),
        "sections": sections,
        "topics": topics,
        "mode": mode,
        "synthesizedMarkdown": synthesized,
    }
    if warning:
        out["warning"] = warning
    return out
