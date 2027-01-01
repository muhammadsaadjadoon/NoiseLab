"""HTTP API and hosting for the web app."""

from __future__ import annotations

import base64
import binascii
import re
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated, Literal

import pandas as pd
from fastapi import Depends, FastAPI, File, HTTPException, Request, Response, UploadFile
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, EmailStr, Field, field_validator
from sqlalchemy import func, select, update

from . import __version__, jobs, live
from .config import FRONTEND_DIST, MAX_UPLOAD_MB, SAMPLES
from .db import Check, Dataset, Login, Notice, Study, User
from .engine.codegen import write_script
from .engine.data import DataError, describe, read_table, split, tidy
from .security import Db, KeyUser, Me, check_password, cleared, failed, hash_password, new_key, optional_user, same_site, sign_in, sign_out, slow_down

SAMPLE_INFO = {
    "houses": {"title": "House prices", "about": "What is a house worth?", "text": "Districts of California in 1990. Nine exact numbers, and some models depend on every one of them.", "rows": 20_640, "source": "Real, US census"},
    "refunds": {"title": "Refunds", "about": "Will the bank give money back?", "text": "Complaints about banks. The newest ones are the test.", "rows": 24_000, "source": "Real, Consumer Financial Protection Bureau"},
    "deposits": {"title": "Deposits", "about": "Will the customer open a deposit?", "text": "Phone calls of a bank in Portugal.", "rows": 16_000, "source": "Real, UCI Machine Learning Repository"},
}  # fmt: skip


@asynccontextmanager
async def lifespan(_: FastAPI):
    jobs.tidy_up()
    jobs.open_pool()
    yield
    jobs.close_pool()


app = FastAPI(title="NoiseLab API", version=__version__, lifespan=lifespan, dependencies=[Depends(same_site)])


@app.exception_handler(DataError)
def data_error(_: Request, e: DataError) -> JSONResponse:
    return JSONResponse({"detail": str(e)}, 422)


# Accounts ------------------------------------------------------------------

Name = Annotated[str, Field(min_length=1, max_length=80)]
Password = Annotated[str, Field(min_length=8, max_length=200)]


class Clean(BaseModel):
    @field_validator("name", "role", mode="before", check_fields=False)
    @classmethod
    def trim(cls, v: object) -> object:
        return v.strip() if isinstance(v, str) else v


class Register(Clean):
    name: Name
    email: EmailStr
    password: Password


class SignIn(BaseModel):
    email: Annotated[str, Field(max_length=254)]
    password: Annotated[str, Field(max_length=200)]


class ProfileChange(Clean):
    name: Name | None = None
    role: Annotated[str, Field(max_length=80)] | None = None
    avatar: Annotated[str, Field(max_length=700_000)] | None = None


class PasswordChange(BaseModel):
    current: Annotated[str, Field(max_length=200)]
    new: Password


class Confirm(BaseModel):
    password: Annotated[str, Field(max_length=200)] = ""


def me_view(u: User) -> dict:
    return {"id": u.id, "name": u.name, "email": u.email, "role": u.role, "avatar": u.avatar, "guest": u.is_guest, "key": u.key_end, "since": u.created.isoformat() + "Z"}


@app.get("/api/me")
def me(user: Annotated[User | None, Depends(optional_user)]) -> dict:
    return {"user": me_view(user) if user else None}


@app.post("/api/auth/register", status_code=201)
def register(body: Register, response: Response, db: Db, user: Annotated[User | None, Depends(optional_user)]) -> dict:
    """Create an account. A guest keeps their work: the guest becomes the account."""
    email = body.email.lower()
    if db.scalar(select(User.id).where(User.email == email)):
        raise HTTPException(409, "An account with this email already exists. Sign in instead.")
    if user and user.is_guest:
        user.name, user.email, user.password, user.is_guest = body.name, email, hash_password(body.password), False
        db.commit()
        return {"user": me_view(user)}
    user = User(name=body.name, email=email, password=hash_password(body.password))
    db.add(user)
    db.commit()
    sign_in(db, user, response)
    return {"user": me_view(user)}


@app.post("/api/auth/login")
def login(body: SignIn, response: Response, db: Db) -> dict:
    email = body.email.strip().lower()
    slow_down(email)
    user = db.scalar(select(User).where(User.email == email))
    if not check_password(body.password, user.password if user else None):
        failed(email)
        raise HTTPException(401, "Email or password is not correct.")
    cleared(email)
    sign_in(db, user, response)
    return {"user": me_view(user)}


@app.post("/api/auth/guest", status_code=201)
def guest(response: Response, db: Db) -> dict:
    user = User(name="Guest", is_guest=True)
    db.add(user)
    db.commit()
    sign_in(db, user, response)
    return {"user": me_view(user)}


@app.post("/api/auth/logout", status_code=204)
def logout(request: Request, response: Response, db: Db) -> None:
    sign_out(db, request, response)


@app.patch("/api/me")
def change_profile(body: ProfileChange, user: Me, db: Db) -> dict:
    if body.name is not None:
        user.name = body.name
    if body.role is not None:
        user.role = body.role
    if body.avatar is not None:
        user.avatar = _picture(body.avatar) if body.avatar else None
    db.commit()
    return {"user": me_view(user)}


def _picture(url: str) -> str:
    m = re.fullmatch(r"data:image/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)", url)
    try:
        raw = base64.b64decode(m[2], validate=True) if m else b""
    except binascii.Error:
        raw = b""
    start = {b"\x89PNG": "png", b"\xff\xd8\xff": "jpeg", b"RIFF": "webp"}
    if not m or not any(raw.startswith(k) and v == m[1] for k, v in start.items()):
        raise HTTPException(422, "Choose a PNG, JPG or WebP picture.")
    return url


@app.post("/api/me/password", status_code=204)
def change_password(body: PasswordChange, user: Me, db: Db, request: Request, response: Response) -> None:
    """Change the password and sign out every other device."""
    key = f"password:{user.id}"
    slow_down(key)
    if not check_password(body.current, user.password):
        failed(key)
        raise HTTPException(422, "The current password is not correct.")
    user.password = hash_password(body.new)
    db.query(Login).filter(Login.user_id == user.id).delete()
    db.commit()
    sign_in(db, user, response)


@app.post("/api/me/delete", status_code=204)
def delete_account(body: Confirm, user: Me, db: Db, response: Response) -> None:
    key = f"password:{user.id}"
    slow_down(key)
    if not user.is_guest and not check_password(body.password, user.password):
        failed(key)
        raise HTTPException(422, "The password is not correct.")
    for d in db.scalars(select(Dataset.id).where(Dataset.user_id == user.id)):
        jobs.drop_dataset(d)
    for p in db.scalars(select(Study.id).where(Study.user_id == user.id)):
        jobs.drop_model(p)
    db.delete(user)
    db.commit()
    response.delete_cookie("noiselab_session", path="/")


@app.post("/api/me/key")
def make_key(user: Me, db: Db) -> dict:
    """The key is shown once. Only its hash is stored, and an older key stops working."""
    key, user.key_hash = new_key()
    user.key_end = key[-4:]
    db.commit()
    return {"key": key, "user": me_view(user)}


@app.delete("/api/me/key")
def drop_key(user: Me, db: Db) -> dict:
    user.key_hash = user.key_end = None
    db.commit()
    return {"user": me_view(user)}


# Data ----------------------------------------------------------------------


def _upload(file: UploadFile) -> tuple[str, bytes]:
    raw = file.file.read(MAX_UPLOAD_MB * 1024 * 1024 + 1)
    if len(raw) > MAX_UPLOAD_MB * 1024 * 1024:
        raise HTTPException(413, f"The file is larger than {MAX_UPLOAD_MB} MB. Keep the newest rows.")
    return Path(file.filename or "data.csv").name[:200], raw


def _store(db: Db, user: User, name: str, d: pd.DataFrame) -> dict:
    if len(d) < 600:
        raise DataError(f"The file has {len(d)} rows. At least 600 are needed.")
    info = describe(d)
    row = Dataset(id=jobs.new_id(), user_id=user.id, name=name, rows=len(d), info=info)
    d.to_parquet(jobs.file_of(row.id), index=False)
    db.add(row)
    db.commit()
    return {"id": row.id, "name": row.name, **info}


@app.get("/api/samples")
def samples() -> list[dict]:
    return [{"id": k, **v} for k, v in SAMPLE_INFO.items()]


@app.post("/api/datasets/sample/{name}", status_code=201)
def use_sample(name: Literal["houses", "refunds", "deposits"], user: Me, db: Db) -> dict:
    return _store(db, user, f"{name}.parquet", tidy(pd.read_parquet(SAMPLES / f"{name}.parquet")))


@app.post("/api/datasets", status_code=201)
def upload(file: Annotated[UploadFile, File()], user: Me, db: Db) -> dict:
    name, raw = _upload(file)
    return _store(db, user, name, read_table(name, raw))


# Studies ---------------------------------------------------------------------


class NewStudy(Clean):
    dataset_id: str
    name: Annotated[str, Field(min_length=1, max_length=120)]
    target: str
    time: str | None = None
    leave: Annotated[list[str], Field(max_length=200)] = []
    size: Literal["quick", "normal", "thorough"] = "normal"


class Rename(Clean):
    name: Annotated[str, Field(min_length=1, max_length=120)]


def _own(db: Db, user: User, study_id: str) -> Study:
    a = db.get(Study, study_id)
    if not a or a.user_id != user.id:
        raise HTTPException(404, "This study does not exist.")
    return a


def _done(db: Db, user: User, study_id: str) -> Study:
    a = _own(db, user, study_id)
    if a.status != "done":
        raise HTTPException(409, "This study is not finished.")
    return a


def _card(a: Study, file: str, used: int) -> dict:
    return {
        "id": a.id, "name": a.name, "file": file, "status": a.status, "progress": a.progress, "step": a.step, "summary": a.summary, "target": a.setup["target"], "used": used, "created": a.created.isoformat() + "Z",
    }  # fmt: skip


def _one(db: Db, a: Study) -> dict:
    used = db.scalar(select(func.coalesce(func.sum(Check.rows), 0)).where(Check.study_id == a.id))
    return _card(a, db.get(Dataset, a.dataset_id).name, used)


@app.post("/api/studies", status_code=201)
def new_study(body: NewStudy, user: Me, db: Db) -> dict:
    d = db.get(Dataset, body.dataset_id)
    if not d or d.user_id != user.id:
        raise HTTPException(404, "Upload the file again. It is no longer here.")
    setup = body.model_dump(exclude={"dataset_id", "name"}) | {"time": body.time or None}
    split(jobs.load(d.id), body.target, setup["time"], body.leave)  # problems are reported at once, before the long run starts
    a = Study(id=jobs.new_id(), user_id=user.id, dataset_id=d.id, name=body.name, setup=setup)
    db.add(a)
    db.commit()
    jobs.start(a.id)
    return _one(db, a)


def _all(db: Db, user: User) -> list[dict]:
    used = dict(db.execute(select(Check.study_id, func.sum(Check.rows)).group_by(Check.study_id)).all())
    found = db.execute(select(Study, Dataset.name).join(Dataset, Dataset.id == Study.dataset_id).where(Study.user_id == user.id).order_by(Study.created.desc())).all()
    return [_card(a, f, int(used.get(a.id, 0))) for a, f in found]


@app.get("/api/studies")
def studies(user: Me, db: Db) -> list[dict]:
    return _all(db, user)


@app.get("/api/studies/{study_id}")
def study(study_id: str, user: Me, db: Db) -> dict:
    a = _own(db, user, study_id)
    return {**_one(db, a), "setup": a.setup, "result": a.result if a.status == "done" else None}


@app.get("/api/studies/{study_id}/live")
def live_study(study_id: str, user: Me, db: Db, after: int = 0) -> dict:
    """What was measured since the last look."""
    a = _own(db, user, study_id)
    found = jobs.LIVE.get(study_id, [])[max(0, after) :]
    return {"status": a.status, "progress": a.progress, "step": a.step, "cells": found}


@app.patch("/api/studies/{study_id}")
def rename_study(study_id: str, body: Rename, user: Me, db: Db) -> dict:
    a = _own(db, user, study_id)
    a.name = body.name
    db.commit()
    return _one(db, a)


@app.post("/api/studies/{study_id}/stop", status_code=204)
def stop_study(study_id: str, user: Me, db: Db) -> None:
    if _own(db, user, study_id).status == "running":
        jobs.stop(study_id)


@app.post("/api/studies/{study_id}/rerun")
def rerun(study_id: str, user: Me, db: Db) -> dict:
    a = _own(db, user, study_id)
    if a.status == "running":
        raise HTTPException(409, "This study is already running.")
    a.status, a.progress, a.step = "running", 0, "Waiting to start"
    db.commit()
    jobs.start(a.id)
    return _one(db, a)


@app.delete("/api/studies/{study_id}", status_code=204)
def delete_study(study_id: str, user: Me, db: Db) -> None:
    a = _own(db, user, study_id)
    if a.status == "running":
        jobs.stop(study_id)
    dataset_id = a.dataset_id
    jobs.drop_model(study_id)
    db.delete(a)
    db.flush()
    if not db.scalar(select(func.count()).select_from(Study).where(Study.dataset_id == dataset_id)):
        db.delete(db.get(Dataset, dataset_id))
        jobs.drop_dataset(dataset_id)
    db.commit()


def _file(text: str, name: str, kind: str) -> PlainTextResponse:
    safe = re.sub(r"[^A-Za-z0-9_.-]+", "_", name).strip("_") or "file"
    return PlainTextResponse(text, media_type=kind, headers={"Content-Disposition": f'attachment; filename="{safe}"'})


@app.get("/api/studies/{study_id}/protected_model.py")
def script(study_id: str, user: Me, db: Db) -> PlainTextResponse:
    a = _done(db, user, study_id)
    e = jobs.kept(a.id)[0].fitted.encoder
    return _file(write_script(a.result, [n[0] for n in e.numbers], [t[0] for t in e.texts], db.get(Dataset, a.dataset_id).name), "protected_model.py", "text/x-python; charset=utf-8")


@app.get("/api/studies/{study_id}/data.csv")
def data_csv(study_id: str, user: Me, db: Db) -> PlainTextResponse:
    a = _own(db, user, study_id)
    return _file(jobs.load(a.dataset_id).to_csv(index=False), f"{a.name}.csv", "text/csv; charset=utf-8")


@app.get("/api/studies/{study_id}/measurements.csv")
def measurements_csv(study_id: str, user: Me, db: Db) -> PlainTextResponse:
    a = _done(db, user, study_id)
    r = a.result
    rows = [
        {"disturbed": part, "model": m, "protection": v, "kind": k, "level": lv, r["score"]: q["score"]["mid"], "lowest": q["score"]["low"], "highest": q["score"]["high"], r["loss"]: q["loss"], "skill_kept": left}
        for part, levels in (("inputs", r["levels"]), ("labels", r["label_levels"])) for m, vs in r[part].items() for v, ks in vs.items() for k, c in ks.items() for lv, q, left in zip(levels, c["steps"], c["kept"], strict=True)
    ]  # fmt: skip
    return _file(pd.DataFrame(rows).to_csv(index=False), f"{a.name}_measurements.csv", "text/csv; charset=utf-8")


@app.get("/api/studies/{study_id}/suspects.csv")
def suspects_csv(study_id: str, user: Me, db: Db) -> PlainTextResponse:
    """The rows whose label looks wrong, the most suspicious first. Row 1 is the first row below the header."""
    a = _done(db, user, study_id)
    rows = [{"row": q["row"], "given": q["given"], "likely": q["likely"], "sure": q["sure"], **q["values"]} for q in a.result["suspects"]["listed"]]
    return _file((pd.DataFrame(rows).map(_safe_cell) if rows else pd.DataFrame(columns=["row", "given", "likely"])).to_csv(index=False), f"{a.name}_suspects.csv", "text/csv; charset=utf-8")


# Checking and scoring new rows ---------------------------------------------


def _check(b: Check, study: str) -> dict:
    return {"id": b.id, "study_id": b.study_id, "study": study, "source": b.source, "name": b.name, "rows": b.rows, "info": b.info, "created": b.created.isoformat() + "Z"}


def _own_check(db: Db, user: User, check_id: int) -> tuple[Check, Study]:
    b = db.get(Check, check_id)
    if not b:
        raise HTTPException(404, "This check does not exist.")
    return b, _own(db, user, b.study_id)


@app.get("/api/checks")
def checks(user: Me, db: Db, study: str | None = None, take: int = 50) -> list[dict]:
    q = select(Check, Study.name).join(Study, Study.id == Check.study_id).where(Study.user_id == user.id)
    if study:
        q = q.where(Check.study_id == study)
    return [_check(b, n) for b, n in db.execute(q.order_by(Check.id.desc()).limit(min(max(1, take), 200)))]


@app.get("/api/checks/{check_id}")
def check(check_id: int, user: Me, db: Db, skip: int = 0, take: int = 50) -> dict:
    b, a = _own_check(db, user, check_id)
    d = pd.read_parquet(jobs.rows_of(b.file)).iloc[max(0, skip) :][: min(max(1, take), 200)]
    return {**_check(b, a.name), "target": a.setup["target"], "columns": list(d.columns), "rows_shown": [[None if pd.isna(v) else v for v in r] for r in d.astype(object).itertuples(index=False, name=None)]}


@app.get("/api/checks/{check_id}/rows.csv")
def check_csv(check_id: int, user: Me, db: Db) -> PlainTextResponse:
    b, a = _own_check(db, user, check_id)
    d = pd.read_parquet(jobs.rows_of(b.file))
    return _file(d.map(_safe_cell).to_csv(index=False), f"{a.name}_{b.id}.csv", "text/csv; charset=utf-8")


def _safe_cell(v: object) -> object:
    """Text that starts like a formula would be run by Excel. Negative numbers stay as they are."""
    return "'" + v if isinstance(v, str) and v[:1] in "=+-@" and not re.fullmatch(r"[-+]?[0-9.]+(e[-+]?[0-9]+)?", v, re.I) else v


@app.delete("/api/checks/{check_id}", status_code=204)
def delete_check(check_id: int, user: Me, db: Db) -> None:
    b, _ = _own_check(db, user, check_id)
    jobs.rows_of(b.file).unlink(missing_ok=True)
    db.delete(b)
    db.commit()


@app.post("/api/studies/{study_id}/check", status_code=201)
def check_file(study_id: str, file: Annotated[UploadFile, File()], user: Me, db: Db) -> dict:
    a = _done(db, user, study_id)
    name, raw = _upload(file)
    return _check(live.check(db, a, read_table(name, raw), "file", name)[0], a.name)


class Example(BaseModel):
    kind: Literal["mix", "missing", "swap", "blur"] = "mix"
    level: Annotated[float, Field(ge=0, le=1)] = 0.2


@app.post("/api/studies/{study_id}/example", status_code=201)
def check_example(study_id: str, body: Example, user: Me, db: Db) -> dict:
    a = _done(db, user, study_id)
    return _check(live.example(db, a, body.kind, body.level), a.name)


@app.get("/api/studies/{study_id}/form")
def form(study_id: str, user: Me, db: Db) -> list[dict]:
    return live.form(_done(db, user, study_id))


class OneCase(BaseModel):
    values: Annotated[dict[str, str | float | None], Field(max_length=200)]


@app.post("/api/studies/{study_id}/one")
def score_one(study_id: str, body: OneCase, user: Me, db: Db) -> dict:
    """One row from the form. Nothing is stored."""
    a = _done(db, user, study_id)
    k, _ = jobs.kept(a.id)
    d = tidy(pd.DataFrame([body.values]))
    for c in k.fitted.encoder.columns:
        if c not in d:
            d[c] = None
    return live.outputs(k.fitted, k.classes, d).iloc[0].to_dict()


class Rows(BaseModel):
    rows: Annotated[list[dict[str, str | float | bool | None]], Field(min_length=1, max_length=5000)]


@app.post("/api/v1/studies/{study_id}/check")
def check_api(study_id: str, body: Rows, user: KeyUser, db: Db) -> dict:
    """For other programs: send rows, get a verdict about the data and the predictions back."""
    a = _done(db, user, study_id)
    b, out = live.check(db, a, tidy(pd.DataFrame(body.rows)), "api", "From the API")
    return {"check": b.id, "state": b.info["guard"]["state"], "skill_left": b.info["guard"]["left"], "results": out.to_dict("records")}


# Dashboard and notices -----------------------------------------------------


@app.get("/api/overview")
def overview(user: Me, db: Db) -> dict:
    return {"studies": _all(db, user), "checks": checks(user, db, take=5)}


@app.get("/api/notices")
def notices(user: Me, db: Db) -> list[dict]:
    q = select(Notice, Study.name).outerjoin(Study, Study.id == Notice.study_id).where(Notice.user_id == user.id).order_by(Notice.id.desc()).limit(30)
    return [{"id": n.id, "study_id": n.study_id, "study": name, "kind": n.kind, "text": n.text, "seen": n.seen, "created": n.created.isoformat() + "Z"} for n, name in db.execute(q)]


@app.post("/api/notices/seen", status_code=204)
def seen(user: Me, db: Db) -> None:
    db.execute(update(Notice).where(Notice.user_id == user.id).values(seen=True))
    db.commit()


@app.get("/api/health")
def health() -> dict:
    return {"status": "ok", "version": __version__}


@app.api_route("/api/{path:path}", methods=["GET", "POST", "PUT", "PATCH", "DELETE"], include_in_schema=False)
def no_such_api(path: str) -> None:
    raise HTTPException(404, "Not found")


if FRONTEND_DIST.exists():
    app.mount("/assets", StaticFiles(directory=FRONTEND_DIST / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    def web_app(path: str) -> FileResponse:
        """Unknown paths open the app, so page links work."""
        f = (FRONTEND_DIST / path).resolve()
        inside = f.is_file() and FRONTEND_DIST.resolve() in f.parents
        return FileResponse(f if inside else FRONTEND_DIST / "index.html")
