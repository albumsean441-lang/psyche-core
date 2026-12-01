import { useMemo, useState } from 'react';
import type { ConflictAdjudicationAction } from '../api/client';
import type {
  EpistemicKind,
  MemoryAtom,
  ResearchDataset,
  VisibilityPolicy,
} from '../types/protocol';

interface Props {
  readonly dataset: ResearchDataset;
  readonly onAdjudicateConflict: (conflictId: string, action: ConflictAdjudicationAction) => void;
}

const VISIBILITIES: readonly ('ALL' | VisibilityPolicy)[] = [
  'ALL',
  'private_only',
  'group_public',
  'role_shared',
  'session_isolated',
];

const EPISTEMIC_KINDS: readonly ('ALL' | EpistemicKind)[] = [
  'ALL',
  'reality',
  'user_claim',
  'plan',
  'dream',
  'fiction',
  'inferred',
];

function epistemicTagClass(kind: EpistemicKind): string {
  switch (kind) {
    case 'reality':
      return 'tag-ink';
    case 'dream':
    case 'fiction':
      return 'tag-red';
    case 'plan':
      return 'tag-cobalt';
    case 'user_claim':
      return 'tag-cobalt-outline';
    case 'inferred':
      return 'tag-muted';
  }
}

function epistemicLabel(kind: EpistemicKind): string {
  switch (kind) {
    case 'reality':
      return 'REALITY · 现实';
    case 'user_claim':
      return 'USER_CLAIM · 自述';
    case 'plan':
      return 'PLAN · 计划';
    case 'dream':
      return 'DREAM · 梦境';
    case 'fiction':
      return 'FICTION · 虚构';
    case 'inferred':
      return 'INFERRED · 推断';
  }
}

function shortDate(iso: string | null): string {
  if (!iso) return '—';
  return iso.replace('T', ' ').slice(0, 16);
}

export function LivingMemoryView({ dataset, onAdjudicateConflict }: Props) {
  const { memories, conflicts, recallEdges, summary } = dataset;

  const audienceOptions = useMemo(() => {
    const set = new Set<string>(memories.map((m) => m.audienceId));
    return ['ALL', ...Array.from(set)];
  }, [memories]);

  const roleOptions = useMemo(() => {
    const set = new Set<string>(memories.map((m) => m.roleId));
    return ['ALL', ...Array.from(set)];
  }, [memories]);

  const [roleFilter, setRoleFilter] = useState<string>('ALL');
  const [audienceFilter, setAudienceFilter] = useState<string>('ALL');
  const [visibilityFilter, setVisibilityFilter] = useState<'ALL' | VisibilityPolicy>('ALL');
  const [epistemicFilter, setEpistemicFilter] = useState<'ALL' | EpistemicKind>('ALL');
  const [selectedMemId, setSelectedMemId] = useState<string>(memories[0]?.memId ?? '');

  const filteredMemories = useMemo(() => {
    return memories.filter((m) => {
      if (roleFilter && roleFilter !== 'ALL' && m.roleId !== roleFilter) return false;
      if (audienceFilter !== 'ALL' && m.audienceId !== audienceFilter) return false;
      if (visibilityFilter !== 'ALL' && m.visibility !== visibilityFilter) return false;
      if (epistemicFilter !== 'ALL' && m.epistemicKind !== epistemicFilter) return false;
      return true;
    });
  }, [memories, roleFilter, audienceFilter, visibilityFilter, epistemicFilter]);

  const selectedMemory: MemoryAtom | undefined = useMemo(
    () =>
      filteredMemories.find((m) => m.memId === selectedMemId) ??
      memories.find((m) => m.memId === selectedMemId) ??
      filteredMemories[0],
    [filteredMemories, memories, selectedMemId],
  );

  const memoryById = useMemo(() => {
    const map = new Map<string, MemoryAtom>();
    for (const m of memories) map.set(m.memId, m);
    return map;
  }, [memories]);

  const connectedEdges = useMemo(() => {
    if (!selectedMemory) return [];
    return recallEdges.filter(
      (e) => e.srcHandle === selectedMemory.memId || e.dstHandle === selectedMemory.memId,
    );
  }, [recallEdges, selectedMemory]);

  const realityCount = memories.filter((m) => m.epistemicKind === 'reality').length;
  const nonRealityCount = memories.length - realityCount;
  const pendingConflictsCount = conflicts.filter((c) => c.status === 'pending').length;

  // FadeMem decay SVG curve helper for selected memory
  const decayW = 360;
  const decayH = 110;
  const dPadL = 32;
  const dPadR = 14;
  const dPadT = 12;
  const dPadB = 22;
  const dPlotW = decayW - dPadL - dPadR;
  const dPlotH = decayH - dPadT - dPadB;
  const horizonDays = 30;

  const decayPolyline = useMemo(() => {
    if (!selectedMemory) return '';
    const hl = Math.max(0.5, selectedMemory.halfLifeDays);
    const pts: string[] = [];
    for (let day = 0; day <= horizonDays; day += 1) {
      const retention = Math.pow(0.5, day / hl);
      const x = dPadL + (day / horizonDays) * dPlotW;
      const y = dPadT + (1 - retention) * dPlotH;
      pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
    }
    return pts.join(' ');
  }, [selectedMemory]);

  return (
    <div className="stack-lg">
      {/* Row 1: 3D Isolation Scope Matrix + Epistemic Guardrail Strip */}
      <section className="swiss-panel">
        <div className="panel-head">
          <div>
            <div className="section-index">SECTION 01 · 3D SCOPE ISOLATION (ROLE × AUDIENCE × VISIBILITY)</div>
            <h2 className="section-title">活记忆三维作用域过滤与认识论边界守卫</h2>
          </div>
          <div className="subbar-group mono" style={{ fontSize: 11 }}>
            <span className="tag tag-ink">REALITY: {realityCount}</span>
            <span className="tag tag-red">DREAM / PLAN / NON-REALITY: {nonRealityCount}</span>
            <span className="tag tag-cobalt-outline">
              CROSS-FIELD LEAKS: {summary.privateMemoryLeakCount}
            </span>
          </div>
        </div>

        <div className="panel-body">
          <div className="grid-12" style={{ gap: 14, alignItems: 'end' }}>
            <div className="col-3">
              <div className="label-micro" style={{ marginBottom: 6 }}>
                DIM 1 · ROLE_ID
              </div>
              <div className="seg-group">
                {roleOptions.map((r) => (
                  <button
                    key={r}
                    type="button"
                    className={`seg-btn ${roleFilter === r ? 'is-active' : ''}`}
                    onClick={() => setRoleFilter(r)}
                  >
                    {r}
                  </button>
                ))}
              </div>
            </div>

            <div className="col-3">
              <div className="label-micro" style={{ marginBottom: 6 }}>
                DIM 2 · AUDIENCE_ID
              </div>
              <select
                className="swiss-select"
                value={audienceFilter}
                onChange={(e) => setAudienceFilter(e.target.value)}
              >
                {audienceOptions.map((aud) => (
                  <option key={aud} value={aud}>
                    {aud === 'ALL' ? 'ALL AUDIENCES' : aud}
                  </option>
                ))}
              </select>
            </div>

            <div className="col-6">
              <div className="label-micro" style={{ marginBottom: 6 }}>
                DIM 3 · VISIBILITY POLICY
              </div>
              <div className="seg-group">
                {VISIBILITIES.map((v) => (
                  <button
                    key={v}
                    type="button"
                    className={`seg-btn ${visibilityFilter === v ? 'is-active' : ''}`}
                    onClick={() => setVisibilityFilter(v)}
                  >
                    {v}
                  </button>
                ))}
              </div>
            </div>

            <div className="col-12" style={{ borderTop: '1px solid var(--line-hair)', paddingTop: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
                <div className="label-micro">EPISTEMIC_KIND GUARD (STRICT REALITY / DREAM / PLAN SEPARATION)</div>
                <div className="seg-group">
                  {EPISTEMIC_KINDS.map((ep) => (
                    <button
                      key={ep}
                      type="button"
                      className={`seg-btn ${
                        epistemicFilter === ep
                          ? ep === 'dream' || ep === 'fiction'
                            ? 'is-active-red'
                            : 'is-active'
                          : ''
                      }`}
                      onClick={() => setEpistemicFilter(ep)}
                    >
                      {ep}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Row 2: LivingMemory Atom Registry + FadeMem & Chain of Recall (7) | Conflict Adjudication Queue (5) */}
      <section className="grid-12">
        {/* Left: Memory Registry + Dual Timeline + FadeMem + Chain of Recall */}
        <div className="col-7 swiss-panel">
          <div className="panel-head">
            <div>
              <div className="section-index">SECTION 02 · LIVINGMEMORY ATOMS &amp; CHAIN OF RECALL</div>
              <h2 className="section-title">记忆条目双时间轴、FadeMem 半衰期与召回链</h2>
            </div>
            <span className="mono" style={{ fontSize: 11 }}>
              MATCHED {filteredMemories.length} / {memories.length}
            </span>
          </div>

          <div className="panel-body stack-md">
            <table className="swiss-table">
              <thead>
                <tr>
                  <th>Title / Scope</th>
                  <th>Epistemic</th>
                  <th>Dual Timeline</th>
                  <th>Half-Life</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {filteredMemories.map((m) => {
                  const isSel = selectedMemory?.memId === m.memId;
                  return (
                    <tr
                      key={m.memId}
                      className={`is-clickable ${isSel ? 'is-selected' : ''} ${
                        m.epistemicKind === 'dream' ? 'is-alert-row' : ''
                      }`}
                      onClick={() => setSelectedMemId(m.memId)}
                    >
                      <td>
                        <div style={{ fontWeight: 600 }}>{m.title}</div>
                        <div className="mono" style={{ fontSize: 10, color: 'var(--ink-muted)', marginTop: 2 }}>
                          {m.audienceId} · {m.visibility} · {m.kind}
                        </div>
                      </td>
                      <td>
                        <span className={`tag ${epistemicTagClass(m.epistemicKind)}`}>
                          {epistemicLabel(m.epistemicKind)}
                        </span>
                      </td>
                      <td className="mono" style={{ fontSize: 10, color: 'var(--ink-secondary)' }}>
                        <div>EVT: {shortDate(m.eventAt)}</div>
                        <div>ING: {shortDate(m.ingestedAt)}</div>
                      </td>
                      <td className="num-col">
                        <strong>{m.halfLifeDays.toFixed(1)}d</strong>
                        <div style={{ fontSize: 10, color: 'var(--ink-muted)' }}>
                          REL {(m.relevancy * 100).toFixed(0)}%
                        </div>
                      </td>
                      <td>
                        <span className={`tag ${m.status === 'active' || m.status === 'adopted' ? 'tag-ink' : m.status === 'proposed' ? 'tag-cobalt-outline' : 'tag-muted'}`}>
                          {m.status}
                        </span>
                      </td>
                    </tr>
                  );
                })}
                {filteredMemories.length === 0 && (
                  <tr>
                    <td colSpan={5} className="mono" style={{ color: 'var(--ink-muted)' }}>
                      NO MEMORY ATOMS MATCH CURRENT 3D SCOPE FILTER
                    </td>
                  </tr>
                )}
              </tbody>
            </table>

            {/* Selected Atom Inspector: Dual Timeline + FadeMem Curve + Chain of Recall */}
            {selectedMemory && (
              <div style={{ border: '1px solid var(--line-strong)', padding: 16 }} className="stack-md">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
                  <div>
                    <div className="label-micro">
                      ATOM INSPECTOR · {selectedMemory.memId} · SHA {selectedMemory.checksum}
                    </div>
                    <div style={{ fontSize: 15, fontWeight: 600, marginTop: 4 }}>{selectedMemory.title}</div>
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    {selectedMemory.essential && <span className="tag tag-ink">ESSENTIAL</span>}
                    <span className={`tag ${epistemicTagClass(selectedMemory.epistemicKind)}`}>
                      {selectedMemory.epistemicKind}
                    </span>
                  </div>
                </div>

                <div
                  className={`quote-box ${
                    selectedMemory.epistemicKind === 'dream'
                      ? 'is-red'
                      : selectedMemory.epistemicKind === 'plan'
                        ? 'is-cobalt'
                        : ''
                  }`}
                >
                  <div>{selectedMemory.content}</div>
                  <div className="mono" style={{ fontSize: 11, color: 'var(--ink-secondary)', marginTop: 6 }}>
                    FIRST-PERSON CUE: “{selectedMemory.firstPersonCue}”
                  </div>
                </div>

                <div className="grid-12" style={{ gap: 14 }}>
                  {/* FadeMem Decay Curve */}
                  <div className="col-7">
                    <div className="label-micro" style={{ marginBottom: 6 }}>
                      FADEMEM RETENTION CURVE · T_1/2 = {selectedMemory.halfLifeDays.toFixed(1)} DAYS
                    </div>
                    <svg
                      viewBox={`0 0 ${decayW} ${decayH}`}
                      style={{ width: '100%', height: 'auto', border: '1px solid var(--line-hair)', background: '#FFFFFF' }}
                    >
                      {[0, 0.5, 1].map((t) => {
                        const y = dPadT + (1 - t) * dPlotH;
                        return (
                          <g key={t}>
                            <line x1={dPadL} y1={y} x2={decayW - dPadR} y2={y} stroke="#ECECE8" strokeWidth={1} />
                            <text
                              x={dPadL - 5}
                              y={y + 3}
                              textAnchor="end"
                              fontFamily="IBM Plex Mono, monospace"
                              fontSize="8"
                              fill="#76787E"
                            >
                              {t.toFixed(1)}
                            </text>
                          </g>
                        );
                      })}
                      {/* Half-life vertical guide */}
                      {selectedMemory.halfLifeDays <= horizonDays && (
                        <>
                          <line
                            x1={dPadL + (selectedMemory.halfLifeDays / horizonDays) * dPlotW}
                            y1={dPadT}
                            x2={dPadL + (selectedMemory.halfLifeDays / horizonDays) * dPlotW}
                            y2={dPadT + dPlotH}
                            stroke="#E2001A"
                            strokeWidth={1}
                            strokeDasharray="2 2"
                          />
                          <rect
                            x={dPadL + (selectedMemory.halfLifeDays / horizonDays) * dPlotW - 2.5}
                            y={dPadT + 0.5 * dPlotH - 2.5}
                            width={5}
                            height={5}
                            fill="#E2001A"
                          />
                        </>
                      )}
                      <polyline fill="none" stroke="#0E0F12" strokeWidth={2} points={decayPolyline} />
                      {[0, 10, 20, 30].map((d) => (
                        <text
                          key={d}
                          x={dPadL + (d / horizonDays) * dPlotW}
                          y={decayH - 6}
                          textAnchor="middle"
                          fontFamily="IBM Plex Mono, monospace"
                          fontSize="8"
                          fill="#4A4C52"
                        >
                          +{d}d
                        </text>
                      ))}
                    </svg>
                  </div>

                  {/* Affect & Dual-Time Metrics */}
                  <div className="col-5 mono stack-sm" style={{ fontSize: 11 }}>
                    <div className="label-micro">AFFECT &amp; METRICS</div>
                    <div>VALENCE: {selectedMemory.valence.toFixed(2)} · AROUSAL: {selectedMemory.arousal.toFixed(2)}</div>
                    <div>IMPORTANCE: {selectedMemory.importance.toFixed(2)} · CONF: {selectedMemory.confidence.toFixed(2)}</div>
                    <div>HITS: {selectedMemory.hitCount} · VALIDATED: {selectedMemory.validatedCount}</div>
                    <div>EVENT_AT: {shortDate(selectedMemory.eventAt)}</div>
                    <div>INGESTED: {shortDate(selectedMemory.ingestedAt)}</div>
                    <div>VALID_TO: {shortDate(selectedMemory.validTo)}</div>
                    {selectedMemory.supersededBy && (
                      <div style={{ color: 'var(--accent-red)' }}>
                        SUPERSEDED_BY: {selectedMemory.supersededBy}
                      </div>
                    )}
                  </div>
                </div>

                {/* Chain of Recall Edges */}
                <div style={{ borderTop: '1px solid var(--line-hair)', paddingTop: 10 }}>
                  <div className="label-micro" style={{ marginBottom: 6 }}>
                    CHAIN OF RECALL EDGES ({connectedEdges.length})
                  </div>
                  {connectedEdges.length === 0 ? (
                    <div className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                      NO EXPLICIT RECALL GRAPH EDGES ATTACHED
                    </div>
                  ) : (
                    <div className="stack-sm">
                      {connectedEdges.map((edge, idx) => (
                        <div
                          key={`${edge.srcHandle}-${edge.dstHandle}-${idx}`}
                          className="mono"
                          style={{
                            fontSize: 11,
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            padding: '6px 8px',
                            border: '1px solid var(--line-hair)',
                            background: 'var(--bg-canvas)',
                          }}
                        >
                          <span>
                            <strong>{edge.srcHandle.slice(0, 16)}</strong> →{' '}
                            <span className={`tag ${edge.edgeType === 'conflicts_with' ? 'tag-red-outline' : 'tag-muted'}`}>
                              {edge.edgeType}
                            </span>{' '}
                            → {edge.dstLabel}
                          </span>
                          <span>w={edge.weight.toFixed(2)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right: Memory Conflicts Manual Adjudication Queue */}
        <div className="col-5 swiss-panel accent-top">
          <div className="panel-head">
            <div>
              <div className="section-index">SECTION 03 · MEMORY_CONFLICTS TRIAGE</div>
              <h2 className="section-title">新旧记忆冲突待决队列与人工裁决</h2>
            </div>
            <span className={`tag ${pendingConflictsCount > 0 ? 'tag-red' : 'tag-ink'}`}>
              PENDING: {pendingConflictsCount} / {conflicts.length}
            </span>
          </div>

          <div className="panel-body stack-md">
            {conflicts.map((cnf) => {
              const oldMem = memoryById.get(cnf.oldMemId);
              const newMem = memoryById.get(cnf.newMemId);
              const isPending = cnf.status === 'pending';

              return (
                <article
                  key={cnf.conflictId}
                  style={{
                    border: `1px solid ${isPending ? 'var(--line-strong)' : 'var(--line-hair)'}`,
                    borderLeft: `3px solid ${
                      isPending
                        ? 'var(--accent-red)'
                        : cnf.status === 'approved'
                          ? 'var(--ink-primary)'
                          : 'var(--accent-cobalt)'
                    }`,
                    padding: 14,
                    background: isPending ? 'var(--bg-surface)' : 'var(--bg-canvas)',
                  }}
                  className="stack-sm"
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <span className="mono" style={{ fontSize: 11, fontWeight: 600 }}>
                      {cnf.conflictId}
                    </span>
                    <div style={{ display: 'flex', gap: 5 }}>
                      <span className="tag tag-muted">PRE: {cnf.preVerdict}</span>
                      <span
                        className={`tag ${
                          isPending
                            ? 'tag-red'
                            : cnf.status === 'approved'
                              ? 'tag-ink'
                              : cnf.status === 'both_valid'
                                ? 'tag-cobalt'
                                : 'tag-muted'
                        }`}
                      >
                        {cnf.status}
                      </span>
                    </div>
                  </div>

                  <div className="mono" style={{ fontSize: 10, color: 'var(--ink-muted)' }}>
                    BASIS: {cnf.basis}
                  </div>

                  {/* Side-by-side Old vs New comparison */}
                  <div className="grid-12" style={{ gap: 8 }}>
                    <div
                      className="col-6"
                      style={{
                        border: '1px solid var(--line-hair)',
                        padding: 8,
                        background: 'var(--bg-canvas)',
                        cursor: oldMem ? 'pointer' : 'default',
                      }}
                      onClick={() => oldMem && setSelectedMemId(oldMem.memId)}
                    >
                      <div className="label-micro">OLD ATOM</div>
                      <div style={{ fontSize: 12, fontWeight: 600, marginTop: 3 }}>
                        {oldMem?.title ?? cnf.oldMemId}
                      </div>
                      {oldMem && (
                        <div style={{ marginTop: 4, display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                          <span className={`tag ${epistemicTagClass(oldMem.epistemicKind)}`}>
                            {oldMem.epistemicKind}
                          </span>
                          <span className="tag tag-muted">{oldMem.visibility}</span>
                        </div>
                      )}
                    </div>

                    <div
                      className="col-6"
                      style={{
                        border: '1px solid var(--line-hair)',
                        padding: 8,
                        background: 'var(--bg-surface)',
                        cursor: newMem ? 'pointer' : 'default',
                      }}
                      onClick={() => newMem && setSelectedMemId(newMem.memId)}
                    >
                      <div className="label-micro" style={{ color: 'var(--accent-cobalt)' }}>
                        NEW CANDIDATE
                      </div>
                      <div style={{ fontSize: 12, fontWeight: 600, marginTop: 3 }}>
                        {newMem?.title ?? cnf.newMemId}
                      </div>
                      {newMem && (
                        <div style={{ marginTop: 4, display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                          <span className={`tag ${epistemicTagClass(newMem.epistemicKind)}`}>
                            {newMem.epistemicKind}
                          </span>
                          <span className="tag tag-muted">{newMem.visibility}</span>
                        </div>
                      )}
                    </div>
                  </div>

                  <div style={{ fontSize: 12, color: 'var(--ink-secondary)', lineHeight: 1.5 }}>
                    {cnf.preReason}
                  </div>

                  {/* Manual Adjudication Controls */}
                  <div
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      gap: 6,
                      paddingTop: 8,
                      borderTop: '1px solid var(--line-hair)',
                    }}
                  >
                    {isPending ? (
                      <>
                        <button
                          type="button"
                          className="btn btn-primary"
                          onClick={() => onAdjudicateConflict(cnf.conflictId, 'approved')}
                        >
                          APPROVE SUPERSEDE
                        </button>
                        <button
                          type="button"
                          className="btn"
                          onClick={() => onAdjudicateConflict(cnf.conflictId, 'both_valid')}
                        >
                          BOTH VALID
                        </button>
                        <button
                          type="button"
                          className="btn btn-red"
                          onClick={() => onAdjudicateConflict(cnf.conflictId, 'rejected')}
                        >
                          REJECT NEW
                        </button>
                      </>
                    ) : (
                      <div
                        style={{
                          width: '100%',
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                        }}
                      >
                        <span className="mono" style={{ fontSize: 10, color: 'var(--ink-muted)' }}>
                          ADJUDICATED: {cnf.status.toUpperCase()}
                          {cnf.resolvedAt ? ` · ${shortDate(cnf.resolvedAt)}` : ''}
                        </span>
                        <button
                          type="button"
                          className="btn btn-ghost"
                          onClick={() => onAdjudicateConflict(cnf.conflictId, 'pending')}
                        >
                          REOPEN
                        </button>
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
}
