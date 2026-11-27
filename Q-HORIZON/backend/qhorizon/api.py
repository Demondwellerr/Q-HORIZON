from __future__ import annotations

import asyncio
import base64
import binascii
import json
import os
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from threading import Event, Thread
from uuid import UUID, uuid4

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerifyMismatchError
from fastapi import Depends, FastAPI, HTTPException, Query, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, StreamingResponse
from sqlalchemy import func, select, text as sql, update
from sqlalchemy.exc import IntegrityError
from starlette.concurrency import run_in_threadpool

from . import quantum, research, sweeps
from .db import Experiment, User, sessions
from .schemas import Credentials, Decode, ImageRecovery, Scramble, StateLab, Sweep, Teleport, TextRecovery

PASSWORDS = PasswordHasher()
DUMMY_HASH = PASSWORDS.hash(uuid4().hex)
JWT_COOKIE = "qhorizon_session"
SESSION_TTL = timedelta(hours=2)


def signing_key() -> str:
    key = os.environ.get("JWT_SECRET", "")
    if len(key.encode("utf-8")) < 32:
        raise RuntimeError("Configure JWT_SECRET with at least 32 bytes")
    return key


def secure_cookie() -> bool:
    return os.environ.get("COOKIE_SECURE", "true").lower() == "true"


def sign_in(response: Response, user: User):
    now = datetime.now(UTC)
    token = jwt.encode(
        {"sub": user.id, "iat": now, "exp": now + SESSION_TTL, "iss": "q-horizon"},
        signing_key(),
        algorithm="HS256",
    )
    response.set_cookie(
        JWT_COOKIE, token, max_age=int(SESSION_TTL.total_seconds()), httponly=True,
        secure=secure_cookie(), samesite="strict", path="/api",
    )
    return {"id": user.id, "email": user.email}


def authenticated_user(request: Request) -> str | None:
    scheme, _, credential = request.headers.get("Authorization", "").partition(" ")
    token = credential if scheme.lower() == "bearer" else request.cookies.get(JWT_COOKIE)
    if not token:
        return None
    try:
        claims = jwt.decode(
            token, signing_key(), algorithms=["HS256"], issuer="q-horizon",
            options={"require": ["sub", "iat", "exp"]},
        )
        return str(UUID(claims["sub"]))
    except (ValueError, jwt.InvalidTokenError):
        if scheme.lower() == "bearer":
            raise HTTPException(401, "Invalid or expired session") from None
        return None


def required_user(user: str | None = Depends(authenticated_user)) -> str:
    if not user:
        raise HTTPException(401, "Sign in to access your research history")
    return user


@asynccontextmanager
async def lifespan(app: FastAPI):
    signing_key()
    # This deployment uses one API process. Queued jobs survive restarts.
    with sessions().begin() as session:
        session.execute(
            update(Experiment).where(Experiment.status == "running")
            .values(status="failed", error="The simulator restarted before this run finished")
        )
    stop, changed = Event(), Event()
    worker = Thread(target=sweeps.work, args=(stop, changed), daemon=True)
    app.state.changed = changed
    worker.start()
    try:
        yield
    finally:
        stop.set()
        changed.set()
        await run_in_threadpool(worker.join, 10)


app = FastAPI(title="Q-Horizon", version="1.0.0", lifespan=lifespan)


@app.middleware("http")
async def response_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["Cache-Control"] = "no-store"
    response.headers["X-Content-Type-Options"] = "nosniff"
    return response


@app.exception_handler(RequestValidationError)
async def invalid_request(_request: Request, exc: RequestValidationError):
    return JSONResponse(
        status_code=422,
        content={"detail": [{"loc": error["loc"], "msg": error["msg"]} for error in exc.errors()]},
    )


@app.get("/api/health")
def health():
    with sessions()() as session:
        session.execute(sql("SELECT 1"))
    return {"status": "ok"}


@app.post("/api/auth/register", status_code=201)
def register(credentials: Credentials, response: Response):
    user = User(
        id=str(uuid4()), email=credentials.email.casefold(), password_hash=PASSWORDS.hash(credentials.password)
    )
    try:
        with sessions().begin() as session:
            session.add(user)
            return sign_in(response, user)
    except IntegrityError:
        raise HTTPException(409, "That email is already registered") from None


@app.post("/api/auth/login")
def login(credentials: Credentials, response: Response):
    with sessions().begin() as session:
        user = session.scalar(select(User).where(User.email == credentials.email.casefold()))
        try:
            PASSWORDS.verify(user.password_hash if user else DUMMY_HASH, credentials.password)
        except (VerifyMismatchError, InvalidHashError):
            raise HTTPException(401, "Email or password is incorrect") from None
        if not user:
            raise HTTPException(401, "Email or password is incorrect")
        if PASSWORDS.check_needs_rehash(user.password_hash):
            user.password_hash = PASSWORDS.hash(credentials.password)
        return sign_in(response, user)


@app.get("/api/auth/me")
def current_user(user_id: str = Depends(required_user)):
    with sessions()() as session:
        user = session.get(User, user_id)
        if not user:
            raise HTTPException(401, "Session expired")
        return {"id": user.id, "email": user.email}


@app.post("/api/auth/logout", status_code=204)
def logout():
    response = Response(status_code=204)
    response.delete_cookie(JWT_COOKIE, path="/api", secure=secure_cookie(), httponly=True, samesite="strict")
    return response


def simulation(operation, body):
    try:
        return operation(**body.model_dump(mode="json", exclude_none=True, exclude_unset=True))
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from None


@app.post("/api/lab/state")
def lab_state(body: StateLab):
    return simulation(quantum.state_lab, body)


@app.post("/api/lab/teleport")
def lab_teleport(body: Teleport):
    return simulation(quantum.teleport, body)


@app.post("/api/lab/scramble")
def lab_scramble(body: Scramble):
    return simulation(quantum.scramble, body)


@app.post("/api/lab/decode")
def lab_decode(body: Decode):
    return simulation(quantum.decode, body)


@app.post("/api/lab/text")
def lab_text(body: TextRecovery):
    return simulation(research.recover_text, body)


@app.post("/api/lab/image")
def lab_image(body: ImageRecovery):
    params = body.model_dump(mode="json", exclude_none=True, exclude_unset=True, exclude={"data"})
    data = None
    if body.data is not None:
        try:
            data = base64.b64decode(body.data, validate=True)
        except (binascii.Error, ValueError):
            raise HTTPException(422, "Image data must be valid base64") from None
    try:
        return research.recover_image(data=data, **params)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from None


def record(job: Experiment, include_result: bool = True):
    return {
        "id": job.id, "status": job.status, "progress": job.progress, "config": job.config,
        "result": job.result if include_result else None, "error": job.error,
        "created_at": job.created_at.isoformat(),
    }


@app.post("/api/experiments", status_code=202)
def start_sweep(body: Sweep, request: Request, owner: str | None = Depends(authenticated_user)):
    config = body.model_dump(mode="json", exclude_unset=True, exclude_none=True)
    with sessions().begin() as session:
        # Serialize admission so concurrent submissions cannot exceed the queue limit.
        session.execute(sql("SELECT pg_advisory_xact_lock(70411654)"))
        queued = session.scalar(select(func.count()).select_from(Experiment).where(Experiment.status == "queued"))
        if queued >= 16:
            raise HTTPException(429, "The experiment queue is full. Try again after a run completes.")
        job = Experiment(id=str(uuid4()), owner_id=owner, status="queued", progress=0.0, config=config)
        session.add(job)
        session.flush()
        response = record(job)
    request.app.state.changed.set()
    return response


@app.get("/api/experiments")
def list_sweeps(owner: str = Depends(required_user)):
    with sessions()() as session:
        jobs = session.scalars(
            select(Experiment).where(Experiment.owner_id == owner).order_by(Experiment.created_at.desc()).limit(50)
        )
        return {"experiments": [record(job, include_result=False) for job in jobs]}


def read_job(job_id: UUID, owner: str | None, include_result: bool = True):
    with sessions()() as session:
        job = session.get(Experiment, str(job_id))
        if job is None or (job.owner_id is not None and job.owner_id != owner):
            raise HTTPException(404, "Experiment not found")
        return record(job, include_result)


@app.get("/api/experiments/{job_id}")
def sweep_detail(job_id: UUID, owner: str | None = Depends(authenticated_user)):
    return read_job(job_id, owner)


@app.get("/api/experiments/{job_id}/events")
async def sweep_events(job_id: UUID, request: Request, owner: str | None = Depends(authenticated_user)):
    await run_in_threadpool(read_job, job_id, owner, False)

    async def updates():
        last_state = None
        for poll in range(1200):
            if await request.is_disconnected():
                break
            job = await run_in_threadpool(read_job, job_id, owner, False)
            state = (job["status"], job["progress"])
            if state != last_state:
                if job["status"] == "complete":
                    job = await run_in_threadpool(read_job, job_id, owner)
                yield f"data: {json.dumps(job, allow_nan=False)}\n\n"
                last_state = state
            elif poll % 20 == 0:
                yield ": heartbeat\n\n"
            if job["status"] in {"complete", "failed"}:
                break
            await asyncio.sleep(0.5)

    return StreamingResponse(updates(), media_type="text/event-stream", headers={"X-Accel-Buffering": "no"})


@app.get("/api/experiments/{job_id}/export")
def export_sweep(
    job_id: UUID, format: str = Query("json", pattern="^(json|csv)$"), owner: str | None = Depends(authenticated_user),
):
    job = read_job(job_id, owner)
    if job["status"] != "complete":
        raise HTTPException(409, "Only completed experiments can be exported")
    headers = {"Content-Disposition": f'attachment; filename="q-horizon-{job_id}.{format}"'}
    if format == "csv":
        return Response(research.experiment_csv(job["result"]), media_type="text/csv", headers=headers)
    return JSONResponse(job["result"], headers=headers)
