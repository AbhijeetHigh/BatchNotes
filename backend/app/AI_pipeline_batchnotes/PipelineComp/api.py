import os
import shutil
import tempfile

from fastapi import FastAPI, Form, HTTPException, UploadFile

from .pipeline import run
from .schemas import Result

app = FastAPI()
ALLOWED =(".pdf", ".png", ".jpg", ".jpeg")

@app.post("/analyze", response_model=Result)
def analyze(file: UploadFile, topic: str =Form(...)):
    ext = os.path.splitext(file.filename or "")[1].lower()
    if ext not in ALLOWED:
        raise HTTPException(415, f"allowed: {ALLOWED}")
    with tempfile.NamedTemporaryFile(suffix=ext, delete=False) as f:
        shutil.copyfileobj(file.file, f)
        try:
            return run(f.name, topic)
        finally:
            try:
                os.remove(f.name)
            except OSError:
                pass
