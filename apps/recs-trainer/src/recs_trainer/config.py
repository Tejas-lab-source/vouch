"""Settings, from environment variables with the same names and defaults as the API's."""

from __future__ import annotations

import os
from dataclasses import dataclass

DIMS = 32
"""Numbers per vector: fixed by the table (`discovery.user_vectors`)."""

# Event kinds, as in `discovery.interactions`.
KIND_LIKE = 4
KIND_PASS = 5
KIND_MATCH = 6
KIND_TEN_MESSAGES = 10

# How much each outcome says (R5 spec): a pass is a weak negative.
WEIGHTS = {KIND_LIKE: 1.0, KIND_MATCH: 3.0, KIND_TEN_MESSAGES: 5.0}
PASS_WEIGHT = 0.25


@dataclass(frozen=True)
class Settings:
    window_days: int = 90
    min_users: int = 3000
    min_swipes: int = 200_000
    min_lift: float = 0.05
    iterations: int = 12
    reg: float = 0.1
    alpha: float = 20.0
    seed: int = 17
    holdout: int = 2
    negatives: int = 99
    keep_versions: int = 3


def _num(name: str, default: float) -> float:
    raw = os.environ.get(name)
    return float(raw) if raw not in (None, "") else default


def from_env() -> Settings:
    """Same names and defaults as the API (`RECS_R5_*`), so the two never disagree."""
    return Settings(
        window_days=int(_num("RECS_R5_WINDOW_DAYS", 90)),
        min_users=int(_num("RECS_R5_MIN_USERS", 3000)),
        min_swipes=int(_num("RECS_R5_MIN_SWIPES", 200_000)),
        min_lift=_num("RECS_R5_MIN_LIFT", 0.05),
    )
