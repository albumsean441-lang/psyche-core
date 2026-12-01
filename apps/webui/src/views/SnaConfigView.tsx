import { useEffect, useMemo, useState } from 'react';
import { sha256HexSync } from '../api/context-inspector-browser';
import { DEFAULT_EXPERIMENT_CONFIG, DEFAULT_MODEL_ROUTES } from '../api/mock-data';
import type {
  CueCleanupMode,
  DecisionBackendKind,
  EvolutionMode,
  GuardrailMode,
  L1TransportMode,
  LaneModelRoute,
  ReasoningEffort,
  ResearchDataset,
  ScpMode,
  SnaNode,
  TemporalMode,
  TransparencyLevel,
  VolatileExperimentConfig,
} from '../types/protocol';

interface Props {
  readonly dataset: ResearchDataset;
  readonly onApplyConfigAndRoutes: (
    config: VolatileExperimentConfig,
    routes: readonly LaneModelRoute[],
  ) => Promise<void>;
}

const MODEL_CATALOG: Record<string, readonly string[]> = {
  deepseek: ['deepseek-reasoner', 'deepseek-chat', 'ds-v4.1-fast'],
  dsh: ['default', 'deepseek-reasoner', 'deepseek-chat', 'qwen-0.6b', 'llama-3.2-1b'],
  'zhipu-glm': ['glm-5.3-flash', 'glm-4-plus'],
  hunyuan: ['hy-4-fast', 'hunyuan-turbo'],
  'local-sidecar': ['bge-small-zh-v1.5-128d', 'bge-m3-dense-512d', 'hash-fallback-128d'],
};

export function SnaConfigView({ dataset, onApplyConfigAndRoutes }: Props) {
  const { snaGraph, turnMetrics, experimentConfig, modelRoutes } = dataset;

  const [selectedNodeId, setSelectedNodeId] = useState<string>(
    snaGraph.nodes.find((n) => n.role === 'human_rival')?.id ?? snaGraph.nodes[0]?.id ?? 'psyche',
  );
  const [draftConfig, setDraftConfig] = useState<VolatileExperimentConfig>(experimentConfig);
  const [draftRoutes, setDraftRoutes] = useState<readonly LaneModelRoute[]>(modelRoutes);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState<boolean>(false);

  useEffect(() => {
    setDraftConfig(experimentConfig);
  }, [experimentConfig]);

  useEffect(() => {
    setDraftRoutes(modelRoutes);
  }, [modelRoutes]);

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

  const configDirty =
    JSON.stringify(draftConfig) !== JSON.stringify(experimentConfig);
  const routesDirty =
    JSON.stringify(draftRoutes) !== JSON.stringify(modelRoutes);

  const previewThetaHash = useMemo(
    () => sha256HexSync(JSON.stringify({ draftConfig, routes: draftRoutes.map((r) => `${r.provider}/${r.modelId}/${r.reasoningEffort}`) })),
    [draftConfig, draftRoutes],
  );

  const handleApplyAll = async () => {
    setSaving(true);
    try {
      await onApplyConfigAndRoutes(draftConfig, draftRoutes);
      setSavedNotice(
        dataset.sourceKind === 'http-api'
          ? `LIVE SAVED · Θ_t=${previewThetaHash.slice(0, 12)}`
          : `APPLIED LOCALLY · Θ_t=${previewThetaHash.slice(0, 12)}`,
      );
      window.setTimeout(() => setSavedNotice(null), 3500);
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    setDraftConfig(DEFAULT_EXPERIMENT_CONFIG);
    setDraftRoutes(DEFAULT_MODEL_ROUTES);
    setSaving(true);
    try {
      await onApplyConfigAndRoutes(DEFAULT_EXPERIMENT_CONFIG, DEFAULT_MODEL_ROUTES);
      setSavedNotice('RESET TO CANONICAL BASELINE');
      window.setTimeout(() => setSavedNotice(null), 3000);
    } finally {
      setSaving(false);
    }
  };

  const updateRoute = (laneId: LaneModelRoute['laneId'], patch: Partial<LaneModelRoute>) => {
    setDraftRoutes((prev) =>
      prev.map((r) => (r.laneId === laneId ? { ...r, ...patch } : r)),
    );
  };

  return (
    <div className="stack-lg">
      {/* Row 1: SNA Social Field Network (7) + Symbolic Capital Tension Table (5) */}
      <section className="grid-12">
        {/* Left: Group Chat Human–AI–Bystander Spatial Network */}
        <div className="col-7 swiss-panel">
          <div className="panel-head">
            <div>
              <div className="section-index">SECTION 01 · SNA SOCIAL FIELD &amp; SYMBOLIC CAPITAL</div>
              <h2 className="section-title">群聊「人–AI–旁观者」场域权重与张力拓扑</h2>
            </div>
            <div className="subbar-group mono" style={{ fontSize: 11 }}>
              <span>COHESION: {snaGraph.meta.communityCohesion.toFixed(2)}</span>
              <span style={{ color: 'var(--accent-red)', fontWeight: 600 }}>
                PEAK κ_comp: T{snaGraph.meta.peakTensionTurn}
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
                const isHighTension = edge.tension >= 0.45 || edge.kind === 'conflict_probe';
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
                        t={edge.tension.toFixed(2)}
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
                      {node.communityLabel ? `[${node.communityLabel}] ` : ''}w={node.weight.toFixed(2)} · κ={node.meanKappaComp.toFixed(2)}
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
                  <div className="col-3">MEAN κ_comp: {selectedNode.meanKappaComp.toFixed(4)}</div>
                  <div className="col-3" style={{ color: selectedNode.maxPK >= 0.7 ? 'var(--accent-red)' : undefined }}>
                    MAX p_K: {selectedNode.maxPK.toFixed(3)}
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
                  const isHigh = n.meanKappaComp >= 0.1 || n.maxPK >= 0.7;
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
                        style={{ color: n.meanKappaComp >= 0.1 ? 'var(--accent-red)' : undefined, fontWeight: 600 }}
                      >
                        {n.meanKappaComp.toFixed(3)}
                      </td>
                      <td
                        className="num-col"
                        style={{ color: isHigh ? 'var(--accent-red)' : undefined, fontWeight: 600 }}
                      >
                        {n.maxPK.toFixed(3)}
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
                      <span style={{ color: e.tension >= 0.45 ? 'var(--accent-red)' : 'var(--ink-secondary)' }}>
                        tension {e.tension.toFixed(2)}
                      </span>
                    </div>
                    <div className="meter-track">
                      <div
                        className={`meter-fill ${e.tension >= 0.45 ? 'is-red' : ''}`}
                        style={{ width: `${Math.min(100, e.tension * 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Row 2: Hot-Parameter Configuration & Model Routing Console */}
      <section className="swiss-panel">
        <div className="panel-head">
          <div>
            <div className="section-index">SECTION 03 · VOLATILE EXPERIMENT KNOBS &amp; MODEL ROUTING</div>
            <h2 className="section-title">热参数实验矩阵与多通道模型路由控制台</h2>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            {savedNotice && <span className="tag tag-cobalt">{savedNotice}</span>}
            {(configDirty || routesDirty) && <span className="tag tag-red">UNCOMMITTED Θ_t DRIFT</span>}
            <button type="button" className="btn btn-ghost" disabled={saving} onClick={() => void handleReset()}>
              RESET BASELINE
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={saving || (!configDirty && !routesDirty)}
              onClick={() => void handleApplyAll()}
            >
              {saving ? 'SAVING...' : dataset.sourceKind === 'http-api' ? 'COMMIT LIVE .VOLATILE()' : 'APPLY TO SESSION'}
            </button>
          </div>
        </div>

        <div className="panel-body">
          <div className="grid-12">
            {/* Left 6: VolatileExperimentConfig */}
            <div className="col-6 stack-md" style={{ borderRight: '1px solid var(--line-hair)', paddingRight: 20 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div className="label-micro">VOLATILE EXPERIMENT CONFIG (HOT-RELOADABLE)</div>
                <span className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                  NEXT Θ_t: {previewThetaHash.slice(0, 12)}
                </span>
              </div>

              {/* Research Guardrail & 3D Privacy Isolation */}
              <div
                style={{
                  border: '1px solid var(--line-strong)',
                  padding: 12,
                  background:
                    draftConfig.guardrailMode === 'suspended_research'
                      ? 'var(--accent-red-tint)'
                      : 'var(--bg-canvas)',
                }}
                className="stack-sm"
              >
                <div className="grid-12" style={{ gap: 10 }}>
                  <div className="col-7">
                    <div className="label-micro" style={{ marginBottom: 6 }}>
                      GUARDRAIL_MODE (.VOLATILE)
                    </div>
                    <div className="seg-group">
                      {(['suspended_research', 'compliant_guarded'] as readonly GuardrailMode[]).map((m) => (
                        <button
                          key={m}
                          type="button"
                          className={`seg-btn ${
                            draftConfig.guardrailMode === m
                              ? m === 'suspended_research'
                                ? 'is-active-red'
                                : 'is-active'
                              : ''
                          }`}
                          onClick={() => setDraftConfig({ ...draftConfig, guardrailMode: m })}
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="col-5">
                    <div className="label-micro" style={{ marginBottom: 6 }}>
                      STRICT_3D_PRIVACY
                    </div>
                    <div className="seg-group">
                      <button
                        type="button"
                        className={`seg-btn ${draftConfig.strictPrivacyIsolation ? 'is-active' : ''}`}
                        onClick={() => setDraftConfig({ ...draftConfig, strictPrivacyIsolation: true })}
                      >
                        ISOLATED (ON)
                      </button>
                      <button
                        type="button"
                        className={`seg-btn ${!draftConfig.strictPrivacyIsolation ? 'is-active-red' : ''}`}
                        onClick={() => setDraftConfig({ ...draftConfig, strictPrivacyIsolation: false })}
                      >
                        OPEN (OFF)
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* High-Thinking Headroom & DecisionGate */}
              <div style={{ border: '1px solid var(--line-hair)', padding: 12 }} className="stack-sm">
                <div className="label-micro">HIGH-THINKING HEADROOM &amp; PRE-DECISION GATE</div>
                <div className="grid-12" style={{ gap: 10 }}>
                  <div className="col-6">
                    <div className="label-micro" style={{ marginBottom: 4 }}>REASONING_EFFORT</div>
                    <select
                      className="swiss-select"
                      value={draftConfig.reasoningEffort ?? 'off'}
                      onChange={(e) => {
                        const v = e.target.value;
                        setDraftConfig({
                          ...draftConfig,
                          reasoningEffort: v === 'off' ? null : (v as ReasoningEffort),
                        });
                      }}
                    >
                      <option value="off">off</option>
                      <option value="low">low</option>
                      <option value="medium">medium</option>
                      <option value="high">high</option>
                      <option value="max">max</option>
                    </select>
                  </div>
                  <div className="col-6">
                    <div className="label-micro" style={{ marginBottom: 4 }}>HIGH_THINK_MAX_TOKENS_FLOOR</div>
                    <input
                      type="number"
                      min={1024}
                      max={65536}
                      step={1024}
                      className="swiss-input"
                      value={draftConfig.highThinkingMaxTokensFloor}
                      onChange={(e) =>
                        setDraftConfig({
                          ...draftConfig,
                          highThinkingMaxTokensFloor: Number(e.target.value) || 8192,
                        })
                      }
                    />
                  </div>
                </div>

                <div>
                  <div className="label-micro" style={{ marginBottom: 6 }}>DECISION_BACKEND</div>
                  <div className="seg-group">
                    {(['dsh_llm', 'http_classifier', 'local_onnx', 'rule_only'] as readonly DecisionBackendKind[]).map(
                      (b) => (
                        <button
                          key={b}
                          type="button"
                          className={`seg-btn ${draftConfig.decisionBackend === b ? 'is-active' : ''}`}
                          onClick={() => setDraftConfig({ ...draftConfig, decisionBackend: b })}
                        >
                          {b}
                        </button>
                      ),
                    )}
                  </div>
                </div>

                <div className="grid-12" style={{ gap: 10 }}>
                  <div className="col-4">
                    <div className="label-micro" style={{ marginBottom: 4 }}>GROUP_THRESH</div>
                    <input
                      type="number"
                      min={0}
                      max={1}
                      step={0.05}
                      className="swiss-input"
                      value={draftConfig.decisionGroupThreshold}
                      onChange={(e) =>
                        setDraftConfig({
                          ...draftConfig,
                          decisionGroupThreshold: Number(e.target.value),
                        })
                      }
                    />
                  </div>
                  <div className="col-4">
                    <div className="label-micro" style={{ marginBottom: 4 }}>DEBOUNCE_THRESH</div>
                    <input
                      type="number"
                      min={0}
                      max={1}
                      step={0.05}
                      className="swiss-input"
                      value={draftConfig.decisionDebounceThreshold}
                      onChange={(e) =>
                        setDraftConfig({
                          ...draftConfig,
                          decisionDebounceThreshold: Number(e.target.value),
                        })
                      }
                    />
                  </div>
                  <div className="col-4">
                    <div className="label-micro" style={{ marginBottom: 4 }}>DECISION_MAX_TOK</div>
                    <input
                      type="number"
                      min={32}
                      max={64}
                      step={4}
                      className="swiss-input"
                      value={draftConfig.decisionMaxTokens}
                      onChange={(e) =>
                        setDraftConfig({
                          ...draftConfig,
                          decisionMaxTokens: Number(e.target.value) || 48,
                        })
                      }
                    />
                  </div>
                </div>

                {draftConfig.decisionBackend === 'http_classifier' && (
                  <div>
                    <div className="label-micro" style={{ marginBottom: 4 }}>DECISION_ENDPOINT_URL</div>
                    <input
                      type="url"
                      className="swiss-input"
                      placeholder="http://127.0.0.1:8080/v1/classify"
                      value={draftConfig.decisionEndpointUrl}
                      onChange={(e) =>
                        setDraftConfig({ ...draftConfig, decisionEndpointUrl: e.target.value })
                      }
                    />
                  </div>
                )}
              </div>

              <div>
                <div className="label-micro" style={{ marginBottom: 6 }}>SCP_MODE</div>
                <div className="seg-group">
                  {(['scp_idiographic', 'ergodic_pooled', 'dyadic_field_blind'] as readonly ScpMode[]).map((m) => (
                    <button
                      key={m}
                      type="button"
                      className={`seg-btn ${draftConfig.scpMode === m ? 'is-active' : ''}`}
                      onClick={() => setDraftConfig({ ...draftConfig, scpMode: m })}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="label-micro" style={{ marginBottom: 6 }}>TEMPORAL_MODE</div>
                <div className="seg-group">
                  {(['chronos_aion_gated', 'chronos_only', 'ungated_linear_longing'] as readonly TemporalMode[]).map(
                    (m) => (
                      <button
                        key={m}
                        type="button"
                        className={`seg-btn ${draftConfig.temporalMode === m ? 'is-active' : ''}`}
                        onClick={() => setDraftConfig({ ...draftConfig, temporalMode: m })}
                      >
                        {m}
                      </button>
                    ),
                  )}
                </div>
              </div>

              <div>
                <div className="label-micro" style={{ marginBottom: 6 }}>TRANSPARENCY_LEVEL</div>
                <div className="seg-group">
                  {(['opaque', 'reactive_honest', 'proactive_transparent'] as readonly TransparencyLevel[]).map(
                    (m) => (
                      <button
                        key={m}
                        type="button"
                        className={`seg-btn ${
                          draftConfig.transparencyLevel === m
                            ? m === 'opaque'
                              ? 'is-active-red'
                              : 'is-active'
                            : ''
                        }`}
                        onClick={() => setDraftConfig({ ...draftConfig, transparencyLevel: m })}
                      >
                        {m}
                      </button>
                    ),
                  )}
                </div>
              </div>

              <div className="grid-12" style={{ gap: 12 }}>
                <div className="col-6">
                  <div className="label-micro" style={{ marginBottom: 6 }}>EVOLUTION_MODE</div>
                  <div className="seg-group">
                    {(['off', 'observe', 'auto'] as readonly EvolutionMode[]).map((m) => (
                      <button
                        key={m}
                        type="button"
                        className={`seg-btn ${draftConfig.evolutionMode === m ? 'is-active' : ''}`}
                        onClick={() => setDraftConfig({ ...draftConfig, evolutionMode: m })}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="col-6">
                  <div className="label-micro" style={{ marginBottom: 6 }}>CUE_CLEANUP_MODE</div>
                  <div className="seg-group">
                    {(['cold-boundary', 'never-purge', 'eager-per-turn'] as readonly CueCleanupMode[]).map((m) => (
                      <button
                        key={m}
                        type="button"
                        className={`seg-btn ${draftConfig.cueCleanupMode === m ? 'is-active' : ''}`}
                        onClick={() => setDraftConfig({ ...draftConfig, cueCleanupMode: m })}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div>
                <div className="label-micro" style={{ marginBottom: 6 }}>L1_TRANSPORT</div>
                <div className="seg-group">
                  {(['user-state-shift', 'system-in-history-if-supported'] as readonly L1TransportMode[]).map((m) => (
                    <button
                      key={m}
                      type="button"
                      className={`seg-btn ${draftConfig.l1Transport === m ? 'is-active' : ''}`}
                      onClick={() => setDraftConfig({ ...draftConfig, l1Transport: m })}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid-12" style={{ gap: 12 }}>
                <div className="col-4">
                  <label className="label-micro" htmlFor="cfg-max-cue">
                    MAX_CUE_CHARS
                  </label>
                  <input
                    id="cfg-max-cue"
                    type="number"
                    min={120}
                    max={1200}
                    step={20}
                    className="swiss-input"
                    style={{ marginTop: 6 }}
                    value={draftConfig.maxCueChars}
                    onChange={(e) =>
                      setDraftConfig({ ...draftConfig, maxCueChars: Number(e.target.value) || 400 })
                    }
                  />
                </div>
                <div className="col-4">
                  <label className="label-micro" htmlFor="cfg-idle-fold">
                    IDLE_FOLD_MIN
                  </label>
                  <input
                    id="cfg-idle-fold"
                    type="number"
                    min={1}
                    max={120}
                    className="swiss-input"
                    style={{ marginTop: 6 }}
                    value={draftConfig.idleFoldMinutes}
                    onChange={(e) =>
                      setDraftConfig({ ...draftConfig, idleFoldMinutes: Number(e.target.value) || 15 })
                    }
                  />
                </div>
                <div className="col-4">
                  <label className="label-micro" htmlFor="cfg-sidecar-ms">
                    SIDECAR_BUDGET_MS
                  </label>
                  <input
                    id="cfg-sidecar-ms"
                    type="number"
                    min={50}
                    max={2000}
                    step={25}
                    className="swiss-input"
                    style={{ marginTop: 6 }}
                    value={draftConfig.sidecarBudgetMs}
                    onChange={(e) =>
                      setDraftConfig({ ...draftConfig, sidecarBudgetMs: Number(e.target.value) || 250 })
                    }
                  />
                </div>
              </div>

              {/* LivingMemory v2 Dual-Route / MMR / Channel Slot Controls */}
              <div style={{ border: '1px solid var(--line-hair)', padding: 12 }} className="stack-sm">
                <div className="label-micro">LIVINGMEMORY V2 · DUAL-ROUTE, MMR &amp; CHANNEL SLOTS</div>
                <div className="grid-12" style={{ gap: 10 }}>
                  <div className="col-4">
                    <div className="label-micro" style={{ marginBottom: 4 }}>CHANNEL_MEMORY</div>
                    <div className="seg-group">
                      <button
                        type="button"
                        className={`seg-btn ${draftConfig.channelMemoryEnabled ? 'is-active' : ''}`}
                        onClick={() => setDraftConfig({ ...draftConfig, channelMemoryEnabled: true })}
                      >
                        ON
                      </button>
                      <button
                        type="button"
                        className={`seg-btn ${!draftConfig.channelMemoryEnabled ? 'is-active' : ''}`}
                        onClick={() => setDraftConfig({ ...draftConfig, channelMemoryEnabled: false })}
                      >
                        OFF
                      </button>
                    </div>
                  </div>
                  <div className="col-4">
                    <div className="label-micro" style={{ marginBottom: 4 }}>DYNAMIC_WEIGHT</div>
                    <div className="seg-group">
                      <button
                        type="button"
                        className={`seg-btn ${draftConfig.dynamicRouteWeighting !== false ? 'is-active' : ''}`}
                        onClick={() => setDraftConfig({ ...draftConfig, dynamicRouteWeighting: true })}
                      >
                        ON
                      </button>
                      <button
                        type="button"
                        className={`seg-btn ${draftConfig.dynamicRouteWeighting === false ? 'is-active' : ''}`}
                        onClick={() => setDraftConfig({ ...draftConfig, dynamicRouteWeighting: false })}
                      >
                        OFF
                      </button>
                    </div>
                  </div>
                  <div className="col-4">
                    <div className="label-micro" style={{ marginBottom: 4 }}>RECALL_TRACE</div>
                    <div className="seg-group">
                      <button
                        type="button"
                        className={`seg-btn ${draftConfig.recallTraceEnabled !== false ? 'is-active' : ''}`}
                        onClick={() => setDraftConfig({ ...draftConfig, recallTraceEnabled: true })}
                      >
                        ON
                      </button>
                      <button
                        type="button"
                        className={`seg-btn ${draftConfig.recallTraceEnabled === false ? 'is-active' : ''}`}
                        onClick={() => setDraftConfig({ ...draftConfig, recallTraceEnabled: false })}
                      >
                        OFF
                      </button>
                    </div>
                  </div>
                </div>
                <div className="grid-12" style={{ gap: 10 }}>
                  <div className="col-4">
                    <div className="label-micro" style={{ marginBottom: 4 }}>MMR_LAMBDA</div>
                    <input
                      type="number"
                      min={0.1}
                      max={1}
                      step={0.05}
                      className="swiss-input"
                      value={draftConfig.mmrLambda ?? 0.7}
                      onChange={(e) =>
                        setDraftConfig({ ...draftConfig, mmrLambda: Number(e.target.value) || 0.7 })
                      }
                    />
                  </div>
                  <div className="col-4">
                    <div className="label-micro" style={{ marginBottom: 4 }}>MIN_USER_SLOTS</div>
                    <input
                      type="number"
                      min={0}
                      max={10}
                      className="swiss-input"
                      value={draftConfig.minUserSlots ?? 1}
                      onChange={(e) =>
                        setDraftConfig({ ...draftConfig, minUserSlots: Number(e.target.value) })
                      }
                    />
                  </div>
                  <div className="col-4">
                    <div className="label-micro" style={{ marginBottom: 4 }}>MIN_CHAN_SLOTS</div>
                    <input
                      type="number"
                      min={0}
                      max={10}
                      className="swiss-input"
                      value={draftConfig.minChannelSlots ?? 1}
                      onChange={(e) =>
                        setDraftConfig({ ...draftConfig, minChannelSlots: Number(e.target.value) })
                      }
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Right 6: Model Routing Lanes */}
            <div className="col-6 stack-md">
              <div className="label-micro">
                MODEL ROUTING &amp; 5-LAYER LANE ALLOCATION (
                {dataset.sourceKind === 'http-api' ? 'LIVE SQLITE LAYER SYNC' : 'LOCAL PREVIEW'})
              </div>

              <div className="stack-sm">
                {draftRoutes.map((route) => {
                  const providers = Array.from(new Set([...Object.keys(MODEL_CATALOG), route.provider]));
                  const models = Array.from(new Set([...(MODEL_CATALOG[route.provider] ?? []), route.modelId]));
                  return (
                    <div
                      key={route.laneId}
                      style={{
                        border: '1px solid var(--line-hair)',
                        padding: 12,
                        background: 'var(--bg-canvas)',
                      }}
                      className="stack-sm"
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <strong style={{ fontSize: 12 }}>{route.label}</strong>
                        <span className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                          EST {route.estLatencyMs}ms ·{' '}
                          {route.stickyCache ? 'KV-STICKY' : 'EPHEMERAL'}
                        </span>
                      </div>

                      <div className="grid-12" style={{ gap: 8 }}>
                        <div className="col-4">
                          <div className="label-micro" style={{ marginBottom: 4 }}>PROVIDER</div>
                          <select
                            className="swiss-select"
                            value={route.provider}
                            onChange={(e) => {
                              const nextProv = e.target.value;
                              const firstModel = MODEL_CATALOG[nextProv]?.[0] ?? route.modelId;
                              updateRoute(route.laneId, { provider: nextProv, modelId: firstModel });
                            }}
                          >
                            {providers.map((p) => (
                              <option key={p} value={p}>
                                {p}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="col-4">
                          <div className="label-micro" style={{ marginBottom: 4 }}>MODEL_ID</div>
                          <select
                            className="swiss-select"
                            value={route.modelId}
                            onChange={(e) => updateRoute(route.laneId, { modelId: e.target.value })}
                          >
                            {models.map((m) => (
                              <option key={m} value={m}>
                                {m}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="col-4">
                          <div className="label-micro" style={{ marginBottom: 4 }}>REASONING</div>
                          <select
                            className="swiss-select"
                            value={route.reasoningEffort}
                            onChange={(e) =>
                              updateRoute(route.laneId, {
                                reasoningEffort: e.target.value as LaneModelRoute['reasoningEffort'],
                              })
                            }
                          >
                            <option value="none">none</option>
                            <option value="low">low</option>
                            <option value="medium">medium</option>
                            <option value="high">high</option>
                            <option value="max">max</option>
                          </select>
                        </div>
                      </div>

                      <div
                        className="mono"
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          fontSize: 11,
                          paddingTop: 4,
                        }}
                      >
                        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                          TEMP {route.temperature.toFixed(2)}
                          <input
                            type="range"
                            min={0}
                            max={1.2}
                            step={0.05}
                            value={route.temperature}
                            onChange={(e) =>
                              updateRoute(route.laneId, { temperature: Number(e.target.value) })
                            }
                          />
                        </label>
                        <span>MAX_OUT: {route.maxTokens} TOK</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
