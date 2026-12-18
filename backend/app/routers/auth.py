from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from .. import models, schemas
from ..database import get_db
from ..deps import get_current_user
from ..security import verify_password, hash_password
from ..tenancy import ORG_IDS, current_org

router = APIRouter(prefix="/api/auth", tags=["auth"])

# The admin and the Bioinfo Head are single, shared accounts: they sign in through NGS
# and get a session in every organization. The CMC rows for these two roles remain only
# as that session's identity (so history stays attached) and cannot be signed into directly.
SHARED_ROLES = ("admin", "bioinfo_head")
SHARED_HOME_ORG = ORG_IDS[0]

# Roles that may open the VSWarehouse token monitor.
VSW_ROLES = ("admin", "primary_team", "primary_head", "bioinfo_head")


# Password sign-in is switched off: the Onco Tracker is the only login (see routers/sso.py).
# These stay as endpoints, answering "gone", so an old client gets a clear message and the
# seeded accounts' passwords can no longer be used to get in.
_LOGIN_GONE = "Password sign-in is disabled. Sign in through the Onco Tracker."


@router.post("/portal-login", include_in_schema=False)
def portal_login(payload: schemas.LoginRequest):
    raise HTTPException(status.HTTP_410_GONE, _LOGIN_GONE)


@router.post("/login", include_in_schema=False)
def login(payload: schemas.LoginRequest):
    raise HTTPException(status.HTTP_410_GONE, _LOGIN_GONE)


@router.get("/me", response_model=schemas.UserOut)
def me(user: models.User = Depends(get_current_user)):
    return schemas.UserOut.model_validate(user)


@router.patch("/password")
def change_password(
    payload: schemas.ChangePasswordRequest,
    user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not verify_password(payload.old_password, user.password_hash):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Current password is incorrect")
    user.password_hash = hash_password(payload.new_password)
    db.commit()
    return {"ok": True}
