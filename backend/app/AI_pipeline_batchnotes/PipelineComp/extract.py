from functools import cache

import pytextrank
import spacy
from keybert import KeyBERT

@cache
def _nlp():
    nlp= spacy.load("en_core_web_sm")
    nlp.add_pipe("textrank")
    return nlp

def extract(lines, embedder):
    #lines -> title+ summary +keywords
    text = "/n".join(lines)
    title = lines[0]
    doc = _nlp()(text)
    summary =" ".join(s.text for s in doc._.textrank.summary(limit_sentences=3)) or text[:300]
    kws = KeyBERT(model=embedder).extract_keywords(
        text, keyphrase_ngram_range=(1,2), stop_words="english", top_n=8
    )
    return title, summary, [k for k,_ in kws]
