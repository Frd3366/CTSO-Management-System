"""Client helper for CTSO WorkSpace v5.2 SSO, identity sync, and release publishing."""

import json
import threading
import time
import urllib.error
import urllib.request
from typing import Any, Dict, List, Optional, Tuple

from .config import settings

_GRANT_CACHE_TTL_SEC = 60.0
_DEGRADED_CACHE_TTL_SEC = 20.0
_grant_cache: Dict[str, Tuple[bool, float]] = {}
_grant_lock = threading.Lock()


class WorkspaceSsoError(Exception):
    def __init__(self, status_code: int, message: str, ended: bool = False):
        super().__init__(message)
        self.status_code = status_code
        self.message = message
        self.ended = ended


def _request_workspace(
    method: str,
    path: str,
    payload: Optional[Dict[str, Any]] = None,
    timeout: float = 8.0,
) -> Dict[str, Any]:
    base = settings.WORKSPACE_URL.strip().rstrip("/")
    key = settings.WORKSPACE_KEY.strip()
    if not base or not key:
        raise WorkspaceSsoError(503, "SSO CTSO WorkSpace belum dikonfigurasi di server.")

    url = f"{base}{path}"
    body = json.dumps(payload).encode("utf-8") if payload is not None else None
    headers = {"X-CTSO-Key": key}
    if body is not None:
        headers["Content-Type"] = "application/json"

    req = urllib.request.Request(url, data=body, method=method, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
            return json.loads(raw) if raw else {}
    except urllib.error.HTTPError as e:
        raw = e.read().decode("utf-8", errors="replace")
        err_json: Dict[str, Any] = {}
        try:
            err_json = json.loads(raw) if raw else {}
        except Exception:
            pass
        msg = err_json.get("error") or err_json.get("detail") or f"CTSO WorkSpace HTTP {e.code}"
        raise WorkspaceSsoError(e.code, msg, ended=bool(err_json.get("ended")))
    except (urllib.error.URLError, TimeoutError, OSError) as e:
        raise WorkspaceSsoError(503, f"CTSO WorkSpace tidak dapat dihubungi: {e}")


def exchange_sso_code(code: str) -> Dict[str, Any]:
    return _request_workspace("POST", "/api/sso/token", {"code": code, "app": settings.SSO_APP})


def _cache_set(grant: str, ok: bool, ttl: float) -> None:
    with _grant_lock:
        if len(_grant_cache) > 2000:
            _grant_cache.clear()
        _grant_cache[grant] = (ok, time.monotonic() + ttl)


def verify_sso_grant(grant: str) -> Dict[str, Any]:
    data = _request_workspace("POST", "/api/sso/verify", {"grant": grant, "app": settings.SSO_APP})
    _cache_set(grant, True, _GRANT_CACHE_TTL_SEC)
    return data


def revoke_sso_grant(grant: str) -> None:
    invalidate_grant_cache(grant)
    if not settings.sso_enabled or not grant:
        return
    try:
        _request_workspace("POST", "/api/sso/revoke", {"grant": grant}, timeout=4.0)
    except WorkspaceSsoError:
        pass


def invalidate_grant_cache(grant: str) -> None:
    if not grant:
        return
    _cache_set(grant, False, _GRANT_CACHE_TTL_SEC)


def verify_sso_grant_cached(grant: str) -> bool:
    """Validate an SSO grant with a short TTL cache so WorkSpace logout propagates <=60s."""
    if not grant or not settings.sso_enabled:
        return True
    now = time.monotonic()
    with _grant_lock:
        cached = _grant_cache.get(grant)
        if cached and cached[1] > now:
            return cached[0]

    try:
        data = _request_workspace("POST", "/api/sso/verify", {"grant": grant, "app": settings.SSO_APP}, timeout=4.0)
        role = data.get("role") or (data.get("user") or {}).get("apps", {}).get(settings.SSO_APP, "none")
        is_admin = bool((data.get("user") or {}).get("isAdmin"))
        ok = is_admin or role != "none"
        _cache_set(grant, ok, _GRANT_CACHE_TTL_SEC)
        return ok
    except WorkspaceSsoError as e:
        if e.status_code in (401, 403) or e.ended:
            _cache_set(grant, False, _GRANT_CACHE_TTL_SEC)
            return False
        prev_ok = cached[0] if cached else True
        _cache_set(grant, prev_ok, _DEGRADED_CACHE_TTL_SEC)
        return prev_ok


def pull_workspace_identities() -> Dict[str, Any]:
    """Pull v5.2 identity roster from WorkSpace (updates WorkSpace Sync status when key has app_key)."""
    return _request_workspace(
        "GET",
        f"/api/directory/identities?app={settings.SSO_APP}",
        timeout=10.0,
    )


def publish_workspace_release(version: str, title: str, items: List[str]) -> bool:
    """Best-effort publish of CMS version notes into WorkSpace /updates."""
    if not settings.sso_enabled:
        return False
    try:
        _request_workspace(
            "POST",
            "/api/releases/publish",
            {"version": version, "title": title, "items": items},
            timeout=6.0,
        )
        return True
    except WorkspaceSsoError:
        return False
