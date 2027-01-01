import subprocess
import sys

import numpy as np
import pandas as pd
import pytest

from noiselab.engine.codegen import write_script
from noiselab.engine.data import DataError, Encoder, describe, read_table, split, tidy
from noiselab.engine.guard import check, profile
from noiselab.engine.measure import area, auc, guess, half_life, kept, loss, score, suspects
from noiselab.engine.models import BRAKES, MODELS, build
from noiselab.engine.noise import TYPO, Noise, wrong_labels
from noiselab.engine.study import boot, run, sample

SMALL = {"rows": 400, "test": 300, "repeats": 2, "label_repeats": 1}


def table(n=900, seed=0):
    g = np.random.default_rng(seed)
    x, k = g.normal(size=(n, 3)), g.choice(["red", "blue", "green"], n)
    z = x[:, 0] - 0.7 * x[:, 1] + (k == "red") * 1.2
    days = pd.date_range("2024-01-01", periods=n, freq="h").strftime("%Y-%m-%d %H:%M")
    return tidy(pd.DataFrame({"day": days, "a": x[:, 0], "b": x[:, 1], "c": x[:, 2], "colour": k, "amount": 10 * z + g.normal(0, 2, n), "class": np.where(z > 1, "high", np.where(z < -0.5, "low", "middle")), "won": np.where(2 * z + g.logistic(size=n) > 1, "Yes", "No")}))


X = table()[["a", "b", "c", "colour"]]


def test_missing_and_swapped_values_hit_the_right_share():
    noise = Noise(X)
    m = noise(X, "missing", 0.3, 1)
    assert m.isna().mean().to_numpy() == pytest.approx(np.full(4, 0.3), abs=0.05)
    s = noise(X, "swap", 0.3, 1)
    assert (s.a != X.a).mean() == pytest.approx(0.3, abs=0.05) and set(s.a) <= set(X.a) and set(s.colour) == {"red", "blue", "green"}
    assert (s.colour != X.colour).mean() == pytest.approx(0.2, abs=0.05)  # one in three gets its own value back


def test_inexact_values_have_the_promised_size():
    b = Noise(X)(X, "blur", 0.5, 1)
    assert (b.a - X.a).std() == pytest.approx(0.5 * X.a.std(), rel=0.1) and (b.a - X.a).mean() == pytest.approx(0, abs=0.06)
    assert (b.colour == TYPO).mean() == pytest.approx(0.5, abs=0.06)


def test_noise_can_be_repeated_and_leaves_the_rest_alone():
    noise, before = Noise(X), X.copy()
    pd.testing.assert_frame_equal(noise(X, "mix", 0.4, 7), noise(X, "mix", 0.4, 7))
    only = noise(X, "mix", 1.0, 7, ["b"])
    pd.testing.assert_frame_equal(only[["a", "c", "colour"]], X[["a", "c", "colour"]])
    assert (only.b != X.b).mean() > 0.99
    pd.testing.assert_frame_equal(X, before)
    assert noise(X, "mix", 0, 7) is X


def test_mixed_noise_has_three_equal_parts():
    m = Noise(X)(X, "mix", 0.6, 3)
    assert m.colour.isna().mean() == pytest.approx(0.2, abs=0.04) and (m.colour == TYPO).mean() == pytest.approx(0.2, abs=0.04)


def test_columns_without_any_value_survive():
    d = X.assign(empty=pd.Series([None] * len(X), dtype=object))
    assert Noise(d)(d, "mix", 0.5, 1)["empty"].isna().all()


def test_wrong_labels():
    y = np.array([0, 1] * 500)
    f, changed = wrong_labels(y, "binary", "flip", 0.1, 1)
    assert changed.sum() == 100 == (f != y).sum() and (f[changed] == 1 - y[changed]).all()
    h, changed = wrong_labels(y, "binary", "hide", 0.2, 1)
    assert (y - h).sum() == 100 == changed.sum() and (h[y == 0] == 0).all()
    c = np.arange(900) % 3
    g, changed = wrong_labels(c, "classes", "flip", 0.5, 1)
    assert (g != c).sum() == 450 and set(g) == {0, 1, 2}
    v = np.arange(1000.0)
    w, changed = wrong_labels(v, "number", "flip", 0.3, 1)
    assert changed.sum() == 300 and set(w) <= set(v) and (w[~changed] == v[~changed]).all()


def test_scores():
    y = np.array([0, 0, 1, 1])
    p = np.array([0.1, 0.4, 0.35, 0.8])
    P = np.c_[1 - p, p]
    assert auc(y, p) == score("binary", y, P) == pytest.approx(0.75)
    assert score("classes", y, P) == 0.75 and guess("classes", np.array([0, 0, 1])) == pytest.approx(2 / 3)
    assert loss("binary", y, P) == pytest.approx(-np.mean(np.log([0.9, 0.6, 0.35, 0.8])))
    v = np.array([1.0, 2.0, 3.0])
    assert score("number", v, v) == 1 and score("number", v, np.full(3, 2.0)) == 0 and loss("number", v, v + 2) == 2


def test_share_of_skill_area_and_half_life():
    assert kept(0.7, 0.9, 0.5) == pytest.approx(0.5) and kept(0.5, 0.5, 0.5) == 0
    assert area([0, 0.5, 1], [1, 0.5, 0]) == pytest.approx(0.5) and area([0, 0.1, 1], [1, 1, 1]) == pytest.approx(1)
    assert half_life([0, 0.2, 0.4], [1, 0.6, 0.4]) == pytest.approx(0.3) and half_life([0, 1], [1, 0.9]) is None


def test_suspects_find_planted_mistakes():
    g = np.random.default_rng(0)
    y = np.array([0, 1] * 300)
    p = np.clip(np.where(y == 1, 0.85, 0.15) + g.normal(0, 0.05, 600), 0.01, 0.99)
    bad = g.choice(600, 30, replace=False)
    z = y.copy()
    z[bad] = 1 - z[bad]
    flag, doubt = suspects("binary", z, np.c_[1 - p, p])
    assert set(np.flatnonzero(flag)) <= set(bad) and flag.sum() > 8  # careful: only what is as sure as a typical case of the other class
    assert set(np.argsort(-doubt)[:30]) == set(bad)  # the order finds all of them
    v = g.normal(0, 1, 500)
    w = v + g.normal(0, 0.1, 500)
    w[:5] += 4
    flag, _ = suspects("number", w, v)
    assert flag[:5].all() and flag[5:].mean() < 0.02


def test_a_sample_is_spread_or_new():
    assert sample(5, 10).tolist() == [0, 1, 2, 3, 4] and sample(100, 10, True).tolist() == list(range(90, 100))
    s = sample(1000, 100)
    assert len(s) == 100 and s[0] == 0 and s[-1] == 999


def test_the_range_of_a_gain_covers_the_truth():
    g = np.random.default_rng(0)
    y = np.array([0, 1] * 400)
    good, poor = (y + g.normal(0, s, 800) for s in (0.7, 1.5))
    r = boot("binary", y, [np.c_[-poor, poor]], [np.c_[-good, good]])
    assert r["low"] < r["gain"] < r["high"] and r["low"] > 0
    same = boot("binary", y, [np.c_[-poor, poor]], [np.c_[-poor, poor]])
    assert same["low"] == same["high"] == 0


def test_the_guard_sees_what_can_be_seen():
    d = table(4000, 1)[["a", "b", "c", "colour"]]
    noise = Noise(X)
    info = profile(X, d[:2000], noise) | {"levels": [0, 0.5, 1], "damage": {c: {"missing": [0, 0.2, 0.4], "swap": [0, 0.3, 0.6]} for c in X}, "clean": 0.9, "base": 0.5}
    fine = check(info, d[2000:])
    assert fine["state"] == "good" and fine["left"] > 0.98 and not any(q["drifted"] for q in fine["columns"])
    gaps = check(info, noise(d[2000:], "missing", 0.5, 1, ["a"]))
    assert gaps["columns"][0]["name"] == "a" and gaps["left"] == pytest.approx(0.8, abs=0.02) and gaps["expected"] == pytest.approx(0.82, abs=0.01)
    odd = check(info, d[2000:].assign(b=99.0, colour="pink"))
    assert odd["left"] == 0 and odd["state"] == "stop" and {q["name"] for q in odd["columns"][:2]} == {"b", "colour"}
    assert check(info, d[2000:].assign(a=d.a[2000:] + 0.8))["columns"][0]["drifted"]


def test_marks_for_gaps():
    plain, marked = Encoder().fit(X), Encoder(mark_all=True).fit(X)
    gone = X.assign(a=np.nan)
    assert len(marked.names) > len(plain.names)
    assert marked.transform(gone)[:, marked.names.index("a is missing")].all() and not marked.transform(X)[:, marked.names.index("a is missing")].any()


def test_roles_and_split():
    i = describe(table())
    assert {c["name"]: c["task"] for c in i["columns"]} == {"day": None, "a": "number", "b": "number", "c": "number", "colour": "classes", "amount": "number", "class": "classes", "won": "binary"}
    d = table().assign(nr=np.arange(900.0)).sample(frac=1, random_state=1)
    t = split(d, "won", "day", ["amount", "class"])
    assert t.by_time and (t.train, t.choose) == (540, 675) and list(t.X.columns) == ["a", "b", "c", "colour"] and "“nr” is not used: a row number." in t.notes
    assert d.loc[t.order[: t.choose], "day"].max() < d.loc[t.order[t.choose :], "day"].min()


def test_problems_are_explained():
    d = table()
    for target, text in (("nothing", "not in this file"), ("day", "cannot be predicted")):
        with pytest.raises(DataError, match=text):
            split(d, target)
    with pytest.raises(DataError, match="At least 600"):
        split(d.head(300), "won")
    assert list(read_table("x.csv", "Größe;Ja?\n1,5;ja\n".encode("cp1252") * 2).columns) == ["Größe", "Ja?"]


def test_every_model_can_be_built():
    for m in MODELS:
        for task in ("binary", "classes", "number"):
            for k in range(len(BRAKES[m])):
                build(m, task, k)


SETUPS = [("won", "day", ["amount", "class"]), ("class", None, ["amount", "won"]), ("amount", None, ["class", "won"])]


@pytest.mark.parametrize(("target", "day", "leave"), SETUPS)
def test_a_whole_study(target, day, leave, tmp_path):
    seen = []
    d = table(1500)
    r, k, test = run(d, {"target": target, "time": day, "leave": leave, "sizes": SMALL}, seen=seen.append)
    assert len(seen) > 100 and set(r["inputs"]) == set(r["labels"]) == set(MODELS)
    for part in ("inputs", "labels"):
        for vs in r[part].values():
            for v, ks in vs.items():
                for q in ks.values():
                    assert len(q["steps"]) == 6 and all(s["score"]["low"] <= s["score"]["mid"] + 1e-12 <= s["score"]["high"] + 2e-12 for s in q["steps"])
                    assert v != "plain" or q["kept"][0] == 1
    assert r["inputs"]["linear"]["plain"]["mix"]["kept"][5] < 0.9  # half of all values disturbed must hurt
    t = split(d, target, day, leave)
    m, v = r["best"]["m"], r["best"]["v"]
    now = score(r["task"], t.y[t.choose :], k.fitted.predict(d.loc[test].reset_index(drop=True)))
    assert now == pytest.approx(r["inputs"][m][v]["mix"]["steps"][0]["score"]["mid"], abs=0.04)
    names = [c["name"] for c in r["columns"]]
    assert set(names) == {"a", "b", "c", "colour"} and names[0] in ("a", "colour") and names[-1] == "c"  # c has no influence at all
    for q in r["suspects"]["listed"][:5]:
        given = d[target].iloc[q["row"] - 1]
        assert given == q["given"] if r["task"] != "number" else given == pytest.approx(q["given"])
    f, c = tmp_path / "protected.py", tmp_path / "data.csv"
    f.write_text(write_script(r, [n[0] for n in k.fitted.encoder.numbers], [n[0] for n in k.fitted.encoder.texts], "data.csv"), encoding="utf-8")
    d.to_csv(c, index=False)
    out = subprocess.run([sys.executable, str(f), str(c)], capture_output=True, text=True, check=False)
    assert out.returncode == 0, out.stderr
    values = [float(q.split()[-1]) for q in out.stdout.strip().splitlines()]
    assert len(values) == 4 and values[0] == pytest.approx(now, abs=0.1) and values[3] < values[0]


def test_the_same_study_gives_the_same_result():
    a, b = (run(table(700), {"target": "won", "leave": ["amount", "class"], "sizes": SMALL})[0] for _ in range(2))
    assert a == b


def test_a_study_can_be_stopped():
    n = []
    with pytest.raises(InterruptedError):
        run(table(), {"target": "won", "sizes": SMALL}, seen=n.append, stop=lambda: len(n) > 30)
