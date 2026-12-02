"""Empirical Field-Scoped Calibration Priors (v0.2.0-empirical-priors-v1).

Scientific & privacy invariants:
  1. Contains ONLY aggregate numerical priors calibrated on `public_group` (`train_60` / `val_replay_20`);
     ZERO raw or cleaned conversation text, ZERO PII, and `test_heldout_20` remains sealed/unread.
  2. STRICT FIELD ISOLATION: `private_dm` sample count in the offline archive is 0.
     `private_dm` and `session_isolated` retain their uncalibrated structural defaults
     and NEVER inherit `public_group` priors by extrapolation.
"""

from __future__ import annotations

from typing import Any

EMPIRICAL_PRIORS_SCHEMA_VERSION = "0.2.0-empirical-priors-v1"

PUBLIC_GROUP_SCP_VAR1_PRIORS: dict[str, float] = {
    "forgettingFactor": 0.99,
    "ridgeLambda": 1.0,
    "diagPrior": 0.15,
    "minEffectiveNForDErg": 25.0,
}

STRUCTURAL_DEFAULT_SCP_VAR1_PRIORS: dict[str, float] = {
    "forgettingFactor": 0.98,
    "ridgeLambda": 2.0,
    "diagPrior": 0.25,
    "minEffectiveNForDErg": 25.0,
}

PUBLIC_GROUP_TEMPORAL_AFFECT_PRIORS: dict[str, float] = {
    "tau_r_sec": 14400.0,
    "expectedReturnSec": 2268.0,
    "minChronosGapSec": 180.0,
    "eta_r": 0.35,
    "thetaR": 0.15,
    "thetaPi": 0.20,
    "idleFoldMinutes": 15.0,
}

STRUCTURAL_DEFAULT_TEMPORAL_AFFECT_PRIORS: dict[str, float] = {
    "tau_r_sec": 43200.0,
    "expectedReturnSec": 3600.0,
    "minChronosGapSec": 120.0,
    "eta_r": 0.35,
    "thetaR": 0.15,
    "thetaPi": 0.20,
    "idleFoldMinutes": 15.0,
}

PUBLIC_GROUP_LIVING_MEMORY_PRIORS: dict[str, Any] = {
    "fadeMemAgeThreshold": 0.18,
    "fadeMemCooldownDays": 7.0,
    "dailyDecayRate": 0.005,
    "protectImportanceThreshold": 0.85,
    "autoArchiveDays": 90,
    "BASE_HALF_LIFE_BY_KIND": {
        "relational_bond": 90.0,
        "semantic_fact": 45.0,
        "expression_rule": 45.0,
        "episode": 25.8,
        "life_trace": 14.1,
    },
    "ATOM_TTL_DEFAULTS": {
        "episodic": {"baseTtlDays": 9.4, "decayType": "exponential"},
        "planned": {"baseTtlDays": 2, "decayType": "step"},
        "factual": {"baseTtlDays": 180, "decayType": "exponential"},
        "relational": {"baseTtlDays": 90, "decayType": "linear"},
        "preference": {"baseTtlDays": 60, "decayType": "exponential"},
        "unknown": {"baseTtlDays": 30, "decayType": "exponential"},
    },
}

STRUCTURAL_DEFAULT_LIVING_MEMORY_PRIORS: dict[str, Any] = {
    "fadeMemAgeThreshold": 0.18,
    "fadeMemCooldownDays": 14.0,
    "dailyDecayRate": 0.005,
    "protectImportanceThreshold": 0.85,
    "autoArchiveDays": 120,
    "BASE_HALF_LIFE_BY_KIND": {
        "relational_bond": 90.0,
        "semantic_fact": 45.0,
        "expression_rule": 45.0,
        "episode": 28.0,
        "life_trace": 18.0,
    },
    "ATOM_TTL_DEFAULTS": {
        "episodic": {"baseTtlDays": 7, "decayType": "exponential"},
        "planned": {"baseTtlDays": 2, "decayType": "step"},
        "factual": {"baseTtlDays": 180, "decayType": "exponential"},
        "relational": {"baseTtlDays": 90, "decayType": "linear"},
        "preference": {"baseTtlDays": 60, "decayType": "exponential"},
        "unknown": {"baseTtlDays": 30, "decayType": "exponential"},
    },
}

PUBLIC_GROUP_GATE_PRIORS: dict[str, float] = {
    "groupReplyThreshold": 0.60,
    "debounceCompleteThreshold": 0.65,
    "debounceMinMs": 2500.0,
    "debounceMaxMs": 6000.0,
    "debounceTotalCeilingMs": 11000.0,
    "groupHighIntensityWindowSec": 120.0,
    "groupHighIntensityThreshold": 8.0,
    "groupHighIntensityCooldownSec": 180.0,
    "groupInterjectMinIntervalSec": 30.0,
    "groupInterjectMaxDaily": 28.0,
}


def resolve_scp_var1_priors(field_type: str) -> dict[str, float]:
    """Return calibrated VAR(1) priors strictly for `public_group`; retain structural defaults otherwise."""
    if field_type == "public_group":
        return dict(PUBLIC_GROUP_SCP_VAR1_PRIORS)
    return dict(STRUCTURAL_DEFAULT_SCP_VAR1_PRIORS)


def resolve_temporal_affect_priors(field_type: str) -> dict[str, float]:
    """Return calibrated Chronos/Aion priors strictly for `public_group`; retain defaults for DM/isolated."""
    if field_type == "public_group":
        return dict(PUBLIC_GROUP_TEMPORAL_AFFECT_PRIORS)
    return dict(STRUCTURAL_DEFAULT_TEMPORAL_AFFECT_PRIORS)


def resolve_living_memory_priors(field_type: str) -> dict[str, Any]:
    """Return calibrated FadeMem/TTL priors strictly for `public_group`; retain defaults for DM/isolated."""
    if field_type == "public_group":
        return PUBLIC_GROUP_LIVING_MEMORY_PRIORS
    return STRUCTURAL_DEFAULT_LIVING_MEMORY_PRIORS
