"""Four models, and two ways to make each of them harder to disturb."""

from __future__ import annotations

from dataclasses import dataclass
from inspect import signature

import numpy as np
import pandas as pd

from .data import Encoder

MODELS = {"linear": "Linear model", "forest": "Random forest", "boost": "Boosted trees", "net": "Neural network"}
DEFENCES = {"plain": "No protection", "regular": "Regularization", "augment": "Noisy copies", "both": "Both"}
CURES = {"plain": "No protection", "regular": "Regularization", "clean": "Suspect labels removed"}

# From the usual setting to a strong brake. The first entry is the plain model.
BRAKES = {
    "linear": [{"c": 1.0}, {"c": 0.1}, {"c": 0.01}, {"c": 0.001}],
    "forest": [{"min_samples_leaf": 1}, {"min_samples_leaf": 5}, {"min_samples_leaf": 20}, {"min_samples_leaf": 60}],
    "boost": [
        {"max_leaf_nodes": 31, "min_samples_leaf": 20, "l2_regularization": 0.0},
        {"max_leaf_nodes": 15, "min_samples_leaf": 50, "l2_regularization": 5.0},
        {"max_leaf_nodes": 8, "min_samples_leaf": 100, "l2_regularization": 20.0},
        {"max_leaf_nodes": 4, "min_samples_leaf": 200, "l2_regularization": 50.0},
    ],
    "net": [{"alpha": 0.0001}, {"alpha": 1.0}, {"alpha": 10.0}, {"alpha": 50.0}],
}
WORDS = {"c": "C", "min_samples_leaf": "rows per leaf", "max_leaf_nodes": "leaves per tree", "l2_regularization": "L2 penalty", "alpha": "L2 penalty"}


def build(model: str, task: str, brake: int = 0):
    from sklearn.ensemble import HistGradientBoostingClassifier, HistGradientBoostingRegressor, RandomForestClassifier, RandomForestRegressor
    from sklearn.linear_model import LogisticRegression, Ridge
    from sklearn.neural_network import MLPClassifier, MLPRegressor

    number, v = task == "number", BRAKES[model][brake]
    if model == "linear":
        if number:
            return Ridge(alpha=1 / v["c"])
        new = "alpha" in signature(LogisticRegression).parameters  # since scikit-learn 1.10, alpha = 1 / C
        return LogisticRegression(**({"alpha": 1 / v["c"]} if new else {"C": v["c"]}), max_iter=300, tol=1e-3)
    if model == "forest":
        return (RandomForestRegressor if number else RandomForestClassifier)(n_estimators=80, max_features=0.33 if number else "sqrt", random_state=0, **v)
    if model == "boost":
        return (HistGradientBoostingRegressor if number else HistGradientBoostingClassifier)(max_iter=120, early_stopping=False, random_state=0, **v)
    return (MLPRegressor if number else MLPClassifier)(hidden_layer_sizes=(48,), max_iter=25, random_state=0, **v)


@dataclass
class Fitted:
    """A trained model with its own translation of the table into numbers."""

    encoder: Encoder
    model: object
    task: str
    centre: float = 0.0
    spread: float = 1.0

    def predict(self, X: pd.DataFrame) -> np.ndarray:
        return self.read(self.encoder.transform(X))

    def read(self, Z: np.ndarray) -> np.ndarray:
        """Chances for every class, or the number itself."""
        return self.model.predict(Z).astype(float) * self.spread + self.centre if self.task == "number" else self.model.predict_proba(Z)


def fit(model: str, task: str, enc: Encoder, Z: np.ndarray, y: np.ndarray, brake: int = 0) -> Fitted:
    centre, spread = (float(y.mean()), float(y.std()) or 1.0) if task == "number" else (0.0, 1.0)
    return Fitted(enc, build(model, task, brake).fit(Z, (y - centre) / spread if task == "number" else y), task, centre, spread)
