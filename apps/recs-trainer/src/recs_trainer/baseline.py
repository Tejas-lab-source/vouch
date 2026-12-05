"""The R4 baseline for the offline comparison: the same taste and reciprocity idea as the live
scorer (ADR 0060), computed from the training split's swipes and the profile features."""

from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np

from .config import KIND_LIKE, KIND_PASS
from .data import Dataset, Event

SUMMARY_SIZE = 32
MIN_SHOWN = 3


@dataclass
class _Summary:
    overall: float
    weights: dict[str, float] = field(default_factory=dict)


def _chance(summary: _Summary, features: list[str]) -> float:
    if not features:
        return min(1.0, max(0.0, summary.overall))
    total = sum(summary.weights.get(f, 0.0) for f in features)
    return min(1.0, max(0.0, summary.overall + total / len(features)))


@dataclass
class R4Baseline:
    summaries: dict[int, _Summary]
    features: dict[int, list[str]]
    prior: _Summary

    @classmethod
    def fit(cls, data: Dataset, train: list[Event]) -> R4Baseline:
        shown: dict[int, dict[str, int]] = {}
        liked: dict[int, dict[str, int]] = {}
        swipes: dict[int, int] = {}
        likes: dict[int, int] = {}
        for e in train:
            if e.kind not in (KIND_LIKE, KIND_PASS):
                continue
            swipes[e.actor] = swipes.get(e.actor, 0) + 1
            if e.kind == KIND_LIKE:
                likes[e.actor] = likes.get(e.actor, 0) + 1
            for f in data.features.get(e.target, []):
                shown.setdefault(e.actor, {})[f] = shown.setdefault(e.actor, {}).get(f, 0) + 1
                if e.kind == KIND_LIKE:
                    liked.setdefault(e.actor, {})[f] = liked.setdefault(e.actor, {}).get(f, 0) + 1
        summaries: dict[int, _Summary] = {}
        for actor, count in swipes.items():
            overall = (likes.get(actor, 0) + 1) / (count + 2)
            mine = shown.get(actor, {})
            scored = [
                (f, (liked.get(actor, {}).get(f, 0) + 1) / (n + 2) - overall)
                for f, n in mine.items()
                if n >= MIN_SHOWN
            ]
            scored.sort(key=lambda kv: (-abs(kv[1]), kv[0]))
            summaries[actor] = _Summary(overall, dict(scored[:SUMMARY_SIZE]))
        return cls(summaries, data.features, _Summary(0.5))

    def score(self, a: int, b: int) -> float:
        sa = self.summaries.get(a, self.prior)
        sb = self.summaries.get(b, self.prior)
        return float(
            np.sqrt(_chance(sa, self.features.get(b, [])) * _chance(sb, self.features.get(a, [])))
        )

    def score_many(self, a: int, candidates: np.ndarray) -> np.ndarray:
        return np.array([self.score(a, int(b)) for b in candidates])
