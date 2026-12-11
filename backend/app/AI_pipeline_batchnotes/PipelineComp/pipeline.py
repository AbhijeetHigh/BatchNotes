import re
from functools import cache

import cv2
from sentence_transformers import SentenceTransformer

from .extract import extract
from .ocr import read_page
from .preprocess import clean,load_pages
from .schemas import Result
from .validate import decide, diagram_score, keyword, semantic

ILLEGIBLE = "[illegible]"


@cache
def _embedder():
    return SentenceTransformer("all-MiniLM-L6-v2")


def run(path: str, topic: str) -> Result:
    lines, diagrams = [], []
    for bgr in load_pages(path):
        text, dias = read_page(clean(bgr))
        lines += [l for l in text.splitlines() if l.strip()]
        diagrams += dias

    plain = [p for p in (l.replace(ILLEGIBLE, "").strip() for l in lines) if p]
    ratio = sum(l.count(ILLEGIBLE) for l in lines) / max(sum(len(l.split()) for l in lines), 1)
    emb = _embedder()
    d_score = diagram_score(topic, diagrams, emb)

    if len(plain) < 2 or ratio > 0.5:
        return Result(status="unreadable", score=0, semantic=0, keyword=0, ocr_confidence=1 - ratio,
                      title="", summary="", keywords=[], text="\n".join(lines),
                      diagrams=diagrams, diagram_topic_score=d_score)

    title, summary, kws = extract(plain, emb)
    sem, kw = semantic(topic, plain, emb), keyword(topic, kws)
    score, status = decide(sem, kw)
    return Result(status=status, score=score, semantic=sem, keyword=kw, ocr_confidence=1 - ratio,
                  title=title, summary=summary, keywords=kws, text="\n".join(lines),
                  diagrams=diagrams, diagram_topic_score=d_score)
