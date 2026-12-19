"""Algorithm Registry with Out-of-Repo External Research Plugin Loader."""

from __future__ import annotations

import importlib.util
import os
from pathlib import Path
from typing import Any, Callable

from .engines.consolidation import consolidate_memories
from .engines.decision_onnx import score_decision
from .engines.distillation_engine import distill_cognitive_tiers
from .engines.governance_audit import audit_p6_missingness
from .engines.prompt_evolver import evaluate_prompt_evolution
from .engines.recursive_obs import evaluate_recursive_observation
from .engines.retrieval import retrieve_memories
from .engines.rsi_engine import step_rsi_state_machine
from .engines.scp_field import evaluate_scp_field
from .engines.skill_sandbox import execute_skill_in_sandbox, verify_skill_in_sandbox
from .engines.sna import Interaction, SNAConfig, build_privacy_payload, compute_symbolic_capital
from .engines.steering import steer_prompt
from .engines.temporal_affect import evaluate_temporal_affect


HandlerFn = Callable[[dict[str, Any], dict[str, Any]], dict[str, Any]]


class AlgorithmRegistry:
    def __init__(self) -> None:
        self._slots: dict[str, dict[str, dict[str, Any]]] = {
            "scp": {},
            "temporal": {},
            "recursive_obs": {},
            "retrieval": {},
            "consolidation": {},
            "steering": {},
            "evolution": {},
            "sna": {},
            "governance": {},
            "decision": {},
            "rsi": {},
            "distillation": {},
            "skill_verify": {},
            "skill_execute": {},
        }
        self._register_builtins()

    def _register_builtins(self) -> None:
        self.register("scp", "baseline.scp_v1", "1.0.0", lambda p, _m: evaluate_scp_field(p))
        self.register("temporal", "baseline.chronos_aion_v1", "1.0.0", lambda p, _m: evaluate_temporal_affect(p))
        self.register("recursive_obs", "baseline.recursive_obs_v1", "1.0.0", lambda p, _m: evaluate_recursive_observation(p))
        self.register("retrieval", "baseline.fts_ppr_affect_v1", "1.0.0", lambda p, _m: retrieve_memories(p))
        self.register("consolidation", "baseline.living_consolidate_v1", "1.0.0", lambda p, _m: consolidate_memories(p))
        self.register(
            "steering",
            "baseline.schmitt_rotation_v1",
            "1.0.0",
            lambda p, m: steer_prompt(
                p,
                deterministic_seed=str(m.get("deterministicSeed", "default")),
                guardrail_mode=(m.get("volatileParams") or {}).get("guardrailMode"),
            ),
        )
        self.register(
            "evolution",
            "baseline.field_rsi_v1",
            "1.0.0",
            lambda p, m: evaluate_prompt_evolution(
                p,
                deterministic_seed=str(m.get("deterministicSeed", "default")),
                guardrail_mode=(m.get("volatileParams") or {}).get("guardrailMode"),
            ),
        )
        self.register("sna", "baseline.hybrid_pagerank_v1", "1.0.0", self._handle_sna)
        self.register("governance", "baseline.p6_audit_v1", "1.0.0", self._handle_governance)
        self.register("decision", "baseline.decision_onnx_v1", "1.0.0", lambda p, _m: score_decision(p))
        self.register("rsi", "baseline.living_rsi_v3", "3.0.0", lambda p, m: step_rsi_state_machine(p, m))
        self.register("distillation", "baseline.three_tier_distill_v3", "3.0.0", lambda p, m: distill_cognitive_tiers(p, m))
        self.register("skill_verify", "baseline.skill_sandbox_verify_v3", "3.0.0", lambda p, m: verify_skill_in_sandbox(p, m))
        self.register("skill_execute", "baseline.skill_sandbox_exec_v3", "3.0.0", lambda p, m: execute_skill_in_sandbox(p, m))

    def _handle_sna(self, payload: dict[str, Any], _meta: dict[str, Any]) -> dict[str, Any]:
        interactions = [
            Interaction(
                source=str(e["source"]),
                target=str(e["target"]),
                kind=str(e.get("kind", "message")),
                weight=float(e.get("weight", 1.0)),
                ts=float(e.get("ts", 0.0)),
                group_id=str(e.get("groupId", "")),
                sentiment=float(e.get("sentiment", 0.0)),
            )
            for e in (payload.get("interactions") or [])
        ]
        cfg = SNAConfig(
            window_days=float(payload.get("windowDays", 30.0)),
            min_edge_weight=float(payload.get("minEdgeWeight", 1.0)),
            mask_labels=bool(payload.get("masked", True)),
            now_ts=float(payload.get("nowTs", 0.0)),
        )
        result = build_privacy_payload(interactions, config=cfg)
        ai = payload.get("aiNodeId")
        if ai:
            valid = [v for v in interactions if cfg.allows(v)]
            persons = sorted({v.source for v in valid if v.target == ai and v.source != ai})
            if persons:
                capital = compute_symbolic_capital(valid, ai_node_id=ai, target_person_id=persons[0])
                result["meta"]["agentCapital"] = capital["ai_capital"]
                result["meta"]["meanHumanCapital"] = capital["core_mean_capital"]
                result["meta"]["displacement"] = None  # no independent baseline
        return result

    def _handle_governance(self, payload: dict[str, Any], _meta: dict[str, Any]) -> dict[str, Any]:
        return audit_p6_missingness(
            str(payload["dbPath"]),
            audience_id=payload.get("audienceId"), role_id=payload.get("roleId"),
        )

    def register(self, slot: str, algorithm_id: str, version: str, fn: HandlerFn) -> None:
        self._slots.setdefault(slot, {})[algorithm_id] = {
            "version": version,
            "fn": fn,
        }

    def load_external_dir(self, dir_path: str | Path | None = None) -> list[str]:
        target = Path(dir_path or os.environ.get("COMPANION_EXTERNAL_ALGO_DIR", ""))
        if not target or not target.is_dir():
            return []
        loaded: list[str] = []
        for file in sorted(target.glob("*.py")):
            if file.name.startswith("_"):
                continue
            spec = importlib.util.spec_from_file_location(f"ext_algo_{file.stem}", file)
            if spec is None or spec.loader is None:
                continue
            mod = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(mod)
            register_fn = getattr(mod, "register_algorithms", None)
            if callable(register_fn):
                register_fn(self)
                loaded.append(file.name)
        return loaded

    def resolved_id(self, slot: str, requested: str) -> str:
        choices = self._slots.get(slot, {})
        return requested if requested in choices else next(iter(choices), requested)

    def resolve(self, slot: str, algorithm_id: str) -> tuple[str, HandlerFn]:
        slot_map = self._slots.get(slot, {})
        if algorithm_id in slot_map:
            entry = slot_map[algorithm_id]
            return str(entry["version"]), entry["fn"]
        # Fall back to first registered baseline in that slot
        for default_id, entry in slot_map.items():
            return str(entry["version"]), entry["fn"]
        raise KeyError(f"No algorithm registered for slot: {slot}")

    def capabilities(self) -> dict[str, Any]:
        return {
            "slots": {
                slot: [{"algorithmId": aid, "version": entry["version"]} for aid, entry in items.items()]
                for slot, items in self._slots.items()
            }
        }
