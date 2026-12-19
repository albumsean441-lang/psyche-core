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
    measured: tuple[str, int, int] | None = None,
) -> dict[str, Any]:
    """Measure real-abstraction cross-linguistic token tax (Petrov et al., 2023)."""
    s = str(text or "")
    script, chars, nbytes = measured or (detect_script(s), len(s), len(s.encode("utf-8")))
    unicode_chars = max(1, chars)
    utf8_bytes = max(1, nbytes)
    toks = max(0, int(user_prompt_tokens))
    fertility_char = toks / unicode_chars
    fertility_byte = toks / utf8_bytes
    tax_ratio_en = fertility_char / max(1e-6, en_ref_fertility)
    return {
        "detectedScript": script,
        "unicodeChars": chars,
        "utf8Bytes": nbytes,
        "userPromptTokens": toks,
        "fertilityChar": round(fertility_char, 6),
        "fertilityByte": round(fertility_byte, 6),
        "taxRatioEn": round(tax_ratio_en, 6),
    }


def audit_p6_missingness(db_path: str, audience_id: str | None = None, role_id: str | None = None) -> dict[str, Any]:
    """Read-only SQLite audit enforcing P6 Structural Missingness != 0."""
    uri = Path(db_path).resolve().as_uri() + "?mode=ro"
    conn = sqlite3.connect(uri, uri=True)
    conn.row_factory = sqlite3.Row
    try:
        filters = [(col, val) for col, val in (("role_id", role_id), ("audience_id", audience_id)) if val]
        where = "WHERE " + " AND ".join(k+"=?" for k, _ in filters) if filters else ""
        params = tuple(v for _, v in filters)

        active_rows = conn.execute(
            f"SELECT outcome_code, COUNT(*) AS c FROM v_p6_active_slopes {where} GROUP BY outcome_code",
            params,
        ).fetchall()
        outage_rows = conn.execute(
            f"SELECT outcome_code, veto_layer, COUNT(*) AS c FROM v_p6_outage_episodes {where} GROUP BY outcome_code, veto_layer",
            params,
        ).fetchall()
        role_where = " WHERE role_id=?" if role_id else ""
        role_params = (role_id,) if role_id else ()
        totals = conn.execute(
            "SELECT COUNT(*) AS n, SUM(is_silent_undated_shift) AS silent FROM governance_snapshots" + role_where,
            role_params,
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
        # Independently verify the TS ratios without reading or reconstructing any user text.
        checked = mismatches = 0
        try:
            cond = where + (" AND " if where else "WHERE ") + "user_prompt_tokens IS NOT NULL"
            rows = conn.execute(f"""SELECT detected_script, unicode_chars, utf8_bytes, user_prompt_tokens,
                                fertility_char, fertility_byte, tax_ratio_en FROM turn_telemetry {cond}
                                ORDER BY julianday(created_at) DESC LIMIT 128""", params)
            for script, chars, nbytes, tokens, fc, fb, tax in rows:
                if None in (chars, nbytes, fc, fb, tax):
                    continue
                check = compute_token_fertility("", tokens, measured=(script, chars, nbytes))
                checked += 1
                if any(abs(a - check[k]) > 1.01e-6 for a, k in zip(
                    (fc, fb, tax), ("fertilityChar", "fertilityByte", "taxRatioEn")
                )):
                    mismatches += 1
        except sqlite3.OperationalError as exc:
            if "no such" not in str(exc):
                raise
        leaked = [k for k in open_counts if k.startswith("SM_")]
        return {
            "openObservedTotal": sum(open_counts.values()),
            "openObservedBreakdown": open_counts,
            "structuralMissingTotal": sum(x["count"] for x in structural_counts),
            "structuralMissingBreakdown": structural_counts,
            "p6LeakageDetected": len(leaked) > 0,
            "governanceSnapshotsTotal": int(totals["n"]),
            "silentUndatedShiftsTotal": int(totals["silent"] or 0),
            "snapshotScope": "role" if role_id else "all",
            "fertilityAudit": {"checked": checked, "mismatches": mismatches if checked else None},
        }
    finally:
        conn.close()
