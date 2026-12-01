# dsh-companion-lab

Channel-agnostic **DeepSeek Harness (DSH / Cordis v4)** cognitive runtime and empirical research platform for anthropomorphic HAI.

## Architecture Highlights

1. **Pure DSH Core Pipeline Integration (Zero IM Protocol Coupling)**:
   - Hooks DSH `session/created`, `agent/pre-step`, `agent/turn-stopping`, `session/event`, `systemPrompt.section/context`, `tools.register`, `agent.runMaintenance`, and `llm/stream`.
   - 3-tier passive identity binding (`IdentityBindingResolver`: explicit binding -> passive read-only metadata/envelope -> fail-closed `session_isolated`).
2. **Four Original Theoretical Engines (`python/companion_lab/engines/` + TS Control Plane)**:
   - **SCP Non-Ergodic Field Engine (`scp_field.py`)**: Ridge-regularized individualized RLS-VAR(1) (`N_eff < 25 -> INSUFFICIENT_N`) over non-aggregable 4D plural effectiveness `(M, D, A, H)`, public `Human-AI-Audience` symbolic capital competition, and P5 rule-switch discontinuity.
   - **Chronos / Aion Temporal Affect Engine (`temporal_affect.py`)**: Physical Chronos vs. Husserlian Retention/Pre-gap Protention gating (`PURE_INACTIVITY` when ungated), strict separation of intensity, valence, probing rate (`CENSORED` on severed channels), and independent `phys_arousal` / `felt_duration_ratio` (`NULL` if unobserved), plus Repetition-within-Difference (`RwD`) and pure-NumPy `RQA`.
   - **Recursive Observation Tracker (`recursive_obs.py`)**: Parallel `C` vs. `K` detection with multiplicative moderation `gamma_1 * V_func * (1 + gamma_2 * psi * (1 - T_vis)) + gamma_3 * S_lex_K`, T1 3-link mediational chain, T2 compound stopping bitmask (`CLOSURE_*`, `FIELD_SWITCH_RESET`, `SUSPENSION_CHANNEL` vs. `SUSPENSION_CONTINUITY`), un-disableable anti-guilt guardrail, and `.volatile()` `transparencyLevel`.
   - **Datable A Priori & P6 Missingness Ledger (`governance_audit.py` + `packages/governance/`)**: Content-addressed $\Theta_t$ snapshots, asymmetric datability (`isSilentUndatedShift`), cross-linguistic token fertility tax, and strict `OPEN_OBSERVED` vs. `STRUCTURAL_MISSING` (`NA_STRUCTURAL`) views.
3. **Engineering Invariants**:
   - Single-writer SQLite (`node:sqlite` WAL in TS) + read-only Python Sidecar (`?mode=ro`).
   - Fork lineage inheritance in `session_bindings` (`parent_session_id`, `fork_from_seq`, `controller_state_json`).
   - Single-source TS tokenization (`queryTokens`, `queryFtsMatch`, `tokenizerVersion` forwarded to Python FTS5).
   - Native DSH `surfaceOp: { op: 'replace', startSeq, endSeq }` cold-cache `<cue>` cleanup (zero custom persistent events).

4. **Rigid L0 Compiler & Field-Coupled Quasi-RSI Evolver (`prompt_evolver.py` + `packages/prompt/src/l0-compiler.ts`)**:
   - `compileRigidL0Persona` + `compileAndLockL0Revision`: compiles a short seed / corpus into a locked, cross-model deterministic L0 (speech rhythm bounds, colloquial habits, banned phrases, 5 scenario few-shots, mandatory anti-guilt & static epistemology redlines).
   - `prompt_evolver.py` (`prompt.evolve`): field-coupled L1/L3 constraint lifecycle (`PROPOSED -> ACTIVE -> PRUNED`) driven by 5D non-scalar homeostatic Pareto selection, strict L0 consistency checks (`REJECTED_L0_CONFLICT`), and `.volatile()` `evolutionMode` (`off` | `observe` | `auto`).
5. **Minimal Runtime Loop (`packages/memory/src/extractor.ts`, `packages/core/src/debounce.ts`, `packages/core/src/fast-gate.ts`)**:
   - `extractMemoriesFromTurns` wired into Extract-Before-Fold cold maintenance, length/punctuation-adaptive `InputDebouncer`, and 0ms `MinimalFastGate` (private closing anti-loop, group flood circuit-breaker, interjection feedback ledger).
6. **Pure Local Dual-Stage Research Sandbox (`packages/sandbox`)**:
   - Stage 4A Shadow Replay (`cli-replay.ts`): log noise/PII anonymizer + `STRUCTURAL_MISSING` gap detector + full engine & `prompt_evolver` replay.
   - Stage 4B Multi-Agent Group Simulator (`cli-sim.ts`): 5 virtual members (`casual_chatter`, `symbolic_rival`, `bystander`, `game_partner`, `sensitive_prober`) with programmable exogenous shocks (`flood_burst`, `quota_cutoff`, `silent_rule_shift`, `public_to_private_switch`, `exit_intent_probe`).

## Running Tests & Local Sandboxes

```bash
# Python theoretical engines, prompt_evolver & sidecar tests (set COMPANION_PYTHON_BIN if not on PATH)
python -m unittest discover -s python/companion_lab/tests -v

# TypeScript unit, runtime-loop, E2E & sandbox tests
node --test packages/storage/test/storage.test.ts packages/governance/test/governance.test.ts packages/prompt/test/prompt.test.ts packages/prompt/test/l0-compiler.test.ts packages/memory/test/compactor.test.ts packages/memory/test/extractor.test.ts packages/core/test/runtime-loop.test.ts packages/sandbox/test/sandbox.test.ts tests/e2e-sidecar.test.ts

# Stage 4A: Shadow replay on anonymized group log
node packages/sandbox/src/cli-replay.ts --input packages/sandbox/fixtures/sample-group-log.jsonl --out runs/shadow-demo --evolution-mode auto

# Stage 4B: Local 5-agent group chat simulation (mock or OpenAI-compatible endpoint)
node packages/sandbox/src/cli-sim.ts --turns 120 --seed 42 --evolution-mode auto --out runs/sim-demo
```

## License

Licensed under the [GNU Affero General Public License v3.0 (AGPL-3.0-only)](./LICENSE).
