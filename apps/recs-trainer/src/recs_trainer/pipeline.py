"""One training run: split, train, evaluate against R4, decide whether the model is usable,
and (only if it is) retrain on everything for the vectors that get written."""

from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np

from .config import DIMS, Settings
from .data import Dataset, split_holdout, to_training
from .evaluate import Metrics, baseline_scorer, evaluate
from .model import Factors, reciprocal_score, train


@dataclass
class Result:
    usable: bool
    reason: str
    metrics: dict[str, float | int]
    factors: Factors | None


def _lift(model: Metrics, base: Metrics) -> float:
    return model.ndcg / base.ndcg - 1.0 if base.ndcg > 0 else (math.inf if model.ndcg > 0 else 0.0)


def run(data: Dataset, s: Settings) -> Result:
    users, swipes = data.active_users(), data.swipes()
    metrics: dict[str, float | int] = {"users": users, "swipes": swipes}
    if users < s.min_users or swipes < s.min_swipes:
        # Too little data: the model is not even trained for use (the numbers above say why).
        return Result(
            False,
            f"not enough data: {users} active students (need {s.min_users}), "
            f"{swipes} swipes (need {s.min_swipes})",
            metrics,
            None,
        )
    split, held, _ = split_holdout(data, s.holdout)
    if not held:
        return Result(False, "no student has enough likes to hold out", metrics, None)
    first = train(data.n, to_training(split), DIMS, s.iterations, s.reg, s.alpha, s.seed)
    model_scorer = lambda a, c: reciprocal_score(first.taste, first.appeal, a, c)  # noqa: E731
    results = evaluate(
        held,
        split,
        data.n,
        {"cf": model_scorer, "r4": baseline_scorer(data, split)},
        s.negatives,
        s.seed,
    )
    cf, r4 = results["cf"], results["r4"]
    lift = _lift(cf, r4)
    metrics |= {
        "recall10": round(cf.recall, 4),
        "ndcg10": round(cf.ndcg, 4),
        "r4Recall10": round(r4.recall, 4),
        "r4Ndcg10": round(r4.ndcg, 4),
        "lift": round(lift, 4) if math.isfinite(lift) else 999.0,
        "evaluatedStudents": cf.students,
        "finalLoss": round(first.loss[-1], 2),
    }
    if not (lift >= s.min_lift and cf.recall >= r4.recall):
        return Result(
            False,
            f"does not beat R4 by {s.min_lift:.0%}: NDCG@10 lift {lift:.1%}, "
            f"recall@10 {cf.recall:.3f} vs {r4.recall:.3f}",
            metrics,
            None,
        )
    final = train(data.n, to_training(data.events), DIMS, s.iterations, s.reg, s.alpha, s.seed)
    return Result(True, "beats R4", metrics, final)


def vectors(factors: Factors) -> tuple[np.ndarray, np.ndarray]:
    return factors.taste.astype(np.float32), factors.appeal.astype(np.float32)
