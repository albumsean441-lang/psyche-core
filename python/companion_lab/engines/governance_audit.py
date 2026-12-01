"""Algorithm 4: Datable A Priori Governance Auditor & P6 Structural Missingness Checker."""

from __future__ import annotations

from pathlib import Path
import sqlite3
from typing import Any


def detect_script(text: str) -> str:
    cjk = 0
    latin = 0
    for ch in text:
        code = ord(ch)
        if 0x4E00 <= code <= 0x9FFF or 0x3400 <= code <= 0x4DBF:
            cjk += 1
        elif ("a" <= ch <= "z") or ("A" <= ch <= "Z"):
            latin += 1
    if cjk > 0 and latin > 0:
        return "mixed"
    if cjk > 0:
        return "cjk"
    if latin > 0:
        return "latin"
    return "other"


def compute_token_fertility(
    text: str,
    user_prompt_tokens: int,
    *,
    en_ref_fertility: float = 0.25,
) -> dict[str, Any]:
    """Measure real-abstraction cross-linguistic token tax (Petrov et al., 2023)."""
    s = str(text or "")
    unicode_chars = max(1, len(s))
    utf8_bytes = max(1, len(s.encode("utf-8")))
    toks = max(0, int(user_prompt_tokens))
    fertility_char = toks / unicode_chars
    fertility_byte = toks / utf8_bytes
    tax_ratio_en = fertility_char / max(1e-6, en_ref_fertility)
    return {
        "detectedScript": detect_script(s),
        "unicodeChars": len(s),
        "utf8Bytes": len(s.encode("utf-8")),
        "userPromptTokens": toks,
        "fertilityChar": round(fertility_char, 6),
        "fertilityByte": round(fertility_byte, 6),
        "taxRatioEn": round(tax_ratio_en, 6),
    }


def audit_p6_missingness(db_path: str, audience_id: str | None = None) -> dict[str, Any]:
    """Read-only SQLite audit enforcing P6 Structural Missingness != 0."""
    uri = Path(db_path).resolve().as_uri() + "?mode=ro"
    conn = sqlite3.connect(uri, uri=True)
    conn.row_factory = sqlite3.Row
    try:
        where = "WHERE audience_id = ?" if audience_id else ""
        params = (audience_id,) if audience_id else ()

        active_rows = conn.execute(
            f"SELECT outcome_code, COUNT(*) AS c FROM v_p6_active_slopes {where} GROUP BY outcome_code",
            params,
        ).fetchall()
        outage_rows = conn.execute(
            f"SELECT outcome_code, veto_layer, COUNT(*) AS c FROM v_p6_outage_episodes {where} GROUP BY outcome_code, veto_layer",
            params,
        ).fetchall()
        silent_shifts = conn.execute(
            "SELECT COUNT(*) AS c FROM governance_snapshots WHERE is_silent_undated_shift = 1"
        ).fetchone()
        total_shifts = conn.execute(
            "SELECT COUNT(*) AS c FROM governance_snapshots"
        ).fetchone()

        open_counts = {str(r["outcome_code"]): int(r["c"]) for r in active_rows}
        structural_counts = [
            {
                "outcomeCode": str(r["outcome_code"]),
                "vetoLayer": str(r["veto_layer"]),
                "count": int(r["c"]),
            }
            for r in outage_rows
        ]
        # Verify strict invariant: no SM_* code can ever appear in v_p6_active_slopes
        leaked = [k for k in open_counts if k.startswith("SM_")]
        return {
            "openObservedTotal": sum(open_counts.values()),
            "openObservedBreakdown": open_counts,
            "structuralMissingTotal": sum(x["count"] for x in structural_counts),
            "structuralMissingBreakdown": structural_counts,
            "p6LeakageDetected": len(leaked) > 0,
            "governanceSnapshotsTotal": int(total_shifts["c"]) if total_shifts else 0,
            "silentUndatedShiftsTotal": int(silent_shifts["c"]) if silent_shifts else 0,
        }
    finally:
        conn.close()
