"""Operator commands for a running installation.

    python -m app.cli audit-verify                 check the audit log's tamper-evident chain
    python -m app.cli rotate-secret OLD NEW        re-encrypt stored secrets under a new APP_SECRET_KEY
    python -m app.cli encrypt-existing             encrypt uploads written before DATA_ENCRYPTION_KEY was set
    python -m app.cli unlock EMAIL                 clear a lockout
    python -m app.cli reset-mfa EMAIL              remove a person's two-step verification
    python -m app.cli create-admin EMAIL NAME      create an administrator (password asked for)
    python -m app.cli create-platform-admin EMAIL NAME   create a MED-AI console (superadmin) account

On an installation with more than one hospital, commands about people take --hospital CODE.

Other command groups (backup, restore, licence, status) are added by their modules below.
"""

from __future__ import annotations

import argparse
import copy
import getpass
import sys

from sqlalchemy import func, select
from sqlalchemy.exc import OperationalError

from app.core import passwords
from app.core.config import get_settings
from app.core.security import decrypt_secret, encrypt_secret, hash_password
from app.db import hospital_session, system_session
from app.models import Hospital, HospitalSetting, User
from app.services import audit
from app.services.runtime_config import SECRET_FIELDS


def _hospitals() -> list[Hospital]:
    db = system_session()
    try:
        return list(db.scalars(select(Hospital).order_by(Hospital.created_at)))
    finally:
        db.close()


def _hospital_db(args):
    """A session for the hospital named by --hospital, or the only hospital. None (after a message) otherwise."""
    rows = _hospitals()
    code = (getattr(args, "hospital", None) or "").strip().upper()
    if code:
        rows = [h for h in rows if h.code.upper() == code]
        if not rows:
            print(f"No hospital with code {code}.", file=sys.stderr)
            return None
    if not rows:
        print("The installation has no hospital yet. Start the application once first.", file=sys.stderr)
        return None
    if len(rows) > 1:
        print("This installation has several hospitals: add --hospital CODE.", file=sys.stderr)
        return None
    return hospital_session(rows[0].id)


def cmd_audit_verify(args) -> int:
    """Each hospital keeps its own chain; all of them are checked. ``--anchor ID:HASH`` (with ``--hospital`` when
    there are several) also proves nothing up to that entry changed."""
    worst = 0
    rows = _hospitals()
    if getattr(args, "hospital", None):
        rows = [h for h in rows if h.code.upper() == args.hospital.upper()]
    for h in rows:
        db = hospital_session(h.id)
        try:
            r = audit.verify_chain(db, anchor=getattr(args, "anchor", None))
            a = audit.anchor(db)
        finally:
            db.close()
        print(f"[{h.code}] {r.message}" if len(rows) > 1 else r.message)
        if a["line"]:
            print(f"Anchor (keep a copy somewhere the database administrator cannot change): {a['line']}")
        if r.unchained:
            print(f"{r.unchained} older entries pre-date the chain.")
        if not r.ok:
            worst = 2
    return worst


def cmd_rotate_secret(args) -> int:
    old, new = args.old, args.new
    if len(new) < 32:
        print("The new secret must be at least 32 characters.", file=sys.stderr)
        return 1
    db = system_session()
    try:
        n = 0
        for row in db.scalars(select(HospitalSetting).where(HospitalSetting.key == "runtime")):
            data = copy.deepcopy(row.value)
            for section, field in SECRET_FIELDS:
                token = (data.get(section) or {}).get(field)
                if token:
                    plain = decrypt_secret(token, old)
                    if plain is None:
                        print(
                            f"Cannot decrypt {section}.{field} with the old secret — nothing was changed.",
                            file=sys.stderr,
                        )
                        return 1
                    data[section][field] = encrypt_secret(plain, new)
                    n += 1
            row.value = data
        for u in db.scalars(select(User).where(User.mfa_secret.is_not(None))):
            plain = decrypt_secret(u.mfa_secret, old)
            if plain is None:
                print(
                    f"Cannot decrypt the two-step secret of {u.email} with the old secret — nothing was changed.",
                    file=sys.stderr,
                )
                db.rollback()
                return 1
            u.mfa_secret = encrypt_secret(plain, new)
            n += 1
        db.commit()
    finally:
        db.close()
    print(
        f"Re-encrypted {n} secret(s). Now set APP_SECRET_KEY to the new value and restart. Everyone is signed out on restart only if you also clear sessions."
    )
    return 0


def cmd_encrypt_existing(_args) -> int:
    from app.core import storage

    done, skipped = storage.encrypt_existing()
    print(f"Encrypted {done} file(s); {skipped} were already encrypted.")
    return 0


def _find(db, email: str) -> User | None:
    return db.scalars(select(User).where(func.lower(User.email) == email.strip().lower())).first()


def cmd_unlock(args) -> int:
    db = _hospital_db(args)
    if db is None:
        return 1
    try:
        u = _find(db, args.email)
        if u is None:
            print("No such user.", file=sys.stderr)
            return 1
        u.failed_attempts, u.locked_until = 0, None
        db.commit()
        audit.record(
            db, None, "user.unlock", f"Unlocked {u.email} from the command line", entity_type="user", entity_id=u.id
        )
    finally:
        db.close()
    print("Unlocked.")
    return 0


def cmd_reset_mfa(args) -> int:
    db = _hospital_db(args)
    if db is None:
        return 1
    try:
        u = _find(db, args.email)
        if u is None:
            print("No such user.", file=sys.stderr)
            return 1
        u.mfa_enabled, u.mfa_secret, u.mfa_recovery, u.mfa_last_step = False, None, [], None
        for s in list(u.sessions):
            db.delete(s)
        db.commit()
        audit.record(
            db,
            None,
            "user.mfa_reset",
            f"Reset two-step verification for {u.email} from the command line",
            entity_type="user",
            entity_id=u.id,
        )
    finally:
        db.close()
    print("Two-step verification removed; the person must enrol again at next sign-in.")
    return 0


def cmd_create_admin(args) -> int:
    pw = args.password or getpass.getpass("Password: ")
    problems = passwords.validate(pw, email=args.email, name=args.name)
    if problems:
        print("\n".join(problems), file=sys.stderr)
        return 1
    db = _hospital_db(args)
    if db is None:
        return 1
    try:
        if _find(db, args.email):
            print("A user with that email already exists.", file=sys.stderr)
            return 1
        u = User(
            email=args.email.lower(),
            full_name=args.name,
            role="admin",
            password_hash=hash_password(pw),
            must_change_password=True,
        )
        db.add(u)
        db.commit()
        audit.record(
            db,
            None,
            "user.create",
            f"Created administrator {u.email} from the command line",
            entity_type="user",
            entity_id=u.id,
        )
    finally:
        db.close()
    print("Created. The person will be asked to choose a new password at first sign-in.")
    return 0


def cmd_create_platform_admin(args) -> int:
    """The MED-AI provider's console account (superadmin)."""
    from app.models import PlatformUser

    pw = args.password or getpass.getpass("Password: ")
    problems = passwords.validate(pw, email=args.email, name=args.name, min_length=14)
    if problems:
        print("\n".join(problems), file=sys.stderr)
        return 1
    db = system_session()
    try:
        email = args.email.strip().lower()
        if db.scalars(select(PlatformUser).where(func.lower(PlatformUser.email) == email)).first():
            print("A console account with that email already exists.", file=sys.stderr)
            return 1
        db.add(
            PlatformUser(email=email, full_name=args.name, password_hash=hash_password(pw), must_change_password=True)
        )
        db.commit()
        from app.services import platform

        platform.record(db, None, "platform.user_created", f"Created console account {email} from the command line")
    finally:
        db.close()
    print("Created. Sign in at /platform; you will be asked to choose a new password and set up two-step verification.")
    return 0


COMMANDS: dict[str, tuple] = {}


def command(name: str, help_: str, *arguments: tuple[tuple, dict]):
    def deco(fn):
        COMMANDS[name] = (fn, help_, arguments)
        return fn

    return deco


command(
    "audit-verify",
    "check the audit log's tamper-evident chain",
    (("--anchor",), {"default": None, "help": "an anchor line ID:HASH recorded earlier"}),
    (("--hospital",), {"default": None, "help": "hospital code (when there is more than one)"}),
)(cmd_audit_verify)
command("rotate-secret", "re-encrypt stored secrets under a new APP_SECRET_KEY", (("old",), {}), (("new",), {}))(
    cmd_rotate_secret
)
command("encrypt-existing", "encrypt uploads written before DATA_ENCRYPTION_KEY was set")(cmd_encrypt_existing)
_HOSPITAL = (("--hospital",), {"default": None, "help": "hospital code (when there is more than one)"})
command("unlock", "clear a lockout", (("email",), {}), _HOSPITAL)(cmd_unlock)
command("reset-mfa", "remove a person's two-step verification", (("email",), {}), _HOSPITAL)(cmd_reset_mfa)
command(
    "create-admin",
    "create an administrator",
    (("email",), {}),
    (("name",), {}),
    (("--password",), {"default": None}),
    _HOSPITAL,
)(cmd_create_admin)
command(
    "create-platform-admin",
    "create a MED-AI console (superadmin) account",
    (("email",), {}),
    (("name",), {}),
    (("--password",), {"default": None}),
)(cmd_create_platform_admin)


def _drop_root() -> None:
    """Inside the container `docker compose exec` runs as root. Anything written as root (a backup, a database file)
    could not then be read by the application itself, so operator commands always run as the application's user."""
    import os

    if getattr(os, "geteuid", lambda: 1)() != 0:
        return
    try:
        import pwd

        u = pwd.getpwnam("medai")
    except (ImportError, KeyError):
        return  # not the container: whoever runs the command is trusted to know what they are doing
    os.setgroups([])
    os.setgid(u.pw_gid)
    os.setuid(u.pw_uid)
    os.environ["HOME"] = u.pw_dir


def main(argv: list[str] | None = None) -> int:
    _drop_root()
    # Command groups register themselves on import. When run as `python -m app.cli` this file is `__main__`;
    # make the same module answer to its real name so that they register into this table, not a second copy.
    sys.modules.setdefault("app.cli", sys.modules[__name__])
    for mod in ("app.services.backup_cli", "app.services.ecg.live_cli"):
        __import__(mod)
    ap = argparse.ArgumentParser(
        prog="python -m app.cli", description=__doc__, formatter_class=argparse.RawTextHelpFormatter
    )
    sub = ap.add_subparsers(dest="cmd", required=True)
    for name, (_fn, help_, arguments) in COMMANDS.items():
        sp = sub.add_parser(name, help=help_)
        for a, kw in arguments:
            sp.add_argument(*a, **kw)
    args = ap.parse_args(argv)
    get_settings().data_dir.mkdir(parents=True, exist_ok=True)
    try:
        return COMMANDS[args.cmd][0](args)
    except OperationalError as exc:
        if "no such table" in str(exc) or "unable to open database" in str(exc):
            print(
                "The database has not been set up yet. Start the application once so that it can create it, then run this again.",
                file=sys.stderr,
            )
            return 3
        raise


if __name__ == "__main__":
    sys.exit(main())
