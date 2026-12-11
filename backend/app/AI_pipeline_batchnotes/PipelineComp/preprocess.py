import cv2
import fitz
import numpy as np

def load_pages(path: str, dpi: int =200) -> list[np.ndarray]:
    # pdf/img -> list of BGR page img
    if path.lower().endswith(".pdf"):
        pages=[]
        with fitz.open(path) as doc:
            for p in doc:
                pix = p.get_pixmap(dpi=dpi, alpha=False)
                img = np.frombuffer(pix.samples,np.uint8).reshape(pix.height,pix.width,3)
                pages.append(cv2.cvtColor(img, cv2.COLOR_RGB2BGR))
        return pages
    img = cv2.imread(path)
    if img is None:
        raise ValueError(f"cannot read image: {path}")
    return [img]

def _deskew(g, ink):
    #Pick the angle whose row-ink profile is most peaky (text lines line up)
    small = cv2.resize(ink, None, fx=0.25, fy=0.25)
    h, w =small.shape

    def score(a):
        M = cv2.getRotationMatrix2D((w/2, h/2), a, 1)
        return cv2.warpAffine(g, M,(w, h)).sum(1).astype(float).var()

    best =max(np.arange(-5, 5.5, 0.5), key=score)
    if score(best) <= score(0):  # blank or already straight: leave it
        return g
    H, W = g.shape
    M = cv2.getRotationMatrix2D((W / 2, H / 2), float(best), 1)
    return cv2.warpAffine(g, M, (W, H), borderValue=255)

def clean(bgr):
    """BGR page -> gray page with shadows flattened and tilt fixed."""
    g = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
    paper = cv2.medianBlur(cv2.dilate(g, np.ones((7, 7), np.uint8)), 21)
    g = 255 - cv2.absdiff(g, paper)  # paper -> white, ink -> dark
    ink = cv2.adaptiveThreshold(g, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY_INV, 31, 15)
    return _deskew(g, ink)


