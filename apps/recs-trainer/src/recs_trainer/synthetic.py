"""A synthetic campus with a planted structure, so tests can prove the trainer learns.

Students belong to hidden groups. Whether one likes another depends on the pair of groups
(an asymmetric matrix: who likes whom is not who is liked), plus noise. Profiles carry
interests that are only loosely tied to the group, so the R4 baseline has some signal but not
the whole story. With `signal=0` there is nothing to learn.
"""

from __future__ import annotations

import uuid

import numpy as np

from .config import KIND_LIKE, KIND_MATCH, KIND_PASS, KIND_TEN_MESSAGES
from .data import Dataset, index_events

INTEREST_BASE = 101


def generate(
    users: int = 600,
    groups: int = 6,
    swipes_per_user: int = 80,
    signal: float = 0.7,
    seed: int = 1,
    now: float = 1_800_000_000.0,
) -> Dataset:
    rng = np.random.default_rng(seed)
    ids = [
        str(uuid.UUID(int=int.from_bytes(rng.bytes(16), "big"), version=4)) for _ in range(users)
    ]
    group = rng.integers(0, groups, users)
    # Taste: group g likes group h with this chance. Mostly mutual (same group), partly
    # one-way (g likes g+1 more than g+1 likes g), so reciprocity matters.
    affinity = np.full((groups, groups), 0.06)
    for g in range(groups):
        affinity[g, g] = 0.5
        affinity[g, (g + 1) % groups] = 0.4
        affinity[(g + 1) % groups, g] = 0.15
    affinity = (1 - signal) * 0.2 + signal * affinity
    rows: list[tuple[str, str, int, float]] = []
    for u in range(users):
        targets = rng.choice([v for v in range(users) if v != u], swipes_per_user, replace=False)
        for step, v in enumerate(targets):
            at = now - (swipes_per_user - step) * 600.0 + float(rng.integers(0, 300))
            liked = rng.random() < affinity[group[u], group[v]]
            rows.append((ids[u], ids[v], KIND_LIKE if liked else KIND_PASS, at))
    # Matches and conversations follow from mutual likes.
    liked_pairs = {(a, b): at for a, b, k, at in rows if k == KIND_LIKE}
    for (a, b), at in list(liked_pairs.items()):
        if a < b and (b, a) in liked_pairs:
            when = max(at, liked_pairs[(b, a)]) + 60.0
            rows.append((a, b, KIND_MATCH, when))
            rows.append((b, a, KIND_MATCH, when))
            if rng.random() < 0.5:
                rows.append((a, b, KIND_TEN_MESSAGES, when + 3600.0))
                rows.append((b, a, KIND_TEN_MESSAGES, when + 3600.0))
    data = index_events(rows)
    position = {uid: i for i, uid in enumerate(data.ids)}
    by_id = {uid: g for uid, g in zip(ids, group, strict=True)}
    for uid, i in position.items():
        # A profile is only a loose hint of who someone is: the group's interest shows up in
        # 40% of profiles, the rest of the interests are noise.
        interests = {INTEREST_BASE + int(rng.integers(0, 30)) for _ in range(3)}
        if rng.random() < 0.4:
            interests.add(INTEREST_BASE + 40 + int(by_id[uid]))
        data.features[i] = [f"i:{x}" for x in sorted(interests)]
        data.truth[i] = int(by_id[uid])
    data.affinity = affinity  # type: ignore[attr-defined]
    return data


def main(argv: list[str] | None = None) -> int:
    """`python -m recs_trainer.synthetic --url ... --users 600`: writes a synthetic campus into
    `discovery.interactions` (tests and staging rehearsals only; needs a role that can insert)
    and prints each student's hidden group as JSON."""
    import argparse
    import json
    import time

    import psycopg

    parser = argparse.ArgumentParser()
    parser.add_argument("--url", required=True)
    parser.add_argument("--users", type=int, default=600)
    parser.add_argument("--groups", type=int, default=8)
    parser.add_argument("--swipes", type=int, default=120)
    parser.add_argument("--signal", type=float, default=0.9)
    parser.add_argument("--seed", type=int, default=3)
    args = parser.parse_args(argv)
    now = time.time()
    data = generate(args.users, args.groups, args.swipes, args.signal, args.seed, now=now)
    # Spread the events over the last 20 days so every one lands in a current partition.
    first = min(e.at for e in data.events)
    span = max(e.at for e in data.events) - first or 1.0
    rows = [
        (
            data.ids[e.actor],
            data.ids[e.target],
            e.kind,
            now - 20 * 86400 + (e.at - first) / span * 20 * 86400 - 60,
        )
        for e in data.events
    ]
    with psycopg.connect(args.url, autocommit=True) as conn, conn.cursor() as cur:
        cur.executemany(
            """INSERT INTO discovery.interactions (user_id, target_id, kind, created_at)
               VALUES (%s::uuid, %s::uuid, %s, to_timestamp(%s))""",
            rows,
        )
    print(json.dumps({"groups": {data.ids[i]: g for i, g in data.truth.items()}}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
