from __future__ import annotations

import asyncio
import functools
from contextlib import asynccontextmanager, contextmanager
from datetime import datetime
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import func, select

from app.api import (
    admin_home,
    ai,
    audit,
    auth,
    care,
    clinical_content,
    consent,
    departments,
    documents,
    ecg,
    ecg_live,
    imaging,
    integrations,
    knowledge,
    letters,
    org,
    patient_tools,
    patients,
    phone_upload,
    plan,
    queue,
    roles,
    rxlib,
    settings,
    site,
    staff_import,
    system,
    verify,
    worklist,
)
from app.api import gateway as gateway_api
from app.api import hosting as hosting_api
from app.api import platform as platform_api
from app.core import passwords
from app.core.config import PROJECT_ROOT, get_settings
from app.core.errors import AppError
from app.core.logging import configure_logging, get_logger
from app.core.security import hash_password
from app.db import hospital_session, system_session
from app.middleware import SecurityMiddleware
from app.models import Hospital, User
from app.services import branches, hospitals, runtime_config
from app.services import platform as platform_service

logger = get_logger(__name__)


@contextmanager
def startup_lock():
    """Several server processes (or machines) starting together take turns to migrate and set up the database."""
    from sqlalchemy import text

    from app.db import engine

    if engine.dialect.name == "postgresql":
        with engine.connect() as conn:
            conn.execute(text("SELECT pg_advisory_lock(7310042)"))
            try:
                yield
            finally:
                conn.execute(text("SELECT pg_advisory_unlock(7310042)"))
                conn.commit()
        return
    try:
        import fcntl
    except ImportError:  # Windows: one process per installation
        yield
        return
    path = get_settings().data_dir / ".startup.lock"
    with open(path, "w") as fh:
        fcntl.flock(fh, fcntl.LOCK_EX)
        try:
            yield
        finally:
            fcntl.flock(fh, fcntl.LOCK_UN)


def run_migrations() -> None:
    from alembic import command
    from alembic.config import Config

    cfg = Config(str(Path(__file__).resolve().parents[1] / "alembic.ini"))
    cfg.set_main_option("script_location", str(Path(__file__).resolve().parents[1] / "migrations"))
    cfg.set_main_option("sqlalchemy.url", get_settings().resolved_database_url)
    from sqlalchemy import inspect

    from app import db as app_db

    if app_db.engine.dialect.name != "sqlite" and not inspect(app_db.engine).get_table_names():
        # A new PostgreSQL database is built from the models and marked as up to date; the migrations (written for
        # SQLite installations from 0001 on) then apply to later upgrades only.
        app_db.init_db()
        command.stamp(cfg, "head")
        return
    command.upgrade(cfg, "head")


def _ensure_platform_admin(db, s) -> None:
    """The provider's first console account, from PLATFORM_ADMIN_EMAIL / PLATFORM_ADMIN_PASSWORD (if set)."""
    from app.models import PlatformUser

    if not (s.platform_admin_email and s.platform_admin_password):
        return
    if db.scalar(select(func.count()).select_from(PlatformUser)):
        return
    problems = passwords.validate(s.platform_admin_password, email=s.platform_admin_email, min_length=14)
    if problems and s.is_production:
        raise RuntimeError("PLATFORM_ADMIN_PASSWORD is not acceptable: " + " ".join(problems))
    db.add(
        PlatformUser(
            email=s.platform_admin_email.strip().lower(),
            full_name=s.platform_admin_name,
            password_hash=hash_password(s.platform_admin_password),
            must_change_password=s.is_production,
        )
    )
    db.commit()
    logger.warning("Created console (superadmin) account %s.", s.platform_admin_email)


def bootstrap() -> None:
    s = get_settings()
    db = system_session()
    try:
        primary = hospitals.ensure_primary(db)
        platform_service.ensure_default_packages(db)
        _ensure_platform_admin(db, s)
        first_install = not db.scalar(select(func.count()).select_from(User))
        hospital_ids = [h.id for h in db.scalars(select(Hospital))]
    finally:
        db.close()
    if first_install:
        if s.is_production:
            problems = passwords.validate(
                s.bootstrap_admin_password, email=s.bootstrap_admin_email, name=s.bootstrap_admin_name
            )
            if problems:
                raise RuntimeError(
                    "BOOTSTRAP_ADMIN_PASSWORD is not acceptable for a production install: " + " ".join(problems)
                )
        hdb = hospital_session(primary.id)
        try:
            hdb.add(
                User(
                    email=s.bootstrap_admin_email.lower(),
                    full_name=s.bootstrap_admin_name,
                    role=s.bootstrap_admin_role,
                    password_hash=hash_password(s.bootstrap_admin_password),
                    must_change_password=s.is_production,
                )
            )
            hdb.commit()
        finally:
            hdb.close()
        logger.warning(
            "Created first administrator %s — change the password after signing in.", s.bootstrap_admin_email
        )
    for hid in hospital_ids:
        hdb = hospital_session(hid)
        try:
            runtime_config.load(hdb)
            branches.ensure_default(hdb)
            for u in hdb.scalars(select(User)):
                branches.ensure_membership(hdb, u)
            hdb.commit()
        finally:
            hdb.close()


async def _recover_documents() -> None:
    """After a crash or power cut, documents left half-processed are processed again (one at a time)."""
    from app.services import documents

    try:
        ids = await asyncio.to_thread(documents.stuck_ids)
        for doc_id, hospital_id in ids:
            logger.info("Resuming processing of document %s", doc_id)
            await documents.process(doc_id, hospital_id)
    except Exception:
        logger.warning("Could not resume interrupted documents", exc_info=True)


async def _webhook_worker() -> None:
    """Sends queued webhook messages (and retries the ones that failed) every few seconds."""
    from app.services import integration

    def tick() -> int:
        db = system_session()  # one pass delivers every hospital's queue
        try:
            return integration.deliver_due(db)
        finally:
            db.close()

    while True:
        await asyncio.sleep(5)
        try:
            await asyncio.to_thread(tick)
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.warning("Webhook delivery pass failed", exc_info=True)


async def _ecg_worker() -> None:
    """ECG machine feeds (folders, DICOM and HL7 receivers) every 3 s, Live Assist analysis every 5 s and alert
    e-mails every 10 s (M7b)."""
    from app.services import messaging
    from app.services.ecg import feeds, live, notify

    n = 0
    while True:
        await asyncio.sleep(1)
        n += 1
        for every, job, what in (
            (3, feeds.tick, "ECG feeds"),
            (5, live.tick, "Live Assist"),
            (10, notify.deliver_due, "alert e-mail"),
            (15, functools.partial(messaging.tick, reminders=n % 300 == 0), "SMS / WhatsApp"),
        ):
            if n % every:
                continue
            try:
                await asyncio.to_thread(job)
            except asyncio.CancelledError:
                raise
            except Exception:
                logger.warning("%s pass failed", what, exc_info=True)


async def _backup_scheduler() -> None:
    """Takes the daily backup at the clinic's configured time. Checked once a minute."""
    from zoneinfo import ZoneInfo

    from app.db import engine
    from app.services import backup

    if engine.dialect.name != "sqlite":
        logger.info("Scheduled built-in backups are off: this database is backed up with its own tools (pg_dump).")
        return
    tz = ZoneInfo(get_settings().timezone)
    while True:
        await asyncio.sleep(60)
        try:

            def tick() -> None:
                # Backups cover the whole installation; until the platform console has its own settings the
                # schedule is the first hospital's.
                db = hospitals.primary_session()
                try:
                    if backup.due(db, datetime.now(tz)):
                        cfg = runtime_config.load(db).backup
                        r = backup.run_and_record(db, include_vectors=cfg.include_vectors, keep=cfg.keep, by="schedule")
                        logger.info("Scheduled backup written: %s (%d bytes)", r["file"], r["size"])
                finally:
                    db.close()

            await asyncio.to_thread(tick)
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.warning("Scheduled backup failed", exc_info=True)


def run_audit_retention() -> int:
    """Applies each hospital's audit retention setting. Returns how many entries were removed in all."""
    from app.services import audit as audit_service

    sysdb = system_session()
    try:
        ids = [h.id for h in hospitals.active(sysdb)]
    finally:
        sysdb.close()
    removed = 0
    for hid in ids:
        db = hospital_session(hid)
        try:
            removed += audit_service.apply_retention(db)
        except Exception:
            logger.warning("Audit retention failed for hospital %s", hid, exc_info=True)
        finally:
            db.close()
    return removed


async def _maintenance_loop() -> None:
    """Once a day (first run an hour after start): audit retention."""
    await asyncio.sleep(3600)
    while True:
        try:
            removed = await asyncio.to_thread(run_audit_retention)
            if removed:
                logger.info("Audit retention removed %d old entries", removed)
            from app.services.rate_limit import login_limiter

            await asyncio.to_thread(login_limiter.prune)
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.warning("Daily maintenance failed", exc_info=True)
        await asyncio.sleep(86400)


def _jobs_heartbeat() -> None:
    """The leader says it is alive (monitoring: medai_jobs_heartbeat_age_seconds)."""
    import os
    import socket

    from app.db import utcnow
    from app.models import AppSetting

    db = system_session()
    try:
        row = db.get(AppSetting, "jobs.heartbeat") or AppSetting(key="jobs.heartbeat", value={})
        row.value = {"at": utcnow().isoformat(), "host": socket.gethostname(), "pid": os.getpid()}
        db.merge(row)
        db.commit()
    finally:
        db.close()


JOBS = (_recover_documents, _backup_scheduler, _webhook_worker, _maintenance_loop, _ecg_worker)


async def run_background_jobs(check_seconds: int = 15) -> None:
    """Runs the background jobs in exactly one process of the installation (see services/leader.py): waits for the
    leader lock, starts the jobs, and stops them if the lock is lost so another process can take over."""
    from app.services import leader
    from app.services.ecg import feeds

    if leader.mode() == "off":
        logger.info("Background jobs are off in this process (BACKGROUND_JOBS=off).")
        return
    tasks: list[asyncio.Task] = []
    announced = False
    try:
        while True:
            try:
                ok = await asyncio.to_thread(leader.leadership.try_acquire)
            except Exception:
                logger.warning("Could not check the background-jobs lock", exc_info=True)
                ok = False
            if ok and not tasks:
                logger.info("This process runs the background jobs.")
                tasks = [asyncio.create_task(job()) for job in JOBS]
            if ok:
                try:
                    await asyncio.to_thread(_jobs_heartbeat)
                except Exception:
                    logger.debug("Could not write the jobs heartbeat", exc_info=True)
            elif not ok and tasks:
                logger.warning("Background jobs stopped in this process; another process takes over.")
                for t in tasks:
                    t.cancel()
                tasks = []
                feeds.stop_all()
            elif not ok and not announced:
                logger.info("Another process runs the background jobs; this one serves requests only.")
                announced = True
            await asyncio.sleep(check_seconds)
    finally:
        for t in tasks:
            t.cancel()
        feeds.stop_all()
        leader.leadership.release()


@asynccontextmanager
async def lifespan(app: FastAPI):
    s = get_settings()
    configure_logging(s.log_level)
    problems = s.production_problems()
    if problems:
        raise RuntimeError("Refusing to start in production: " + " ".join(problems))
    if s.is_production and not s.cookie_secure and not s.allow_insecure_http:
        logger.warning(
            "COOKIE_SECURE is off in production: sign-in cookies travel unencrypted. Serve the app over HTTPS "
            "(the bundled proxy does this) or set ALLOW_INSECURE_HTTP=true to accept the risk on a closed network."
        )
    s.data_dir.mkdir(parents=True, exist_ok=True)
    s.uploads_dir.mkdir(parents=True, exist_ok=True)
    with startup_lock():
        if getattr(app.state, "skip_migrations", False) is False:
            run_migrations()
        bootstrap()
    from app.db import engine as _engine

    if _engine.dialect.name != "sqlite" and not s.vector_store_url:
        logger.warning(
            "PostgreSQL without VECTOR_STORE_URL: the built-in search store works for ONE app process only. With "
            "several processes or machines, uploads will fail at random. Run a search server (Qdrant) and set "
            "VECTOR_STORE_URL (docs/OPERATIONS.md)."
        )
    supervisor: asyncio.Task | None = None
    if getattr(app.state, "skip_migrations", False) is False:
        supervisor = asyncio.create_task(run_background_jobs())
    try:
        yield
    finally:
        if supervisor is not None:
            supervisor.cancel()
            try:
                await supervisor
            except (asyncio.CancelledError, Exception):
                pass


def create_app(*, skip_migrations: bool = False) -> FastAPI:
    # The API description is for developers: not served in production, where it would map every endpoint for anyone.
    public_docs = not get_settings().is_production
    app = FastAPI(
        title="MED-AI",
        version=system.APP_VERSION,
        lifespan=lifespan,
        docs_url="/api/docs" if public_docs else None,
        openapi_url="/api/openapi.json" if public_docs else None,
        redoc_url=None,
    )
    app.state.skip_migrations = skip_migrations
    app.add_middleware(SecurityMiddleware)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=get_settings().cors_origin_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.exception_handler(AppError)
    async def app_error(_: Request, exc: AppError):
        return JSONResponse({"detail": exc.message, "code": exc.code, **exc.extra}, status_code=exc.status_code)

    @app.exception_handler(RequestValidationError)
    async def validation_error(_: Request, exc: RequestValidationError):
        msgs = []
        for e in exc.errors():
            loc = ".".join(str(x) for x in e["loc"] if x not in ("body", "query", "path"))
            msgs.append(f"{loc}: {e['msg']}" if loc else e["msg"])
        return JSONResponse({"detail": "; ".join(msgs), "code": "validation_error"}, status_code=422)

    for r in (
        auth,
        org,
        patient_tools,
        patients,
        documents,
        care,
        knowledge,
        ai,
        settings,
        system,
        audit,
        verify,
        letters,
        rxlib,
        clinical_content,
        consent,
        departments,
        roles,
        staff_import,
        admin_home,
        site,
        plan,
        queue,
        worklist,
        imaging,
        ecg,
        ecg_live,
        platform_api,
    ):
        app.include_router(r.router)
    app.include_router(ecg_live.ingest_router)
    app.include_router(gateway_api.router)  # the AI gateway (D2): gateway keys, not sign-in
    app.include_router(hosting_api.router)
    app.include_router(
        phone_upload.router
    )  # QR upload from a phone (signed 20-minute link)  # hosted installs (D1): TLS ask and provider metrics, by token
    for sub in (integrations.admin, integrations.partner, integrations.exports):
        app.include_router(sub)

    @app.get("/api/health", tags=["system"])
    def liveness():
        return {"status": "ok", "version": system.APP_VERSION}

    # Production: serve the built frontend from the same origin.
    dist = PROJECT_ROOT / "frontend" / "dist"
    if dist.exists():
        app.mount("/assets", StaticFiles(directory=dist / "assets"), name="assets")

        @app.get("/{path:path}", include_in_schema=False)
        def spa(path: str):
            if path.startswith("api/"):
                return JSONResponse({"detail": "Not found"}, status_code=404)
            target = dist / path
            if path and target.is_file() and dist in target.resolve().parents:
                return FileResponse(target)
            return FileResponse(dist / "index.html")

    return app


app = create_app()
