from datetime import datetime, timedelta, timezone
import json
import re
import threading

from cryptography.x509 import load_pem_x509_certificate
import httpx
import jwt

from .config import MIN_AGE, Settings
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
    if student.get("role") in ("faculty", "super_admin", "teacher") or student.get("skipProfileCompletion"):
        return False
    return (
        not student.get("profileCompleted")
        or not str(student.get("studentId", "")).strip()
        or student.get("section") not in SECTIONS
    )


def needs_age_confirmation(student: dict | None, min_age: int = MIN_AGE) -> bool:
    if not student:
        return True
    return int(student.get("ageConfirmedMin") or 0) < min_age


def apply_age_status(student: dict, min_age: int = MIN_AGE) -> dict:
    confirmed_min = int(student.get("ageConfirmedMin") or 0)
    student["ageConfirmedMin"] = confirmed_min
    student["ageConfirmed"] = confirmed_min >= min_age
    student["minAge"] = min_age
    return student


def extract_provider(claims: dict) -> str:
    fb = claims.get("firebase")
    if isinstance(fb, dict) and fb.get("sign_in_provider") == "google.com":
        return "google"
    return "password"


class FirebaseDeletionConfigError(RuntimeError):
    """Raised when no server-side Firebase deletion credential is configured."""


class FirebaseDeletionError(RuntimeError):
    """Raised when Firebase Auth rejects or fails user deletion."""

    def __init__(self, status_code: int, message: str) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.message = message


def is_fresh_auth(
    claims: dict,
    max_age_seconds: int = 300,
    now_ts: float | None = None,
) -> tuple[bool, int, str]:
    """Ensure the Firebase ID token reflects a recent sign-in or re-authentication."""
    auth_time = claims.get("auth_time")
    if isinstance(auth_time, bool) or not isinstance(auth_time, (int, float)):
        return False, 401, "Recent authentication timestamp is missing. Please sign in again."
    current_ts = datetime.now(timezone.utc).timestamp() if now_ts is None else now_ts
    if (current_ts - float(auth_time)) > max_age_seconds:
        return (
            False,
            403,
            "Recent sign-in required. Please re-authenticate within the last 5 minutes and try again.",
        )
    return True, 200, ""


def has_firebase_delete_config(cfg: Settings) -> bool:
    return bool(cfg.firebase_service_account_json or cfg.firebase_web_api_key)


def has_firebase_admin_config(cfg: Settings) -> bool:
    return bool(cfg.firebase_service_account_json)


def _extract_identity_toolkit_error(resp: httpx.Response) -> str:
    try:
        payload = resp.json()
        err = payload.get("error") if isinstance(payload, dict) else None
        if isinstance(err, dict):
            return str(err.get("message") or "").strip()
    except Exception:
        pass
    return ""


async def _fetch_service_account_access_token(
    client: httpx.AsyncClient,
    service_account: dict,
) -> str:
    client_email = str(service_account.get("client_email") or "").strip()
    private_key = str(service_account.get("private_key") or "").strip()
    token_uri = str(service_account.get("token_uri") or "https://oauth2.googleapis.com/token").strip()
    if not client_email or not private_key:
        raise FirebaseDeletionConfigError("Service account JSON is missing client_email or private_key.")

    now = int(datetime.now(timezone.utc).timestamp())
    assertion = jwt.encode(
        {
            "iss": client_email,
            "sub": client_email,
            "aud": token_uri,
            "scope": "https://www.googleapis.com/auth/identitytoolkit",
            "iat": now,
            "exp": now + 300,
        },
        private_key,
        algorithm="RS256",
    )
    resp = await client.post(
        token_uri,
        data={
            "grant_type": "urn:ietf:params:oauth:grant-type:jwt-bearer",
            "assertion": assertion,
        },
    )
    if not resp.is_success:
        raise FirebaseDeletionError(502, f"Google OAuth token exchange failed ({resp.status_code}).")
    access_token = str(resp.json().get("access_token") or "").strip()
    if not access_token:
        raise FirebaseDeletionError(502, "Google OAuth token response did not contain an access token.")
    return access_token


async def _service_account_session(
    cfg: Settings,
    client: httpx.AsyncClient,
) -> tuple[str, str]:
    try:
        service_account = json.loads(cfg.firebase_service_account_json)
    except json.JSONDecodeError as exc:
        raise FirebaseDeletionConfigError("FIREBASE_SERVICE_ACCOUNT_JSON is not valid JSON.") from exc
    if not isinstance(service_account, dict):
        raise FirebaseDeletionConfigError("FIREBASE_SERVICE_ACCOUNT_JSON must be a JSON object.")

    project_id = cfg.firebase_project_id or str(service_account.get("project_id") or "").strip()
    if not project_id:
        raise FirebaseDeletionConfigError("Firebase project ID is missing for Firebase admin API access.")

    access_token = await _fetch_service_account_access_token(client, service_account)
    return project_id, access_token


async def set_firebase_user_disabled(
    cfg: Settings,
    uid: str,
    disabled: bool,
    transport: httpx.AsyncBaseTransport | None = None,
) -> None:
    """Disable or enable a Firebase Auth user via Identity Toolkit Admin REST."""
    if not has_firebase_admin_config(cfg):
        raise FirebaseDeletionConfigError(
            "Firebase service-account credentials (FIREBASE_SERVICE_ACCOUNT_JSON) are required to disable or enable accounts."
        )

    async with httpx.AsyncClient(timeout=20.0, transport=transport) as client:
        project_id, access_token = await _service_account_session(cfg, client)
        resp = await client.post(
            f"https://identitytoolkit.googleapis.com/v1/projects/{project_id}/accounts:update",
            headers={"Authorization": f"Bearer {access_token}"},
            json={"localId": uid, "disableUser": disabled},
        )
        if resp.is_success:
            return
        err_msg = _extract_identity_toolkit_error(resp)
        if "USER_NOT_FOUND" in err_msg or resp.status_code == 404:
            raise FirebaseDeletionError(404, "Firebase user account was not found.")
        raise FirebaseDeletionError(502, f"Firebase user update failed ({err_msg or resp.status_code}).")


async def delete_firebase_user(
    cfg: Settings,
    uid: str,
    raw_id_token: str = "",
    transport: httpx.AsyncBaseTransport | None = None,
) -> None:
    """Delete the Firebase Auth user via service-account Admin REST or user idToken REST."""
    if not has_firebase_delete_config(cfg):
        raise FirebaseDeletionConfigError(
            "Server-side Firebase deletion is not configured (set FIREBASE_SERVICE_ACCOUNT_JSON or FIREBASE_WEB_API_KEY)."
        )

    async with httpx.AsyncClient(timeout=20.0, transport=transport) as client:
        if cfg.firebase_service_account_json:
            project_id, access_token = await _service_account_session(cfg, client)
            resp = await client.post(
                f"https://identitytoolkit.googleapis.com/v1/projects/{project_id}/accounts:delete",
                headers={"Authorization": f"Bearer {access_token}"},
                json={"localId": uid},
            )
            if resp.is_success:
                return
            err_msg = _extract_identity_toolkit_error(resp)
            if "USER_NOT_FOUND" in err_msg or resp.status_code == 404:
                return
            raise FirebaseDeletionError(502, f"Firebase user deletion failed ({err_msg or resp.status_code}).")

        if not raw_id_token:
            raise FirebaseDeletionError(401, "Missing Firebase ID token for account deletion.")
        resp = await client.post(
            "https://identitytoolkit.googleapis.com/v1/accounts:delete",
            params={"key": cfg.firebase_web_api_key},
            json={"idToken": raw_id_token},
        )
        if resp.is_success:
            return
        err_msg = _extract_identity_toolkit_error(resp)
        if "USER_NOT_FOUND" in err_msg:
            return
        if "CREDENTIAL_TOO_OLD_LOGIN_AGAIN" in err_msg:
            raise FirebaseDeletionError(
                403,
                "Recent sign-in required by Firebase. Please re-authenticate and retry account deletion.",
            )
        raise FirebaseDeletionError(502, f"Firebase user deletion failed ({err_msg or resp.status_code}).")
