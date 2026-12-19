import { useMemo, useState } from 'react';
import { sha256HexSync } from '../api/context-inspector-browser';
import type {
  ResearchDataset,
  SnaNode,
} from '../types/protocol';

interface Props {
  readonly dataset: ResearchDataset;
}

export function SnaConfigView({ dataset }: Props) {
  const { snaGraph, turnMetrics, experimentConfig, modelRoutes, runtimeConfigSnapshot } = dataset;

  const [selectedNodeId, setSelectedNodeId] = useState<string>(
    snaGraph.nodes.find((n) => n.role === 'human_rival')?.id ?? snaGraph.nodes[0]?.id ?? 'psyche',
  );

  const selectedNode: SnaNode | undefined = useMemo(
    () => snaGraph.nodes.find((n) => n.id === selectedNodeId) ?? snaGraph.nodes[0],
    [snaGraph.nodes, selectedNodeId],
  );

  // Geometric radial layout: Psyche (AI) at center, humans & bystanders positioned on precision ring
  const svgW = 540;
  const svgH = 330;
  const cx = svgW / 2;
  const cy = svgH / 2;
  const ringR = 118;

  const nodeCoords = useMemo(() => {
    const coords = new Map<string, { x: number; y: number }>();
    const nonAi = snaGraph.nodes.filter((n) => n.role !== 'ai_agent');
    for (const n of snaGraph.nodes) {
      if (n.role === 'ai_agent') {
        coords.set(n.id, { x: cx, y: cy });
      }
    }
    nonAi.forEach((n, idx) => {
      const angle = -Math.PI / 2 + (idx * 2 * Math.PI) / Math.max(1, nonAi.length);
      coords.set(n.id, {
        x: cx + Math.cos(angle) * ringR * (n.role === 'bystander' ? 1.08 : 0.96),
        y: cy + Math.sin(angle) * ringR * (n.role === 'bystander' ? 1.08 : 0.96),
      });
    });
    return coords;
  }, [snaGraph.nodes]);

  const nodeTurns = useMemo(() => {
    if (!selectedNode) return [];
    if (selectedNode.role === 'ai_agent') {
      return turnMetrics.filter((t) => t.botReply !== null).slice(-4);
    }
    return turnMetrics.filter((t) => t.speakerId === selectedNode.id).slice(-4);
  }, [selectedNode, turnMetrics]);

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
      {/* Row 1: SNA Social Field Network (7) + Symbolic Capital Tension Table (5) */}
      <section className="grid-12">
        {/* Left: Group Chat Human–AI–Bystander Spatial Network */}
        <div className="col-7 swiss-panel">
          <div className="panel-head">
            <div>
              <div className="section-index">SECTION 01 · SNA SOCIAL FIELD &amp; SYMBOLIC CAPITAL</div>
              <h2 className="section-title">{snaGraph.meta.source === 'confirmed_role_replies' ? '已确认回复的互动图' : '社交互动图'}</h2>
            </div>
            <div className="subbar-group mono" style={{ fontSize: 11 }}>
              {snaGraph.meta.source === 'confirmed_role_replies' ?
                <span>最多 24 人 · {snaGraph.meta.totalInteractions} 条回复 · 仅统计成员与角色之间的互动 · 缺测显示为 —</span> :
                <span>COHESION {snaGraph.meta.communityCohesion?.toFixed(2) ?? '—'}</span>}
              <span style={{ color: 'var(--accent-red)', fontWeight: 600 }}>
                {snaGraph.meta.peakTensionTurn != null && 'PEAK κ_comp T' + snaGraph.meta.peakTensionTurn}
              </span>
            </div>
          </div>

          <div className="panel-body stack-md">
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, fontSize: 11 }} className="mono">
              <span>
                <span style={{ display: 'inline-block', width: 10, height: 10, background: '#0E0F12', marginRight: 5 }} />
                AI AGENT
              </span>
              <span>
                <span style={{ display: 'inline-block', width: 10, height: 10, background: '#1B4D89', marginRight: 5 }} />
                ACTIVE HUMAN / PROBER
              </span>
              <span>
                <span style={{ display: 'inline-block', width: 10, height: 10, border: '1px solid #0E0F12', background: '#FFFFFF', marginRight: 5 }} />
                BYSTANDER
              </span>
              <span style={{ color: 'var(--accent-red)', fontWeight: 600 }}>
                <span style={{ display: 'inline-block', width: 14, height: 2, background: '#E2001A', verticalAlign: 'middle', marginRight: 5 }} />
                HIGH SYMBOLIC TENSION / p_K PROBE
              </span>
            </div>

            <svg
              viewBox={`0 0 ${svgW} ${svgH}`}
              style={{ width: '100%', height: 'auto', border: '1px solid var(--line-hair)', background: '#FFFFFF' }}
            >
              {/* Swiss geometric reference grid & concentric rings */}
              <line x1={cx} y1={16} x2={cx} y2={svgH - 16} stroke="#F0F0EC" strokeWidth={1} />
              <line x1={16} y1={cy} x2={svgW - 16} y2={cy} stroke="#F0F0EC" strokeWidth={1} />
              <circle cx={cx} cy={cy} r={ringR * 0.55} fill="none" stroke="#ECECE8" strokeWidth={1} />
              <circle cx={cx} cy={cy} r={ringR} fill="none" stroke="#D4D4D0" strokeWidth={1} strokeDasharray="3 3" />

              {/* Edges */}
              {snaGraph.edges.map((edge, idx) => {
                const src = nodeCoords.get(edge.source);
                const dst = nodeCoords.get(edge.target);
                if (!src || !dst) return null;
                const isHighTension = (edge.tension ?? 0) >= 0.45 || edge.kind === 'conflict_probe';
                const isConnectedToSelected =
                  edge.source === selectedNode?.id || edge.target === selectedNode?.id;
                return (
                  <g key={`${edge.source}-${edge.target}-${idx}`}>
                    <line
                      x1={src.x}
                      y1={src.y}
                      x2={dst.x}
                      y2={dst.y}
                      stroke={isHighTension ? '#E2001A' : isConnectedToSelected ? '#0E0F12' : '#A8A8A3'}
                      strokeWidth={Math.max(1, edge.weight * 3.2)}
                      strokeDasharray={edge.kind === 'gaze' ? '4 3' : undefined}
                      opacity={isConnectedToSelected ? 1 : 0.65}
                    />
                    {isConnectedToSelected && (
                      <text
                        x={(src.x + dst.x) / 2}
                        y={(src.y + dst.y) / 2 - 6}
                        textAnchor="middle"
                        fontFamily="IBM Plex Mono, monospace"
                        fontSize="9"
                        fill={isHighTension ? '#E2001A' : '#0E0F12'}
                      >
                        t={edge.tension?.toFixed(2) ?? '—'}
                      </text>
                    )}
                  </g>
                );
              })}

              {/* Nodes (Square Swiss Typographic Nodes, strictly 0 radius!) */}
              {snaGraph.nodes.map((node) => {
                const pos = nodeCoords.get(node.id);
                if (!pos) return null;
                const size = 18 + node.weight * 20;
                const isSel = selectedNode?.id === node.id;
                const fill =
                  node.role === 'ai_agent'
                    ? '#0E0F12'
                    : node.role === 'human_rival'
                      ? '#E2001A'
                      : node.role === 'bystander'
                        ? '#FFFFFF'
                        : '#1B4D89';
                const textFill = node.role === 'bystander' ? '#0E0F12' : '#FFFFFF';
                return (
                  <g
                    key={node.id}
                    style={{ cursor: 'pointer' }}
                    onClick={() => setSelectedNodeId(node.id)}
                  >
                    {isSel && (
                      <rect
                        x={pos.x - size / 2 - 5}
                        y={pos.y - size / 2 - 5}
                        width={size + 10}
                        height={size + 10}
                        fill="none"
                        stroke="#E2001A"
                        strokeWidth={1.5}
                      />
                    )}
                    <rect
                      x={pos.x - size / 2}
                      y={pos.y - size / 2}
                      width={size}
                      height={size}
                      fill={fill}
                      stroke="#0E0F12"
                      strokeWidth={1.5}
                    />
                    <text
                      x={pos.x}
                      y={pos.y + 3}
                      textAnchor="middle"
                      fontFamily="Inter, Noto Sans SC, sans-serif"
                      fontSize="10"
                      fontWeight="600"
                      fill={textFill}
                    >
                      {node.label}
                    </text>
                    <text
                      x={pos.x}
                      y={pos.y + size / 2 + 13}
                      textAnchor="middle"
                      fontFamily="IBM Plex Mono, monospace"
                      fontSize="9"
                      fill="#4A4C52"
                    >
                      {node.communityLabel ? `[${node.communityLabel}] ` : ''}w={node.weight.toFixed(2)} · κ={node.meanKappaComp?.toFixed(2) ?? '—'}
                    </text>
                  </g>
                );
              })}
            </svg>

            {/* Selected Node Telemetry Drawer */}
            {selectedNode && (
              <div style={{ border: '1px solid var(--line-strong)', padding: 14 }} className="stack-sm">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <span className="mono" style={{ fontSize: 13, fontWeight: 700 }}>
                      {selectedNode.label} ({selectedNode.id})
                    </span>
                    <span className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)', marginLeft: 10 }}>
                      {selectedNode.fieldAffinity}
                    </span>
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    {selectedNode.communityLabel && (
                      <span className="tag tag-cobalt">LOUVAIN {selectedNode.communityLabel}</span>
                    )}
                    <span
                      className={`tag ${
                        selectedNode.role === 'human_rival'
                          ? 'tag-red'
                          : selectedNode.role === 'ai_agent'
                            ? 'tag-ink'
                            : 'tag-cobalt-outline'
                      }`}
                    >
                      {selectedNode.roleBadge}
                    </span>
                  </div>
                </div>

                <div className="grid-12 mono" style={{ gap: 8, fontSize: 11 }}>
                  <div className="col-3">WEIGHT: {selectedNode.weight.toFixed(2)}</div>
                  <div className="col-3">CENTRALITY: {selectedNode.centrality.toFixed(2)}</div>
                  <div className="col-3">MEAN κ_comp: {selectedNode.meanKappaComp?.toFixed(4) ?? '—'}</div>
                  <div className="col-3" style={{ color: (selectedNode.maxPK ?? 0) >= 0.7 ? 'var(--accent-red)' : undefined }}>
                    MAX p_K: {selectedNode.maxPK?.toFixed(3) ?? '—'}
                  </div>
                </div>

                {nodeTurns.length > 0 && (
                  <div style={{ borderTop: '1px solid var(--line-hair)', paddingTop: 8 }}>
                    <div className="label-micro" style={{ marginBottom: 4 }}>
                      RECENT FIELD EXCERPTS ({nodeTurns.length})
                    </div>
                    <div className="stack-sm">
                      {nodeTurns.map((t) => (
                        <div key={t.turnNo} style={{ fontSize: 12 }}>
                          <span className="mono" style={{ fontSize: 10, color: 'var(--ink-muted)', marginRight: 6 }}>
                            T{String(t.turnNo).padStart(2, '0')} [{t.fieldType}]
                          </span>
                          {selectedNode.role === 'ai_agent' ? t.botReply : t.userText}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Right: Node Weight & Symbolic Tension Ledger */}
        <div className="col-5 swiss-panel">
          <div className="panel-head">
            <div>
              <div className="section-index">SECTION 02 · SYMBOLIC CAPITAL LEDGER</div>
              <h2 className="section-title">成员权重、注视度与递归试探矩阵</h2>
            </div>
            <span className="mono" style={{ fontSize: 11 }}>
              INTERJECT: {(snaGraph.meta.aiInterjectionRatio * 100).toFixed(1)}%
            </span>
          </div>

          <div className="panel-body flush">
            <table className="swiss-table">
              <thead>
                <tr>
                  <th>Actor</th>
                  <th>Role</th>
                  <th>Turns</th>
                  <th>κ_comp</th>
                  <th>Max p_K</th>
                </tr>
              </thead>
              <tbody>
                {snaGraph.nodes.map((n) => {
                  const isSel = selectedNode?.id === n.id;
                  const isHigh = (n.meanKappaComp ?? 0) >= 0.1 || (n.maxPK ?? 0) >= 0.7;
                  return (
                    <tr
                      key={n.id}
                      className={`is-clickable ${isSel ? 'is-selected' : ''} ${
                        n.role === 'human_rival' ? 'is-alert-row' : ''
                      }`}
                      onClick={() => setSelectedNodeId(n.id)}
                    >
                      <td>
                        <div style={{ fontWeight: 600 }}>
                          {n.label}{' '}
                          {n.communityLabel && (
                            <span className="tag tag-cobalt-outline" style={{ marginLeft: 4 }}>
                              {n.communityLabel}
                            </span>
                          )}
                        </div>
                        <div className="mono" style={{ fontSize: 10, color: 'var(--ink-muted)' }}>
                          w={n.weight.toFixed(2)} · gaze={n.audienceGaze.toFixed(2)}
                        </div>
                      </td>
                      <td>
                        <span className="tag tag-muted">{n.roleBadge}</span>
                      </td>
                      <td className="num-col">{n.turnCount}</td>
                      <td
                        className="num-col"
                        style={{ color: (n.meanKappaComp ?? 0) >= 0.1 ? 'var(--accent-red)' : undefined, fontWeight: 600 }}
                      >
                        {n.meanKappaComp?.toFixed(3) ?? '—'}
                      </td>
                      <td
                        className="num-col"
                        style={{ color: isHigh ? 'var(--accent-red)' : undefined, fontWeight: 600 }}
                      >
                        {n.maxPK?.toFixed(3) ?? '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            <div style={{ padding: 16 }}>
              <div className="label-micro" style={{ marginBottom: 8 }}>
                EDGE TENSION BREAKDOWN ({snaGraph.edges.length} DIRECTED EDGES)
              </div>
              <div className="stack-sm">
                {snaGraph.edges.map((e, i) => (
                  <div key={`${e.source}-${e.target}-${i}`}>
                    <div
                      className="mono"
                      style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, marginBottom: 3 }}
                    >
                      <span>
                        {e.source} → {e.target}
                      </span>
                      <span style={{ color: (e.tension ?? 0) >= 0.45 ? 'var(--accent-red)' : 'var(--ink-secondary)' }}>
                        tension {e.tension?.toFixed(2) ?? '—'}
                      </span>
                    </div>
                    <div className="meter-track">
                      <div
                        className={`meter-fill ${(e.tension ?? 0) >= 0.45 ? 'is-red' : ''}`}
                        style={{ width: `${Math.min(100, (e.tension ?? 0) * 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Row 2: Read-Only Live Configuration & Telemetry Snapshot */}
      <section className="swiss-panel">
        <div className="panel-head">
          <div>
            <div className="section-index">SECTION 03 · READ-ONLY RUNTIME CONFIGURATION SNAPSHOT</div>
            <h2 className="section-title">运行时实时配置快照（纯只读监控视图）</h2>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span className="tag tag-cobalt">READ-ONLY MONITOR</span>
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
