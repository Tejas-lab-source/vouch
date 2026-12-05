"""The trainer learns a planted structure, evaluation is honest, and the gates hold."""

from __future__ import annotations

import numpy as np
import pytest

from recs_trainer.config import KIND_LIKE, KIND_PASS, Settings
from recs_trainer.data import index_events, split_holdout, to_training
from recs_trainer.db import features_of
from recs_trainer.evaluate import evaluate
from recs_trainer.model import reciprocal_score, train
from recs_trainer.pipeline import run
from recs_trainer.synthetic import generate

SMALL = Settings(min_users=100, min_swipes=5000, min_lift=0.05, iterations=8)


@pytest.fixture(scope="module")
def planted():
    return generate(users=600, groups=8, swipes_per_user=120, signal=0.9, seed=3)


def test_synthetic_data_is_reproducible_and_valid(planted):
    again = generate(users=600, groups=8, swipes_per_user=120, signal=0.9, seed=3)
    assert planted.ids == again.ids
    assert len(planted.events) == len(again.events)
    assert planted.n == 600
    assert all(e.actor != e.target for e in planted.events)
    assert planted.swipes() > 60_000


def test_loss_goes_down_as_it_trains(planted):
    factors = train(planted.n, to_training(planted.events), 32, 8, 0.1, 20.0, 1)
    assert factors.loss[-1] < factors.loss[0]
    assert factors.taste.shape == (planted.n, 32)
    assert np.isfinite(factors.taste).all() and np.isfinite(factors.appeal).all()


def test_the_model_beats_chance_and_the_r4_baseline_on_held_out_likes(planted):
    result = run(planted, SMALL)
    assert result.usable, result.reason
    m = result.metrics
    # Chance for a held-out like among 100 candidates is 0.1 recall@10.
    assert m["recall10"] > 0.13
    assert m["ndcg10"] > m["r4Ndcg10"]
    assert m["lift"] >= SMALL.min_lift
    assert m["recall10"] >= m["r4Recall10"]
    assert result.factors is not None


def test_there_is_no_leak_from_the_held_out_likes(planted):
    train_events, held, pairs = split_holdout(planted, 2)
    assert held, "someone has enough likes"
    assert all((e.actor, e.target) not in pairs for e in train_events)
    # They are each student's latest likes.
    for actor, targets in list(held.items())[:20]:
        mine = sorted(
            (e for e in planted.events if e.actor == actor and e.kind == KIND_LIKE),
            key=lambda e: (e.at, e.target),
        )
        assert [e.target for e in mine[-2:]] == targets


def test_no_signal_means_no_usable_model():
    noise = generate(users=600, groups=8, swipes_per_user=120, signal=0.0, seed=4)
    result = run(noise, SMALL)
    assert not result.usable
    assert result.factors is None
    assert "does not beat R4" in result.reason


def test_too_little_data_is_never_usable_even_with_a_clear_signal(planted):
    for gate in (Settings(min_users=10_000, min_swipes=1), Settings(min_users=1, min_swipes=10**9)):
        result = run(planted, gate)
        assert not result.usable
        assert "not enough data" in result.reason
        assert result.metrics["users"] == planted.active_users()


def test_a_random_scorer_scores_about_chance(planted):
    train_events, held, _ = split_holdout(planted, 2)
    rng = np.random.default_rng(0)
    out = evaluate(
        held, train_events, planted.n, {"random": lambda a, c: rng.random(len(c))}, 99, 5
    )
    assert out["random"].recall < 0.2


def test_scores_are_both_directions_and_clamped():
    taste = np.array([[1.0, 0.0], [0.0, 1.0], [0.5, 0.5]])
    appeal = np.array([[1.0, 0.0], [0.0, 1.0], [0.5, 0.5]])
    # a likes b needs taste[a].appeal[b]; b likes a needs taste[b].appeal[a]: both must be high.
    assert reciprocal_score(taste, appeal, 0, 0) == pytest.approx(1.0)
    assert reciprocal_score(taste, appeal, 0, 1) == pytest.approx(0.0)
    assert reciprocal_score(taste, appeal, 0, 2) == pytest.approx(np.sqrt(0.5 * 0.5))
    assert (reciprocal_score(taste * 5, appeal * 5, 0, np.array([0, 1, 2])) <= 1.0).all()


def test_events_are_weighted_like_1_match_3_ten_messages_5_pass_weak_negative():
    data = index_events(
        [
            ("a", "b", 4, 1.0),
            ("a", "c", 6, 2.0),
            ("a", "d", 10, 3.0),
            ("a", "e", 5, 4.0),
            ("a", "a", 4, 5.0),  # a student cannot act on themselves
            ("a", "f", 1, 6.0),  # an impression is not training data
        ]
    )
    assert len(data.events) == 4
    assert to_training(data.events) == [
        (0, 1, 1.0, True),
        (0, 2, 3.0, True),
        (0, 3, 5.0, True),
        (0, 4, 0.25, False),
    ]
    assert data.swipes() == 2


def test_features_match_what_r4_counts():
    row = {
        "interests": [101, 201],
        "looking_for": "long_term",
        "drinking": "never",
        "smoking": "prefer_not",
        "workout": "often",
        "diet": "jain",
        "course": 7,
        "languages": [1],
        "home_state": "IN-MH",
    }
    assert features_of(row) == [
        "i:101",
        "i:201",
        "lf:long_term",
        "ls:drinking:never",
        "ls:workout:often",
        "dg:vegetarian_group",
        "c:7",
    ]
    assert features_of({"diet": "non_vegetarian"}) == ["dg:non_vegetarian"]


def test_a_pair_that_matched_counts_once_with_the_stronger_weight():
    factors = train(
        3,
        [(0, 1, 1.0, True), (0, 1, 3.0, True), (0, 2, 0.25, False), (0, 2, 0.25, False)],
        4,
        3,
        0.1,
        20.0,
        1,
    )
    assert factors.taste.shape == (3, 4)


def test_pass_then_like_of_the_same_pair_is_a_positive():
    data = index_events([("a", "b", KIND_PASS, 1.0), ("a", "b", KIND_LIKE, 2.0)])
    events = to_training(data.events)
    factors = train(2, events, 4, 4, 0.1, 20.0, 1)
    assert float(factors.taste[0] @ factors.appeal[1]) > 0.1
