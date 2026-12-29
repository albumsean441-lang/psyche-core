import { useMemo } from 'react';
import { sha256HexSync } from '../api/context-inspector-browser';
import type { ResearchDataset } from '../types/protocol';
import { SocialAtlas } from './social/SocialAtlas';

export function SnaConfigView({ dataset }: { readonly dataset: ResearchDataset }) {
  const { experimentConfig, modelRoutes, runtimeConfigSnapshot } = dataset;
  const activeThetaHash = useMemo(
    () =>
      sha256HexSync(
        JSON.stringify({
          experimentConfig,
          routes: modelRoutes.map((r) => `${r.provider}/${r.modelId}/${r.reasoningEffort}`),
        }),
      ),
    [experimentConfig, modelRoutes],
  );

  return (
    <div className="stack-lg">
      <SocialAtlas key={dataset.datasetId} dataset={dataset} />

      {/* Row 2: Read-Only Live Configuration & Telemetry Snapshot */}
      <section className="swiss-panel">
        <div className="panel-head">
          <div>
            <div className="section-index">Runtime configuration</div>
            <h2 className="section-title">运行配置快照</h2>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span className="tag tag-cobalt">只读</span>
            <span className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
              ACTIVE Θ_t: {activeThetaHash.slice(0, 12)}
            </span>
          </div>
        </div>

        <div className="panel-body stack-md">
          <div
            style={{
              border: '1px solid var(--line-strong)',
              background: 'var(--bg-canvas)',
              padding: '12px 14px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 12,
              flexWrap: 'wrap',
            }}
          >
            <div className="stack-sm" style={{ gap: 4 }}>
              <div className="label-micro">CONFIGURATION DELEGATED TO DSH SETTINGS</div>
              <div style={{ fontSize: 13 }}>
                所有模型路由（主模型 / 决策模型 / 嵌入模型）、L0 人设、群聊门控与认知参数已迁入{' '}
                <strong className="mono">DSH → 设置 → 陪伴引擎 (dsh-companion-lab)</strong>{' '}
                并支持保存即热重载；本 WebUI 仅作为只读观测与诊断面板。
              </div>
            </div>
            <span className="tag tag-cobalt mono">
              SIDECAR: {runtimeConfigSnapshot?.sidecar?.status ?? (dataset.health.sidecarReady ? 'ready' : 'degraded')}
            </span>
          </div>

          <div className="grid-12">
            {/* Left 6: Decision Gate, Embeddings, L0 & FastGate */}
            <div className="col-6 stack-sm" style={{ borderRight: '1px solid var(--line-hair)', paddingRight: 20 }}>
              <div className="label-micro">DECISION GATE &amp; MAIN ROUTE</div>
              <div
                style={{ border: '1px solid var(--line-hair)', padding: 12, background: 'var(--bg-canvas)' }}
                className="mono stack-sm"
              >
                <div style={{ fontSize: 12, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <div>
                    <span style={{ color: 'var(--ink-muted)' }}>MAIN OVERRIDE: </span>
                    <strong>
                      {runtimeConfigSnapshot?.llmRoute?.provider && runtimeConfigSnapshot?.llmRoute?.model
                        ? `${runtimeConfigSnapshot.llmRoute.provider}/${runtimeConfigSnapshot.llmRoute.model}`
                        : '(follow session / default)'}
                    </strong>
                  </div>
                  <div>
                    <span style={{ color: 'var(--ink-muted)' }}>DECISION GATE: </span>
                    <strong>
                      {runtimeConfigSnapshot?.decision?.enabled !== false ? 'ENABLED' : 'DISABLED'} ·{' '}
                      {experimentConfig.decisionBackend ?? runtimeConfigSnapshot?.decision?.backend ?? 'dsh_llm'}
                    </strong>
                  </div>
                  <div>
                    <span style={{ color: 'var(--ink-muted)' }}>DECISION ROUTE: </span>
                    <strong>
                      {runtimeConfigSnapshot?.decision?.provider && runtimeConfigSnapshot?.decision?.model
                        ? `${runtimeConfigSnapshot.decision.provider}/${runtimeConfigSnapshot.decision.model}`
                        : '(fallback to main/role route)'}
                    </strong>
                  </div>
                  <div>
                    <span style={{ color: 'var(--ink-muted)' }}>THRESHOLDS: </span>
                    <strong>
                      group={Number(experimentConfig.decisionGroupThreshold ?? 0.6).toFixed(2)} · debounce=
                      {Number(experimentConfig.decisionDebounceThreshold ?? 0.65).toFixed(2)}
                    </strong>
                  </div>
                  <div>
                    <span style={{ color: 'var(--ink-muted)' }}>BUDGET: </span>
                    <strong>
                      maxTok={experimentConfig.decisionMaxTokens ?? 48} · timeout=
                      {runtimeConfigSnapshot?.decision?.timeoutMs ?? 1200}ms
                    </strong>
                  </div>
                  <div>
                    <span style={{ color: 'var(--ink-muted)' }}>SIDECAR: </span>
                    <strong>
                      {runtimeConfigSnapshot?.sidecar?.enabled !== false ? 'ON' : 'OFF'} · budget=
                      {runtimeConfigSnapshot?.sidecar?.budgetMs ?? experimentConfig.sidecarBudgetMs}ms
                    </strong>
                  </div>
                </div>
              </div>

              <div className="label-micro" style={{ marginTop: 8 }}>EMBEDDINGS &amp; L0 PERSONA</div>
              <div
                style={{ border: '1px solid var(--line-hair)', padding: 12, background: 'var(--bg-canvas)' }}
                className="mono stack-sm"
              >
                <div style={{ fontSize: 12, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <div>
                    <span style={{ color: 'var(--ink-muted)' }}>ACTIVE EMBEDDER: </span>
                    <strong>
                      {runtimeConfigSnapshot?.embeddings?.activeModelId ??
                        runtimeConfigSnapshot?.embeddings?.model ??
                        'local-ngram-hash'}
                    </strong>
                  </div>
                  <div>
                    <span style={{ color: 'var(--ink-muted)' }}>REMOTE BASE URL: </span>
                    <strong>{runtimeConfigSnapshot?.embeddings?.baseUrl || '(local hash fallback)'}</strong>
                  </div>
                  <div>
                    <span style={{ color: 'var(--ink-muted)' }}>EMBED API KEY: </span>
                    <strong>{runtimeConfigSnapshot?.embeddings?.apiKeyConfigured ? 'CONFIGURED' : 'NOT SET'}</strong>
                  </div>
                  <div>
                    <span style={{ color: 'var(--ink-muted)' }}>ROLE ID / NAME: </span>
                    <strong>
                      {dataset.health.defaultRoleId}
                      {runtimeConfigSnapshot?.l0Persona?.roleName
                        ? ` (${runtimeConfigSnapshot.l0Persona.roleName})`
                        : ''}
                    </strong>
                  </div>
                </div>
                {runtimeConfigSnapshot?.l0Persona?.personaBrief && (
                  <div style={{ fontSize: 12, color: 'var(--ink-secondary)', marginTop: 4 }}>
                    L0 Brief: {runtimeConfigSnapshot.l0Persona.personaBrief}
                  </div>
                )}
              </div>

              <div className="label-micro" style={{ marginTop: 8 }}>GROUP FAST-GATE &amp; DEBOUNCE POLICY</div>
              <div style={{ border: '1px solid var(--line-hair)', padding: 12, background: 'var(--bg-canvas)' }}>
                <div className="mono" style={{ fontSize: 12, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <div>
                    <span style={{ color: 'var(--ink-muted)' }}>DEBOUNCE: </span>
                    <strong>
                      {runtimeConfigSnapshot?.debounce?.enabled !== false ? 'ON' : 'OFF'} (
                      {runtimeConfigSnapshot?.debounce?.minMs ?? 1500}–
                      {runtimeConfigSnapshot?.debounce?.maxMs ?? 4000} / cap{' '}
                      {runtimeConfigSnapshot?.debounce?.totalCeilingMs ?? 8000}ms)
                    </strong>
                  </div>
                  <div>
                    <span style={{ color: 'var(--ink-muted)' }}>INTERJECT CAP: </span>
                    <strong>
                      min {runtimeConfigSnapshot?.fastGate?.groupInterjectMinIntervalSec ?? 120}s · daily{' '}
                      {runtimeConfigSnapshot?.fastGate?.groupInterjectMaxDaily ?? 28}
                    </strong>
                  </div>
                  <div>
                    <span style={{ color: 'var(--ink-muted)' }}>FLOOD COOLDOWN: </span>
                    <strong>
                      {runtimeConfigSnapshot?.fastGate?.groupHighIntensityThreshold ?? 4} in{' '}
                      {runtimeConfigSnapshot?.fastGate?.groupHighIntensityWindowSec ?? 120}s →{' '}
                      {runtimeConfigSnapshot?.fastGate?.groupHighIntensityCooldownSec ?? 180}s
                    </strong>
                  </div>
                  <div>
                    <span style={{ color: 'var(--ink-muted)' }}>CHANNEL MEMORY: </span>
                    <strong>
                      {experimentConfig.channelMemoryEnabled ? 'ON' : 'OFF'} (user≥
                      {experimentConfig.minUserSlots ?? 1}, ch≥{experimentConfig.minChannelSlots ?? 1})
                    </strong>
                  </div>
                </div>
              </div>
            </div>

            {/* Right 6: Experiment Knobs + Effective Model Lanes */}
            <div className="col-6 stack-sm">
              <div className="label-micro">VOLATILE COGNITIVE PARAMETERS &amp; EFFECTIVE LANES</div>
              <div style={{ border: '1px solid var(--line-hair)', padding: 12, background: 'var(--bg-canvas)' }}>
                <div className="mono" style={{ fontSize: 12, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <div>
                    <span style={{ color: 'var(--ink-muted)' }}>GUARDRAIL: </span>
                    <strong>{experimentConfig.guardrailMode}</strong>
                  </div>
                  <div>
                    <span style={{ color: 'var(--ink-muted)' }}>PRIVACY 3D: </span>
                    <strong>{experimentConfig.strictPrivacyIsolation ? 'STRICT' : 'RELAXED'}</strong>
                  </div>
                  <div>
                    <span style={{ color: 'var(--ink-muted)' }}>REASONING: </span>
                    <strong>
                      {experimentConfig.reasoningEffort ?? 'off'} (floor{' '}
                      {experimentConfig.highThinkingMaxTokensFloor ?? 8192})
                    </strong>
                  </div>
                  <div>
                    <span style={{ color: 'var(--ink-muted)' }}>EVOLUTION: </span>
                    <strong>{experimentConfig.evolutionMode}</strong>
                  </div>
                  <div>
                    <span style={{ color: 'var(--ink-muted)' }}>SCP / TEMPORAL: </span>
                    <strong>
                      {experimentConfig.scpMode} / {experimentConfig.temporalMode}
                    </strong>
                  </div>
                  <div>
                    <span style={{ color: 'var(--ink-muted)' }}>TRANSPARENCY: </span>
                    <strong>{experimentConfig.transparencyLevel}</strong>
                  </div>
                  <div>
                    <span style={{ color: 'var(--ink-muted)' }}>L1 / CLEANUP: </span>
                    <strong>
                      {experimentConfig.l1Transport} / {experimentConfig.cueCleanupMode}
                    </strong>
                  </div>
                  <div>
                    <span style={{ color: 'var(--ink-muted)' }}>CUE / FOLD / MMR: </span>
                    <strong>
                      {experimentConfig.maxCueChars}c / {experimentConfig.idleFoldMinutes}m /{' '}
                      {(experimentConfig.mmrLambda ?? 0.7).toFixed(2)}
                    </strong>
                  </div>
                </div>
              </div>

              <div className="label-micro" style={{ marginTop: 8 }}>EFFECTIVE MULTI-ROLE MODEL LANES (READ-ONLY)</div>
              <div className="stack-sm">
                {modelRoutes.map((route) => (
                  <div
                    key={route.laneId}
                    style={{
                      border: '1px solid var(--line-hair)',
                      padding: '8px 12px',
                      background:
                        route.laneId === 'worker'
                          ? 'var(--bg-canvas)'
                          : route.laneId === 'decision'
                            ? 'var(--accent-cobalt-tint)'
                            : 'var(--bg-surface)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 10,
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 12 }}>{route.label}</div>
                      <div className="mono" style={{ fontSize: 10, color: 'var(--ink-muted)' }}>
                        LANE={route.laneId.toUpperCase()}
                      </div>
                    </div>
                    <div className="mono" style={{ fontSize: 11, textAlign: 'right' }}>
                      <div>
                        <strong>
                          {route.provider}/{route.modelId}
                        </strong>
                      </div>
                      <div style={{ color: 'var(--ink-muted)' }}>
                        effort={route.reasoningEffort} · temp={route.temperature.toFixed(2)} · maxTok={route.maxTokens}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
