"""Studies run in the background. Files stay in the storage folder and are removed with their study."""

from __future__ import annotations

import datetime as dt
import logging
import secrets
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sqlalchemy import delete, select, update

from .config import GUEST_DAYS, STORAGE
from .db import Check, Dataset, Login, Notice, SessionLocal, Study, User, now
from .engine.data import DataError, tidy
from .engine.study import Kept, run

log = logging.getLogger("noiselab")
FILES = STORAGE / "files"
FILES.mkdir(parents=True, exist_ok=True)
_pool: ThreadPoolExecutor | None = None


LIVE: dict[str, list[dict]] = {}  # what running studies have measured so far, for the live page
_stop: set[str] = set()


class Stopped(Exception):
    """The study was deleted while it was running."""


def stop(study_id: str) -> None:
    _stop.add(study_id)


def open_pool() -> None:
    global _pool
    _pool = ThreadPoolExecutor(max_workers=1, thread_name_prefix="study")


def close_pool() -> None:
    if _pool:
        _pool.shutdown(wait=False, cancel_futures=True)


def new_id() -> str:
    return secrets.token_hex(8)


def file_of(dataset_id: str) -> Path:
    return FILES / f"{dataset_id}.parquet"


def model_of(study_id: str) -> Path:
    return FILES / f"{study_id}.model"


def rows_of(name: str) -> Path:
    return FILES / f"{name}.rows"


def load(dataset_id: str) -> pd.DataFrame:
    f = file_of(dataset_id)
    if not f.exists():
        raise DataError("The file behind this study is gone. Upload it again.")
    return tidy(pd.read_parquet(f))


@lru_cache(maxsize=4)
def _kept(path: str, stamp: float) -> tuple[Kept, np.ndarray]:
    return joblib.load(path)  # only files that this app wrote itself


def kept(study_id: str) -> tuple[Kept, np.ndarray]:
    """The model in use, and the rows of the final test in their order."""
    f = model_of(study_id)
    if not f.exists():
        raise DataError("The model of this study is gone. Start the study again.")
    try:
        return _kept(str(f), f.stat().st_mtime)
    except Exception as e:  # made by another version of scikit-learn
        raise DataError("The stored model does not fit the installed packages. Start the study again.") from e


def start(study_id: str) -> None:
    assert _pool, "the server has not started"
    _pool.submit(_run, study_id)


def _run(study_id: str) -> None:
    def save(**values) -> None:
        with SessionLocal() as db:
            if not db.execute(update(Study).where(Study.id == study_id).values(**values)).rowcount:
                raise Stopped
            db.commit()

    try:
        with SessionLocal() as db:
            a = db.get(Study, study_id)
            if not a:
                return
            dataset_id, s = a.dataset_id, a.setup
        LIVE[study_id] = []
        r, k, test = run(load(dataset_id), s, lambda p, text: save(progress=p, step=text), LIVE[study_id].append, lambda: study_id in _stop)
        joblib.dump((k, test), model_of(study_id), compress=3)
        m, v = r["best"]["m"], r["best"]["v"]
        before, after, at = r["inputs"][m]["plain"]["mix"], r["inputs"][m][v]["mix"], r["levels"].index(0.2)
        summary = {
            "target": r["target"], "task": r["task"], "score": r["score"], "base": r["base"], "best": r["best"], "clean": after["steps"][0]["score"]["mid"], "plain_clean": before["steps"][0]["score"]["mid"],
            "at20": after["steps"][at]["score"]["mid"], "plain_at20": before["steps"][at]["score"]["mid"], "kept": {k: r["inputs"][k]["plain"]["mix"]["kept"] for k in r["inputs"]}, "kept_best": after["kept"], "levels": r["levels"],
            "weak": r["columns"][0]["name"] if r["columns"] else None, "suspects": r["suspects"]["count"], "rows": r["suspects"]["rows"], "gain": r["gain"]["noisy"],
        }  # fmt: skip
        save(status="done", progress=100, step="Finished", result=r, summary=summary)
        tell(study_id, "done", f"With 20% noise, {r['score']} is {summary['at20']:.3f} instead of {summary['plain_at20']:.3f} without protection.")
    except Stopped:
        model_of(study_id).unlink(missing_ok=True)
    except InterruptedError:
        _fail(study_id, "You stopped this study. Start it again when you are ready.", quiet=True)
    except DataError as e:
        _fail(study_id, str(e)[:300])
    except Exception:
        log.exception("Study %s failed", study_id)
        _fail(study_id, "Something in this file could not be processed. Check the target and time columns, then start the study again.")
    finally:
        LIVE.pop(study_id, None)
        _stop.discard(study_id)


def tell(study_id: str, kind: str, text: str) -> None:
    with SessionLocal() as db:
        a = db.get(Study, study_id)
        if a:
            db.add(Notice(user_id=a.user_id, study_id=a.id, kind=kind, text=text[:300]))
            db.commit()


def _fail(study_id: str, text: str, quiet: bool = False) -> None:
    with SessionLocal() as db:
        db.execute(update(Study).where(Study.id == study_id).values(status="failed", step=text))
        db.commit()
    if not quiet:
        tell(study_id, "failed", text)


def drop_dataset(dataset_id: str) -> None:
    file_of(dataset_id).unlink(missing_ok=True)


def drop_model(study_id: str) -> None:
    """Removes the model and everything it has scored. Call this before the study leaves the database."""
    with SessionLocal() as db:
        for name in db.scalars(select(Check.file).where(Check.study_id == study_id)):
            rows_of(name).unlink(missing_ok=True)
    model_of(study_id).unlink(missing_ok=True)


def tidy_up() -> None:
    """On start: close interrupted runs, remove old guests, expired logins and unused files."""
    with SessionLocal() as db:
        db.execute(update(Study).where(Study.status == "running").values(status="failed", step="The server stopped during this run. Start it again."))
        db.execute(delete(Login).where(Login.expires < now()))
        db.execute(delete(User).where(User.is_guest, User.created < now() - dt.timedelta(days=GUEST_DAYS)))
        db.execute(delete(Dataset).where(Dataset.id.not_in(select(Study.dataset_id)), Dataset.created < now() - dt.timedelta(days=1)))
        db.commit()
        known = {*(f"{i}.parquet" for i in db.scalars(select(Dataset.id))), *(f"{i}.model" for i in db.scalars(select(Study.id))), *(f"{i}.rows" for i in db.scalars(select(Check.file)))}
    for f in FILES.iterdir():
        if f.suffix in {".parquet", ".model", ".rows"} and f.name not in known:
            f.unlink(missing_ok=True)
