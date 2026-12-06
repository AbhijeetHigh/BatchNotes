from datetime import datetime, timedelta, timezone
import re
import threading

from cryptography.x509 import load_pem_x509_certificate
import httpx
import jwt

from .subjects import SECTIONS

FIREBASE_CERTS_URL = (
    "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com"
)
_MAX_AGE_RE = re.compile(r"max-age=(\d+)")


class FirebaseVerifier:
    """Verifies Firebase RS256 ID tokens using Google's cached X.509 certificates."""

    def __init__(self, project_id: str, fixed_keys: dict[str, object] | None = None) -> None:
        self.project_id = project_id
        self.fixed_keys = fixed_keys
        self._lock = threading.Lock()
        self._keys: dict[str, object] = {}
        self._expires_at = datetime.min.replace(tzinfo=timezone.utc)
        self._last_fetch = datetime.min.replace(tzinfo=timezone.utc)

    def _get_keys(self, force_refresh: bool = False) -> dict[str, object]:
        if self.fixed_keys is not None:
            return self.fixed_keys
        now = datetime.now(timezone.utc)
        with self._lock:
            expired = not self._keys or now >= self._expires_at
            can_refresh = force_refresh and (now - self._last_fetch) >= timedelta(seconds=60)
            if not expired and not can_refresh:
                return self._keys

            try:
                resp = httpx.get(FIREBASE_CERTS_URL, timeout=10.0)
                if resp.status_code == 200:
                    raw = resp.json()
                    parsed = {
                        kid: load_pem_x509_certificate(pem.encode("utf-8")).public_key()
                        for kid, pem in raw.items()
                        if isinstance(pem, str)
                    }
                    if parsed:
                        self._keys = parsed
                        self._last_fetch = now
                        match = _MAX_AGE_RE.search(resp.headers.get("cache-control", ""))
                        max_age = max(60, int(match.group(1))) if match else 3600
                        self._expires_at = now + timedelta(seconds=max_age)
            except Exception as exc:
                print(f"Failed to refresh Firebase public keys: {exc}")
            return self._keys

    def verify(self, token: str) -> dict | None:
        if not self.project_id or not token or not token.strip():
            return None
        try:
            header = jwt.get_unverified_header(token)
        except jwt.PyJWTError:
            return None
        if header.get("alg") != "RS256" or not header.get("kid"):
            return None

        kid = header["kid"]
        keys = self._get_keys(force_refresh=False)
        key = keys.get(kid)
        if key is None and self.fixed_keys is None:
            keys = self._get_keys(force_refresh=True)
            key = keys.get(kid)
        if key is None:
            return None

        try:
            claims = jwt.decode(
                token,
                key=key,
                algorithms=["RS256"],
                audience=self.project_id,
                issuer=f"https://securetoken.google.com/{self.project_id}",
                options={"require": ["exp", "iat", "sub"]},
                leeway=60,
            )
        except jwt.PyJWTError:
            return None

        if not str(claims.get("sub", "")).strip():
            return None
        return claims


def needs_profile_completion(student: dict | None) -> bool:
    if not student:
        return True
    return (
        not student.get("profileCompleted")
        or not str(student.get("studentId", "")).strip()
        or student.get("section") not in SECTIONS
    )


def extract_provider(claims: dict) -> str:
    fb = claims.get("firebase")
    if isinstance(fb, dict) and fb.get("sign_in_provider") == "google.com":
        return "google"
    return "password"
