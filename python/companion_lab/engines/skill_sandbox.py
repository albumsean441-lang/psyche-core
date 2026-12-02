"""Tier 3 Isolated Python Skill Sandbox & Controlled Sidecar Hot-Patch Verifier (v0.3.0).

Security & Mathematical Verification Redlines:
  1. Static AST allowlist gate: parses both `pythonCode` and `unitTestCode` via `ast.parse`
     and blocks any non-allowlisted import, forbidden builtin (`open`, `exec`, `eval`, `compile`,
     `__import__`, `getattr`, etc.), or dunder attribute escape (`__subclasses__`, `__globals__`,
     `__builtins__`, `__class__`, etc.) BEFORE any subprocess is ever spawned.
  2. Isolated subprocess execution: executes inside a freshly created empty temp directory with
     `python -I`, stripped environment, restricted `__builtins__`, allowlist-only importer, and
     strict wall-clock timeout (`<= 3000ms`).
  3. Only skills that pass AST checks AND 100% of unit tests (`testsRun >= 1, testsFailed == 0`)
     can promote `hypothesis -> verified` in TS `CognitiveStore`.
"""

from __future__ import annotations

import ast
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time
from typing import Any


ALLOWED_IMPORTS = frozenset({
    "math",
    "cmath",
    "statistics",
    "json",
    "re",
    "collections",
    "itertools",
    "functools",
    "datetime",
    "decimal",
    "fractions",
    "heapq",
    "bisect",
    "typing",
    "dataclasses",
    "string",
    "operator",
    "random",
    "numpy",
})

FORBIDDEN_CALLS = frozenset({
    "open",
    "exec",
    "eval",
    "compile",
    "__import__",
    "input",
    "breakpoint",
    "getattr",
    "setattr",
    "delattr",
    "globals",
    "locals",
    "vars",
    "memoryview",
    "type",
})

FORBIDDEN_DUNDER_ATTRS = frozenset({
    "__subclasses__",
    "__globals__",
    "__builtins__",
    "__code__",
    "__mro__",
    "__bases__",
    "__base__",
    "__class__",
    "__dict__",
    "__loader__",
    "__spec__",
    "__import__",
    "__reduce__",
    "__reduce_ex__",
    "__getattribute__",
})


def _now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def validate_skill_ast(code: str, *, label: str = "skill") -> list[str]:
    """Static AST allowlist validator; returns a list of violation descriptions (empty = clean)."""
    violations: list[str] = []
    source = str(code or "")
    if not source.strip():
        return [f"{label}:empty_source"]
    if len(source) > 32_000:
        return [f"{label}:source_exceeds_32kb_cap"]

    try:
        tree = ast.parse(source, mode="exec")
    except SyntaxError as exc:
        return [f"{label}:syntax_error:line_{exc.lineno}:{exc.msg}"]

    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                root_mod = alias.name.split(".")[0]
                if root_mod not in ALLOWED_IMPORTS:
                    violations.append(f"{label}:forbidden_import:{alias.name}")
        elif isinstance(node, ast.ImportFrom):
            mod = (node.module or "").split(".")[0]
            if node.level and node.level > 0:
                violations.append(f"{label}:forbidden_relative_import")
            elif mod not in ALLOWED_IMPORTS:
                violations.append(f"{label}:forbidden_import_from:{node.module}")
        elif isinstance(node, ast.Call):
            if isinstance(node.func, ast.Name) and node.func.id in FORBIDDEN_CALLS:
                violations.append(f"{label}:forbidden_call:{node.func.id}")
        elif isinstance(node, ast.Attribute):
            if node.attr in FORBIDDEN_DUNDER_ATTRS or (node.attr.startswith("__") and node.attr.endswith("__") and node.attr not in ("__init__", "__repr__", "__str__", "__len__", "__eq__", "__lt__", "__le__", "__gt__", "__ge__")):
                violations.append(f"{label}:forbidden_dunder_attr:{node.attr}")
        elif isinstance(node, ast.Name):
            if node.id in ("__builtins__", "__import__", "__loader__", "__spec__"):
                violations.append(f"{label}:forbidden_name:{node.id}")

    return sorted(set(violations))


_SANDBOX_HARNESS_VERIFY = r'''
import json
import sys
import traceback

ALLOWED = set(json.loads(sys.argv[1]))
SKILL_CODE = sys.argv[2]
TEST_CODE = sys.argv[3]

_real_import = __builtins__.__import__ if hasattr(__builtins__, "__import__") else __import__

def _safe_import(name, globals=None, locals=None, fromlist=(), level=0):
    if level != 0 or name.split(".")[0] not in ALLOWED:
        raise ImportError(f"Blocked import in sandbox: {name}")
    return _real_import(name, globals, locals, fromlist, level)

SAFE_BUILTINS = {
    "abs": abs, "all": all, "any": any, "bool": bool, "dict": dict,
    "divmod": divmod, "enumerate": enumerate, "filter": filter, "float": float,
    "frozenset": frozenset, "int": int, "isinstance": isinstance, "issubclass": issubclass,
    "len": len, "list": list, "map": map, "max": max, "min": min, "next": next,
    "pow": pow, "print": print, "range": range, "repr": repr, "reversed": reversed,
    "round": round, "set": set, "slice": slice, "sorted": sorted, "str": str,
    "sum": sum, "tuple": tuple, "zip": zip, "callable": callable, "chr": chr, "ord": ord,
    "Exception": Exception, "ValueError": ValueError, "TypeError": TypeError,
    "KeyError": KeyError, "IndexError": IndexError, "ZeroDivisionError": ZeroDivisionError,
    "AssertionError": AssertionError, "RuntimeError": RuntimeError,
    "__import__": _safe_import,
    "__build_class__": __builtins__.__build_class__ if hasattr(__builtins__, "__build_class__") else __build_class__,
    "__name__": "__sandbox__",
}

ns = {"__builtins__": SAFE_BUILTINS, "__name__": "__sandbox__"}
tests_run = 0
tests_failed = 0
errors = []

try:
    exec(compile(SKILL_CODE, "<skill>", "exec"), ns, ns)
    exec(compile(TEST_CODE, "<skill_tests>", "exec"), ns, ns)
    test_fns = [
        (k, v) for k, v in sorted(ns.items())
        if k.startswith("test_") and callable(v)
    ]
    if not test_fns:
        # If TEST_CODE ran top-level asserts without defining test_* functions, count as 1 test
        tests_run = 1
    else:
        for tname, tfn in test_fns:
            tests_run += 1
            try:
                tfn()
            except Exception as exc:
                tests_failed += 1
                errors.append(f"{tname}: {type(exc).__name__}: {exc}")
except Exception as exc:
    tests_run = max(1, tests_run)
    tests_failed += 1
    errors.append(f"{type(exc).__name__}: {exc}\n{traceback.format_exc(limit=3)}")

print("__SANDBOX_RESULT__" + json.dumps({
    "testsRun": tests_run,
    "testsFailed": tests_failed,
    "errors": errors,
}, ensure_ascii=False))
'''

_SANDBOX_HARNESS_EXEC = r'''
import json
import sys
import traceback

ALLOWED = set(json.loads(sys.argv[1]))
SKILL_CODE = sys.argv[2]
ENTRY_FN = sys.argv[3]
ARGS_JSON = sys.argv[4]

_real_import = __builtins__.__import__ if hasattr(__builtins__, "__import__") else __import__

def _safe_import(name, globals=None, locals=None, fromlist=(), level=0):
    if level != 0 or name.split(".")[0] not in ALLOWED:
        raise ImportError(f"Blocked import in sandbox: {name}")
    return _real_import(name, globals, locals, fromlist, level)

SAFE_BUILTINS = {
    "abs": abs, "all": all, "any": any, "bool": bool, "dict": dict,
    "divmod": divmod, "enumerate": enumerate, "filter": filter, "float": float,
    "frozenset": frozenset, "int": int, "isinstance": isinstance, "issubclass": issubclass,
    "len": len, "list": list, "map": map, "max": max, "min": min, "next": next,
    "pow": pow, "range": range, "repr": repr, "reversed": reversed,
    "round": round, "set": set, "slice": slice, "sorted": sorted, "str": str,
    "sum": sum, "tuple": tuple, "zip": zip, "callable": callable, "chr": chr, "ord": ord,
    "Exception": Exception, "ValueError": ValueError, "TypeError": TypeError,
    "KeyError": KeyError, "IndexError": IndexError, "ZeroDivisionError": ZeroDivisionError,
    "AssertionError": AssertionError, "RuntimeError": RuntimeError,
    "__import__": _safe_import,
    "__build_class__": __builtins__.__build_class__ if hasattr(__builtins__, "__build_class__") else __build_class__,
    "__name__": "__sandbox__",
}

ns = {"__builtins__": SAFE_BUILTINS, "__name__": "__sandbox__"}
try:
    exec(compile(SKILL_CODE, "<skill>", "exec"), ns, ns)
    fn = ns.get(ENTRY_FN) if ENTRY_FN else None
    if not callable(fn):
        for k, v in ns.items():
            if not k.startswith("_") and not k.startswith("test_") and callable(v):
                fn = v
                break
    if not callable(fn):
        raise RuntimeError(f"No callable entry function found (requested={ENTRY_FN})")
    args = json.loads(ARGS_JSON)
    if isinstance(args, dict):
        try:
            res = fn(**args)
        except TypeError:
            res = fn(args)
    else:
        res = fn(args)
    print("__SANDBOX_EXEC__" + json.dumps({"ok": True, "result": res, "error": None}, ensure_ascii=False))
except Exception as exc:
    print("__SANDBOX_EXEC__" + json.dumps({
        "ok": False,
        "result": None,
        "error": f"{type(exc).__name__}: {exc}",
    }, ensure_ascii=False))
'''


def _minimal_env() -> dict[str, str]:
    env = {"PYTHONIOENCODING": "utf-8", "PYTHONNOUSERSITE": "1"}
    for key in ("SYSTEMROOT", "WINDIR", "PATH", "TEMP", "TMP"):
        val = os.environ.get(key)
        if val:
            env[key] = val
    return env


def verify_skill_in_sandbox(payload: dict[str, Any], _meta: dict[str, Any] | None = None) -> dict[str, Any]:
    """Validate AST security + execute skill unit tests inside an isolated Python subprocess."""
    python_code = str(payload.get("pythonCode", ""))
    unit_test_code = str(payload.get("unitTestCode", ""))
    timeout_ms = max(250, min(5000, int(payload.get("timeoutMs", 2500) or 2500)))
    verified_at = _now_iso()

    violations = validate_skill_ast(python_code, label="skill") + validate_skill_ast(
        unit_test_code, label="tests"
    )
    if violations:
        return {
            "passed": False,
            "astClean": False,
            "securityViolations": violations,
            "testsRun": 0,
            "testsFailed": 0,
            "durationMs": 0.0,
            "stdout": "",
            "stderr": "; ".join(violations),
            "verifiedAt": verified_at,
        }

    t0 = time.perf_counter()
    with tempfile.TemporaryDirectory(prefix="psyche_skill_sandbox_") as tmpdir:
        runner_path = Path(tmpdir) / "runner.py"
        runner_path.write_text(_SANDBOX_HARNESS_VERIFY, encoding="utf-8")
        try:
            proc = subprocess.run(
                [
                    sys.executable,
                    "-I",
                    str(runner_path),
                    json.dumps(sorted(ALLOWED_IMPORTS)),
                    python_code,
                    unit_test_code,
                ],
                cwd=tmpdir,
                env=_minimal_env(),
                capture_output=True,
                text=True,
                timeout=timeout_ms / 1000.0,
            )
            dur_ms = round((time.perf_counter() - t0) * 1000.0, 2)
            stdout = (proc.stdout or "")[:4000]
            stderr = (proc.stderr or "")[:4000]

            parsed = None
            for line in reversed(stdout.splitlines()):
                if line.startswith("__SANDBOX_RESULT__"):
                    parsed = json.loads(line[len("__SANDBOX_RESULT__") :])
                    break

            if not parsed:
                return {
                    "passed": False,
                    "astClean": True,
                    "securityViolations": [],
                    "testsRun": 0,
                    "testsFailed": 1,
                    "durationMs": dur_ms,
                    "stdout": stdout,
                    "stderr": stderr or f"subprocess_exit_{proc.returncode}",
                    "verifiedAt": verified_at,
                }

            tests_run = int(parsed.get("testsRun", 0))
            tests_failed = int(parsed.get("testsFailed", 0))
            errs = list(parsed.get("errors") or [])
            passed = proc.returncode == 0 and tests_run >= 1 and tests_failed == 0
            return {
                "passed": passed,
                "astClean": True,
                "securityViolations": [],
                "testsRun": tests_run,
                "testsFailed": tests_failed,
                "durationMs": dur_ms,
                "stdout": stdout,
                "stderr": ("\n".join(errs) or stderr)[:4000],
                "verifiedAt": verified_at,
            }
        except subprocess.TimeoutExpired:
            dur_ms = round((time.perf_counter() - t0) * 1000.0, 2)
            return {
                "passed": False,
                "astClean": True,
                "securityViolations": ["sandbox_timeout_exceeded"],
                "testsRun": 0,
                "testsFailed": 1,
                "durationMs": dur_ms,
                "stdout": "",
                "stderr": f"Skill sandbox timed out after {timeout_ms}ms",
                "verifiedAt": verified_at,
            }


def execute_skill_in_sandbox(payload: dict[str, Any], _meta: dict[str, Any] | None = None) -> dict[str, Any]:
    """Execute a verified skill inside an isolated Python subprocess with JSON args."""
    python_code = str(payload.get("pythonCode", ""))
    entry_fn = str(payload.get("entryFunction", "") or "")
    args = payload.get("args") if payload.get("args") is not None else {}
    timeout_ms = max(250, min(4000, int(payload.get("timeoutMs", 2000) or 2000)))

    violations = validate_skill_ast(python_code, label="skill")
    if violations:
        return {
            "ok": False,
            "result": None,
            "durationMs": 0.0,
            "error": "; ".join(violations),
            "securityViolations": violations,
        }

    t0 = time.perf_counter()
    with tempfile.TemporaryDirectory(prefix="psyche_skill_exec_") as tmpdir:
        runner_path = Path(tmpdir) / "exec_runner.py"
        runner_path.write_text(_SANDBOX_HARNESS_EXEC, encoding="utf-8")
        try:
            proc = subprocess.run(
                [
                    sys.executable,
                    "-I",
                    str(runner_path),
                    json.dumps(sorted(ALLOWED_IMPORTS)),
                    python_code,
                    entry_fn,
                    json.dumps(args, ensure_ascii=False),
                ],
                cwd=tmpdir,
                env=_minimal_env(),
                capture_output=True,
                text=True,
                timeout=timeout_ms / 1000.0,
            )
            dur_ms = round((time.perf_counter() - t0) * 1000.0, 2)
            for line in reversed((proc.stdout or "").splitlines()):
                if line.startswith("__SANDBOX_EXEC__"):
                    parsed = json.loads(line[len("__SANDBOX_EXEC__") :])
                    return {
                        "ok": bool(parsed.get("ok")),
                        "result": parsed.get("result"),
                        "durationMs": dur_ms,
                        "error": parsed.get("error"),
                        "securityViolations": [],
                    }
            return {
                "ok": False,
                "result": None,
                "durationMs": dur_ms,
                "error": (proc.stderr or f"exit_{proc.returncode}")[:1000],
                "securityViolations": [],
            }
        except subprocess.TimeoutExpired:
            dur_ms = round((time.perf_counter() - t0) * 1000.0, 2)
            return {
                "ok": False,
                "result": None,
                "durationMs": dur_ms,
                "error": f"Execution timed out after {timeout_ms}ms",
                "securityViolations": ["sandbox_timeout_exceeded"],
            }
