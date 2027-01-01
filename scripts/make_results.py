"""Runs a study on every sample and saves the numbers of docs/REPORT.md. This takes about 15 minutes on two cores.

cd backend && python ../scripts/make_results.py
"""

import json
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

import pandas as pd

from noiselab.engine.data import tidy
from noiselab.engine.study import run

TASKS = {"houses": {"target": "price_thousand"}, "deposits": {"target": "subscribed"}, "refunds": {"target": "money_back", "time": "received"}}

if __name__ == "__main__":
    out = {}
    for name, task in TASKS.items():
        start = time.time()
        r = run(tidy(pd.read_parquet(ROOT / "backend" / "samples" / f"{name}.parquet")), {**task, "size": "normal"})[0]
        r["suspects"]["listed"] = r["suspects"]["listed"][:12]
        if name == "deposits":
            (ROOT / "frontend" / "src" / "test").mkdir(parents=True, exist_ok=True)
            (ROOT / "frontend" / "src" / "test" / "study.json").write_text(json.dumps(r, separators=(",", ":")), encoding="utf-8")
        out[name] = r
        print(name, r["best"], r["gain"]["noisy"], f"{time.time() - start:.0f} s", flush=True)
    (ROOT / "docs" / "results.json").write_text(json.dumps(out, separators=(",", ":")), encoding="utf-8")
