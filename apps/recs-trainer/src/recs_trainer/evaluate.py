"""Offline evaluation: recall@10 and NDCG@10 of the model against the R4 baseline.

For each student with held-out likes, the held-out targets are mixed with `negatives` targets
the student never met, and each model ranks the mix. Both models see exactly the same lists.
"""

from __future__ import annotations

import math
from collections.abc import Callable
from dataclasses import dataclass

import numpy as np

from .baseline import R4Baseline
from .data import Dataset, Event

K = 10

Scorer = Callable[[int, np.ndarray], np.ndarray]


@dataclass
class Metrics:
    recall: float
    ndcg: float
    students: int


def _ndcg(hits: list[int]) -> float:
    """Binary-relevance NDCG@K for the ranked list's hit positions (0-based)."""
    dcg = sum(1.0 / math.log2(p + 2) for p in hits if p < K)
    ideal = sum(1.0 / math.log2(i + 2) for i in range(min(len(hits), K)))
    return dcg / ideal if ideal else 0.0


def evaluate(
    held: dict[int, list[int]],
    train: list[Event],
    n: int,
    scorers: dict[str, Scorer],
    negatives: int,
    seed: int,
) -> dict[str, Metrics]:
    rng = np.random.default_rng(seed)
    met: dict[int, set[int]] = {}
    targets: set[int] = set()
    for e in train:
        met.setdefault(e.actor, set()).add(e.target)
        targets.add(e.target)
    pool = np.array(sorted(targets), dtype=np.int64)
    sums = {name: [0.0, 0.0, 0] for name in scorers}
    for actor, wanted in sorted(held.items()):
        seen = met.get(actor, set()) | set(wanted) | {actor}
        choices = pool[~np.isin(pool, list(seen))]
        if len(choices) == 0:
            continue
        picked = rng.choice(choices, size=min(negatives, len(choices)), replace=False)
        candidates = np.concatenate([np.array(wanted, dtype=np.int64), picked])
        relevant = np.zeros(len(candidates), dtype=bool)
        relevant[: len(wanted)] = True
        jitter = rng.random(len(candidates)) * 1e-9  # ties break the same way for every scorer
        for name, scorer in scorers.items():
            order = np.argsort(-(scorer(actor, candidates) + jitter), kind="stable")
            hits = [pos for pos, idx in enumerate(order[:K]) if relevant[idx]]
            sums[name][0] += len(hits) / len(wanted)
            sums[name][1] += _ndcg(hits)
            sums[name][2] += 1
    return {
        name: Metrics(
            recall=s[0] / s[2] if s[2] else 0.0,
            ndcg=s[1] / s[2] if s[2] else 0.0,
            students=s[2],
        )
        for name, s in sums.items()
    }


def baseline_scorer(data: Dataset, train: list[Event]) -> Scorer:
    base = R4Baseline.fit(data, train)
    return base.score_many
