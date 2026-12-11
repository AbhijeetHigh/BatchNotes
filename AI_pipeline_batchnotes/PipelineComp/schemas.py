from typing import Literal
from pydantic import BaseModel

class Result(BaseModel):
    status: Literal["verified", "mismatch", "needs_review", "unreadable"]
    score: float
    semantic: float
    keyword: float
    ocr_confidence: float
    title: str
    summary: str
    keywords: list[str]
    text: str
    diagrams: list[str]
    diagram_topic_score: float | None
