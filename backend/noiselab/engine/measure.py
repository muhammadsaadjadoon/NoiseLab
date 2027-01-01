"""How good a model is, and how much of it is left under noise."""

from __future__ import annotations

import numpy as np

SCORES = {"binary": ("AUC", "Log loss"), "classes": ("Accuracy", "Log loss"), "number": ("R²", "RMSE")}


def auc(y: np.ndarray, s: np.ndarray) -> float:
    """Chance that a case with the event gets a higher score than one without."""
    _, i, c = np.unique(s, return_inverse=True, return_counts=True)
    rank = (np.cumsum(c) - (c - 1) / 2)[i]
    a = int(y.sum())
    b = len(y) - a
    return float((rank[y == 1].sum() - a * (a + 1) / 2) / (a * b)) if a and b else 0.5


def score(task: str, y: np.ndarray, p: np.ndarray) -> float:
    """Higher is better: AUC for two outcomes, accuracy for classes, R² for numbers."""
    if task == "binary":
        return auc(y, p[:, 1])
    if task == "classes":
        return float((p.argmax(1) == y).mean())
    return 1 - float(((y - p) ** 2).mean() / max(1e-12, y.var()))


def loss(task: str, y: np.ndarray, p: np.ndarray) -> float:
    """Lower is better: log loss, or the typical error of a number."""
    if task == "number":
        return float(((y - p) ** 2).mean() ** 0.5)
    return float(-np.log(np.clip(p[np.arange(len(y)), y], 1e-7, 1)).mean())


def guess(task: str, y: np.ndarray) -> float:
    """The score of somebody who knows nothing about the single case."""
    return 0.5 if task == "binary" else float(np.bincount(y).max() / len(y)) if task == "classes" else 0.0


def kept(s: float, clean: float, base: float) -> float:
    """Share of the skill that is left: 1 as good as on clean data, 0 no better than guessing."""
    return (s - base) / (clean - base) if clean - base > 1e-9 else 0.0


def area(levels: list[float], v: list[float]) -> float:
    """Average height of a curve over the whole range of noise."""
    x, y = np.array(levels), np.array(v)
    return float(((y[1:] + y[:-1]) / 2 * np.diff(x)).sum() / (x[-1] - x[0]))


def half_life(levels: list[float], v: list[float]) -> float | None:
    """The noise at which half of the skill is gone."""
    for i in range(1, len(v)):
        if v[i] <= 0.5 < v[i - 1]:
            return levels[i - 1] + (v[i - 1] - 0.5) / (v[i - 1] - v[i]) * (levels[i] - levels[i - 1])
    return None


def suspects(task: str, y: np.ndarray, p: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Which labels look wrong, from predictions by models that have not seen the row.

    Classes use confident learning (Northcutt 2021): another class is as likely here as it usually is among its own cases.
    Numbers: the error is more than four times the usual one. Returns the flags and a doubt for every row, higher is worse.
    """
    if task == "number":
        e = np.abs(y - p)
        usual = 1.4826 * np.median(e) or 1e-9
        return e > 4 * usual, e / usual
    k = p.shape[1]
    need = np.array([p[y == j, j].mean() if (y == j).any() else 1.1 for j in range(k)])
    own = p[np.arange(len(y)), y]
    able = np.where(p >= need, p, 0.0)
    able[np.arange(len(y)), y] = 0
    doubt = np.where(able.max(1) > 0, 1, 0) + p.max(1) - own
    return (able.max(1) > 0) & (p.argmax(1) != y), doubt
