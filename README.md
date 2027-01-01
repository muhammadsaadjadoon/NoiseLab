<p align="center"><img src="frontend/public/logo.svg" width="92" alt=""></p>

<h1 align="center">NoiseLab</h1>

<p align="center">A web app that makes your data dirty on purpose, and builds a model that can take it.</p>

<p align="center">
<a href="https://github.com/muhammadsaadjadoon/NoiseLab/actions/workflows/ci.yml"><img src="https://github.com/muhammadsaadjadoon/NoiseLab/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
<img src="https://img.shields.io/badge/Python-3.11%2B-3776AB?style=flat-square&logo=python&logoColor=white" alt="Python">
<img src="https://img.shields.io/badge/FastAPI-Backend-009688?style=flat-square&logo=fastapi&logoColor=white" alt="FastAPI">
<img src="https://img.shields.io/badge/scikit--learn-ML-F7931E?style=flat-square&logo=scikitlearn&logoColor=white" alt="scikit-learn">
<img src="https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=111" alt="React">
<img src="https://img.shields.io/badge/TypeScript-Web%20app-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript">
</p>

![NoiseLab: real data are never clean](docs/screenshots/readme-feature.png)

Models are tested on clean tables and then meet real ones: empty fields, values in the wrong row, typing errors, wrong labels. NoiseLab adds this dirt in exact doses, measures how much quality four models lose, finds the columns where a mistake is expensive, and tests two protections: regularization and noisy copies of the training data (data augmentation).

## What came out

Three real data sets, four models, four protections, 5 draws of noise. In this table, 20% of all values are disturbed.

| Data | Recommended | Clean | 20% noise, no protection | 20% noise, protected | Gain (95% range) |
|---|---|---:|---:|---:|---:|
| House prices | Boosted trees, noisy copies | 0.804 | 0.480 | **0.639** | +0.158 (+0.143 to +0.174) |
| Refunds | Boosted trees, both | 0.761 | 0.702 | **0.735** | +0.033 (+0.019 to +0.045) |
| Deposits | Random forest, both | 0.800 | 0.763 | **0.787** | +0.024 (+0.016 to +0.033) |

The measure is R² for the house prices and AUC for the other two.

- **The damage depends on the data.** With exact numbers that carry the whole answer (house prices), 5% noise takes 75% of the skill of the linear model, and at 20% it is worse than guessing. On the bank data, every model keeps more than 80%.
- **Noisy copies helped in 11 of 12 cases, regularization in 11 of 12**, both together in 12 of 12 (20% noise).
- **Protection can have a price.** On clean house prices, the protected model is 0.006 worse. On both bank data sets it is better even without noise.
- **One column can decide.** If only `median_income` is wrong in every row, boosted trees lose 79% of their skill, and still 56% with protection.
- **Not every error can be found.** NoiseLab finds about half of the randomly flipped labels on the bank data, but hardly any cases that were simply overlooked.

All results are in [docs/REPORT.md](docs/REPORT.md).

## Start

You need Python 3.11 or newer. The web part is already built, so Node.js is not needed.

**Windows:** double-click `start_windows.bat`.

**Any system:**

```bash
git clone https://github.com/muhammadsaadjadoon/NoiseLab.git
cd NoiseLab
python run.py
```

The first start installs the Python packages and takes a few minutes. Then the app opens at http://localhost:8000. You can look around as a guest.

In VS Code, open the folder and press `Ctrl+Shift+B`.

## Tour

### Sign in

![See how much dirt your model can take](docs/screenshots/readme-signin.png)

**See how much dirt your model can take, and make it stronger.** Or continue as a guest.

### Home

![Real data are never clean](docs/screenshots/readme-home.png)

**Values get lost, land in the wrong row, or are inexact.** NoiseLab adds this dirt on purpose and measures the damage.

### The study runs

![The study is running, training the models](docs/screenshots/readme-running.png)

**You can leave this page.** Measurements appear as they finish.

### Measuring

![305 measurements so far, disturbing the inputs](docs/screenshots/readme-measuring.png)

**Who stays strong, and who breaks.** The linear model falls first, the forest holds.

### Summary

![Boosted trees, protected by noisy copies](docs/screenshots/readme-summary.png)

**With 20% noise, R² is 0.644 instead of 0.518 without protection.** This is more than luck.

### Suspect labels

![Look at these rows first](docs/screenshots/readme-suspects.png)

**Rows whose label does not fit.** The most doubtful come first, and you can download them.

### Noise bench

![What the model believes, and what is true](docs/screenshots/readme-bench.png)

**Add noise by hand and watch a model break.** With 15 neighbours it would be 94.6% right instead of 79.6%.

### Account

![Profile, password, appearance, API key and your data](docs/screenshots/readme-account.png)

**Keep your work longer than 7 days.** Create an API key and check new data from your own code.

## The app

| | |
|---|---|
| ![Noisy inputs](docs/screenshots/02-inputs.png) **Noisy inputs.** Who stays strong, for each kind of noise. | ![Wrong labels](docs/screenshots/03-labels.png) **Wrong labels.** What they cost, and three ways to live with them. |
| ![Sensitive columns](docs/screenshots/04-columns.png) **Sensitive columns.** Every column is disturbed alone. | ![Protection](docs/screenshots/05-protection.png) **Protection.** Regularization, noisy copies, and both. |
| ![Advisor](docs/screenshots/06-advisor.png) **Advisor.** Say what noise you expect, get a model. | ![Suspect labels](docs/screenshots/07-suspects.png) **Suspect labels.** Rows of your own data whose label does not fit. |
| ![Data check](docs/screenshots/08-check.png) **Data check.** New rows are checked before the model scores them. | ![Noise bench](docs/screenshots/09-bench.png) **Noise bench.** Add noise by hand and watch a model break. |
| ![Home](docs/screenshots/10-home.png) **Home.** | ![Dark](docs/screenshots/11-dark.png) **Dark colours.** |

Also inside: a live page while a study runs, a [report](docs/screenshots/12-report.png) to print, a Python script that trains the protected model without NoiseLab, an API, search with `Ctrl+K`, notifications, and profiles.

## Use your own data

CSV, Excel or Parquet, up to 100 MB, with at least 600 rows. The target can be a number, two outcomes, or up to 12 classes. With a time column, the newest quarter of the rows is the test.

A quick study takes about one or two minutes on two cores.

## API

Create a key under Account, then:

```python
import requests

r = requests.post(
    "http://localhost:8000/api/v1/studies/STUDY_ID/check",
    headers={"Authorization": "Bearer YOUR_KEY"},
    json={"rows": [{"column": "value"}]},
).json()
print(r["state"], r["skill_left"])  # good, careful or stop
print(r["results"])
```

## Folders

```text
backend/noiselab/
├── engine/
│   ├── noise.py    four kinds of input noise, two kinds of wrong labels
│   ├── models.py   four models, their brakes, and the noisy copies
│   ├── study.py    the whole experiment
│   ├── measure.py  scores, losses, ranges from redrawn rows
│   ├── guard.py    checks new rows against the training data
│   ├── data.py     reads and splits tables
│   └── codegen.py  the Python script to download
├── live.py         the protected model scores new rows
├── api.py          accounts, studies, public API
└── jobs.py         runs studies in the background
backend/samples/    three real data sets (see data/README.md)
frontend/src/       React and TypeScript, charts drawn by hand
scripts/            builds the samples and the numbers of the report
```

```bash
cd backend  && pip install -r requirements-dev.txt && python -m pytest   # 31 tests
cd frontend && npm ci && npm test                                        # 10 tests
python run.py --build                                                    # after changes in frontend/src
```

## Limits

- The noise is made by a program. Real errors can have patterns, for example one clerk who always makes the same mistake. Check a sample of your data to learn which noise you have.
- The data check sees gaps, unknown texts and impossible numbers. It cannot see a wrong value that looks normal.
- A suspect label is a question, not a proof.
- Models learn from at most 12,000 rows, so that a study ends in minutes.

## Author

**Muhammad Saad Jadoon**, University of Haripur
[Portfolio](https://muhammadsaadjadoon.netlify.app) | [LinkedIn](https://www.linkedin.com/in/muhammad-saad-jadoon) | [GitHub](https://github.com/muhammadsaadjadoon)

© 2027 Muhammad Saad Jadoon. All rights reserved. This project is not open source.
