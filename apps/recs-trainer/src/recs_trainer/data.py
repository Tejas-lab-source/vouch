"""The training data: events between students, profile features, and the hold-out split."""

from __future__ import annotations

from dataclasses import dataclass, field

from .config import KIND_LIKE, KIND_MATCH, KIND_PASS, KIND_TEN_MESSAGES, PASS_WEIGHT, WEIGHTS

# Positives for the model: a like, a match, a ten-message conversation.
POSITIVE_KINDS = frozenset({KIND_LIKE, KIND_MATCH, KIND_TEN_MESSAGES})


@dataclass
class Event:
    actor: int
    target: int
    kind: int
    at: float


@dataclass
class Dataset:
    ids: list[str]
    events: list[Event]
    features: dict[int, list[str]] = field(default_factory=dict)
    truth: dict[int, int] = field(default_factory=dict)
    """Only in synthetic data: each student's hidden group (for tests, never used to train)."""

    @property
    def n(self) -> int:
        return len(self.ids)

    def swipes(self) -> int:
        """Likes and passes: what the data-size gate counts."""
        return sum(1 for e in self.events if e.kind in (KIND_LIKE, KIND_PASS))

    def active_users(self) -> int:
        """Students with at least one swipe in the window."""
        return len({e.actor for e in self.events if e.kind in (KIND_LIKE, KIND_PASS)})


def index_events(rows: list[tuple[str, str, int, float]]) -> Dataset:
    """Rows of (actor uuid, target uuid, kind, epoch seconds) → a dataset with dense indices."""
    index: dict[str, int] = {}
    ids: list[str] = []

    def ix(uid: str) -> int:
        if uid not in index:
            index[uid] = len(ids)
            ids.append(uid)
        return index[uid]

    events = [
        Event(ix(a), ix(t), kind, at)
        for a, t, kind, at in rows
        if a != t and (kind in POSITIVE_KINDS or kind == KIND_PASS)
    ]
    return Dataset(ids=ids, events=events)


def to_training(events: list[Event]) -> list[tuple[int, int, float, bool]]:
    """(actor, target, weight, is_positive): like 1, match 3, ten messages 5, pass weak negative."""
    return [
        (e.actor, e.target, WEIGHTS[e.kind], True)
        if e.kind in WEIGHTS
        else (e.actor, e.target, PASS_WEIGHT, False)
        for e in events
    ]


def split_holdout(
    data: Dataset, holdout: int
) -> tuple[list[Event], dict[int, list[int]], set[tuple[int, int]]]:
    """Holds out each student's latest `holdout` likes, if they have enough others left.

    Returns the training events (every event of a held-out pair is removed, so nothing leaks),
    the held-out targets per student, and the set of held-out pairs.
    """
    likes: dict[int, list[Event]] = {}
    for e in data.events:
        if e.kind == KIND_LIKE:
            likes.setdefault(e.actor, []).append(e)
    held: dict[int, list[int]] = {}
    pairs: set[tuple[int, int]] = set()
    for actor, mine in likes.items():
        if len(mine) < holdout + 3:
            continue
        mine.sort(key=lambda e: (e.at, e.target))
        latest = mine[-holdout:]
        held[actor] = [e.target for e in latest]
        pairs.update((actor, e.target) for e in latest)
    train = [e for e in data.events if (e.actor, e.target) not in pairs]
    return train, held, pairs
