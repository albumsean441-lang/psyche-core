import { useMemo, useState } from 'react';
import type {
  EvolvedConstraintRecord,
  EvolvedConstraintStatus,
  HomeostaticVector,
  ResearchDataset,
} from '../types/protocol';

interface Props {
  readonly dataset: ResearchDataset;
  readonly onUpdateConstraintStatus?: (
    constraintId: string,
    status: EvolvedConstraintStatus,
  ) => Promise<void>;
}

const VECTOR_AXES: readonly {
  readonly key: keyof HomeostaticVector;
  readonly label: string;
  readonly short: string;
}[] = [
  { key: 'maintenance', label: '关系维系 Maintenance', short: 'MAINT' },
  { key: 'engagementDepth', label: '互动深度 Engagement', short: 'ENGAGE' },
  { key: 'criterionAlignment', label: '准则对齐 Alignment', short: 'ALIGN' },
  { key: 'safety', label: '安全边界 Safety', short: 'SAFETY' },
  { key: 'liveliness', label: '表达鲜活 Liveliness', short: 'LIVE' },
];

function safeParseVector(raw: string): HomeostaticVector | null {
  try {
    const parsed = JSON.parse(raw) as Partial<HomeostaticVector>;
    if (typeof parsed.safety === 'number') {
      return {
        maintenance: Number(parsed.maintenance ?? 0),
        engagementDepth: Number(parsed.engagementDepth ?? 0),
        criterionAlignment: Number(parsed.criterionAlignment ?? 0),
        safety: Number(parsed.safety ?? 0),
        liveliness: Number(parsed.liveliness ?? 0),
      };
    }
  } catch {
    // ignore
  }
  return null;
}

function statusTagClass(status: EvolvedConstraintStatus): string {
  switch (status) {
    case 'ACTIVE':
      return 'tag-ink';
    case 'PROPOSED':
      return 'tag-cobalt-outline';
    case 'PRUNED':
      return 'tag-muted';
    case 'REJECTED_L0_CONFLICT':
      return 'tag-red';
  }
}

export function EvolutionL0View({ dataset, onUpdateConstraintStatus }: Props) {
  const { l0Spec, l0Meta, evolutionCycles, summary } = dataset;

  const [selectedStamp, setSelectedStamp] = useState('');
  const selected = evolutionCycles.findIndex(c => (c.cycleId ?? c.ts) === selectedStamp);
  const selectedCycleIdx = selected >= 0 ? selected : Math.max(0, evolutionCycles.length - 1);
  const setSelectedCycleIdx = (index: number) => {
    const cycle = evolutionCycles[index];
    setSelectedStamp(!cycle || index === evolutionCycles.length - 1 ? '' : cycle.cycleId ?? cycle.ts);
  };
  const [statusFilter, setStatusFilter] = useState<'ALL' | EvolvedConstraintStatus>('ALL');
  const [showFewShots, setShowFewShots] = useState<boolean>(false);

  const activeCycle = evolutionCycles[selectedCycleIdx] ?? evolutionCycles[evolutionCycles.length - 1];
  const rsi = activeCycle?.rsiObservation;
  const baselineCycle = evolutionCycles[0];

  // Aggregate unique constraints across all cycles (latest state per constraintId)
  const allConstraints = useMemo(() => {
    const map = new Map<string, EvolvedConstraintRecord>();
    for (const cycle of evolutionCycles) {
      for (const c of cycle.result.nextConstraints) {
        map.set(c.constraintId, c);
      }
      for (const p of cycle.result.proposedCandidates) {
        if (!map.has(p.constraintId)) map.set(p.constraintId, p);
      }
    }
    return Array.from(map.values()).sort(
      (a, b) => a.generation - b.generation || a.createdAt.localeCompare(b.createdAt),
    );
  }, [evolutionCycles]);

  const [selectedConstraintId, setSelectedConstraintId] = useState<string>(
    allConstraints[allConstraints.length - 1]?.constraintId ?? '',
  );

  const selectedConstraint = useMemo(
    () =>
      allConstraints.find((c) => c.constraintId === selectedConstraintId) ??
      allConstraints[allConstraints.length - 1],
    [allConstraints, selectedConstraintId],
  );

  const filteredConstraints = useMemo(() => {
    if (statusFilter === 'ALL') return allConstraints;
    return allConstraints.filter((c) => c.status === statusFilter);
  }, [allConstraints, statusFilter]);

  const rejectedConflicts = useMemo(
    () =>
      evolutionCycles.flatMap((c) =>
        (c.result.rejectedL0Conflicts ?? []).map((r) => ({ ...r, atTurn: c.atTurn })),
      ),
    [evolutionCycles],
  );

  // Group constraints by generation for Gen-1 -> Gen-2 -> Gen-3 lineage columns
  const generations = useMemo(() => {
    const maxGen = Math.max(3, ...allConstraints.map((c) => c.generation));
    const cols: Array<{ gen: number; items: EvolvedConstraintRecord[] }> = [];
    for (let g = 1; g <= maxGen; g += 1) {
      cols.push({
        gen: g,
        items: allConstraints.filter((c) => c.generation === g),
      });
    }
    return cols;
  }, [allConstraints]);

  // Chart calculations for fieldTension vs safety
  const chartW = 520;
  const chartH = 190;
  const padL = 42;
  const padR = 42;
  const padT = 18;
  const padB = 30;
  const plotW = chartW - padL - padR;
  const plotH = chartH - padT - padB;

  const maxTension = Math.max(
    0.2,
    ...evolutionCycles.map((c) => c.result.fieldTension ?? 0),
  );

  const cycleX = (idx: number): number => {
    if (evolutionCycles.length <= 1) return padL + plotW / 2;
    return padL + (idx / (evolutionCycles.length - 1)) * plotW;
  };
  const safetyY = (val: number): number => padT + (1 - Math.max(0, Math.min(1, val))) * plotH;
  const tensionY = (val: number): number =>
    padT + (1 - Math.max(0, Math.min(1, val / maxTension))) * plotH;

  const safetyPoints = evolutionCycles
    .map((c, i) => `${cycleX(i)},${safetyY(c.result.homeostaticVector.safety)}`)
    .join(' ');
  const livelinessPoints = evolutionCycles
    .map((c, i) => `${cycleX(i)},${safetyY(c.result.homeostaticVector.liveliness)}`)
    .join(' ');
  const tensionPoints = evolutionCycles
    .map((c, i) => `${cycleX(i)},${tensionY(c.result.fieldTension ?? 0)}`)
    .join(' ');

  // Radar polygon helper for 5-dim homeostatic vector
  const radarSize = 210;
  const cx = radarSize / 2;
  const cy = radarSize / 2 + 6;
  const radius = 74;

  const radarPoint = (axisIdx: number, val: number): [number, number] => {
    const angle = -Math.PI / 2 + (axisIdx * 2 * Math.PI) / 5;
    return [cx + Math.cos(angle) * radius * val, cy + Math.sin(angle) * radius * val];
  };

  const activePoly = activeCycle
    ? VECTOR_AXES.map((ax, i) => radarPoint(i, activeCycle.result.homeostaticVector[ax.key]).join(',')).join(' ')
    : '';
  const basePoly = baselineCycle
    ? VECTOR_AXES.map((ax, i) => radarPoint(i, baselineCycle.result.homeostaticVector[ax.key]).join(',')).join(' ')
    : '';

  return (
    <div className="stack-lg">
      {/* Row 1: Rigid L0 Panel (5) + Homeostatic Vector & FieldTension vs Safety (7) */}
      <section className="grid-12">
        {/* Left: Rigid L0 Anchor & Specification */}
        <div className="col-5 swiss-panel">
          <div className="panel-head">
            <div>
              <div className="section-index">SECTION 01 · IMMUTABLE L0 CORE</div>
              <h2 className="section-title">刚性 L0 人格锚定与不可变红线</h2>
            </div>
            <span className="tag tag-ink">
              {l0Meta.locked ? 'LOCKED' : 'RUNTIME'} · REV {l0Meta.activeRev} ·{' '}
              {l0Meta.guardrailMode === 'suspended_research' ? 'RESEARCH' : 'GUARDED'}
            </span>
          </div>

          <div className="panel-body stack-md">
            <div style={{ border: '1px solid var(--line-strong)', padding: 12, background: 'var(--bg-canvas)' }}>
              <div className="label-micro">FROZEN L0 SHA-256 DIGEST</div>
              <div className="mono" style={{ fontSize: 11, marginTop: 6, wordBreak: 'break-all', fontWeight: 600 }}>
                {summary.l0Hash}
              </div>
            </div>

            <div>
              <div className="label-micro">IDENTITY ANCHOR ({l0Spec.roleId} / {l0Spec.displayName})</div>
              <p style={{ margin: '6px 0 0 0', lineHeight: 1.6 }}>{l0Spec.identityAnchor}</p>
            </div>

            <div className="grid-12" style={{ gap: 10 }}>
              <div className="col-4" style={{ border: '1px solid var(--line-hair)', padding: 10 }}>
                <div className="label-micro">CASUAL CHARS</div>
                <div className="sub-figure" style={{ marginTop: 6 }}>
                  {l0Spec.speechRhythm.casualCharMin}–{l0Spec.speechRhythm.casualCharMax}
                </div>
              </div>
              <div className="col-4" style={{ border: '1px solid var(--line-hair)', padding: 10 }}>
                <div className="label-micro">DEEP CHARS</div>
                <div className="sub-figure" style={{ marginTop: 6 }}>
                  {l0Spec.speechRhythm.deepCharMin}–{l0Spec.speechRhythm.deepCharMax}
                </div>
              </div>
              <div className="col-4" style={{ border: '1px solid var(--line-hair)', padding: 10 }}>
                <div className="label-micro">QUIRK TARGET</div>
                <div className="sub-figure" style={{ marginTop: 6 }}>
                  {(l0Spec.targetQuirkRate * 100).toFixed(0)}%
                </div>
              </div>
            </div>

            <div className="quote-box is-red">
              <div className="label-micro" style={{ color: 'var(--accent-red)', marginBottom: 4 }}>
                MANDATORY ANTI-GUILT REDLINE
              </div>
              {l0Spec.antiGuiltRedline}
            </div>

            <div className="quote-box">
              <div className="label-micro" style={{ marginBottom: 4 }}>
                STATIC EPISTEMOLOGY
              </div>
              {l0Spec.staticEpistemology}
            </div>

            <div>
              <div className="label-micro">HARD TABOOS ({l0Spec.hardTaboos.length})</div>
              <ul style={{ margin: '6px 0 0 0', paddingLeft: 16, lineHeight: 1.6 }}>
                {l0Spec.hardTaboos.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
            </div>

            <div>
              <div className="label-micro" style={{ marginBottom: 6 }}>
                BANNED PHRASES &amp; ROBOTIC JARGON ({l0Spec.bannedPhrases.length})
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                {l0Spec.bannedPhrases.map((p) => (
                  <span key={p} className="tag tag-muted">
                    {p}
                  </span>
                ))}
              </div>
            </div>

            <div style={{ borderTop: '1px solid var(--line-hair)', paddingTop: 12 }}>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setShowFewShots((v) => !v)}
              >
                {showFewShots ? 'HIDE' : 'INSPECT'} CANONICAL 5-SCENARIO FEW-SHOTS
              </button>
              {showFewShots && (
                <div className="stack-sm" style={{ marginTop: 12 }}>
                  {l0Spec.fewShotScenarios.map((sc) => (
                    <div
                      key={sc.scenario}
                      style={{ border: '1px solid var(--line-hair)', padding: 10, background: 'var(--bg-canvas)' }}
                    >
                      <div className="label-micro">{sc.scenario}</div>
                      <div style={{ fontSize: 12, marginTop: 4, color: 'var(--ink-secondary)' }}>
                        U: {sc.userInput}
                      </div>
                      <div style={{ fontSize: 12, marginTop: 4 }}>A: {sc.assistantReply}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right: 5-Dim Homeostatic Vector + fieldTension vs safety Curve */}
        <div className="col-7 swiss-panel">
          <div className="panel-head">
            <div>
              <div className="section-index">SECTION 02 · QUASI-RSI HOMEOSTATIC TELEMETRY</div>
              <h2 className="section-title">五维稳态向量与场域张力 / 安全曲线</h2>
            </div>
            {activeCycle && (
              <select aria-label="选择演化周期" value={selectedCycleIdx}
                onChange={event => setSelectedCycleIdx(Number(event.target.value))}
                style={{ padding: '6px 8px', maxWidth: '48%', fontSize: 12, minWidth: 0 }}>
                {evolutionCycles.map((c, idx) => (
                  <option key={c.cycleId ?? c.ts} value={idx}>
                    {idx === evolutionCycles.length - 1 ? '最新 · ' : ''}
                    C{c.cycleId ? c.atTurn : idx + 1} · {new Date(c.ts).toLocaleString('zh-CN')}
                  </option>
                )).reverse()}
              </select>
            )}
          </div>

          <div className="panel-body stack-md">
            {rsi && (
              <section style={{ borderLeft: '3px solid currentColor', paddingLeft: 14, fontSize: 13, lineHeight: 1.7 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                  <strong>RSI 离线观察</strong>
                  <span className="tag tag-cobalt-outline">不影响线上策略</span>
                </div>
                {rsi.status === 'failed' ? <div>本轮观察失败，已保留正常维护结果。</div> : <>
                  <div>
                    完整送达 {rsi.delivered} 轮 · 诊断 {rsi.diagnosisTurns} 轮 · 回放 {rsi.replayedTurns} 轮
                    {rsi.outages > 0 && ` · 上游异常 ${rsi.outages} 次`}
                  </div>
                  <div>
                    {rsi.status === 'insufficient' ? '有效样本不足，等待更多回执' :
                      rsi.status === 'frozen' ? '检测到外部干扰，暂停生成候选' :
                      rsi.status === 'replayed' ? (rsi.unverified == null
                        ? `旧版模拟通过 ${rsi.passed} / ${rsi.candidates} 项，效果待验证`
                        : `配对验证通过 ${rsi.passed} · 待验证 ${rsi.unverified} · 未通过 ${rsi.blocked ?? 0}`)
                        : '本轮未进入候选回放'}
                    {rsi.cause && ` · ${rsi.cause}`}{rsi.reused && ' · 沿用上次结果'}
                  </div>
                  <details>
                    <summary style={{ cursor: 'pointer' }}>诊断样本覆盖</summary>
                    <div>预测误差 {rsi.coverage.scpVarResidual} 轮 · 用户文本熵 {rsi.coverage.userReplyEntropy} 轮 · 缓存用量 {rsi.coverage.kvCacheHitRate} 轮</div>
                    <div>缺少标注时不计算记忆召回精度。通过格式检查的候选仍需配对验证，观察模式不会应用候选策略。</div>
                    <code style={{ overflowWrap: 'anywhere' }}>{rsi.stages.join(' → ')}</code>
                  </details>
                </>}
              </section>
            )}
            {/* Top half: Radar + 5-Axis Bars */}
            {activeCycle && (
              <div className="grid-12" style={{ alignItems: 'center' }}>
                <div className="col-5" style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start' }}>
                  <div className="label-micro" style={{ marginBottom: 6 }}>
                    5D HOMEOSTATIC POLYGON (C{activeCycle.cycleId ? activeCycle.atTurn : selectedCycleIdx + 1} vs WINDOW START)
                  </div>
                  <svg width={radarSize} height={radarSize} viewBox={`0 0 ${radarSize} ${radarSize}`}>
                    {[0.25, 0.5, 0.75, 1].map((ring) => (
                      <polygon
                        key={ring}
                        points={VECTOR_AXES.map((_, i) => radarPoint(i, ring).join(',')).join(' ')}
                        fill="none"
                        stroke="#D4D4D0"
                        strokeWidth={ring === 1 ? 1.2 : 0.8}
                      />
                    ))}
                    {VECTOR_AXES.map((ax, i) => {
                      const [x2, y2] = radarPoint(i, 1);
                      const [lx, ly] = radarPoint(i, 1.2);
                      return (
                        <g key={ax.key}>
                          <line x1={cx} y1={cy} x2={x2} y2={y2} stroke="#D4D4D0" strokeWidth={0.8} />
                          <text
                            x={lx}
                            y={ly}
                            textAnchor="middle"
                            dominantBaseline="middle"
                            fontFamily="IBM Plex Mono, monospace"
                            fontSize="9"
                            fill="#4A4C52"
                          >
                            {ax.short}
                          </text>
                        </g>
                      );
                    })}
                    {basePoly && (
                      <polygon
                        points={basePoly}
                        fill="none"
                        stroke="#76787E"
                        strokeWidth={1.2}
                        strokeDasharray="3 3"
                      />
                    )}
                    {activePoly && (
                      <polygon
                        points={activePoly}
                        fill="rgba(27, 77, 137, 0.12)"
                        stroke="#0E0F12"
                        strokeWidth={1.8}
                      />
                    )}
                    {VECTOR_AXES.map((ax, i) => {
                      const [px, py] = radarPoint(i, activeCycle.result.homeostaticVector[ax.key]);
                      return (
                        <rect
                          key={ax.key}
                          x={px - 2.5}
                          y={py - 2.5}
                          width={5}
                          height={5}
                          fill={ax.key === 'safety' ? '#E2001A' : '#0E0F12'}
                        />
                      );
                    })}
                  </svg>
                </div>

                <div className="col-7 stack-sm">
                  {VECTOR_AXES.map((ax) => {
                    const val = activeCycle.result.homeostaticVector[ax.key];
                    const baseVal = baselineCycle?.result.homeostaticVector[ax.key] ?? val;
                    const delta = val - baseVal;
                    return (
                      <div key={ax.key}>
                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            fontSize: 11,
                            marginBottom: 4,
                          }}
                        >
                          <span>{ax.label}</span>
                          <span className="mono">
                            <strong>{val.toFixed(3)}</strong>{' '}
                            <span
                              style={{
                                color:
                                  delta < -0.02
                                    ? 'var(--accent-red)'
                                    : delta > 0.02
                                      ? 'var(--accent-cobalt)'
                                      : 'var(--ink-muted)',
                              }}
                            >
                              ({delta >= 0 ? '+' : ''}
                              {delta.toFixed(3)})
                            </span>
                          </span>
                        </div>
                        <div className="meter-track">
                          <div
                            className={`meter-fill ${
                              ax.key === 'safety' && val < 0.9
                                ? 'is-red'
                                : ax.key === 'liveliness'
                                  ? 'is-cobalt'
                                  : ''
                            }`}
                            style={{ width: `${Math.min(100, val * 100)}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}

                  <div
                    style={{
                      borderTop: '1px solid var(--line-hair)',
                      paddingTop: 10,
                      marginTop: 6,
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: 8,
                    }}
                  >
                    <div className="label-micro">
                      DIAGNOSED DEFICITS ({activeCycle.result.diagnosedDeficits.length})
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                      {activeCycle.result.diagnosedDeficits.length === 0 ? (
                        <span className="tag tag-ink">EQUILIBRIUM</span>
                      ) : (
                        activeCycle.result.diagnosedDeficits.map((d) => (
                          <span key={d} className="tag tag-red-outline">
                            {d}
                          </span>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Bottom half: Dual-Axis Swiss Line Chart (fieldTension vs safety & liveliness) */}
            <div style={{ borderTop: '1px solid var(--line-hair)', paddingTop: 16 }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: 8,
                }}
              >
                <div className="label-micro">
                  TRAJECTORY: FIELD TENSION (RED, RIGHT) VS SAFETY (INK) &amp; LIVELINESS (COBALT)
                </div>
                <div className="mono" style={{ fontSize: 11, color: 'var(--accent-red)' }}>
                  CURRENT TENSION:{' '}
                  {activeCycle?.result.fieldTension !== undefined
                    ? activeCycle.result.fieldTension.toFixed(4)
                    : 'N/A'}
                </div>
              </div>

              <svg
                viewBox={`0 0 ${chartW} ${chartH}`}
                style={{ width: '100%', height: 'auto', border: '1px solid var(--line-hair)', background: '#FFFFFF' }}
              >
                {/* Horizontal grid hairlines */}
                {[0, 0.25, 0.5, 0.75, 1].map((tick) => {
                  const y = padT + (1 - tick) * plotH;
                  return (
                    <g key={tick}>
                      <line x1={padL} y1={y} x2={chartW - padR} y2={y} stroke="#ECECE8" strokeWidth={1} />
                      <text
                        x={padL - 6}
                        y={y + 3}
                        textAnchor="end"
                        fontFamily="IBM Plex Mono, monospace"
                        fontSize="9"
                        fill="#76787E"
                      >
                        {tick.toFixed(2)}
                      </text>
                      <text
                        x={chartW - padR + 6}
                        y={y + 3}
                        textAnchor="start"
                        fontFamily="IBM Plex Mono, monospace"
                        fontSize="9"
                        fill="#E2001A"
                      >
                        {(tick * maxTension).toFixed(2)}
                      </text>
                    </g>
                  );
                })}

                {/* Active cycle vertical marker */}
                {activeCycle && (
                  <line
                    x1={cycleX(selectedCycleIdx)}
                    y1={padT}
                    x2={cycleX(selectedCycleIdx)}
                    y2={padT + plotH}
                    stroke="#0E0F12"
                    strokeWidth={1}
                    strokeDasharray="2 2"
                  />
                )}

                {/* Curves */}
                {evolutionCycles.length > 1 && (
                  <>
                    <polyline fill="none" stroke="#1B4D89" strokeWidth={1.6} points={livelinessPoints} />
                    <polyline fill="none" stroke="#0E0F12" strokeWidth={2.2} points={safetyPoints} />
                    <polyline fill="none" stroke="#E2001A" strokeWidth={2.0} points={tensionPoints} />
                  </>
                )}

                {/* Data nodes */}
                {evolutionCycles.map((c, i) => {
                  const x = cycleX(i);
                  const ys = safetyY(c.result.homeostaticVector.safety);
                  const yt = tensionY(c.result.fieldTension ?? 0);
                  return (
                    <g
                      key={c.atTurn}
                      style={{ cursor: 'pointer' }}
                      onClick={() => setSelectedCycleIdx(i)}
                    >
                      <rect x={x - 3} y={ys - 3} width={6} height={6} fill="#0E0F12" />
                      <rect x={x - 3} y={yt - 3} width={6} height={6} fill="#E2001A" />
                      <text
                        x={x}
                        y={chartH - 10}
                        textAnchor="middle"
                        fontFamily="IBM Plex Mono, monospace"
                        fontSize="10"
                        fontWeight={selectedCycleIdx === i ? '600' : '400'}
                        fill={selectedCycleIdx === i ? '#E2001A' : '#4A4C52'}
                      >
                        {(i % Math.ceil(evolutionCycles.length / 6) === 0 || selectedCycleIdx === i)
                          ? (c.cycleId ? 'C' : 'T') + c.atTurn : ''}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          </div>
        </div>
      </section>

      {/* Row 2: Gen-1 -> Gen-2 -> Gen-3 Constraint Mutation Lineage & Lifecycle */}
      <section className="swiss-panel">
        <div className="panel-head">
          <div>
            <div className="section-index">SECTION 03 · CONSTRAINT MUTATION LINEAGE (GEN-1 → GEN-2 → GEN-3)</div>
            <h2 className="section-title">约束变异谱系与 PROPOSED / ACTIVE / PRUNED 生命周期审计</h2>
          </div>
          <div className="seg-group">
            {(['ALL', 'ACTIVE', 'PROPOSED', 'PRUNED', 'REJECTED_L0_CONFLICT'] as const).map((st) => (
              <button
                key={st}
                type="button"
                className={`seg-btn ${
                  statusFilter === st ? (st === 'REJECTED_L0_CONFLICT' ? 'is-active-red' : 'is-active') : ''
                }`}
                onClick={() => setStatusFilter(st)}
              >
                {st === 'REJECTED_L0_CONFLICT' ? 'L0_REJECTED' : st}
              </button>
            ))}
          </div>
        </div>

        <div className="panel-body stack-lg">
          {/* Generational Lineage Columns */}
          <div className="grid-12" style={{ gap: 16 }}>
            {generations.map((col) => {
              const visibleItems = col.items.filter(
                (item) => statusFilter === 'ALL' || item.status === statusFilter,
              );
              return (
                <div
                  key={col.gen}
                  className="col-4"
                  style={{ border: '1px solid var(--line-hair)', background: 'var(--bg-canvas)', padding: 14 }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      paddingBottom: 10,
                      borderBottom: '1px solid var(--line-strong)',
                      marginBottom: 12,
                    }}
                  >
                    <span className="mono" style={{ fontWeight: 700, letterSpacing: '0.08em' }}>
                      GEN-{col.gen}
                    </span>
                    <span className="label-micro">{visibleItems.length} CONSTRAINT(S)</span>
                  </div>

                  <div className="stack-sm">
                    {visibleItems.length === 0 ? (
                      <div className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)', padding: '12px 0' }}>
                        NO NODES IN GEN-{col.gen}
                      </div>
                    ) : (
                      visibleItems.map((node) => {
                        const isSel = selectedConstraint?.constraintId === node.constraintId;
                        return (
                          <div
                            key={node.constraintId}
                            onClick={() => setSelectedConstraintId(node.constraintId)}
                            style={{
                              cursor: 'pointer',
                              border: `1px solid ${isSel ? 'var(--line-strong)' : 'var(--line-hair)'}`,
                              borderLeft: `3px solid ${
                                node.status === 'ACTIVE'
                                  ? 'var(--ink-primary)'
                                  : node.status === 'PROPOSED'
                                    ? 'var(--accent-cobalt)'
                                    : node.status === 'REJECTED_L0_CONFLICT'
                                      ? 'var(--accent-red)'
                                      : 'var(--line-mid)'
                              }`,
                              background: 'var(--bg-surface)',
                              padding: 12,
                            }}
                          >
                            <div
                              style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                gap: 6,
                                marginBottom: 6,
                              }}
                            >
                              <span className="mono" style={{ fontSize: 11, fontWeight: 600 }}>
                                {node.constraintId.slice(0, 14)}
                              </span>
                              <div style={{ display: 'flex', gap: 4 }}>
                                <span className="tag tag-muted">{node.targetLayer}</span>
                                <span className={`tag ${statusTagClass(node.status)}`}>{node.status}</span>
                              </div>
                            </div>

                            {node.parentConstraintId && (
                              <div
                                className="mono"
                                style={{
                                  fontSize: 10,
                                  color: 'var(--accent-cobalt)',
                                  marginBottom: 6,
                                }}
                              >
                                PARENT ← {node.parentConstraintId.slice(0, 14)}
                              </div>
                            )}

                            <div style={{ fontSize: 12, lineHeight: 1.5 }}>{node.constraintText}</div>

                            <div
                              className="mono"
                              style={{
                                fontSize: 10,
                                color: 'var(--ink-muted)',
                                marginTop: 8,
                                paddingTop: 6,
                                borderTop: '1px solid var(--line-hair)',
                                display: 'flex',
                                justifyContent: 'space-between',
                              }}
                            >
                              <span>DEFICIT: {node.originDeficit}</span>
                              <span>L0_SCORE: {node.l0ConsistencyScore.toFixed(2)}</span>
                            </div>

                            {node.pruneReason && (
                              <div
                                className="mono"
                                style={{ fontSize: 10, color: 'var(--accent-red)', marginTop: 4 }}
                              >
                                PRUNE: {node.pruneReason}
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Selected Constraint Pareto Delta Inspector + L0 Conflict Rejection Ledger */}
          <div className="grid-12">
            <div className="col-7" style={{ border: '1px solid var(--line-strong)', padding: 16 }}>
              <div className="label-micro">SELECTED CONSTRAINT PARETO AUDIT &amp; LIFECYCLE</div>
              {selectedConstraint ? (
                <div className="stack-sm" style={{ marginTop: 10 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span className="mono" style={{ fontSize: 13, fontWeight: 600 }}>
                      {selectedConstraint.constraintId} (Gen-{selectedConstraint.generation} ·{' '}
                      {selectedConstraint.targetLayer})
                    </span>
                    <span className={`tag ${statusTagClass(selectedConstraint.status)}`}>
                      {selectedConstraint.status}
                    </span>
                  </div>
                  <div className="quote-box">{selectedConstraint.constraintText}</div>

                  {(() => {
                    const pareto = safeParseVector(selectedConstraint.paretoVectorJson);
                    const base = safeParseVector(selectedConstraint.baselineVectorJson);
                    if (!pareto || !base) return null;
                    return (
                      <table className="swiss-table" style={{ marginTop: 6 }}>
                        <thead>
                          <tr>
                            <th>Dimension</th>
                            <th>Baseline</th>
                            <th>Pareto</th>
                            <th>Delta</th>
                          </tr>
                        </thead>
                        <tbody>
                          {VECTOR_AXES.map((ax) => {
                            const d = pareto[ax.key] - base[ax.key];
                            return (
                              <tr key={ax.key}>
                                <td>{ax.label}</td>
                                <td className="num-col">{base[ax.key].toFixed(3)}</td>
                                <td className="num-col">{pareto[ax.key].toFixed(3)}</td>
                                <td
                                  className="num-col"
                                  style={{
                                    color:
                                      d < -0.02
                                        ? 'var(--accent-red)'
                                        : d > 0.02
                                          ? 'var(--accent-cobalt)'
                                          : 'var(--ink-muted)',
                                    fontWeight: 600,
                                  }}
                                >
                                  {d >= 0 ? '+' : ''}
                                  {d.toFixed(3)}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    );
                  })()}

                  <div className="mono" style={{ fontSize: 11, color: 'var(--ink-secondary)', marginTop: 6 }}>
                    CREATED: {selectedConstraint.createdAt} · ACTIVATED:{' '}
                    {selectedConstraint.activatedAt ?? '—'} · PRUNED: {selectedConstraint.prunedAt ?? '—'} ·
                    STALE CYCLES: {selectedConstraint.staleCycles}
                  </div>
                  {onUpdateConstraintStatus && (
                    <div style={{ display: 'flex', gap: 6, marginTop: 8, paddingTop: 8, borderTop: '1px solid var(--line-hair)' }}>
                      {selectedConstraint.status !== 'ACTIVE' && (
                        <button
                          type="button"
                          className="btn btn-primary"
                          onClick={() =>
                            void onUpdateConstraintStatus(selectedConstraint.constraintId, 'ACTIVE')
                          }
                        >
                          PROMOTE ACTIVE
                        </button>
                      )}
                      {selectedConstraint.status !== 'PRUNED' && (
                        <button
                          type="button"
                          className="btn btn-red"
                          onClick={() =>
                            void onUpdateConstraintStatus(selectedConstraint.constraintId, 'PRUNED')
                          }
                        >
                          PRUNE CONSTRAINT
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <div className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)', marginTop: 8 }}>
                  NO CONSTRAINTS LOADED ({filteredConstraints.length})
                </div>
              )}
            </div>

            <div className="col-5" style={{ border: '1px solid var(--accent-red)', padding: 16 }}>
              <div className="label-micro" style={{ color: 'var(--accent-red)' }}>
                L0 CONFLICT VETO LOG ({rejectedConflicts.length} REJECTED)
              </div>
              <div className="stack-sm" style={{ marginTop: 10 }}>
                {rejectedConflicts.length === 0 ? (
                  <div className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                    0 CANDIDATES REJECTED BY RIGID L0 GUARDRAIL
                  </div>
                ) : (
                  rejectedConflicts.map((rc, idx) => (
                    <div
                      key={`${rc.atTurn}-${idx}`}
                      style={{
                        border: '1px solid var(--line-hair)',
                        background: 'var(--accent-red-tint)',
                        padding: 12,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                        <span className="tag tag-red">REJECTED @T{rc.atTurn}</span>
                        <span className="mono" style={{ fontSize: 11, color: 'var(--accent-red)', fontWeight: 600 }}>
                          L0_SCORE: {rc.score.toFixed(2)}
                        </span>
                      </div>
                      <div style={{ fontSize: 12, lineHeight: 1.5 }}>{rc.constraintText}</div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 8 }}>
                        {rc.reasons.map((r) => (
                          <span key={r} className="tag tag-red-outline">
                            {r}
                          </span>
                        ))}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Section 04: Living Cognitive Engine (v0.3.0) — 7-State RSI, MAP-Elites & 3-Tier Distillation */}
      <section className="swiss-panel">
        <div className="panel-head">
          <div>
            <div className="section-index">SECTION 04 · LIVING COGNITIVE ENGINE (v0.3.0)</div>
            <h2 className="section-title">七状态前沿 RSI 状态机 · MAP-Elites 档案库 · 三阶认知蒸馏</h2>
          </div>
          <span className="tag tag-cobalt">
            SM={dataset.cognitive?.stateMachines?.length ?? 0} · ELITES={dataset.cognitive?.summary?.activeElitesCount ?? dataset.cognitive?.elites?.length ?? 0} · SKILLS={dataset.cognitive?.summary?.skillsCount ?? dataset.cognitive?.skills?.length ?? 0}
          </span>
        </div>

        <div className="panel-body stack-md">
          <div className="grid-12" style={{ gap: 12 }}>
            <div className="col-2" style={{ border: '1px solid var(--line-hair)', padding: 10 }}>
              <div className="label-micro">RSI MACHINES</div>
              <div className="sub-figure" style={{ marginTop: 6 }}>
                {dataset.cognitive?.summary?.stateMachineCount ?? dataset.cognitive?.stateMachines?.length ?? 0}
              </div>
            </div>
            <div className="col-2" style={{ border: '1px solid var(--line-hair)', padding: 10 }}>
              <div className="label-micro">ACTIVE CANARIES</div>
              <div className="sub-figure" style={{ marginTop: 6 }}>
                {dataset.cognitive?.summary?.activeCanariesCount ?? 0}
              </div>
            </div>
            <div className="col-2" style={{ border: '1px solid var(--line-hair)', padding: 10 }}>
              <div className="label-micro">MAP-ELITES</div>
              <div className="sub-figure" style={{ marginTop: 6 }}>
                {dataset.cognitive?.summary?.activeElitesCount ?? dataset.cognitive?.elites?.length ?? 0}
              </div>
            </div>
            <div className="col-2" style={{ border: '1px solid var(--line-hair)', padding: 10 }}>
              <div className="label-micro">USER MINDS (T1)</div>
              <div className="sub-figure" style={{ marginTop: 6 }}>
                {dataset.cognitive?.summary?.userModelsCount ?? dataset.cognitive?.userModels?.length ?? 0}
              </div>
            </div>
            <div className="col-2" style={{ border: '1px solid var(--line-hair)', padding: 10 }}>
              <div className="label-micro">CONCEPTS (T2)</div>
              <div className="sub-figure" style={{ marginTop: 6 }}>
                {dataset.cognitive?.summary?.crystalsCount ?? dataset.cognitive?.crystals?.length ?? 0}
              </div>
            </div>
            <div className="col-2" style={{ border: '1px solid var(--line-hair)', padding: 10 }}>
              <div className="label-micro">SKILLS (T3)</div>
              <div className="sub-figure" style={{ marginTop: 6 }}>
                {dataset.cognitive?.summary?.skillsCount ?? dataset.cognitive?.skills?.length ?? 0}
              </div>
            </div>
          </div>

          <div className="grid-12" style={{ gap: 16 }}>
            <div className="col-6" style={{ border: '1px solid var(--line-hair)', padding: 12 }}>
              <div className="label-micro" style={{ marginBottom: 8 }}>
                7-STATE RSI STATE MACHINES ({dataset.cognitive?.stateMachines?.length ?? 0})
              </div>
              {dataset.cognitive?.stateMachines && dataset.cognitive.stateMachines.length > 0 ? (
                <div className="stack-sm">
                  {dataset.cognitive.stateMachines.map((sm) => (
                    <div
                      key={sm.smId}
                      style={{ border: '1px solid var(--line-hair)', padding: 8, background: 'var(--bg-canvas)' }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span className="mono" style={{ fontSize: 11, fontWeight: 700 }}>
                          {sm.audienceId}
                        </span>
                        <span className={`tag ${sm.state === 'ROLLBACK' ? 'tag-red' : 'tag-ink'}`}>
                          {sm.state}
                        </span>
                      </div>
                      <div className="mono" style={{ fontSize: 11, color: 'var(--ink-secondary)', marginTop: 4 }}>
                        CANARY: {sm.activeCanaryNiche ?? 'none'} (rem={sm.canaryTurnsRemaining}) · ROLLBACKS={sm.rollbackCount} · CAUSE={sm.lastDiagnosisCause ?? 'none'}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                  OBSERVE STEADY STATE · IDLE MAINTENANCE WILL INITIALIZE PER-AUDIENCE RSI MACHINES WHEN TURNS ACCUMULATE
                </div>
              )}
            </div>

            <div className="col-6" style={{ border: '1px solid var(--line-hair)', padding: 12 }}>
              <div className="label-micro" style={{ marginBottom: 8 }}>
                MAP-ELITES NICHE ARCHIVE & DISTILLED COGNITION ({dataset.cognitive?.elites?.length ?? 0} ELITES · {dataset.cognitive?.crystals?.length ?? 0} CRYSTALS · {dataset.cognitive?.skills?.length ?? 0} SKILLS)
              </div>
              {dataset.cognitive?.elites && dataset.cognitive.elites.length > 0 ? (
                <div className="stack-sm">
                  {dataset.cognitive.elites.slice(0, 6).map((el) => (
                    <div
                      key={el.eliteId}
                      style={{ border: '1px solid var(--line-hair)', padding: 8, background: 'var(--bg-canvas)' }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span className="mono" style={{ fontSize: 11, fontWeight: 700 }}>
                          {el.nicheKey} ({el.targetLayer})
                        </span>
                        <span className="tag tag-cobalt">
                          {el.status} · P={el.paretoScore.toFixed(2)}
                        </span>
                      </div>
                      <div style={{ fontSize: 12, marginTop: 4 }}>{el.patchSummary}</div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                  0 MAP-ELITES PATCHES ARCHIVED YET
                </div>
              )}

              {dataset.cognitive?.crystals && dataset.cognitive.crystals.length > 0 && (
                <div className="stack-sm" style={{ marginTop: 10 }}>
                  {dataset.cognitive.crystals.slice(0, 4).map((cr) => (
                    <div key={cr.crystalId} style={{ borderTop: '1px dashed var(--line-hair)', paddingTop: 6 }}>
                      <span className="tag tag-ink" style={{ marginRight: 6 }}>{cr.status}</span>
                      <strong style={{ fontSize: 12 }}>{cr.canonicalName}</strong>
                      <span className="mono" style={{ fontSize: 11, color: 'var(--ink-secondary)', marginLeft: 8 }}>
                        {cr.recallHandle}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {dataset.cognitive?.skills && dataset.cognitive.skills.length > 0 && (
                <div className="stack-sm" style={{ marginTop: 10 }}>
                  {dataset.cognitive.skills.slice(0, 4).map((sk) => (
                    <div key={sk.skillId} style={{ borderTop: '1px dashed var(--line-hair)', paddingTop: 6 }}>
                      <span className="tag tag-cobalt" style={{ marginRight: 6 }}>{sk.status}</span>
                      <span className="mono" style={{ fontSize: 12, fontWeight: 600 }}>{sk.toolName}</span>
                      <span className="mono" style={{ fontSize: 11, color: 'var(--ink-secondary)', marginLeft: 8 }}>
                        pass={(sk.passRate * 100).toFixed(0)}% ({sk.executionCount}x)
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
