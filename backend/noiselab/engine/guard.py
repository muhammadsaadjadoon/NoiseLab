"""Looks at new rows before they are used: what is missing, unknown or out of range, and what will that cost?"""

from __future__ import annotations

import numpy as np
import pandas as pd

from .noise import Noise


def _bins(v: np.ndarray, edges: np.ndarray) -> np.ndarray:
    c = np.bincount(np.searchsorted(edges, v, side="right"), minlength=len(edges) + 1).astype(float)
    return (c + 0.5) / (c.sum() + 0.5 * len(c))


def profile(train: pd.DataFrame, later: pd.DataFrame, noise: Noise) -> dict:
    """What the training data look like. `later` are clean rows that were not used for the limits: they show what is normal."""
    out = {}
    for c in train.columns:
        miss = float(train[c].isna().mean())
        if c in noise.spread:
            v = np.sort(noise.pool[c].astype(float))
            low, high = np.quantile(v, [0.005, 0.995])
            room = 0.1 * (high - low) or 1.0
            edges = np.unique(np.quantile(v, np.linspace(0.1, 0.9, 9)))
            out[c] = {"kind": "number", "missing": miss, "low": float(min(v[0], low - room)), "high": float(max(v[-1], high + room)), "edges": edges.tolist(), "shares": _bins(v, edges).tolist(), "middle": float(np.median(v))}
        else:
            known = pd.Series(noise.pool[c]).astype(str).value_counts(normalize=True)
            out[c] = {"kind": "text", "missing": miss, "known": {k: float(v) for k, v in known.items()}, "middle": str(known.index[0]) if len(known) else ""}
        out[c]["usual"] = _look(out[c], later[c])["strange"]
    return {"columns": out}


def _look(p: dict, s: pd.Series) -> dict:
    """Share of missing and of impossible values in one column, and how much its distribution has moved."""
    miss, v = float(s.isna().mean()), s.dropna()
    if not len(v):
        return {"missing": miss, "strange": 0.0, "moved": 0.0, "example": None}
    if p["kind"] == "number":
        x = pd.to_numeric(v, errors="coerce").to_numpy(float)
        odd = ~np.isfinite(x) | (x < p["low"]) | (x > p["high"])
        fine = x[np.isfinite(x)]
        q, e = _bins(fine, np.array(p["edges"])) if len(fine) else np.array(p["shares"]), np.array(p["shares"])
        moved = float(((q - e) * np.log(q / e)).sum())  # population stability index
    else:
        x = v.astype(str)
        odd = ~x.isin(p["known"]).to_numpy()
        q = x.value_counts(normalize=True)
        moved = float(sum(abs(q.get(k, 0.0) - w) for k, w in p["known"].items()) / 2)
    bad = v[odd]
    return {"missing": miss, "strange": float(odd.sum() / len(s)), "moved": moved, "example": None if bad.empty else (f"{x[odd][0]:g}" if p["kind"] == "number" and np.isfinite(x[odd][0]) else str(bad.iloc[0])[:60])}


def check(info: dict, d: pd.DataFrame) -> dict:
    """Every column against the training data, and the skill that is probably lost.

    The loss is added up from the study, where each column was disturbed on its own. Plausible but wrong values leave no trace here.
    """
    rows, lost = [], 0.0
    for c, p in info["columns"].items():
        q = _look(p, d[c])
        gaps, odd = max(0.0, q["missing"] - p["missing"]), max(0.0, q["strange"] - p["usual"])
        cost = sum(float(np.interp(v, info["levels"], info["damage"][c][k])) for k, v in (("missing", gaps), ("swap", odd)))
        cost = max(0.0, cost)
        limit = 0.25 if p["kind"] == "number" else 0.2
        rows.append({"name": c, "kind": p["kind"], **q, "usual_missing": p["missing"], "gaps": gaps, "odd": odd, "cost": cost, "drifted": bool(q["moved"] > limit and len(d) >= 100)})
        lost += cost
    left = max(0.0, 1 - lost)
    rows.sort(key=lambda r: (-r["cost"], -(r["gaps"] + r["odd"]), -r["moved"]))
    return {"columns": rows, "left": left, "expected": info["base"] + left * (info["clean"] - info["base"]), "clean": info["clean"], "state": "good" if left >= 0.95 else "careful" if left >= 0.8 else "stop"}
