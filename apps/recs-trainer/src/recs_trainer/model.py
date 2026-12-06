"""Implicit-feedback matrix factorisation by alternating least squares (Hu, Koren, Volinsky 2008).

Positives (likes, matches, long conversations) have preference 1 and confidence
1 + alpha * weight. Passes have preference 0 and a confidence a little above the unobserved
default, so they count as weak negatives. Each student gets two vectors of `dims` numbers:
`taste` (what they like) and `appeal` (how others like them). The score that student a likes
student b is `taste[a] . appeal[b]`.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
from scipy import sparse


@dataclass
class Factors:
    taste: np.ndarray  # (n, dims): the "user" side
    appeal: np.ndarray  # (n, dims): the "item" side
    loss: list[float]


def _solve_side(
    fixed: np.ndarray,
    rows: sparse.csr_matrix,
    pos: sparse.csr_matrix,
    alpha: float,
    reg: float,
) -> np.ndarray:
    """Solves every row's vector given the other side. `rows` holds (confidence - 1) for all
    observed pairs; `pos` holds the confidence of the positive pairs only (preference 1)."""
    dims = fixed.shape[1]
    gram = fixed.T @ fixed + reg * np.eye(dims)
    out = np.zeros((rows.shape[0], dims))
    for u in range(rows.shape[0]):
        start, end = rows.indptr[u], rows.indptr[u + 1]
        if start == end:
            continue
        cols = rows.indices[start:end]
        extra = rows.data[start:end]  # c - 1
        y = fixed[cols]
        a = gram + (y.T * extra) @ y
        p_start, p_end = pos.indptr[u], pos.indptr[u + 1]
        b = np.zeros(dims)
        if p_end > p_start:
            b = pos.data[p_start:p_end] @ fixed[pos.indices[p_start:p_end]]
        out[u] = np.linalg.solve(a, b)
    return out


def _loss(
    taste: np.ndarray,
    appeal: np.ndarray,
    r: np.ndarray,
    c: np.ndarray,
    conf: np.ndarray,
    is_pos: np.ndarray,
    reg: float,
) -> float:
    """The weighted squared error over observed pairs plus regularisation. The unobserved
    pairs add a term that is the same every iteration, so it is left out."""
    pred = np.einsum("ij,ij->i", taste[r], appeal[c])
    err = float(np.sum(conf * (is_pos.astype(float) - pred) ** 2))
    return err + reg * float(np.sum(taste**2) + np.sum(appeal**2))


def train(
    n: int,
    events: list[tuple[int, int, float, bool]],
    dims: int,
    iterations: int,
    reg: float,
    alpha: float,
    seed: int,
) -> Factors:
    """`events`: (actor index, target index, weight, is_positive). Several events for the same
    pair add up (a like then a match), positives over negatives."""
    rng = np.random.default_rng(seed)
    weight: dict[tuple[int, int], float] = {}
    positive: dict[tuple[int, int], bool] = {}
    for u, i, w, is_pos in events:
        key = (u, i)
        if is_pos:
            weight[key] = (weight.get(key, 0.0) if positive.get(key) else 0.0) + w
            positive[key] = True
        elif not positive.get(key):
            weight[key] = max(weight.get(key, 0.0), w)
            positive[key] = False
    keys = list(weight)
    r = np.array([k[0] for k in keys], dtype=np.int64)
    c = np.array([k[1] for k in keys], dtype=np.int64)
    conf_minus_1 = np.array([alpha * weight[k] for k in keys])
    is_pos = np.array([positive[k] for k in keys])
    shape = (n, n)
    rows = sparse.csr_matrix((conf_minus_1, (r, c)), shape=shape)
    pos = sparse.csr_matrix((conf_minus_1[is_pos] + 1.0, (r[is_pos], c[is_pos])), shape=shape)
    pos_t = pos.T.tocsr()
    rows_t = rows.T.tocsr()

    taste = rng.normal(0, 0.1, (n, dims))
    appeal = rng.normal(0, 0.1, (n, dims))
    history: list[float] = []
    for _ in range(iterations):
        taste = _solve_side(appeal, rows, pos, alpha, reg)
        appeal = _solve_side(taste, rows_t, pos_t, alpha, reg)
        history.append(_loss(taste, appeal, r, c, 1.0 + conf_minus_1, is_pos, reg))
    return Factors(taste=taste, appeal=appeal, loss=history)


def reciprocal_score(
    taste: np.ndarray, appeal: np.ndarray, a: int | np.ndarray, b: int | np.ndarray
) -> np.ndarray:
    """Both directions: sqrt(P(a likes b) * P(b likes a)), each clamped to 0..1."""
    ab = np.clip(np.einsum("...j,...j->...", taste[a], appeal[b]), 0.0, 1.0)
    ba = np.clip(np.einsum("...j,...j->...", taste[b], appeal[a]), 0.0, 1.0)
    return np.sqrt(ab * ba)
