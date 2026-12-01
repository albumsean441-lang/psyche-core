"""Typed JSON-RPC 2.0 dataclasses matching packages/protocol/src/sidecar.ts."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any


@dataclass(frozen=True)
class SidecarMeta:
    trace_id: str
    deterministic_seed: str
    algorithm_id: str
    budget_ms: int = 250
    experiment_run_id: str | None = None
    arm: str | None = None
    volatile_params: dict[str, Any] = field(default_factory=dict)

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "SidecarMeta":
        return cls(
            trace_id=str(data.get("traceId", "")),
            deterministic_seed=str(data.get("deterministicSeed", "default")),
            algorithm_id=str(data.get("algorithmId", "baseline")),
            budget_ms=int(data.get("budgetMs", 250)),
            experiment_run_id=data.get("experimentRunId"),
            arm=data.get("arm"),
            volatile_params=dict(data.get("volatileParams") or {}),
        )
