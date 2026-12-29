import { DataTable, Icon } from '../Visuals';
import { useMemo, useState } from 'react';
import type { ConflictAdjudicationAction } from '../api/client';
import type {
  EpistemicKind,
  FactAtomType,
  MemoryAtom,
  MemorySourceRecord,
  ResearchDataset,
  VisibilityPolicy,
} from '../types/protocol';

interface Props {
  readonly dataset: ResearchDataset;
  readonly onAdjudicateConflict: (conflictId: string, action: ConflictAdjudicationAction) => void;
  readonly onArchiveRestoreMemory: (memId: string, action: 'archive' | 'restore') => Promise<void>;
  readonly onLoadMemorySources: (memId: string) => Promise<readonly MemorySourceRecord[]>;
  readonly onRunAtomLifecycle: () => Promise<void>;
  readonly onRunDecayCatchup: () => Promise<void>;
  readonly onDecideProfilePending: (
    profileId: string,
    pendingIndex: number,
    decision: 'approve' | 'reject',
  ) => Promise<void>;
}

type SubTab = 'memories' | 'atoms' | 'profiles' | 'traces';

const ATOM_TYPES: readonly ('ALL' | FactAtomType)[] = [
  'ALL',
  'planned',
  'episodic',
  'preference',
  'relational',
  'factual',
  'unknown',
];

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
      return '现实';
    case 'user_claim':
      return '自述';
    case 'plan':
      return '计划';
    case 'dream':
      return '梦境';
    case 'fiction':
      return '虚构';
    case 'inferred':
      return '推断';
  }
}

function shortDate(iso: string | null): string {
  if (!iso) return '—';
  return iso.replace('T', ' ').slice(0, 16);
}

export function LivingMemoryView({
  dataset,
  onAdjudicateConflict,
  onArchiveRestoreMemory,
  onLoadMemorySources,
  onRunAtomLifecycle,
  onRunDecayCatchup,
  onDecideProfilePending,
}: Props) {
  const { memories, conflicts, recallEdges, factAtoms, profiles, recallTraces, summary } = dataset;

  const [subTab, setSubTab] = useState<SubTab>('memories');
  const [atomTypeFilter, setAtomTypeFilter] = useState<'ALL' | FactAtomType>('ALL');
  const [loadedSources, setLoadedSources] = useState<{
    readonly memId: string;
    readonly items: readonly MemorySourceRecord[];
  } | null>(null);
  const [loadingSources, setLoadingSources] = useState<boolean>(false);
  const [busyAction, setBusyAction] = useState<boolean>(false);
  const [showResolved, setShowResolved] = useState(false);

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
  const visibleConflicts = conflicts.filter(c => (c.status !== 'pending') === showResolved);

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

  const filteredAtoms = useMemo(() => {
    if (atomTypeFilter === 'ALL') return factAtoms;
    return factAtoms.filter((a) => a.atomType === atomTypeFilter);
  }, [factAtoms, atomTypeFilter]);

  const totalPendingProfileItems = profiles.reduce((acc, p) => acc + p.pending.length, 0);

  const handleFetchSources = async (memId: string) => {
    setLoadingSources(true);
    try {
      const items = await onLoadMemorySources(memId);
      setLoadedSources({ memId, items });
    } finally {
      setLoadingSources(false);
    }
  };

  return (
    <div className="stack-lg">
      <section className="swiss-panel memory-controls">
        <div className="panel-body" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, padding: '10px 16px' }}>
          <div className="seg-group">
            <button
              type="button"
              className={`seg-btn ${subTab === 'memories' ? 'is-active' : ''}`}
              onClick={() => setSubTab('memories')}
            >
              记忆与冲突 ({memories.length})
            </button>
            <button
              type="button"
              className={`seg-btn ${subTab === 'atoms' ? 'is-active' : ''}`}
              onClick={() => setSubTab('atoms')}
            >
              事实原子 ({factAtoms.length})
            </button>
            <button
              type="button"
              className={`seg-btn ${subTab === 'profiles' ? 'is-active' : ''}`}
              onClick={() => setSubTab('profiles')}
            >
              用户画像 ({profiles.length}{totalPendingProfileItems > 0 ? ` · ${totalPendingProfileItems} 待审核` : ''})
            </button>
            <button
              type="button"
              className={`seg-btn ${subTab === 'traces' ? 'is-active' : ''}`}
              onClick={() => setSubTab('traces')}
            >
              召回追踪 ({recallTraces.length})
            </button>
          </div>
          <div className="memory-actions">
            {subTab === 'memories' && <button type="button" className="btn btn-ghost" onClick={() => {
              setShowResolved(false);
              const queue = document.getElementById('memory-conflicts');
              queue?.focus({ preventScroll: true });
              queue?.scrollIntoView({ block: 'start' });
            }}>
              待裁决 {pendingConflictsCount}<Icon name="arrow" size={14} />
            </button>}
            <button
              type="button"
              className="btn"
              disabled={busyAction}
              onClick={async () => {
                setBusyAction(true);
                try {
                  await onRunAtomLifecycle();
                } finally {
                  setBusyAction(false);
                }
              }}
            >
              执行原子维护
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={busyAction}
              onClick={async () => {
                setBusyAction(true);
                try {
                  await onRunDecayCatchup();
                } finally {
                  setBusyAction(false);
                }
              }}
            >
              补算衰减
            </button>
          </div>
        </div>
      </section>

      {subTab === 'memories' && (
        <>
      {/* Row 1: 3D Isolation Scope Matrix + Epistemic Guardrail Strip */}
      <section className="swiss-panel">
        <div className="panel-head">
          <div>
            <div className="section-index">Scope &amp; visibility</div>
            <h2 className="section-title">记忆范围</h2>
          </div>
          <div className="subbar-group mono" style={{ fontSize: 11 }}>
            <span className="tag tag-ink">现实 {realityCount}</span>
            <span className="tag tag-cobalt-outline">其他类型 {nonRealityCount}</span>
            <span className={summary.privateMemoryLeakCount ? 'tag tag-red' : 'tag tag-muted'}>
              跨场域泄漏 {summary.privateMemoryLeakCount}
            </span>
          </div>
        </div>

        <div className="panel-body">
          <div className="grid-12" style={{ gap: 14, alignItems: 'end' }}>
            <div className="col-3">
              <div className="label-micro" style={{ marginBottom: 6 }}>
                角色
              </div>
              <div className="seg-group">
                {roleOptions.map((r) => (
                  <button
                    key={r}
                    type="button"
                    className={`seg-btn ${roleFilter === r ? 'is-active' : ''}`}
                    onClick={() => setRoleFilter(r)}
                  >
                    {r === 'ALL' ? '全部' : r}
                  </button>
                ))}
              </div>
            </div>

            <div className="col-3">
              <div className="label-micro" style={{ marginBottom: 6 }}>
                受众
              </div>
              <select
                className="swiss-select"
                value={audienceFilter}
                onChange={(e) => setAudienceFilter(e.target.value)}
              >
                {audienceOptions.map((aud) => (
                  <option key={aud} value={aud}>
                    {aud === 'ALL' ? '全部受众' : aud}
                  </option>
                ))}
              </select>
            </div>

            <div className="col-6">
              <div className="label-micro" style={{ marginBottom: 6 }}>
                可见范围
              </div>
              <div className="seg-group">
                {VISIBILITIES.map((v) => (
                  <button
                    key={v}
                    type="button"
                    className={`seg-btn ${visibilityFilter === v ? 'is-active' : ''}`}
                    onClick={() => setVisibilityFilter(v)}
                  >
                    {{ ALL: '全部', private_only: '仅私聊', group_public: '群内公开', role_shared: '角色共享', session_isolated: '会话隔离' }[v]}
                  </button>
                ))}
              </div>
            </div>

            <div className="col-12" style={{ borderTop: '1px solid var(--line-hair)', paddingTop: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
                <div className="label-micro">记忆性质</div>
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
                      {ep === 'ALL' ? '全部' : epistemicLabel(ep)}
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
        {/* Left: Memory Registry + 发生与录入时间 + FadeMem + Chain of Recall */}
        <div className="col-7 swiss-panel">
          <div className="panel-head">
            <div>
              <div className="section-index">Living memory</div>
              <h2 className="section-title">记忆列表与召回链</h2>
            </div>
            <span className="mono" style={{ fontSize: 11 }}>
              匹配 {filteredMemories.length} / {memories.length}
            </span>
          </div>

          <div className="panel-body stack-md">
            <DataTable>
              <thead>
                <tr>
                  <th>标题与范围</th>
                  <th>性质</th>
                  <th>发生与录入时间</th>
                  <th>半衰期</th>
                  <th>状态</th>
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
                        <button className="row-label">{m.title}</button>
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
                          {{ proposed: '候选', active: '生效', adopted: '已采纳', merged: '已合并', aged: '已归档', retracted: '已撤回', deleted: '已删除' }[m.status]}
                        </span>
                      </td>
                    </tr>
                  );
                })}
                {filteredMemories.length === 0 && (
                  <tr>
                    <td colSpan={5} className="mono" style={{ color: 'var(--ink-muted)' }}>
                      没有符合当前筛选条件的记忆
                    </td>
                  </tr>
                )}
              </tbody>
            </DataTable>

            {/* Selected Atom Inspector: 发生与录入时间 + FadeMem Curve + Chain of Recall */}
            {selectedMemory && (
              <div style={{ border: '1px solid var(--line-strong)', padding: 16 }} className="stack-md">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
                  <div>
                    <div className="label-micro">
                      记忆详情 · {selectedMemory.memId} · SHA {selectedMemory.checksum}
                    </div>
                    <div style={{ fontSize: 15, fontWeight: 600, marginTop: 4 }}>{selectedMemory.title}</div>
                  </div>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                    {selectedMemory.essential && <span className="tag tag-ink">重要</span>}
                    <span className={`tag ${epistemicTagClass(selectedMemory.epistemicKind)}`}>
                      {selectedMemory.epistemicKind}
                    </span>
                    {selectedMemory.status === 'aged' || selectedMemory.archivedAt ? (
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => void onArchiveRestoreMemory(selectedMemory.memId, 'restore')}
                      >
                        恢复记忆
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn"
                        onClick={() => void onArchiveRestoreMemory(selectedMemory.memId, 'archive')}
                      >
                        归档记忆
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-ghost"
                      disabled={loadingSources}
                      onClick={() => void handleFetchSources(selectedMemory.memId)}
                    >
                      {loadingSources ? '加载中…' : '原始来源'}
                    </button>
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
                    第一人称提示 · “{selectedMemory.firstPersonCue}”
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
                      style={{ width: '100%', height: 'auto', border: '1px solid var(--line-hair)', background: 'var(--bg-surface)' }}
                    >
                      {[0, 0.5, 1].map((t) => {
                        const y = dPadT + (1 - t) * dPlotH;
                        return (
                          <g key={t}>
                            <line x1={dPadL} y1={y} x2={decayW - dPadR} y2={y} stroke="var(--line-hair)" strokeWidth={1} />
                            <text
                              x={dPadL - 5}
                              y={y + 3}
                              textAnchor="end"
                              fontFamily="IBM Plex Mono, monospace"
                              fontSize="8"
                              fill="var(--ink-muted)"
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
                            stroke="var(--accent-red)"
                            strokeWidth={1}
                            strokeDasharray="2 2"
                          />
                          <rect
                            x={dPadL + (selectedMemory.halfLifeDays / horizonDays) * dPlotW - 2.5}
                            y={dPadT + 0.5 * dPlotH - 2.5}
                            width={5}
                            height={5}
                            fill="var(--accent-red)"
                          />
                        </>
                      )}
                      <polyline fill="none" stroke="var(--ink-primary)" strokeWidth={2} points={decayPolyline} />
                      {[0, 10, 20, 30].map((d) => (
                        <text
                          key={d}
                          x={dPadL + (d / horizonDays) * dPlotW}
                          y={decayH - 6}
                          textAnchor="middle"
                          fontFamily="IBM Plex Mono, monospace"
                          fontSize="8"
                          fill="var(--ink-secondary)"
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
                    <div>HITS: {selectedMemory.hitCount} · ACTIVE_ACC: {(selectedMemory.activeAccessCount ?? 0).toFixed(2)}</div>
                    <div>VALIDATED: {selectedMemory.validatedCount} · SRC: {selectedMemory.sourceKind}</div>
                    <div>EVENT_AT: {shortDate(selectedMemory.eventAt)}</div>
                    <div>INGESTED: {shortDate(selectedMemory.ingestedAt)}</div>
                    <div>VALID_TO: {shortDate(selectedMemory.validTo)}</div>
                    {selectedMemory.archivedAt && (
                      <div style={{ color: 'var(--accent-cobalt)' }}>
                        ARCHIVED: {shortDate(selectedMemory.archivedAt)} ({selectedMemory.archiveReason ?? 'archived'})
                      </div>
                    )}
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

                {/* Isolated Raw Memory Sources Provenance */}
                {loadedSources && loadedSources.memId === selectedMemory.memId && (
                  <div style={{ borderTop: '1px solid var(--line-hair)', paddingTop: 10 }}>
                    <div className="label-micro" style={{ marginBottom: 6 }}>
                      ISOLATED RAW MEMORY_SOURCES PROVENANCE ({loadedSources.items.length} · EXCLUDED FROM FTS/VECTOR)
                    </div>
                    {loadedSources.items.length === 0 ? (
                      <div className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                        NO RAW SOURCE SLICE ATTACHED FOR THIS MEMORY
                      </div>
                    ) : (
                      <div className="stack-sm">
                        {loadedSources.items.map((src) => (
                          <div
                            key={src.sourceId}
                            className="mono"
                            style={{
                              fontSize: 11,
                              padding: 10,
                              border: '1px solid var(--line-hair)',
                              background: 'var(--bg-canvas)',
                              whiteSpace: 'pre-wrap',
                            }}
                          >
                            <div style={{ color: 'var(--ink-muted)', marginBottom: 4 }}>
                              {src.sourceId} · {src.charCount} chars · {shortDate(src.createdAt)}
                            </div>
                            {src.rawText}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Right: Memory Conflicts Manual Adjudication Queue */}
        <div className="col-5 swiss-panel accent-top" id="memory-conflicts" tabIndex={-1}>
          <div className="panel-head">
            <div>
              <div className="section-index">Conflict review</div>
              <h2 className="section-title">记忆冲突裁决</h2>
            </div>
            <span className={`tag ${pendingConflictsCount > 0 ? 'tag-red' : 'tag-ink'}`}>
              待裁决 {pendingConflictsCount}
            </span>
          </div>

          <div className="panel-body stack-md">
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              <button type="button" aria-pressed={!showResolved} className={showResolved ? 'btn' : 'btn btn-primary'}
                onClick={() => setShowResolved(false)}>待裁决 · {pendingConflictsCount}</button>
              <button type="button" aria-pressed={showResolved} className={showResolved ? 'btn btn-primary' : 'btn'}
                onClick={() => setShowResolved(true)}>已处理 · {conflicts.length - pendingConflictsCount}</button>
            </div>
            {visibleConflicts.length === 0 && (
              <p role="status" style={{ color: 'var(--ink-secondary)', fontSize: 13 }}>
                {showResolved ? '暂无已处理的记录。' : '当前没有待裁决的记忆冲突。'}
              </p>
            )}
            {visibleConflicts.map((cnf) => {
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
                      <span className="tag tag-muted">预判 · {{ supersede_old: '采纳新记忆', both_valid: '均有效', needs_review: '待复核' }[cnf.preVerdict]}</span>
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
                        {{ pending: '待裁决', approved: '采纳新记忆', both_valid: '无冲突', rejected: '驳回新记忆' }[cnf.status]}
                      </span>
                    </div>
                  </div>

                  <div className="mono" style={{ fontSize: 10, color: 'var(--ink-muted)' }}>
                    依据 · {cnf.basis}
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
                      <div className="label-micro">原记忆</div>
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
                        新候选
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
                    {isPending ? cnf.preReason : `原预判 · ${cnf.preReason}`}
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
                          采纳新记忆
                        </button>
                        <button
                          type="button"
                          className="btn"
                          onClick={() => onAdjudicateConflict(cnf.conflictId, 'both_valid')}
                        >
                          无冲突，保留两者
                        </button>
                        <button
                          type="button"
                          className="btn btn-red"
                          onClick={() => onAdjudicateConflict(cnf.conflictId, 'rejected')}
                        >
                          驳回新记忆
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
                          {cnf.resolvedBy ?? '已裁决'}
                          {cnf.resolvedAt ? ` · ${shortDate(cnf.resolvedAt)}` : ''}
                        </span>
                        <button
                          type="button"
                          className="btn btn-ghost"
                          onClick={() => onAdjudicateConflict(cnf.conflictId, 'pending')}
                        >
                          重新审查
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
        </>
      )}

      {/* Sub-Tab 2: Typed Fact Atoms & TTL Decay Lifecycle */}
      {subTab === 'atoms' && (
        <section className="swiss-panel">
          <div className="panel-head">
            <div>
              <div className="section-index">Memory atoms · TTL</div>
              <h2 className="section-title">事实原子与有效期</h2>
            </div>
            <div className="seg-group">
              {ATOM_TYPES.map((t) => (
                <button
                  key={t}
                  type="button"
                  className={`seg-btn ${atomTypeFilter === t ? 'is-active' : ''}`}
                  onClick={() => setAtomTypeFilter(t)}
                >
                  {{ ALL: '全部', planned: '计划', episodic: '情节', preference: '偏好', relational: '关系', factual: '事实', unknown: '未知' }[t]}
                </button>
              ))}
            </div>
          </div>
          <div className="panel-body flush">
            <DataTable>
              <thead>
                <tr>
                  <th>类型与衰减曲线</th>
                  <th>内容与实体</th>
                  <th>范围与上级</th>
                  <th>有效期</th>
                  <th>强化次数</th>
                  <th>状态</th>
                </tr>
              </thead>
              <tbody>
                {filteredAtoms.map((a) => (
                  <tr key={a.atomId}>
                    <td>
                      <span className={`tag ${a.atomType === 'planned' ? 'tag-cobalt' : a.atomType === 'relational' ? 'tag-ink' : 'tag-cobalt-outline'}`}>
                        {a.atomType}
                      </span>
                      <div className="mono" style={{ fontSize: 10, color: 'var(--ink-muted)', marginTop: 3 }}>
                        {a.decayType} · imp={a.importance.toFixed(2)}
                      </div>
                    </td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{a.content}</div>
                      {a.entities.length > 0 && (
                        <div className="mono" style={{ fontSize: 10, color: 'var(--ink-muted)', marginTop: 2 }}>
                          ENT: {a.entities.join(' · ')}
                        </div>
                      )}
                    </td>
                    <td className="mono" style={{ fontSize: 10, color: 'var(--ink-secondary)' }}>
                      <div>{a.audienceId}</div>
                      <div>{a.visibility} · {a.parentMemId.slice(0, 14)}</div>
                    </td>
                    <td className="mono" style={{ fontSize: 10 }}>
                      <div><strong>{a.ttlDays.toFixed(1)}d</strong></div>
                      <div style={{ color: 'var(--ink-muted)' }}>EXP: {shortDate(a.expiresAt)}</div>
                    </td>
                    <td className="num-col mono">
                      <strong>{a.reinforcementCount}×</strong>
                    </td>
                    <td>
                      <span className={`tag ${a.status === 'active' ? 'tag-ink' : a.status === 'expired' ? 'tag-red' : 'tag-muted'}`}>
                        {a.status}
                      </span>
                    </td>
                  </tr>
                ))}
                {filteredAtoms.length === 0 && (
                  <tr>
                    <td colSpan={6} className="mono" style={{ color: 'var(--ink-muted)' }}>
                      当前筛选下暂无事实原子
                    </td>
                  </tr>
                )}
              </tbody>
            </DataTable>
          </div>
        </section>
      )}

      {/* Sub-Tab 3: Versioned User Profiles & Pending Candidate Review Queue */}
      {subTab === 'profiles' && (
        <section className="swiss-panel">
          <div className="panel-head">
            <div>
              <div className="section-index">User profiles</div>
              <h2 className="section-title">用户画像与待审核项</h2>
            </div>
            <span className="mono" style={{ fontSize: 11 }}>
              PROFILES: {profiles.length} · PENDING REVIEW: {totalPendingProfileItems}
            </span>
          </div>
          <div className="panel-body stack-md">
            {profiles.length === 0 ? (
              <div className="mono" style={{ color: 'var(--ink-muted)', fontSize: 12 }}>
                NO STRUCTURED PROFILES RECORDED YET (USE `update_user_profile` TOOL OR CONSOLIDATION)
              </div>
            ) : (
              profiles.map((p) => (
                <article
                  key={p.profileId}
                  style={{ border: '1px solid var(--line-strong)', padding: 16 }}
                  className="stack-md"
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                    <div>
                      <span className="mono" style={{ fontWeight: 700, fontSize: 13 }}>
                        {p.profileId} · {p.personId || 'default_speaker'}
                      </span>
                      <span className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)', marginLeft: 10 }}>
                        {p.roleId} / {p.audienceId}
                      </span>
                    </div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <span className="tag tag-ink">v{p.version}</span>
                      <span className="mono" style={{ fontSize: 10, color: 'var(--ink-muted)' }}>
                        UPD: {shortDate(p.updatedAt)}
                      </span>
                    </div>
                  </div>

                  <div className="grid-12" style={{ gap: 12 }}>
                    <div className="col-6" style={{ border: '1px solid var(--line-hair)', padding: 10 }}>
                      <div className="label-micro" style={{ marginBottom: 6 }}>BASIC &amp; STATUS (SCALAR)</div>
                      {Object.entries(p.profile.basic).map(([k, v]) => (
                        <div key={`b-${k}`} className="mono" style={{ fontSize: 11 }}>
                          <strong>{k}</strong>: {v}
                        </div>
                      ))}
                      {Object.entries(p.profile.status).map(([k, v]) => (
                        <div key={`s-${k}`} className="mono" style={{ fontSize: 11, color: 'var(--accent-cobalt)' }}>
                          <strong>[status] {k}</strong>: {v}
                        </div>
                      ))}
                      {Object.keys(p.profile.basic).length === 0 && Object.keys(p.profile.status).length === 0 && (
                        <div className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>—</div>
                      )}
                    </div>

                    <div className="col-6" style={{ border: '1px solid var(--line-hair)', padding: 10 }}>
                      <div className="label-micro" style={{ marginBottom: 6 }}>PREFERENCES &amp; TASK_PREFERENCES (LIST)</div>
                      {Object.entries(p.profile.preferences).map(([k, vals]) => (
                        <div key={`p-${k}`} className="mono" style={{ fontSize: 11 }}>
                          <strong>{k}</strong>: [{vals.join(' / ')}]
                        </div>
                      ))}
                      {Object.entries(p.profile.task_preferences).map(([k, vals]) => (
                        <div key={`t-${k}`} className="mono" style={{ fontSize: 11, color: 'var(--accent-cobalt)' }}>
                          <strong>[task] {k}</strong>: [{vals.join(' / ')}]
                        </div>
                      ))}
                      {Object.keys(p.profile.preferences).length === 0 && Object.keys(p.profile.task_preferences).length === 0 && (
                        <div className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>—</div>
                      )}
                    </div>
                  </div>

                  {p.pending.length > 0 && (
                    <div style={{ borderTop: '1px solid var(--line-hair)', paddingTop: 10 }} className="stack-sm">
                      <div className="label-micro" style={{ color: 'var(--accent-red)' }}>
                        PENDING REVIEW CANDIDATES ({p.pending.length})
                      </div>
                      {p.pending.map((cand, idx) => (
                        <div
                          key={`${cand.section}-${cand.field}-${idx}`}
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: 10,
                            padding: '8px 10px',
                            border: '1px solid var(--line-hair)',
                            background: 'var(--bg-canvas)',
                          }}
                        >
                          <div className="mono" style={{ fontSize: 11 }}>
                            <span className="tag tag-cobalt-outline" style={{ marginRight: 6 }}>
                              {cand.operation.toUpperCase()} {cand.section}.{cand.field}
                            </span>
                            <strong>{cand.value}</strong>
                            <span style={{ color: 'var(--ink-muted)', marginLeft: 8 }}>
                              conf={cand.confidence.toFixed(2)} · {cand.reason ?? 'pending_review'}
                            </span>
                          </div>
                          <div style={{ display: 'flex', gap: 6 }}>
                            <button
                              type="button"
                              className="btn btn-primary"
                              onClick={() => void onDecideProfilePending(p.profileId, idx, 'approve')}
                            >
                              APPROVE
                            </button>
                            <button
                              type="button"
                              className="btn btn-red"
                              onClick={() => void onDecideProfilePending(p.profileId, idx, 'reject')}
                            >
                              REJECT
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </article>
              ))
            )}
          </div>
        </section>
      )}

      {/* Sub-Tab 4: Explainable RecallTrace Diagnostics */}
      {subTab === 'traces' && (
        <section className="swiss-panel">
          <div className="panel-head">
            <div>
              <div className="section-index">Recall traces</div>
              <h2 className="section-title">双路召回与重排依据</h2>
            </div>
            <span className="mono" style={{ fontSize: 11 }}>
              TRACES: {recallTraces.length}
            </span>
          </div>
          <div className="panel-body flush">
            <DataTable>
              <thead>
                <tr>
                  <th>模式与意图</th>
                  <th>查询预览</th>
                  <th>权重（文档 / 图）</th>
                  <th>路线与时延</th>
                  <th>注入与排名</th>
                  <th>时间</th>
                </tr>
              </thead>
              <tbody>
                {recallTraces.map((tr) => (
                  <tr key={tr.traceId}>
                    <td>
                      <span className={`tag ${tr.agentic ? 'tag-cobalt' : 'tag-ink'}`}>
                        {tr.agentic ? 'AGENTIC' : 'PASSIVE'}
                      </span>
                      <div className="mono" style={{ fontSize: 10, color: 'var(--ink-muted)', marginTop: 3 }}>
                        INTENT: {tr.intent}
                      </div>
                    </td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{tr.queryPreview ?? tr.queryHash}</div>
                      {tr.notes.length > 0 && (
                        <div className="mono" style={{ fontSize: 10, color: 'var(--ink-muted)', marginTop: 2 }}>
                          {tr.notes.join(' · ')}
                        </div>
                      )}
                    </td>
                    <td className="mono" style={{ fontSize: 11 }}>
                      D={tr.docWeight.toFixed(2)} / G={tr.graphWeight.toFixed(2)}
                    </td>
                    <td className="mono" style={{ fontSize: 10 }}>
                      {Object.entries(tr.routes).map(([rk, rv]) => (
                        <div key={rk}>
                          {rk}: {rv.candidates} ({rv.ms.toFixed(1)}ms)
                        </div>
                      ))}
                      <div style={{ color: 'var(--ink-muted)' }}>TOTAL {tr.totalMs.toFixed(1)}ms</div>
                    </td>
                    <td className="mono" style={{ fontSize: 10 }}>
                      <div>INJECTED: {tr.injectedIds.length}</div>
                      {tr.candidates.slice(0, 2).map((c) => (
                        <div key={c.memId} style={{ color: 'var(--ink-secondary)' }}>
                          {c.memId.slice(0, 14)}: <strong>{c.finalScore.toFixed(3)}</strong>
                        </div>
                      ))}
                    </td>
                    <td className="mono" style={{ fontSize: 10, color: 'var(--ink-muted)' }}>
                      {shortDate(tr.createdAt)}
                    </td>
                  </tr>
                ))}
                {recallTraces.length === 0 && (
                  <tr>
                    <td colSpan={6} className="mono" style={{ color: 'var(--ink-muted)' }}>
                      尚无召回记录
                    </td>
                  </tr>
                )}
              </tbody>
            </DataTable>
          </div>
        </section>
      )}
    </div>
  );
}
