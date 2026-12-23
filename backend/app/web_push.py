import base64
import json
import logging
import os
import threading
from typing import Iterable, Optional

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec
from sqlalchemy.orm import Session

from .database import SessionLocal
from .models import PermissionModel, UserModel

logger = logging.getLogger("cms.web_push")

VAPID_ROLE_KEY = "webpush_vapid"
SUBS_ROLE_KEY = "webpush_subscriptions"
VAPID_SUBJECT = os.getenv("VAPID_SUBJECT", "mailto:admin@ctso.net")


def _b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _generate_vapid_keys() -> dict:
    private_key = ec.generate_private_key(ec.SECP256R1())
    priv_pem = private_key.private_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PrivateFormat.PKCS8,
        encryption_algorithm=serialization.NoEncryption(),
    ).decode("ascii")
    pub_bytes = private_key.public_key().public_bytes(
        encoding=serialization.Encoding.X962,
        format=serialization.PublicFormat.UncompressedPoint,
    )
    return {
        "privateKeyPem": priv_pem,
        "publicKey": _b64url(pub_bytes),
    }


def get_or_create_vapid_keys(db: Session) -> dict:
    env_pub = (os.getenv("VAPID_PUBLIC_KEY") or "").strip()
    env_priv = (os.getenv("VAPID_PRIVATE_KEY") or "").strip()
    if env_pub and env_priv:
        return {"publicKey": env_pub, "privateKeyPem": env_priv}

    row = db.query(PermissionModel).filter(PermissionModel.role == VAPID_ROLE_KEY).first()
    if row and row.permissions_json:
        try:
            parsed = json.loads(row.permissions_json)
            if parsed.get("publicKey") and parsed.get("privateKeyPem"):
                return parsed
        except Exception:
            pass

    keys = _generate_vapid_keys()
    if row:
        row.permissions_json = json.dumps(keys)
    else:
        db.add(PermissionModel(role=VAPID_ROLE_KEY, permissions_json=json.dumps(keys)))
    db.commit()
    return keys


def _load_subscriptions(db: Session) -> dict:
    row = db.query(PermissionModel).filter(PermissionModel.role == SUBS_ROLE_KEY).first()
    if row and row.permissions_json:
        try:
            data = json.loads(row.permissions_json)
            if isinstance(data, dict):
                return data
        except Exception:
            pass
    return {}


def _save_subscriptions(db: Session, subs: dict) -> None:
    row = db.query(PermissionModel).filter(PermissionModel.role == SUBS_ROLE_KEY).first()
    raw = json.dumps(subs)
    if row:
        row.permissions_json = raw
    else:
        db.add(PermissionModel(role=SUBS_ROLE_KEY, permissions_json=raw))
    db.commit()


def upsert_subscription(db: Session, user: UserModel, subscription: dict) -> bool:
    endpoint = (subscription.get("endpoint") or "").strip()
    keys = subscription.get("keys") or {}
    p256dh = (keys.get("p256dh") or "").strip()
    auth = (keys.get("auth") or "").strip()
    if not endpoint or not p256dh or not auth:
        return False

    subs = _load_subscriptions(db)
    subs[endpoint] = {
        "subscription": {
            "endpoint": endpoint,
            "keys": {"p256dh": p256dh, "auth": auth},
        },
        "userId": user.id,
        "employeeId": user.employee_id or "",
        "userName": user.name or "",
        "role": user.role or "Employee",
    }
    _save_subscriptions(db, subs)
    return True


def remove_subscription(db: Session, endpoint: str) -> None:
    clean = (endpoint or "").strip()
    if not clean:
        return
    subs = _load_subscriptions(db)
    if clean in subs:
        del subs[clean]
        _save_subscriptions(db, subs)


def _matches_target(entry: dict, target_set: set[str]) -> bool:
    for field in ("userId", "employeeId", "userName"):
        val = (entry.get(field) or "").strip().lower()
        if val and val in target_set:
            return True
    return False


def send_web_push(
    db: Session,
    title: str,
    body: str,
    url: str = "/cms/dashboard",
    tag: Optional[str] = None,
    target_identities: Optional[Iterable[Optional[str]]] = None,
    broadcast: bool = False,
) -> None:
    """Dispatch Web Push notifications asynchronously so API latency is unaffected."""
    try:
        from pywebpush import webpush, WebPushException
    except ImportError:
        logger.debug("pywebpush not installed; skipping web push")
        return

    keys = get_or_create_vapid_keys(db)
    subs = _load_subscriptions(db)
    if not subs:
        return

    target_set = {
        str(x).strip().lower()
        for x in (target_identities or [])
        if x and str(x).strip()
    }
    if not broadcast and not target_set:
        return

    matched = [
        (ep, entry["subscription"])
        for ep, entry in subs.items()
        if broadcast or _matches_target(entry, target_set)
    ]
    if not matched:
        return

    payload_str = json.dumps({
        "title": title,
        "body": body,
        "url": url,
        "tag": tag or f"cms-{title[:24]}",
    })
    vapid_priv = keys["privateKeyPem"]

    def _worker():
        expired: list[str] = []
        for ep, sub_info in matched:
            try:
                webpush(
                    subscription_info=sub_info,
                    data=payload_str,
                    vapid_private_key=vapid_priv,
                    vapid_claims={"sub": VAPID_SUBJECT},
                    ttl=86400,
                )
            except WebPushException as exc:
                status_code = getattr(getattr(exc, "response", None), "status_code", None)
                if status_code in (404, 410):
                    expired.append(ep)
                else:
                    logger.warning("WebPush failed (%s) for %s: %s", status_code, ep[:48], exc)
            except Exception as exc:
                logger.warning("WebPush error for %s: %s", ep[:48], exc)

        if expired:
            cleanup_db = SessionLocal()
            try:
                cur = _load_subscriptions(cleanup_db)
                changed = False
                for ep in expired:
                    if ep in cur:
                        del cur[ep]
                        changed = True
                if changed:
                    _save_subscriptions(cleanup_db, cur)
            except Exception:
                pass
            finally:
                cleanup_db.close()

    threading.Thread(target=_worker, daemon=True).start()
