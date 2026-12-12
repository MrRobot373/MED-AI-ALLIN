"""Outgoing e-mail through the hospital's own mail server (Settings → E-mail). The first part of the messaging
gateway: critical ECG e-mails use it. The password is stored encrypted with the other settings secrets."""

from __future__ import annotations

import smtplib
import ssl
from email.message import EmailMessage

from app.services.runtime_config import MailConfig


class MailError(RuntimeError):
    pass


def message(cfg: MailConfig, to: list[str], subject: str, body: str) -> EmailMessage:
    m = EmailMessage()
    m["Subject"], m["From"], m["To"] = subject, cfg.sender, ", ".join(to)
    m.set_content(body)
    return m


def send(cfg: MailConfig, msg: EmailMessage, timeout: float = 15.0) -> None:
    """Send one message. Raises MailError with a reason a person can act on."""
    if not cfg.enabled or not cfg.host:
        raise MailError("E-mail is not set up (Settings → E-mail).")
    try:
        if cfg.security == "ssl":
            s = smtplib.SMTP_SSL(cfg.host, cfg.port, timeout=timeout, context=ssl.create_default_context())
        else:
            s = smtplib.SMTP(cfg.host, cfg.port, timeout=timeout)
        with s:
            if cfg.security == "starttls":
                s.starttls(context=ssl.create_default_context())
            if cfg.username:
                s.login(cfg.username, cfg.password or "")
            s.send_message(msg)
    except smtplib.SMTPAuthenticationError:
        raise MailError("The mail server refused the user name or password.") from None
    except (OSError, smtplib.SMTPException) as exc:
        raise MailError(f"Could not send through {cfg.host}:{cfg.port}: {exc}"[:300]) from None


# Tests replace this to capture messages instead of sending them.
sender = send
