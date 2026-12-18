"""Basic trainer test: load a tiny fixture of events and take one training step."""

from __future__ import annotations

import csv
from pathlib import Path

import numpy as np

from recs_trainer.config import KIND_LIKE, KIND_MATCH, KIND_PASS, KIND_TEN_MESSAGES
from recs_trainer.data import index_events, to_training
from recs_trainer.model import train

FIXTURE = Path(__file__).parent / "fixtures" / "events.csv"


def load_fixture() -> list[tuple[str, str, int, float]]:
    with FIXTURE.open(newline="") as f:
        return [
            (r["actor"], r["target"], int(r["kind"]), float(r["at"])) for r in csv.DictReader(f)
        ]


def test_loading_the_fixture_indexes_students_and_drops_bad_rows():
    data = index_events(load_fixture())
    # Self-swipes and unknown kinds are dropped; every other row is kept in order.
    assert data.n == 4
    assert data.ids == ["a", "b", "c", "d"]
    assert [e.kind for e in data.events] == [
        KIND_LIKE,
        KIND_PASS,
        KIND_LIKE,
        KIND_MATCH,
        KIND_TEN_MESSAGES,
        KIND_PASS,
        KIND_LIKE,
    ]
    assert data.swipes() == 5
    assert data.active_users() == 4


def test_one_training_step_on_the_fixture_gives_finite_factors():
    data = index_events(load_fixture())
    rows = to_training(data.events)
    assert sum(1 for *_, positive in rows if not positive) == 2
    factors = train(data.n, rows, dims=4, iterations=1, reg=0.1, alpha=20.0, seed=1)
    assert factors.taste.shape == (4, 4)
    assert factors.appeal.shape == (4, 4)
    assert len(factors.loss) == 1
    assert np.isfinite(factors.taste).all() and np.isfinite(factors.appeal).all()
    assert np.isfinite(factors.loss[0]) and factors.loss[0] >= 0
    # Same seed, same step.
    again = train(data.n, rows, dims=4, iterations=1, reg=0.1, alpha=20.0, seed=1)
    assert np.allclose(factors.taste, again.taste)
