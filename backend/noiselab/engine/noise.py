"""Noise of four kinds for the inputs, and two kinds for the labels. Everything is drawn from a seed, so it can be repeated."""

from __future__ import annotations

import numpy as np
import pandas as pd

from .data import is_text

KINDS = {
    "mix": "All kinds together",
    "missing": "Missing values",
    "swap": "Values of another row",
    "blur": "Inexact values",
}
LABELS = {"flip": "Wrong in both directions", "hide": "Cases that were overlooked"}
LEVELS = [0.0, 0.05, 0.1, 0.2, 0.3, 0.5]
LABEL_LEVELS = [0.0, 0.05, 0.1, 0.2, 0.3, 0.4]
TYPO = "typo in this value"  # no model has ever seen it


class Noise:
    """Knows the training data: how far numbers usually spread, and which values can turn up in the wrong row."""

    def __init__(self, train: pd.DataFrame):
        self.pool = {c: train[c].dropna().to_numpy() for c in train.columns}
        self.spread = {c: float(np.std(v.astype(float))) or 1.0 for c, v in self.pool.items() if not is_text(train[c]) and len(v) and not isinstance(v[0], np.datetime64)}

    def __call__(self, X: pd.DataFrame, kind: str, level: float, seed: int, columns: list[str] | None = None) -> pd.DataFrame:
        """A noisy copy. `level` is the chance that a value is hit. For inexact numbers it is the size of the error, in usual spreads."""
        if level <= 0:
            return X
        rng, out = np.random.default_rng(seed), {}
        for c in X.columns:
            if (columns is not None and c not in columns) or not len(self.pool.get(c, ())):
                out[c] = X[c]
                continue
            v, n = X[c].to_numpy(copy=True), len(X)
            number = c in self.spread
            if kind == "mix":
                hit = rng.random(n) < level
                which = rng.integers(0, 3, n)
                self._miss(v, hit & (which == 0), number)
                self._swap(v, hit & (which == 1), c, rng)
                v = self._blur(v, hit & (which == 2), 1.0, c, rng)
            elif kind == "missing":
                self._miss(v, rng.random(n) < level, number)
            elif kind == "swap":
                self._swap(v, rng.random(n) < level, c, rng)
            elif kind == "blur":
                v = self._blur(v, np.ones(n, bool) if number else rng.random(n) < level, level, c, rng)
            else:
                raise ValueError(kind)
            out[c] = pd.Series(v, index=X.index, dtype=float if number else object)
        return pd.DataFrame(out, index=X.index)

    @staticmethod
    def _miss(v: np.ndarray, at: np.ndarray, number: bool) -> None:
        v[at] = np.nan if number else None

    def _swap(self, v: np.ndarray, at: np.ndarray, c: str, rng: np.random.Generator) -> None:
        v[at] = rng.choice(self.pool[c], int(at.sum()))

    def _blur(self, v: np.ndarray, at: np.ndarray, size: float, c: str, rng: np.random.Generator) -> np.ndarray:
        if c in self.spread:
            v = v.astype(float)
            v[at] += rng.normal(0, size * self.spread[c], int(at.sum()))
        else:
            v[at] = TYPO
        return v


def wrong_labels(y: np.ndarray, task: str, kind: str, level: float, seed: int) -> tuple[np.ndarray, np.ndarray]:
    """Noisy labels, and which rows were changed. Numbers get the value of another row, classes another class.

    `hide` is for two outcomes: that share of the cases with the event is recorded as if nothing had happened.
    """
    rng, out = np.random.default_rng(seed), y.copy()
    if kind == "hide":
        at = np.flatnonzero(y == 1)
        at = rng.choice(at, round(level * len(at)), replace=False)
        out[at] = 0
    else:
        at = rng.choice(len(y), round(level * len(y)), replace=False)
        if task == "number":
            out[at] = rng.choice(y, len(at))
        else:
            k = int(y.max()) + 1
            out[at] = (y[at] + rng.integers(1, k, len(at))) % k
    changed = np.zeros(len(y), bool)
    changed[at] = True
    return out, changed
