# Model robustness to noise injection

Lab problem 15: inject noise into features and labels. Measure the degradation. Identify sensitive features. Improve robustness with regularization or data augmentation.

| Task | Where |
|---|---|
| Noise in features and labels | Section 2 |
| Degradation | Sections 3 and 5 |
| Sensitive features | Section 4 |
| Regularization and data augmentation | Sections 5 and 6 |

## 1. Data and setup

| Data | Rows | Target | Measure | Test |
|---|---:|---|---|---|
| House prices | 20,640 | a number | R² and RMSE | random 25% |
| Refunds | 24,000 | yes or no | AUC and log loss | newest 25% |
| Deposits | 16,000 | yes or no | AUC and log loss | random 25% |

All data are real. Sources are in [data/README.md](../data/README.md).

- 60% of the rows teach, 15% choose the protection, 25% are the test. In this report, 6,000 rows teach, 2,000 choose and 4,000 test.
- Four models: linear or logistic regression, random forest, boosted trees, and a neural network.
- **Skill** makes the measures comparable: 100% is the quality of the same unprotected model on clean data, 0% is guessing (AUC 0.5, R² 0).
- Input noise was drawn 5 times, label noise 3 times. Tables show the average.

## 2. The noise

| Kind | What happens to the chosen share of the values |
|---|---|
| Missing | The value is lost. |
| Swapped | The value comes from another row, and looks normal. |
| Inexact | Every number gets a random error of this size, compared with its spread. This share of the texts gets a typo. |
| All kinds | Every value is hit with this chance, by one of the three. An inexact number then gets an error as large as its usual spread. |
| Wrong labels | A training label is replaced by a wrong one. |
| Overlooked cases | A training case with the event is recorded as if nothing had happened. |

Input noise hits the test rows, as in real use. The models do not learn again. Label noise hits the training rows, and every model learns again. The test always has the right labels.

## 3. Degradation by noisy inputs

Unprotected models, all kinds of noise together:

| Data | Model | 0% | 5% | 10% | 20% | 30% | 50% | Skill left at 20% |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| House prices | Linear model | 0.613 | 0.156 | −0.214 | −1.090 | −1.934 | −3.631 | worse than guessing |
| House prices | Random forest | 0.792 | 0.736 | 0.670 | 0.549 | 0.438 | 0.215 | 69% |
| House prices | Boosted trees | 0.811 | 0.733 | 0.641 | 0.480 | 0.317 | 0.010 | 59% |
| House prices | Neural network | 0.713 | 0.266 | −0.060 | −1.010 | −1.865 | −3.565 | worse than guessing |
| Refunds | Linear model | 0.771 | 0.761 | 0.752 | 0.731 | 0.716 | 0.682 | 85% |
| Refunds | Random forest | 0.723 | 0.719 | 0.717 | 0.703 | 0.691 | 0.670 | 91% |
| Refunds | Boosted trees | 0.744 | 0.735 | 0.726 | 0.702 | 0.680 | 0.653 | 83% |
| Refunds | Neural network | 0.773 | 0.762 | 0.751 | 0.722 | 0.705 | 0.670 | 81% |
| Deposits | Linear model | 0.795 | 0.788 | 0.778 | 0.763 | 0.744 | 0.712 | 89% |
| Deposits | Random forest | 0.769 | 0.768 | 0.768 | 0.763 | 0.763 | 0.745 | 98% |
| Deposits | Boosted trees | 0.766 | 0.764 | 0.754 | 0.746 | 0.731 | 0.704 | 93% |
| Deposits | Neural network | 0.793 | 0.791 | 0.780 | 0.765 | 0.752 | 0.725 | 90% |

Skill that is left with 20% of each kind alone:

| Data | Model | Missing | Swapped | Inexact |
|---|---|---:|---:|---:|
| House prices | Linear model | 44% | worse than guessing | worse than guessing |
| House prices | Random forest | 73% | 63% | 71% |
| House prices | Boosted trees | 67% | 49% | 60% |
| House prices | Neural network | 53% | 7% | worse than guessing |
| Refunds | Linear model | 87% | 83% | 93% |
| Refunds | Random forest | 93% | 88% | 99% |
| Refunds | Boosted trees | 84% | 80% | 88% |
| Refunds | Neural network | 77% | 83% | 94% |
| Deposits | Linear model | 87% | 89% | 95% |
| Deposits | Random forest | 99% | 97% | 101% |
| Deposits | Boosted trees | 91% | 91% | 93% |
| Deposits | Neural network | 93% | 94% | 95% |

- **Exact numbers are fragile.** The house prices depend on exact numbers. The linear model and the network add their inputs up, so one absurd value moves the sum without limit. Trees only ask if a value is above a border, so one wrong value changes one answer.
- **The best model on clean data is not the strongest.** For the house prices, boosted trees lead without noise (0.811 against 0.792 of the forest). With 20% noise, the forest leads (0.549 against 0.480).
- **The bank data lose slowly**, because many columns say similar things and replace each other.

## 4. Sensitive columns

Every value of one column comes from another row, and all other columns stay right. The table shows the lost skill for the three most sensitive columns:

| Data | Column | Linear model | Random forest | Boosted trees | Neural network | Recommended model, protected |
|---|---|---:|---:|---:|---:|---:|
| House prices | `median_income` | all | 71% | 79% | all | 56% |
| House prices | `longitude` | 73% | 31% | 65% | 47% | 19% |
| House prices | `latitude` | 80% | 23% | 57% | 53% | 16% |
| Refunds | `company_refund_rate` | 53% | 33% | 82% | 46% | 54% |
| Refunds | `issue` | 33% | 26% | 30% | 29% | 22% |
| Refunds | `sub_product` | 3% | 3% | 5% | 3% | 2% |
| Deposits | `emp_var_rate` | 34% | 10% | 5% | 9% | 1% |
| Deposits | `euribor3m` | 0% | 2% | 14% | 2% | 4% |
| Deposits | `contact` | 8% | 3% | 5% | 5% | 2% |

- The order depends on the model. `population` ruins the linear model and the network on the house prices, because a few districts are enormous, but it hardly disturbs the trees.
- Protection lowers the damage of a single column, but not to zero: when the most informative column is gone, its information is gone.
- Columns that say nearly the same, such as the economic indicators of the deposits, hide each other in this test.

## 5. Wrong labels

Each field shows the measure and the loss (log loss, or RMSE for the house prices). Regularization means one fixed, strong brake here:

| Data | Model | Right labels | 20% wrong | 20% wrong, regularization | 20% wrong, suspects removed |
|---|---|---:|---:|---:|---:|
| House prices | Linear model | 0.613 / 70.3 | 0.596 / 71.9 | 0.590 / 72.4 | 0.607 / 70.9 |
| House prices | Random forest | 0.792 / 51.6 | 0.721 / 59.8 | 0.682 / 63.8 | 0.743 / 57.4 |
| House prices | Boosted trees | 0.811 / 49.2 | 0.746 / 57.0 | 0.734 / 58.3 | 0.765 / 54.8 |
| House prices | Neural network | 0.713 / 60.6 | 0.683 / 63.7 | 0.612 / 70.4 | 0.697 / 62.2 |
| Refunds | Linear model | 0.771 / 0.316 | 0.714 / 0.417 | 0.750 / 0.412 | 0.739 / 0.351 |
| Refunds | Random forest | 0.723 / 0.356 | 0.626 / 0.448 | 0.729 / 0.414 | 0.693 / 0.393 |
| Refunds | Boosted trees | 0.744 / 0.348 | 0.646 / 0.412 | 0.728 / 0.403 | 0.712 / 0.366 |
| Refunds | Neural network | 0.773 / 0.318 | 0.709 / 0.429 | 0.749 / 0.427 | 0.737 / 0.353 |
| Deposits | Linear model | 0.795 / 0.271 | 0.774 / 0.381 | 0.779 / 0.382 | 0.777 / 0.296 |
| Deposits | Random forest | 0.769 / 0.364 | 0.711 / 0.410 | 0.776 / 0.381 | 0.765 / 0.363 |
| Deposits | Boosted trees | 0.766 / 0.295 | 0.712 / 0.390 | 0.763 / 0.382 | 0.764 / 0.329 |
| Deposits | Neural network | 0.793 / 0.271 | 0.749 / 0.378 | 0.766 / 0.398 | 0.777 / 0.299 |

- **Look at both numbers.** On the bank data, the order of the cases (AUC) often survives, while the chances become useless (log loss).
- **Removing suspects lowered the loss in 12 of 12 cases, regularization in 6 of 12.** Regularization raised the AUC in all 8 cases of the bank data, but made every model of the house prices worse: its numbers need details that a strong brake smooths away.

Suspect labels are found with confident learning: a forest that has never seen a row predicts it, and a label that it finds very unlikely is a suspect.

| Data | Wrong labels in the training | Found | Suspicion is right |
|---|---:|---:|---:|
| House prices | 5% | 20% | 39% |
| House prices | 20% | 10% | 80% |
| House prices | 40% | 2% | 95% |
| Refunds | 5% | 55% | 54% |
| Refunds | 20% | 52% | 80% |
| Refunds | 40% | 50% | 70% |
| Deposits | 5% | 65% | 43% |
| Deposits | 20% | 56% | 72% |
| Deposits | 40% | 51% | 68% |

Overlooked cases are different. At most 14% of them were found, because a missing event looks like any other case without one. They must be avoided when the data are recorded.

## 6. Protection against noisy inputs

With 20% of all values disturbed:

| Data | Model | No protection | Regularization | Noisy copies | Both |
|---|---|---:|---:|---:|---:|
| House prices | Linear model | −1.090 | 0.294 | 0.416 | 0.413 |
| House prices | Random forest | 0.549 | 0.570 | 0.607 | 0.605 |
| House prices | Boosted trees | 0.480 | 0.517 | **0.639** | 0.607 |
| House prices | Neural network | −1.010 | 0.379 | 0.508 | 0.356 |
| Refunds | Linear model | 0.731 | 0.727 | 0.739 | 0.732 |
| Refunds | Random forest | 0.703 | 0.729 | 0.709 | 0.731 |
| Refunds | Boosted trees | 0.702 | 0.725 | 0.735 | **0.735** |
| Refunds | Neural network | 0.722 | 0.725 | 0.729 | 0.736 |
| Deposits | Linear model | 0.763 | 0.768 | 0.779 | 0.777 |
| Deposits | Random forest | 0.763 | 0.778 | 0.769 | **0.787** |
| Deposits | Boosted trees | 0.746 | 0.777 | 0.766 | 0.785 |
| Deposits | Neural network | 0.765 | 0.769 | 0.763 | 0.780 |

Bold is the recommendation. It was chosen on the 15% of the rows, not on the test, so it need not be the highest number of the table.

- **Regularization** is a stronger brake. Its strength was chosen on the 15%:

| Data | Linear model | Random forest | Boosted trees | Neural network |
|---|---|---|---|---|
| House prices | C 0.001 | rows per leaf 5 | leaves per tree 8, rows per leaf 100, L2 penalty 20 | L2 penalty 50 |
| Refunds | C 0.01 | rows per leaf 20 | leaves per tree 8, rows per leaf 100, L2 penalty 20 | L2 penalty 1 |
| Deposits | C 0.01 | rows per leaf 20 | leaves per tree 4, rows per leaf 200, L2 penalty 50 | L2 penalty 1 |

- **Noisy copies** add the training data twice more, with 15% and 35% noise. The noise of the test is a different draw of the same kinds.
- Noisy copies were better than no protection in 11 of 12 cases, regularization in 11, both together in 12.
- **Is the gain real?** The ranges come from redrawn test rows:

| Data | With 20% noise | On clean data |
|---|---:|---:|
| House prices | +0.158 (+0.143 to +0.174) | −0.006 (−0.012 to −0.001) |
| Refunds | +0.033 (+0.019 to +0.045) | +0.017 (+0.004 to +0.029) |
| Deposits | +0.024 (+0.016 to +0.033) | +0.031 (+0.017 to +0.044) |

The gain under noise is more than luck in all three. On clean data, the protected model is slightly worse for the house prices and better for the bank data.

## 7. Recommendation

1. **Estimate your noise first.** Compare 50 rows with their source.
2. **Use noisy copies when the model depends on exact numbers.** The training noise should look like the real errors.
3. **When labels may be wrong, look for suspects first**, and compare them with their source. Regularization helps in addition when the outcome is yes or no and the model learns details by heart.
4. **Repair the source of the most sensitive column.** No protection replaces it.
5. **Check new rows before you score them.** The app gives a verdict: nothing unusual, use with care, or repair first.
6. **Measure on clean data, too.** Protection can cost a little quality.

## 8. Limits

- The noise is random and independent. Real errors often come in groups.
- The noisy copies contain the same kinds of noise as the test. Against other kinds, they can help less.
- Ranges cover the luck of the test rows, not the luck of the training.
- The data sets may contain errors of their own. "Clean" means: as published.

## 9. Repeat it

```bash
cd backend
python ../scripts/make_results.py
```

This takes about 7 minutes on two cores.

## Sources

- C. M. Bishop (1995). Training with Noise is Equivalent to Tikhonov Regularization. Neural Computation 7.
- C. G. Northcutt, L. Jiang, I. L. Chuang (2021). Confident Learning: Estimating Uncertainty in Dataset Labels. Journal of Artificial Intelligence Research 70.
- B. Frénay, M. Verleysen (2014). Classification in the Presence of Label Noise: a Survey. IEEE Transactions on Neural Networks and Learning Systems 25.
- B. Efron, R. J. Tibshirani (1993). An Introduction to the Bootstrap. Chapman and Hall.

© 2027 Muhammad Saad Jadoon. All rights reserved.
