"""Writes a Python script that trains the protected model outside NoiseLab, and shows what the protection is worth."""

from __future__ import annotations

from inspect import signature

from sklearn.linear_model import LogisticRegression

from .models import BRAKES

CLASS = {
    ("linear", True): ("sklearn.linear_model", "Ridge"),
    ("linear", False): ("sklearn.linear_model", "LogisticRegression"),
    ("forest", True): ("sklearn.ensemble", "RandomForestRegressor"),
    ("forest", False): ("sklearn.ensemble", "RandomForestClassifier"),
    ("boost", True): ("sklearn.ensemble", "HistGradientBoostingRegressor"),
    ("boost", False): ("sklearn.ensemble", "HistGradientBoostingClassifier"),
    ("net", True): ("sklearn.neural_network", "MLPRegressor"),
    ("net", False): ("sklearn.neural_network", "MLPClassifier"),
}
FIXED = {"linear": {}, "forest": {"n_estimators": 80, "random_state": 0}, "boost": {"max_iter": 120, "early_stopping": False, "random_state": 0}, "net": {"hidden_layer_sizes": (48,), "max_iter": 25, "random_state": 0}}
SCORE = {"binary": ("roc_auc_score", "roc_auc_score(truth, model.predict_proba(x)[:, 1])", "AUC"), "classes": ("accuracy_score", "accuracy_score(truth, model.predict(x))", "Accuracy"), "number": ("r2_score", "r2_score(truth, model.predict(x))", "R²")}


def write_script(r: dict, numbers: list[str], texts: list[str], file: str) -> str:
    m, v, number = r["best"]["m"], r["best"]["v"], r["task"] == "number"
    usual = ", ".join(f"{k} {x}" for k, x in BRAKES[m][0].items())
    chosen = next(b for b in BRAKES[m] if all(f"{x:g}" in r["brakes"][m]["chosen"] for x in b.values())) if v in ("regular", "both") else BRAKES[m][0]
    if m == "linear":
        new = "alpha" in signature(LogisticRegression).parameters
        args = {"alpha": 1 / chosen["c"]} if number else {**({"alpha": 1 / chosen["c"]} if new else {"C": chosen["c"]}), "max_iter": 300}
    else:
        args = {**chosen, **FIXED[m]}
    home, name = CLASS[m, number]
    model = f"{name}({', '.join(f'{k}={x!r}' for k, x in args.items())})"
    if number:
        model = f"TransformedTargetRegressor({model}, transformer=StandardScaler())"
    need, score, label = SCORE[r["task"]]
    y = "d[TARGET].to_numpy(float)" if number else "d[TARGET].map(lambda v: str(int(v)) if isinstance(v, float) and v.is_integer() else str(v)).to_numpy(object)"
    if r["task"] == "binary":
        y = f"({y} == {r['classes'][1]!r}).astype(int)"
    imports = sorted([
        "from sklearn.compose import " + ("TransformedTargetRegressor, make_column_transformer" if number else "make_column_transformer"), f"from {home} import {name}", "from sklearn.impute import SimpleImputer", f"from sklearn.metrics import {need}",
        "from sklearn.pipeline import make_pipeline", "from sklearn.preprocessing import FunctionTransformer, OneHotEncoder, StandardScaler",
    ])  # fmt: skip
    copies = (0.15, 0.35) if v in ("augment", "both") else ()
    return f'''"""Trains the model that NoiseLab recommended, with its protection, and tests it on clean and on noisy rows.

Regularization: {r["brakes"][m]["chosen"] if v in ("regular", "both") else "the usual setting, " + usual}. Noisy copies: {len(copies) or "none"}.

Needs: pip install numpy pandas scikit-learn
Use:   python protected_model.py {file if file.endswith(".csv") else "data.csv"}
"""

import sys

import numpy as np
import pandas as pd
{chr(10).join(imports)}

TARGET, TIME = {r["target"]!r}, {r["time"]!r}
NUMBERS = {numbers!r}
TEXTS = {texts!r}
COPIES = {copies!r}  # share of disturbed values in every extra copy of the training rows


def squash(x):
    return np.sign(x) * np.log1p(np.abs(x))


def disturb(x, level, seed):
    """Every value is hit with this chance: it gets lost, comes from another row, or is inexact."""
    rng, x = np.random.default_rng(seed), x.copy()
    for c in NUMBERS + TEXTS:
        v, kind = x[c].to_numpy(copy=True), np.where(rng.random(len(x)) < level, rng.integers(1, 4, len(x)), 0)
        known = train[c].dropna().to_numpy()
        v[kind == 1] = np.nan if c in NUMBERS else None
        v[kind == 2] = rng.choice(known, (kind == 2).sum())
        v[kind == 3] = v[kind == 3] + rng.normal(0, known.std(), (kind == 3).sum()) if c in NUMBERS else "typo"
        x[c] = v
    return x


d = pd.read_csv(sys.argv[1])
d = d[d[TARGET].notna()]
d = d.sort_values(TIME, kind="stable") if TIME else d.sample(frac=1, random_state=0)
y = {y}
d = d[NUMBERS + TEXTS].astype({{**dict.fromkeys(NUMBERS, float), **dict.fromkeys(TEXTS, object)}})
cut = int(0.75 * len(d))
train, test, truth = d.iloc[:cut], d.iloc[cut:], y[cut:]

prepare = make_column_transformer(
    (make_pipeline(SimpleImputer(strategy="median", add_indicator=True), FunctionTransformer(squash), StandardScaler()), NUMBERS),
    (make_pipeline(SimpleImputer(strategy="constant", fill_value="(missing)"), OneHotEncoder(handle_unknown="infrequent_if_exist", min_frequency=10, max_categories=42, sparse_output=False)), TEXTS),
)
model = {model}
rows = pd.concat([train, *(disturb(train, level, 1 + i) for i, level in enumerate(COPIES))])
model.fit(prepare.fit_transform(rows), np.tile(y[:cut], 1 + len(COPIES)))
for level in (0, 0.1, 0.2, 0.3):
    x = prepare.transform(disturb(test, level, 99))
    print(f"{label} with {{level:.0%}} noise: {{{score}:.4f}}")
'''
