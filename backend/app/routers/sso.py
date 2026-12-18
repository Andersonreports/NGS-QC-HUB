"""Sign-in hand-off from the Onco Tracker.

The tracker is the one place people log in. When someone opens "Germline QC Hub" there,
it signs a short-lived token (HMAC-SHA256 with QC_HUB_SSO_SECRET, audience "qc-hub") and
sends the browser here. We check it, find or create that person's Hub account, and start
a normal Hub session, so they land inside the Hub without a second login.

Token: base64url(JSON payload) + "." + base64url(HMAC). Payload: sub, name, role, aud, exp.
"""
import base64
import hashlib
import hmac
import json
import os
import secrets
import time

from fastapi import APIRouter, HTTPException, Query, status
from fastapi.responses import HTMLResponse, RedirectResponse

from .. import models, schemas
from ..database import SessionLocal
from ..security import create_access_token, hash_password
from ..tenancy import current_org

router = APIRouter(tags=["sso"])

AUDIENCE = "qc-hub"
DEFAULT_ORG = "ngs"  # tokens from before the tracker sent a lab mean Anderson

# Tracker access role -> Hub workflow role, for each lab (the Hub's NGS = Anderson, CMC = Ranipet).
# A role only opens the lab it belongs to; the admin opens both.
ROLE_MAPS = {
    "ngs": {
        "admin": "bioinfo_head",
        "and-bioinfo-lead": "primary_head",
        "and-bioinfo": "primary_head",  # older stored value, same as lead
        "and-bioinfo-primary": "primary_team",
        "qc-wetlab": "wetlab",
    },
    "cmc": {
        "admin": "bioinfo_head",
        "cmc-lead": "primary_head",
        "cmc-primary": "primary_team",
        "cmc-wetlab": "wetlab",
    },
}

# When a person holds several tracker roles, the most powerful one wins.
_PRIORITY = ("bioinfo_head", "primary_head", "primary_team", "wetlab")

# Signatures already used, so a token copied out of the address bar or a log cannot be
# replayed inside its 60 seconds.
_used: dict[str, float] = {}


def _secret() -> str:
    return os.environ.get("QC_HUB_SSO_SECRET", "").strip()


def _b64d(s: str) -> bytes:
    return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))


def verify_token(token: str) -> dict:
    """The token's payload, or HTTPException if it is forged, expired or not for the Hub."""
    secret = _secret()
    if not secret:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Single sign-in is not configured on the QC Hub.")
    try:
        body, sig = token.split(".", 1)
        expected = hmac.new(secret.encode(), body.encode(), hashlib.sha256).digest()
        if not hmac.compare_digest(expected, _b64d(sig)):
            raise ValueError("bad signature")
        payload = json.loads(_b64d(body))
    except Exception:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid sign-in link.")
    now = time.time()
    if payload.get("aud") != AUDIENCE or payload.get("exp", 0) < now:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "This sign-in link has expired. Open the QC Hub from the tracker again.")
    for k in [k for k, exp in _used.items() if exp < now]:
        _used.pop(k, None)
    if sig in _used:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "This sign-in link was already used. Open the QC Hub from the tracker again.")
    _used[sig] = payload["exp"]
    return payload


def hub_role_for(tracker_role: str, org: str = DEFAULT_ORG) -> str | None:
    role_map = ROLE_MAPS.get(org, {})
    parts = [p.strip() for p in str(tracker_role or "").replace(";", ",").split(",")]
    mapped = {role_map[p] for p in parts if p in role_map}
    for r in _PRIORITY:
        if r in mapped:
            return r
    return None


VSW_ROLES = ("admin", "primary_team", "primary_head", "bioinfo_head")


def _tracker_url() -> str:
    return os.environ.get("TRACKER_URL", "").strip().rstrip("/")


# Where in the tracker each lab's Hub / VSWarehouse Monitor is entered.
TRACKER_ENTRY = {
    ("ngs", "hub"): "/germline-qc/",
    ("cmc", "hub"): "/germline-qc-cmc/",
    ("ngs", "vsw"): "/vsw-ngs/",
    ("cmc", "vsw"): "/vsw-cmc/",
}


@router.get("/tracker-login", include_in_schema=False)
def tracker_login(org: str = DEFAULT_ORG, dest: str = "hub"):
    """The Hub has no sign-in page of its own: anyone without a session is sent to the tracker,
    which asks them to log in if needed and then hands them straight back through /sso."""
    base = _tracker_url()
    if not base:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "TRACKER_URL is not set on the QC Hub.")
    entry = TRACKER_ENTRY.get((org, dest)) or TRACKER_ENTRY[(DEFAULT_ORG, "hub")]
    return RedirectResponse(f"{base}{entry}", headers={"Cache-Control": "no-store"})


@router.get("/tracker-home", include_in_schema=False)
def tracker_home():
    """Where Sign out goes: the tracker's own home."""
    base = _tracker_url()
    if not base:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "TRACKER_URL is not set on the QC Hub.")
    return RedirectResponse(f"{base}/", headers={"Cache-Control": "no-store"})


def _page(token: str, user: dict, dest: str, org: str) -> str:
    # The session is kept in sessionStorage (same keys the Hub's login writes: a lab suffix,
    # and "_vsw" for the VSWarehouse Monitor), so a small page on this origin stores it and
    # moves on; the token never sits in the address bar.
    sfx = "" if org == DEFAULT_ORG else f"_{org}"
    data = json.dumps({"t": token, "u": user, "d": dest, "s": sfx,
                       "v": user.get("role") in VSW_ROLES}).replace("<", "\\u003c")
    return (
        "<!doctype html><meta charset=utf-8><title>Signing in\u2026</title>"
        "<p style='font-family:sans-serif'>Signing in to the QC Hub\u2026</p>"
        f"<script>var s={data};sessionStorage.setItem('ngsqc_token'+s.s,s.t);"
        "sessionStorage.setItem('ngsqc_user'+s.s,JSON.stringify(s.u));"
        "sessionStorage.removeItem('ngsqc_acting_role'+s.s);"
        # VSWarehouse keeps its own copy of the session for the roles allowed to open it.
        "if(s.v){sessionStorage.setItem('ngsqc_token'+s.s+'_vsw',s.t);sessionStorage.setItem('ngsqc_user'+s.s+'_vsw',JSON.stringify(s.u));}"
        "location.replace(s.d);</script>"
    )


@router.get("/sso", include_in_schema=False)
def sso(t: str = Query(..., min_length=10)):
    payload = verify_token(t)
    org = payload.get("org") or DEFAULT_ORG
    if org not in ROLE_MAPS:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Unknown lab in the sign-in link.")
    to_vsw = payload.get("dest") == "vsw"
    role = hub_role_for(payload.get("role"), org)
    username = str(payload.get("sub") or "").strip().lower()
    if not role or not username:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Your tracker role does not have access to the Germline QC Hub.")

    if to_vsw and role not in VSW_ROLES:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Your role does not have access to the VSWarehouse Monitor.")

    org_token = current_org.set(org)
    db = SessionLocal()
    try:
        login = f"sso.{username}"
        full_name = (payload.get("name") or "").strip() or username
        user = db.query(models.User).filter(models.User.username == login).first()
        if user is None:
            # No usable password: this account can only be entered through the tracker.
            user = models.User(username=login, full_name=full_name, role=role,
                               password_hash=hash_password(secrets.token_urlsafe(32)))
            db.add(user)
        else:
            if not user.is_active:
                raise HTTPException(status.HTTP_403_FORBIDDEN, "This account has been disabled in the QC Hub.")
            # The tracker is the source of truth for name and role.
            user.role, user.full_name = role, full_name
        db.commit()
        db.refresh(user)
        user.real_role = user.role
        out = schemas.UserOut.model_validate(user).model_dump()
        token = create_access_token(user.id, org)
    finally:
        db.close()
        current_org.reset(org_token)
    return HTMLResponse(_page(token, out, f"/{org}/vswarehouse" if to_vsw else f"/{org}", org), headers={"Cache-Control": "no-store"})
