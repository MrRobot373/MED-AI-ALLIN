"""Signing a report (imaging, ECG): the password again, and the authenticator code for anyone who has turned it on."""

from __future__ import annotations

from app.core import totp
from app.core.config import get_settings
from app.core.errors import AppError
from app.core.security import decrypt_secret, verify_password
from app.models import User
from app.services.rate_limit import login_limiter


def reauthenticate(user: User, password: str | None, code: str | None) -> None:
    if not login_limiter.hit(f"sign|{user.id}", 10, 600):
        raise AppError("Too many attempts. Wait a few minutes and try again.", status_code=429)
    if not password or not verify_password(password, user.password_hash):
        raise AppError("Your password is not correct. Signing needs it.", status_code=403, code="bad_password")
    if user.mfa_enabled:
        secret = decrypt_secret(user.mfa_secret, get_settings().secret_key) if user.mfa_secret else None
        step = totp.verify(secret, (code or "").strip(), last_step=user.mfa_last_step) if secret and code else None
        if step is None:
            raise AppError("Enter the code from your authenticator app.", status_code=403, code="mfa_required")
        user.mfa_last_step = step
