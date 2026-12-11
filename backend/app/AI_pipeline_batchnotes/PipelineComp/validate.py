from functools import cache

from PIL import Image

def semantic(topic, lines, embedder, size=4, k=3):
    # Mean of the top-k chunk similarities to the topic
    from sentence_transformers import util

    chucks =[" ".join(lines[i:i + size]) for i in range(0,len(lines),size)]
    sims = util.cos_sim(embedder.encode(topic), embedder.encode(chucks))[0]
    return float(sims.topk(min(k,len(chucks))).values.mean())

def keyword(topic, kws):
    # Typo-tolerant: how well each topic word fuzzy-matches some extracted keyword (OCR misspells)
    from rapidfuzz import fuzz

    words = [w for w in topic.lower().split() if len(w) > 2]
    if not words or not kws:
        return 0.0
    return sum(max(fuzz.partial_ratio(w, k.lower()) for k in kws) for w in words)/(100*len(words))


def diagram_score(topic, descriptions, embedder):
    """Best similarity between the topic and any LLM diagram description. Informational only."""
    if not descriptions:
        return None
    from sentence_transformers import util

    return float(util.cos_sim(embedder.encode(topic), embedder.encode(descriptions)).max())


def decide(sem, kw):
    score = 0.7*sem + 0.3*kw
    status ="verified" if score >= 0.45 else "mismatch" if score < 0.25 else "needs_review"
    return score,  status
