"""Postgres in and out. The login is a member of `vouch_recs_trainer`: it reads two published
views and writes `discovery.cf_models` and `discovery.user_vectors`, and nothing else."""

from __future__ import annotations

import json
from typing import Any

import numpy as np

from .config import DIMS, Settings
from .data import Dataset, index_events
from .pipeline import Result

VEGETARIAN_GROUP = {"vegetarian", "eggetarian", "vegan", "jain"}


def features_of(row: dict[str, Any]) -> list[str]:
    """The same features R4 counts (`domain/taste.js`): never a language, state, college,
    gender or age; `prefer_not` is not a feature."""
    out = [f"i:{i}" for i in row.get("interests") or []]
    if row.get("looking_for"):
        out.append(f"lf:{row['looking_for']}")
    for field in ("drinking", "smoking", "workout"):
        value = row.get(field)
        if value and value != "prefer_not":
            out.append(f"ls:{field}:{value}")
    diet = row.get("diet")
    if diet == "non_vegetarian":
        out.append("dg:non_vegetarian")
    elif diet in VEGETARIAN_GROUP:
        out.append("dg:vegetarian_group")
    if row.get("course"):
        out.append(f"c:{row['course']}")
    return out


def load(conn: Any, window_days: int) -> Dataset:
    """Reads the window in one read-only transaction (a server-side cursor needs one)."""
    with conn.transaction():
        conn.execute("SET TRANSACTION READ ONLY")
        return _load(conn, window_days)


def _load(conn: Any, window_days: int) -> Dataset:
    with conn.cursor(name="events") as cur:
        cur.execute(
            """SELECT user_id::text, target_id::text, kind::int,
                      extract(epoch FROM created_at)::float8
               FROM discovery.training_events_v
               WHERE created_at >= now() - make_interval(days => %s)""",
            (window_days,),
        )
        data = index_events([tuple(r) for r in cur])  # type: ignore[misc]
    position = {uid: i for i, uid in enumerate(data.ids)}
    with conn.cursor(name="profiles") as cur:
        cur.execute(
            """SELECT user_id::text, looking_for, interests, drinking, smoking, workout, diet,
                      course
               FROM discovery.training_profiles_v"""
        )
        for uid, looking_for, interests, drinking, smoking, workout, diet, course in cur:
            if uid in position:
                data.features[position[uid]] = features_of(
                    {
                        "looking_for": looking_for,
                        "interests": interests,
                        "drinking": drinking,
                        "smoking": smoking,
                        "workout": workout,
                        "diet": diet,
                        "course": course,
                    }
                )
    return data


def save(conn: Any, result: Result, data: Dataset, s: Settings) -> int:
    """Writes the model record, and the vectors if the model is usable. One transaction: the
    API either sees a complete model version or none."""
    with conn.transaction(), conn.cursor() as cur:
        cur.execute("SELECT coalesce(max(version), 0) + 1 FROM discovery.cf_models")
        version = int(cur.fetchone()[0])
        cur.execute(
            """INSERT INTO discovery.cf_models
                 (version, window_days, dims, users, swipes, metrics, usable, reason)
               VALUES (%s, %s, %s, %s, %s, %s::jsonb, %s, %s)""",
            (
                version,
                s.window_days,
                DIMS,
                int(result.metrics["users"]),
                int(result.metrics["swipes"]),
                json.dumps(result.metrics),
                result.usable,
                result.reason,
            ),
        )
        if result.usable and result.factors is not None:
            taste = result.factors.taste.astype(np.float32)
            appeal = result.factors.appeal.astype(np.float32)
            active = sorted({e.actor for e in data.events} | {e.target for e in data.events})
            cur.executemany(
                """INSERT INTO discovery.user_vectors (model_version, user_id, vector, appeal)
                   VALUES (%s, %s::uuid, %s::real[], %s::real[])""",
                [(version, data.ids[i], taste[i].tolist(), appeal[i].tolist()) for i in active],
            )
        # Keep the newest versions' vectors only; the model records stay.
        cur.execute(
            """DELETE FROM discovery.user_vectors WHERE model_version NOT IN (
                 SELECT version FROM discovery.cf_models WHERE usable
                 ORDER BY version DESC LIMIT %s)""",
            (s.keep_versions,),
        )
    return version
