"""The study: disturb the inputs, disturb the labels, find the weak columns, and try the protections."""

from __future__ import annotations

import os
from collections.abc import Callable, Iterable
from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import dataclass

import numpy as np
import pandas as pd
from sklearn.exceptions import ConvergenceWarning
from sklearn.model_selection import KFold, StratifiedKFold
from threadpoolctl import threadpool_limits

from .data import Encoder, show, split
from .guard import profile
from .measure import SCORES, area, guess, half_life, kept, loss, score, suspects
from .models import BRAKES, CURES, DEFENCES, MODELS, WORDS, Fitted, fit
from .noise import KINDS, LABEL_LEVELS, LEVELS, Noise, wrong_labels

SIZES = {"quick": {"rows": 3000, "test": 2500, "repeats": 3, "label_repeats": 2}, "normal": {"rows": 6000, "test": 4000, "repeats": 5, "label_repeats": 3}, "thorough": {"rows": 12000, "test": 6000, "repeats": 10, "label_repeats": 5}}
CHOICE = [0.0, 0.05, 0.1, 0.2, 0.3]  # the noise that the choice of model and protection looks at
DAMAGE = [0.0, 0.1, 0.3, 0.6, 1.0]
STEADY = 2  # the brake that is used against wrong labels
COPIES = (0.15, 0.35)  # noise of the two extra copies
import warnings  # noqa: E402

warnings.filterwarnings("ignore", category=ConvergenceWarning)  # the number of passes is fixed on purpose


@dataclass
class Kept:
    """Everything that is needed to check and score new rows."""

    fitted: Fitted
    plain: Fitted
    classes: list[str]
    profile: dict


def sample(n: int, most: int, newest: bool = False) -> np.ndarray:
    """At most this many rows: the newest, or evenly spread over the part."""
    return np.arange(n) if n <= most else np.arange(n - most, n) if newest else np.unique(np.linspace(0, n - 1, most).round().astype(int))


def spread(v: list[float]) -> dict:
    return {"mid": float(np.mean(v)), "low": float(np.min(v)), "high": float(np.max(v))}


def boot(task: str, y: np.ndarray, a: list[np.ndarray], b: list[np.ndarray], rounds: int = 300) -> dict:
    """How much better b is than a, averaged over the noisy versions, with a 95% range from redrawn test rows."""
    rng, n = np.random.default_rng(0), len(y)
    gain = lambda i: float(np.mean([score(task, y[i], q[i]) - score(task, y[i], p[i]) for p, q in zip(a, b, strict=True)]))  # noqa: E731
    draws = [gain(rng.integers(0, n, n)) for _ in range(rounds)]
    return {"gain": gain(np.arange(n)), "low": float(np.quantile(draws, 0.025)), "high": float(np.quantile(draws, 0.975))}


def out_of_fold(task: str, Z: np.ndarray, y: np.ndarray, enc: Encoder) -> np.ndarray:
    """Predictions for every row by a calm forest that has not seen it."""
    k = None if task == "number" else int(y.max()) + 1
    out = np.zeros(len(y)) if k is None else np.zeros((len(y), k))
    folds = KFold(3, shuffle=True, random_state=0) if k is None else StratifiedKFold(3, shuffle=True, random_state=0)
    for a, b in folds.split(Z, y):
        f = fit("forest", task, enc, Z[a], y[a], 1)
        if k is None:
            out[b] = f.read(Z[b])
        else:
            out[np.ix_(b, f.model.classes_)] = f.read(Z[b])
    return out


def wide(p: np.ndarray, f: Fitted, k: int) -> np.ndarray:
    """Chances for all classes, also when the noisy labels have lost one of them."""
    if p.ndim == 1 or p.shape[1] == k:
        return p
    out = np.zeros((len(p), k))
    out[:, f.model.classes_] = p
    return out


def run(d: pd.DataFrame, s: dict, tell: Callable[[int, str], None] = lambda p, t: None, seen: Callable[[dict], None] = lambda c: None, stop: Callable[[], bool] = lambda: False) -> tuple[dict, Kept, np.ndarray]:
    tell(1, "Splitting the rows")
    size = {**SIZES[s.get("size", "normal")], **{k: v for k, v in (s.get("sizes") or {}).items()}}
    tb = split(d, s["target"], s.get("time"), s.get("leave", []))
    task, classes, a, b = tb.task, len(tb.classes), tb.train, tb.choose
    it, iv, ie = sample(a, size["rows"], tb.by_time), a + sample(b - a, max(400, size["test"] // 2)), b + sample(len(tb.y) - b, size["test"])
    X, Xv, Xt = (tb.X.iloc[i].reset_index(drop=True) for i in (it, iv, ie))
    y, yv, yt = tb.y[it], tb.y[iv], tb.y[ie]
    notes = list(tb.notes)
    enc, marked = Encoder().fit(X), Encoder(mark_all=True).fit(X)
    notes += [f"“{c}” is not used: {why}." for c, why in enc.dropped]
    X, Xv, Xt = (q[enc.columns] for q in (X, Xv, Xt))
    if len(it) < a:
        notes.append(f"The models learn from {len(it):,} of the {a:,} training rows.")
    noise, Z, base = Noise(X), enc.transform(X), guess(task, yt)
    kinds_y = ["flip", *(["hide"] if task == "binary" else [])]
    workers = max(1, min(8, os.cpu_count() or 1))

    def every(work: Callable, jobs: Iterable, low: int, high: int, text: str) -> list:
        """Runs the jobs side by side, one core each, and keeps their order."""
        jobs = list(jobs)
        out: list = [None] * len(jobs)

        def one(i: int):
            if stop():
                raise InterruptedError
            with threadpool_limits(1):
                return work(*jobs[i])

        with ThreadPoolExecutor(workers) as pool:
            todo = {pool.submit(one, i): i for i in range(len(jobs))}
            try:
                for n, f in enumerate(as_completed(todo), 1):
                    out[todo[f]] = f.result()
                    if n % max(1, len(jobs) // 20) == 0 or n == len(jobs):
                        tell(low + round((high - low) * n / len(jobs)), text)
            except BaseException:
                for f in todo:
                    f.cancel()
                raise
        return out

    # 1. Models, and their protections. The brake is chosen on the middle part of the rows, never on the test.
    Xc = pd.concat([X, *(noise(X, "mix", q, 900 + i) for i, q in enumerate(COPIES))], ignore_index=True)
    Zc, yc = marked.transform(Xc), np.tile(y, 1 + len(COPIES))
    check = [(enc.transform(q), marked.transform(q)) for q in (noise(Xv, "mix", lv, 500 + i) for i, lv in enumerate(CHOICE))]
    middle = lambda f, side: float(np.mean([score(task, yv, f.read(z[side])) for z in check]))  # noqa: E731
    first = every(lambda m, k: fit(m, task, enc, Z, y, k), [(m, k) for m in MODELS for k in range(4)], 2, 14, "Training the models")
    fitted: dict[str, dict[str, Fitted]] = {m: {"plain": first[4 * i]} for i, m in enumerate(MODELS)}
    brake, value = {}, {}
    for i, m in enumerate(MODELS):
        marks = [middle(first[4 * i + k], 0) for k in range(4)]
        brake[m] = 1 + int(np.argmax(marks[1:]))
        fitted[m]["regular"] = first[4 * i + brake[m]]
        value[m, "plain"], value[m, "regular"] = marks[0], marks[brake[m]]
    more = every(lambda m, v: fit(m, task, marked, Zc, yc, brake[m] if v == "both" else 0), [(m, v) for m in MODELS for v in ("augment", "both")], 14, 26, "Training with noisy copies")
    for (m, v), f in zip([(m, v) for m in MODELS for v in ("augment", "both")], more, strict=True):
        fitted[m][v], value[m, v] = f, middle(f, 1)
    best = max(value, key=value.get)
    unprotected = max(MODELS, key=lambda m: value[m, "plain"])

    # 2. Noisy inputs
    memory: dict[tuple, np.ndarray] = {}
    side = lambda v: int(v in ("augment", "both"))  # noqa: E731

    def disturbed(kind: str, level: float, r: int) -> dict:
        q = noise(Xt, kind, level, 10_000 * (1 + list(KINDS).index(kind)) + 100 * LEVELS.index(level) + r)
        z, got = (enc.transform(q), marked.transform(q)), {}
        for m in MODELS:
            for v in DEFENCES:
                p = fitted[m][v].read(z[side(v)])
                got[m, v] = (score(task, yt, p), loss(task, yt, p))
                if kind == "mix" and level in (0.0, 0.2) and (m, v) in {best, (best[0], "plain")}:
                    memory[m, v, level, r] = p
                if v == "plain" or (m, v) == best:
                    seen({"part": "inputs", "m": m, "v": v, "kind": kind, "level": level, "score": got[m, v][0]})
        return got

    jobs = [("mix", 0.0, 0), *((k, lv, r) for lv in LEVELS[1:] for k in KINDS for r in range(size["repeats"]))]
    done = dict(zip(jobs, every(disturbed, jobs, 26, 52, "Disturbing the inputs"), strict=True))
    clean = done["mix", 0.0, 0]
    inputs: dict = {}
    for m in MODELS:
        for v in DEFENCES:
            for k in KINDS:
                cells = [[clean[m, v]], *([done[k, lv, r][m, v] for r in range(size["repeats"])] for lv in LEVELS[1:])]
                steps = [{"score": spread([c[0] for c in q]), "loss": float(np.mean([c[1] for c in q]))} for q in cells]
                # measured against the unprotected model on clean data, so a protection that costs something shows it
                left = [kept(q["score"]["mid"], clean[m, "plain"][0], base) for q in steps]
                inputs.setdefault(m, {}).setdefault(v, {})[k] = {"steps": steps, "kept": left, "area": area(LEVELS, left), "half": half_life(LEVELS, left)}

    # 3. Wrong labels
    def mislabelled(kind: str, level: float, r: int) -> dict:
        yn, changed = wrong_labels(y, task, kind, level, 70_000 + 1000 * kinds_y.index(kind) + 10 * LABEL_LEVELS.index(level) + r)
        flag, _ = suspects(task, yn, out_of_fold(task, Z, yn, enc))
        found = {"flagged": float(flag.mean()), "right": float(changed[flag].mean()) if flag.any() else None, "caught": float(flag[changed].mean()) if changed.any() else None}
        keep, got = ~flag, {"found": found}
        if task != "number" and len(np.unique(yn[keep])) < len(np.unique(yn)):
            keep = np.ones(len(y), bool)
        for m in MODELS:
            for v in CURES:
                f = fit(m, task, enc, Z[keep] if v == "clean" else Z, yn[keep] if v == "clean" else yn, STEADY if v == "regular" else 0)
                p = wide(f.read(Zt), f, classes)
                got[m, v] = (score(task, yt, p), loss(task, yt, p))
                if v == "plain":
                    seen({"part": "labels", "m": m, "v": v, "kind": kind, "level": level, "score": got[m, v][0]})
        return got

    Zt = enc.transform(Xt)
    jobs = [("flip", 0.0, 0), *((k, lv, r) for lv in LABEL_LEVELS[1:] for k in kinds_y for r in range(size["label_repeats"]))]
    done = dict(zip(jobs, every(mislabelled, jobs, 52, 86, "Disturbing the labels"), strict=True))
    first_y = done["flip", 0.0, 0]
    labels: dict = {}
    for m in MODELS:
        for v in CURES:
            for k in kinds_y:
                cells = [[first_y[m, v]], *([done[k, lv, r][m, v] for r in range(size["label_repeats"])] for lv in LABEL_LEVELS[1:])]
                steps = [{"score": spread([c[0] for c in q]), "loss": float(np.mean([c[1] for c in q]))} for q in cells]
                left = [kept(q["score"]["mid"], first_y[m, "plain"][0], base) for q in steps]
                labels.setdefault(m, {}).setdefault(v, {})[k] = {"steps": steps, "kept": left, "area": area(LABEL_LEVELS, left), "half": half_life(LABEL_LEVELS, left)}
    mean = lambda k, lv, w: (lambda q: float(np.mean(q)) if q else None)([x for x in (done[k, lv, r]["found"][w] for r in range(size["label_repeats"])) if x is not None])  # noqa: E731
    finding = {k: [{"level": lv, **{w: mean(k, lv, w) for w in ("flagged", "right", "caught")}} for lv in LABEL_LEVELS[1:]] for k in kinds_y}

    # 4. Sensitive columns
    who = [(m, "plain") for m in MODELS] + ([best] if best[1] != "plain" else [])

    def column(c: str, kind: str, level: float) -> dict:
        got: dict = {w: [] for w in who}
        for r in range(3):
            q = noise(Xt, kind, level, 200_000 + 37 * list(X.columns).index(c) + r, [c])
            z = (enc.transform(q), marked.transform(q))
            for m, v in who:
                if (m, v) == best or (kind == "swap" and level == 1.0):
                    got[m, v].append(score(task, yt, fitted[m][v].read(z[side(v)])))
        return {w: (clean[w][0] - float(np.mean(q))) / max(1e-9, clean[w][0] - base) for w, q in got.items() if q}

    jobs = [(c, k, lv) for c in X.columns for k in ("swap", "missing") for lv in DAMAGE[1:]]
    hurt = dict(zip(jobs, every(column, jobs, 86, 95, "Disturbing one column at a time"), strict=True))
    columns = [
        {"name": c, "models": {m: hurt[c, "swap", 1.0][m, "plain"] for m in MODELS}, "best": hurt[c, "swap", 1.0][best], **{k: [0.0, *(hurt[c, k, lv][best] for lv in DAMAGE[1:])] for k in ("swap", "missing")}}
        for c in X.columns
    ]  # fmt: skip
    columns.sort(key=lambda q: -max(q["models"][best[0]], q["best"]))

    tell(96, "Looking for suspect labels")
    with threadpool_limits(1):
        oof = out_of_fold(task, Z, y, enc)
        flag, doubt = suspects(task, y, oof)
        plain = (best[0], "plain")
        at = range(size["repeats"])
        gain = {"clean": boot(task, yt, [memory[*plain, 0.0, 0]], [memory[*best, 0.0, 0]]), "noisy": boot(task, yt, [memory[*plain, 0.2, r] for r in at], [memory[*best, 0.2, r] for r in at])}
    name = (lambda v: float(v)) if task == "number" else (lambda v: tb.classes[int(v)])
    order = [int(i) for i in np.argsort(-doubt, kind="stable") if flag[i]][:300]
    listed = [
        {"row": int(tb.order[it[i]]) + 1, "given": name(y[i]), "likely": name(oof[i] if task == "number" else oof[i].argmax()), "sure": None if task == "number" else float(oof[i].max()), "values": {c: None if v is None or v != v else (float(v) if isinstance(v, (float, np.floating)) else show(v)) for c, v in X.iloc[i].items()}}
        for i in order
    ]  # fmt: skip
    words = lambda m, k: ", ".join(f"{WORDS[q]} {v:g}" for q, v in BRAKES[m][k].items())  # noqa: E731
    result = {
        "target": s["target"], "task": task, "classes": tb.classes, "score": SCORES[task][0], "loss": SCORES[task][1], "base": base, "time": s.get("time") if tb.by_time else None, "by_time": tb.by_time,
        "rows": {"train": len(y), "choose": len(yv), "test": len(yt), "all": len(tb.y)}, "repeats": size["repeats"], "label_repeats": size["label_repeats"], "levels": LEVELS, "label_levels": LABEL_LEVELS, "kinds": list(KINDS), "label_kinds": kinds_y,
        "brakes": {m: {"usual": words(m, 0), "chosen": words(m, brake[m]), "steady": words(m, STEADY)} for m in MODELS}, "inputs": inputs, "labels": labels, "finding": finding, "columns": columns, "damage_levels": DAMAGE,
        "best": {"m": best[0], "v": best[1]}, "unprotected": unprotected, "gain": gain, "suspects": {"count": int(flag.sum()), "rows": len(y), "listed": listed}, "notes": notes,
    }  # fmt: skip
    tell(99, "Saving")
    info = profile(X, pd.concat([Xv, Xt]), noise)
    info |= {"damage": {q["name"]: {k: q[k] for k in ("swap", "missing")} for q in columns}, "levels": DAMAGE, "clean": clean[best][0], "base": base}
    return result, Kept(fitted[best[0]][best[1]], fitted[best[0]]["plain"], tb.classes, info), tb.order[b:]


