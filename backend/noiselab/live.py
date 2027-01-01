"""New rows: first the data are checked, then the protected model scores them."""

from __future__ import annotations

import numpy as np
import pandas as pd
from sqlalchemy.orm import Session

from . import jobs
from .db import Check, Study
from .engine import guard
from .engine.data import DataError, show
from .engine.measure import score
from .engine.models import Fitted
from .engine.noise import KINDS, Noise

MAX_ROWS = 50_000


def outputs(f: Fitted, classes: list[str], d: pd.DataFrame) -> pd.DataFrame:
    """The prediction, and for classes how sure the model is."""
    s = f.predict(d)
    if f.task == "number":
        return pd.DataFrame({"prediction": s})
    out = pd.DataFrame({"prediction": [classes[i] for i in s.argmax(1)]})
    for i, c in enumerate(classes):
        if f.task != "binary" or i == 1:
            out[f"chance of {c}"] = s[:, i].astype(float)
    return out


def check(db: Session, a: Study, d: pd.DataFrame, source: str, name: str) -> tuple[Check, pd.DataFrame]:
    if not 0 < len(d) <= MAX_ROWS:
        raise DataError(f"Send between 1 and {MAX_ROWS:,} rows at a time.")
    k, _ = jobs.kept(a.id)
    f = k.fitted
    for c in f.encoder.columns:
        if c not in d:
            raise DataError(f"The column “{c}” is missing. The file needs the same columns as the training data.")
    out, target = outputs(f, k.classes, d), a.setup["target"]
    info: dict = {"guard": guard.check(k.profile, d), "score": a.result["score"]}
    if target in d:  # the file already holds the truth, so the expectation can be compared with it
        at = d[target].notna().to_numpy()
        y = pd.to_numeric(d.loc[at, target], errors="coerce").to_numpy(float) if f.task == "number" else d.loc[at, target].map(lambda v: k.classes.index(show(v)) if show(v) in k.classes else -1).to_numpy(int)
        fine = np.isfinite(y) if f.task == "number" else y >= 0
        if fine.sum() >= 30 and len(np.unique(y[fine])) > 1:
            info["real"], info["known"] = score(f.task, y[fine], f.predict(d)[at][fine]), int(fine.sum())
            info["plain"] = score(f.task, y[fine], k.plain.predict(d)[at][fine])
    if f.task == "number":
        info |= {"mean": float(out.prediction.mean()), "low": float(out.prediction.min()), "high": float(out.prediction.max())}
    else:
        info["counts"] = {str(c): int(n) for c, n in out.prediction.value_counts().items()}
    file = jobs.new_id()
    text = d.map(lambda v: None if v is None or pd.isna(v) else str(v)[:10] if isinstance(v, pd.Timestamp) else show(round(v, 6)) if isinstance(v, float) else str(v)).astype("string")
    pd.concat([out, text.rename(columns={c: f"{c} " for c in d.columns if c in out.columns})], axis=1).to_parquet(jobs.rows_of(file), index=False)
    b = Check(study_id=a.id, source=source, name=name[:200], file=file, rows=len(d), info=info)
    db.add(b)
    db.commit()
    return b, out


def example(db: Session, a: Study, kind: str, level: float, size: int = 500) -> Check:
    """The next rows of the test, disturbed on purpose. Their true values are known."""
    k, test = jobs.kept(a.id)
    d = jobs.load(a.dataset_id)
    start = a.example_at % len(test)
    part = d.loc[test[start : start + size]].reset_index(drop=True)
    columns = k.fitted.encoder.columns
    part[columns] = Noise(d[columns])(part[columns], kind, level, 31 + start)
    a.example_at = 0 if start + size >= len(test) else start + size
    return check(db, a, part, "example", f"Test rows, {level:.0%} noise ({KINDS[kind].lower()})" if level else "Test rows without noise")[0]


def form(a: Study) -> list[dict]:
    e = jobs.kept(a.id)[0].fitted.encoder
    out = [{"name": c, "kind": "number", "value": float(f"{m:.6g}"), "options": []} for c, m, *_ in e.numbers]
    return out + [{"name": c, "kind": "text", "value": e.typical[c], "options": [v for v in lv if v not in ("(other)", "(missing)")]} for c, lv in e.texts]


