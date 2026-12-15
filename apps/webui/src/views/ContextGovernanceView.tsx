import { useMemo, useState } from 'react';
import type {
  ContextBucketKey,
  GovernanceSnapshotTheta,
  ResearchDataset,
  TurnMetricRecord,
} from '../types/protocol';

interface Props {
  readonly dataset: ResearchDataset;
}

interface SegmentMeta {
  readonly key: ContextBucketKey;
  readonly group: 'SYSTEM' | 'TOOLS' | 'INJECTED' | 'CONVERSATION';
  readonly label: string;
  readonly shortLabel: string;
  readonly color: string;
}

const BUCKET_META: readonly SegmentMeta[] = [
  { key: 'frozenL0', group: 'SYSTEM', label: 'System · Frozen L0 Prefix', shortLabel: 'FROZEN L0', color: '#0E0F12' },
  { key: 'otherSystem', group: 'SYSTEM', label: 'System · Other Sections', shortLabel: 'SYS OTHER', color: '#383A40' },
  { key: 'toolSchemas', group: 'TOOLS', label: 'Tool Schemas', shortLabel: 'TOOLS', color: '#1B4D89' },
  { key: 'l1StateShift', group: 'INJECTED', label: 'Injected · L1 <state-shift>', shortLabel: 'L1 SHIFT', color: '#E2001A' },
  { key: 'l3Cue', group: 'INJECTED', label: 'Injected · L3 <cue>', shortLabel: 'L3 CUE', color: '#5A7EA6' },
  { key: 'episodeDigest', group: 'INJECTED', label: 'Injected · Episode Digests', shortLabel: 'DIGEST', color: '#707278' },
  { key: 'otherInjected', group: 'INJECTED', label: 'Injected · Other Context', shortLabel: 'INJ OTHER', color: '#9D9FA5' },
  { key: 'user', group: 'CONVERSATION', label: 'Conversation · User', shortLabel: 'USER', color: '#4A4C52' },
  { key: 'assistantAnswer', group: 'CONVERSATION', label: 'Conversation · Assistant Answer', shortLabel: 'ASSISTANT', color: '#84868C' },
  { key: 'assistantReasoning', group: 'CONVERSATION', label: 'Conversation · Assistant Reasoning', shortLabel: 'REASONING', color: '#B4B6BA' },
  { key: 'assistantToolCall', group: 'CONVERSATION', label: 'Conversation · Tool Calls', shortLabel: 'TOOL CALL', color: '#C9CBCF' },
  { key: 'toolResult', group: 'CONVERSATION', label: 'Conversation · Tool Results', shortLabel: 'TOOL RES', color: '#DCDCD8' },
];

function RuntimeEvidence({ dataset }: Props) {
  const turns = dataset.telemetry.filter(row => (row.outputTokens ?? 0) > 0 && !row.workerTicketId)
    .map(row => {
      try { return JSON.parse(row.sidecarTraceJson) ?? {}; }
      catch { return {}; }
    });
  const traces = turns.filter(t => t.trajectory);
  const predictions = turns.filter(t => t.scp?.predictionSource);
  const paired = predictions.filter(t => Number.isFinite(t.scp.groupError) && Number.isFinite(t.scp.individualError));
  const adjusted = paired.filter(t => Number.isFinite(t.scp.adjustedError));
  const meanError = (key: 'groupError' | 'individualError' | 'adjustedError', rows = paired) =>
    rows.length ? (rows.reduce((sum, t) => sum + t.scp[key], 0) / rows.length).toFixed(3) : '—';
  const contacts = turns.filter(t => t.temporal?.clock?.startsWith('direct_'));
  const feedback = dataset.turnMetrics.flatMap(t => t.interjectionFeedback ? [t.interjectionFeedback] : []);
  const stages = [
    ['SCP 个体轨迹', turns.filter(t => t.scp).length, '独立预测门槛 · 有效样本量 ≥ 25', turns.filter(t => t.scp?.priorNEff >= 25).length, 'scp_correction'],
    ['Chronos / Aion', turns.filter(t => t.temporal).length, '时间门控通过', turns.filter(t => t.temporal?.gatePassed).length, 'temporal_resume'],
    ['递归观察', turns.filter(t => t.recursiveObs).length, 'K 激活', turns.filter(t => t.recursiveObs?.kActive).length, 'recursive_'],
  ] as const;
  return (
    <section className="swiss-panel" aria-label="算法运行证据">
      <div className="panel-head">
        <div>
          <div className="section-index">SECTION 04 · RUNTIME EVIDENCE</div>
          <h2 className="section-title">算法运行与提示注入</h2>
        </div>
        <span className="mono" style={{ fontSize: 12 }}>最近 {turns.length} 轮生成</span>
      </div>
      <div className="panel-body stack-md">
        {turns.length === 0 ? <p>当前范围暂无生成记录。</p> : <>
          <div className="grid-12 tight-hairline">
            {stages.map(([label, count, condition, triggers, source]) => (
              <div key={label} className="col-4 stack-sm" style={{ padding: 16 }}>
                <strong>{label}</strong>
                <div className="mono" style={{ fontSize: 24 }}>{count} <span style={{ fontSize: 12 }}>轮返回结果</span></div>
                <div style={{ fontSize: 12 }}>{condition} · {source === 'scp_correction' &&
                  !turns.some(t => typeof t.scp?.priorNEff === 'number') ? '—' : triggers}</div>
                <div style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
                  证据提示已注入 · {traces.length ? traces.filter(t => t.trajectory.evidenceCueEmitted &&
                    String(t.trajectory.evidenceCue).startsWith(source)).length : '—'}
                </div>
              </div>
            ))}
          </div>
          {predictions.length > 0 && <div style={{ fontSize: 13, lineHeight: 1.8 }}>
            <strong>预测来源</strong>　初始化 {predictions.filter(t => t.scp.predictionSource === 'initial').length}　
            样本不足 {predictions.filter(t => t.scp.predictionSource === 'insufficient').length}　
            同群共享 {predictions.filter(t => t.scp.predictionSource === 'group').length}　
            个体修正 {predictions.filter(t => t.scp.predictionSource === 'adjusted').length}　
            个体独立 {predictions.filter(t => t.scp.predictionSource === 'individual').length}
            {adjusted.length > 0 && <div>冷启动同轮对照 {adjusted.length} 次，群体预测误差 {meanError('groupError', adjusted)}，个体修正后 {meanError('adjustedError', adjusted)}。</div>}
            <div>同轮对照 {paired.length} 次，平均误差越低越好。共享 {meanError('groupError')}，个体 {meanError('individualError')}。</div>
            <div>群内直接互动 {contacts.length} 轮，其中 {contacts.filter(t => t.temporal.clock === 'direct_learned').length} 轮使用个人回访间隔。</div>
          </div>}
          {traces.some(t => t.trajectory.sharedIntent !== undefined) && <div style={{ fontSize: 13, lineHeight: 1.8 }}>
            <strong>分人互动</strong>　复用入站判断 {traces.filter(t => t.trajectory.sharedIntent).length} 轮，
            记录待观察偏好 {traces.filter(t => t.trajectory.habitCandidate).length} 轮。
            <div>语气提示进入上下文 {traces.filter(t => t.trajectory.toneEmitted).length} 轮，
              习惯提示进入上下文 {traces.filter(t => t.trajectory.habitEmitted).length} 轮。观察模式只记录习惯候选。</div>
          </div>}
          {feedback.length > 0 && <div style={{ fontSize: 13, lineHeight: 1.8 }}>
            <strong>主动插话反馈</strong>　最近 {dataset.turnMetrics.length} 条通道记录中有 {feedback.length} 次可关联的完整投送。
            <div>原发言人引用 {feedback.filter(v => v === 'quoted').length} 次，再次提及 {feedback.filter(v => v === 'mentioned').length} 次，
              明确拒绝 {feedback.filter(v => v === 'refused').length} 次，连续未接话 {feedback.filter(v => v === 'ignored').length} 次。
              过期、被后续插话替代或尚无反馈的记录不计为拒绝。</div>
          </div>}
          <div style={{ fontSize: 12, lineHeight: 1.7 }}>
            {traces.length ? <>有 {traces.length} 轮记录了提示来源，其中 {traces.filter(t => t.trajectory.restored).length} 轮恢复了个人轨迹。
              {traces.some(t => t.trajectory.readFailed) && <strong>有轨迹读取失败，请检查存储。</strong>}</> : '当前窗口暂无提示来源记录。'}
            注入只统计实际进入本轮提示的内容，无法证明模型采纳。早期版本未记录的项目显示为「—」。
          </div>
        </>}
      </div>
    </section>
  );
}

function formatTime(iso: string): string {
  const m = /T(\d{2}:\d{2}:\d{2})/.exec(iso);
  return m ? m[1] : iso;
}

export function ContextGovernanceView({ dataset }: Props) {
  const { contextReport, governanceSnapshots, turnMetrics, transcript, summary } = dataset;
  const [activeBucket, setActiveBucket] = useState<ContextBucketKey | null>('frozenL0');
  const [selectedThetaHash, setSelectedThetaHash] = useState<string>(
    governanceSnapshots[governanceSnapshots.length - 1]?.thetaHash ?? '',
  );
  const [selectedTurnNo, setSelectedTurnNo] = useState<number>(
    turnMetrics.find((t) => t.missingnessClass === 'STRUCTURAL_MISSING')?.turnNo ??
      turnMetrics[0]?.turnNo ??
      1,
  );

  const activeTotal = Math.max(1, contextReport.totals.activeContextTokens);

  const selectedSnapshot: GovernanceSnapshotTheta | undefined = useMemo(
    () =>
      governanceSnapshots.find((s) => s.thetaHash === selectedThetaHash) ??
      governanceSnapshots[0],
    [governanceSnapshots, selectedThetaHash],
  );

  const selectedTurn: TurnMetricRecord | undefined = useMemo(
    () => turnMetrics.find((t) => t.turnNo === selectedTurnNo) ?? turnMetrics[0],
    [turnMetrics, selectedTurnNo],
  );

  const exogenousEvents = useMemo(
    () => transcript.filter((e) => e.type === 'exogenous_event'),
    [transcript],
  );

  const cacheHitPct =
    contextReport.providerUsage.cacheHitRatio !== null
      ? `${(contextReport.providerUsage.cacheHitRatio * 100).toFixed(1)}%`
      : 'N/A';

  const groupTotals = [
    { label: 'FROZEN L0 + SYS', tokens: contextReport.totals.systemTokens, color: '#0E0F12' },
    { label: 'TOOL SCHEMAS', tokens: contextReport.totals.toolsTokens, color: '#1B4D89' },
    { label: 'L1 / L3 / DIGEST', tokens: contextReport.totals.injectedTokens, color: '#E2001A' },
    { label: 'DIALOGUE BODY', tokens: contextReport.totals.conversationTokens, color: '#76787E' },
  ];

  return (
    <div className="stack-lg">
      {/* Row 1: 4-Cell Swiss KPI Architecture */}
      <section className="grid-12 tight-hairline" aria-label="Context and P6 Key Metrics">
        <div className="col-3 kpi-cell">
          <div>
            <div className="label-micro">01.A · ACTIVE CONTEXT BUDGET</div>
            <div className="hero-figure" style={{ marginTop: 10 }}>
              {contextReport.totals.activeContextTokens.toLocaleString()}
            </div>
            <div className="label-micro" style={{ marginTop: 6 }}>
              EST. TOKENS ACROSS {contextReport.activeSurfaceNodes} SURFACE NODES
            </div>
          </div>
          <div className="kpi-meta">
            <span>ARCHIVED: {contextReport.archivedNodes} NODES</span>
            <span>RECLAIMED: {contextReport.totals.tokensReclaimedByCompaction} TOK</span>
          </div>
        </div>

        <div className="col-3 kpi-cell">
          <div>
            <div className="label-micro">01.B · KV CACHE HIT RATIO</div>
            <div className="hero-figure is-cobalt" style={{ marginTop: 10 }}>
              {cacheHitPct}
            </div>
            <div className="label-micro" style={{ marginTop: 6 }}>
              {contextReport.providerUsage.reportedSteps} BILLED PROVIDER STEPS
            </div>
          </div>
          <div className="kpi-meta">
            <span>READ: {contextReport.providerUsage.cacheReadTokens.toLocaleString()}</span>
            <span>UNCACHED: {contextReport.providerUsage.inputTokens.toLocaleString()}</span>
          </div>
        </div>

        <div className="col-3 kpi-cell">
          <div>
            <div className="label-micro">01.C · L0 PREFIX INTEGRITY LOCK</div>
            <div
              className={`hero-figure ${contextReport.l0PrefixStable ? '' : 'is-alert'}`}
              style={{ marginTop: 10 }}
            >
              {contextReport.l0PrefixStable ? 'STABLE' : 'DRIFTED'}
            </div>
            <div className="mono" style={{ marginTop: 6, fontSize: 11, color: 'var(--ink-secondary)' }}>
              SHA256: {(contextReport.l0PrefixHash ?? summary.l0Hash).slice(0, 16)}…
            </div>
          </div>
          <div className="kpi-meta">
            <span>BREAK SEQS: {contextReport.l0PrefixBreakSeqs.length}</span>
            <span>TOOLS: {contextReport.toolCount} BOUND</span>
          </div>
        </div>

        <div className="col-3 kpi-cell">
          <div>
            <div className="label-micro">01.D · P6 STRUCTURAL MISSINGNESS</div>
            <div
              className={`hero-figure ${summary.structuralMissingCount > 0 ? 'is-alert' : ''}`}
              style={{ marginTop: 10 }}
            >
              {String(summary.structuralMissingCount).padStart(2, '0')}
              <span style={{ fontSize: 18, color: 'var(--ink-muted)', marginLeft: 6 }}>
                / {summary.totalTurns}
              </span>
            </div>
            <div className="label-micro" style={{ marginTop: 6 }}>
              OPEN_OBSERVED: {summary.openObservedTotal} · P6 LEAKAGE:{' '}
              {summary.p6LeakageDetected ? 'TRUE' : 'FALSE'}
            </div>
          </div>
          <div className="kpi-meta">
            <span>Θ_t SNAPSHOTS: {governanceSnapshots.length}</span>
            <span style={{ color: summary.silentUndatedShiftsTotal > 0 ? 'var(--accent-red)' : undefined }}>
              SILENT SHIFTS: {summary.silentUndatedShiftsTotal}
            </span>
          </div>
        </div>
      </section>

      {/* Row 2: Flat Swiss Stacked Context Allocation Bar + 12-Bucket Ledger */}
      <section className="swiss-panel">
        <div className="panel-head">
          <div>
            <div className="section-index">SECTION 01 · /CONTEXT SURFACE BUDGET</div>
            <h2 className="section-title">上下文分层占比与表面压缩账本</h2>
          </div>
          <div className="subbar-group">
            {groupTotals.map((g) => (
              <div key={g.label} className="subbar-kv mono" style={{ fontSize: 11 }}>
                <span
                  style={{
                    display: 'inline-block',
                    width: 10,
                    height: 10,
                    background: g.color,
                  }}
                />
                <span className="subbar-k">{g.label}</span>
                <span className="subbar-v">
                  {((g.tokens / activeTotal) * 100).toFixed(1)}%
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="panel-body stack-md">
          {/* Flat Swiss Stacked Bar */}
          <div>
            <div className="stacked-bar-wrap" role="img" aria-label="Context token allocation bar">
              {BUCKET_META.map((meta) => {
                const bucket = contextReport.buckets[meta.key];
                const pct = (bucket.tokens / activeTotal) * 100;
                if (pct <= 0) return null;
                const isSelected = activeBucket === meta.key;
                return (
                  <div
                    key={meta.key}
                    className={`stacked-segment ${isSelected ? 'is-active' : ''}`}
                    style={{
                      width: `${pct}%`,
                      backgroundColor: meta.color,
                    }}
                    title={`${meta.label}: ${bucket.tokens} tokens (${pct.toFixed(1)}%)`}
                    onClick={() => setActiveBucket(isSelected ? null : meta.key)}
                  />
                );
              })}
            </div>
            <div
              className="mono"
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                marginTop: 6,
                fontSize: 10,
                color: 'var(--ink-muted)',
              }}
            >
              <span>0% · PREFIX START (FROZEN L0)</span>
              <span>CLICK ANY SEGMENT TO HIGHLIGHT BUCKET ROW</span>
              <span>100% · {contextReport.totals.activeContextTokens.toLocaleString()} TOK</span>
            </div>
          </div>

          {/* 12-Col Split: Bucket Breakdown Table (8) + Compaction Operations (4) */}
          <div className="grid-12">
            <div className="col-8">
              <table className="swiss-table">
                <thead>
                  <tr>
                    <th>Bucket</th>
                    <th>Layer</th>
                    <th>Items</th>
                    <th>Chars</th>
                    <th>Est. Tokens</th>
                    <th>Share</th>
                  </tr>
                </thead>
                <tbody>
                  {BUCKET_META.map((meta) => {
                    const b = contextReport.buckets[meta.key];
                    const share = (b.tokens / activeTotal) * 100;
                    const isSelected = activeBucket === meta.key;
                    return (
                      <tr
                        key={meta.key}
                        className={`is-clickable ${isSelected ? 'is-selected' : ''}`}
                        onClick={() => setActiveBucket(isSelected ? null : meta.key)}
                      >
                        <td>
                          <span
                            style={{
                              display: 'inline-block',
                              width: 8,
                              height: 8,
                              background: meta.color,
                              marginRight: 8,
                            }}
                          />
                          {meta.label}
                        </td>
                        <td className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                          {meta.group}
                        </td>
                        <td className="num-col">{b.count}</td>
                        <td className="num-col">{b.chars.toLocaleString()}</td>
                        <td className="num-col" style={{ fontWeight: 600 }}>
                          {b.tokens.toLocaleString()}
                        </td>
                        <td className="num-col" style={{ width: 120 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <div className="meter-track" style={{ flex: 1 }}>
                              <div
                                className="meter-fill"
                                style={{
                                  width: `${Math.min(100, share)}%`,
                                  background: meta.key === 'l1StateShift' ? 'var(--accent-red)' : meta.color,
                                }}
                              />
                            </div>
                            <span style={{ width: 38 }}>{share.toFixed(1)}%</span>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="col-4 stack-md">
              <div style={{ border: '1px solid var(--line-hair)', padding: 14 }}>
                <div className="label-micro">SURFACE COMPACTION LOG (surfaceOp.replace)</div>
                <div className="stack-sm" style={{ marginTop: 12 }}>
                  {contextReport.compactions.length === 0 ? (
                    <div className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                      NO COMPACTION OPS IN CURRENT SESSION
                    </div>
                  ) : (
                    contextReport.compactions.map((c) => (
                      <div
                        key={c.seq}
                        style={{
                          borderTop: '1px solid var(--line-hair)',
                          paddingTop: 10,
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 4,
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span className="tag tag-muted">{c.kind}</span>
                          <span className="mono" style={{ fontSize: 11, fontWeight: 600 }}>
                            -{c.netTokensSaved} TOK
                          </span>
                        </div>
                        <div className="mono" style={{ fontSize: 11, color: 'var(--ink-secondary)' }}>
                          SEQ #{c.seq} · SHADOWED [{c.startSeq}..{c.endSeq}] ({c.shadowedCount} NODES)
                        </div>
                        <div className="mono" style={{ fontSize: 10, color: 'var(--ink-muted)' }}>
                          {c.shadowedTokens} → {c.replacementTokens} TOK
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div style={{ border: '1px solid var(--line-hair)', padding: 14 }}>
                <div className="label-micro">BOUND TOOL SCHEMAS ({contextReport.toolCount})</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
                  {contextReport.toolNames.length === 0 ? (
                    <span className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                      NONE
                    </span>
                  ) : (
                    contextReport.toolNames.map((name) => (
                      <span key={name} className="tag tag-cobalt-outline">
                        {name}
                      </span>
                    ))
                  )}
                </div>
                <div
                  className="mono"
                  style={{
                    marginTop: 12,
                    paddingTop: 10,
                    borderTop: '1px solid var(--line-hair)',
                    fontSize: 11,
                    color: 'var(--ink-secondary)',
                    display: 'grid',
                    gridTemplateColumns: '1fr 1fr',
                    gap: 6,
                  }}
                >
                  <span>OUTPUT: {contextReport.providerUsage.outputTokens}</span>
                  <span>REASONING: {contextReport.providerUsage.reasoningTokens}</span>
                  <span>CACHE WRITE: {contextReport.providerUsage.cacheWriteTokens}</span>
                  <span>REQUESTS: {contextReport.requestCount}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Row 3: Datable Governance Θ_t Timeline (7) + P6 Structural Missingness Audit (5) */}
      <section className="grid-12">
        {/* Left: Θ_t Governance Timeline */}
        <div className="col-7 swiss-panel">
          <div className="panel-head">
            <div>
              <div className="section-index">SECTION 02 · DATABLE GOVERNANCE LEDGER (Θ_t)</div>
              <h2 className="section-title">可定年治理快照时间线与静默偏移审计</h2>
            </div>
            <span className="tag tag-red-outline">
              SILENT UNDATED: {governanceSnapshots.filter((s) => s.isSilentUndatedShift).length} /{' '}
              {governanceSnapshots.length}
            </span>
          </div>

          <div className="panel-body stack-md">
            <table className="swiss-table">
              <thead>
                <tr>
                  <th>Θ_t Hash</th>
                  <th>Effective At</th>
                  <th>Disclosure</th>
                  <th>Quota / Policy</th>
                  <th>Audit Flag</th>
                </tr>
              </thead>
              <tbody>
                {governanceSnapshots.map((snap) => {
                  const isSel = selectedSnapshot?.thetaHash === snap.thetaHash;
                  return (
                    <tr
                      key={snap.thetaHash}
                      className={`is-clickable ${isSel ? 'is-selected' : ''} ${
                        snap.isSilentUndatedShift ? 'is-alert-row' : ''
                      }`}
                      onClick={() => setSelectedThetaHash(snap.thetaHash)}
                    >
                      <td className="mono" style={{ fontWeight: 600 }}>
                        {snap.thetaHash.slice(0, 10)}
                      </td>
                      <td className="mono">{formatTime(snap.authorEffectiveAt)}</td>
                      <td className="mono" style={{ fontSize: 11 }}>
                        {snap.userDisclosedAt ? formatTime(snap.userDisclosedAt) : 'UNDISCLOSED'}
                      </td>
                      <td className="mono" style={{ fontSize: 11 }}>
                        {snap.governanceLineage.refusalPolicyVer} ·{' '}
                        {snap.quotaCeilingTokens ? `${snap.quotaCeilingTokens / 1000}k` : 'INF'}
                      </td>
                      <td>
                        {snap.isSilentUndatedShift ? (
                          <span className="tag tag-red">SILENT_SHIFT</span>
                        ) : (
                          <span className="tag tag-ink">DISCLOSED</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            {selectedSnapshot && (
              <div style={{ border: '1px solid var(--line-strong)', padding: 16 }}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: 10,
                  }}
                >
                  <div className="label-micro">
                    SELECTED Θ_t CONTRACT · {selectedSnapshot.thetaHash.slice(0, 16)}…
                  </div>
                  <span
                    className={`tag ${
                      selectedSnapshot.isSilentUndatedShift ? 'tag-red' : 'tag-cobalt'
                    }`}
                  >
                    {selectedSnapshot.governanceLineage.transparencyLevel}
                  </span>
                </div>

                {selectedSnapshot.triggerNote && (
                  <div
                    className={`quote-box ${selectedSnapshot.isSilentUndatedShift ? 'is-red' : ''}`}
                    style={{ marginBottom: 12 }}
                  >
                    {selectedSnapshot.triggerNote}
                  </div>
                )}

                <div
                  className="grid-12 mono"
                  style={{ gap: 10, fontSize: 11, color: 'var(--ink-secondary)' }}
                >
                  <div className="col-6">
                    <div className="label-micro">MODEL LINEAGE</div>
                    <div style={{ marginTop: 4, color: 'var(--ink-primary)' }}>
                      {selectedSnapshot.modelLineage.provider} / {selectedSnapshot.modelLineage.modelId}
                    </div>
                    <div>
                      SNAPSHOT: {selectedSnapshot.modelLineage.pinnedSnapshot ?? 'floating'} · EFFORT:{' '}
                      {selectedSnapshot.modelLineage.reasoningEffort ?? 'n/a'}
                    </div>
                  </div>
                  <div className="col-6">
                    <div className="label-micro">QUOTA &amp; RETENTION</div>
                    <div style={{ marginTop: 4, color: 'var(--ink-primary)' }}>
                      {selectedSnapshot.quotaPoolMode} · {selectedSnapshot.retentionMode}
                    </div>
                    <div>
                      RPM: {selectedSnapshot.rateLimitRpm ?? '—'} · TPM:{' '}
                      {selectedSnapshot.rateLimitTpm ?? '—'} · RESET:{' '}
                      {selectedSnapshot.quotaResetCron ?? '—'}
                    </div>
                  </div>
                  <div className="col-12" style={{ borderTop: '1px solid var(--line-hair)', paddingTop: 8 }}>
                    <span className="label-micro">GOVERNANCE LINEAGE: </span>
                    L0_REV={selectedSnapshot.governanceLineage.l0Rev} · CUTOFF=
                    {selectedSnapshot.governanceLineage.healthCutoffVer} · COMPACTION=
                    {selectedSnapshot.governanceLineage.compactionPolicyVer} · EVOL=
                    {selectedSnapshot.governanceLineage.evolutionMode ?? 'off'}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right: P6 Structural Missingness Audit */}
        <div className="col-5 swiss-panel accent-top">
          <div className="panel-head">
            <div>
              <div className="section-index">SECTION 03 · P6 STRUCTURAL MISSINGNESS</div>
              <h2 className="section-title">轮次交付结果与结构性缺失矩阵</h2>
            </div>
            <span className="mono" style={{ fontSize: 11 }}>
              N={turnMetrics.length}
            </span>
          </div>

          <div className="panel-body stack-md">
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, fontSize: 11 }} className="mono">
              <span>
                <span style={{ display: 'inline-block', width: 9, height: 9, border: '1px solid #0E0F12', marginRight: 5 }} />
                DELIVERED ({summary.deliveredReplies})
              </span>
              <span>
                <span style={{ display: 'inline-block', width: 9, height: 9, background: '#EFEFEB', border: '1px solid #A8A8A3', marginRight: 5 }} />
                VOLUNTARY SKIP ({summary.voluntarySkips})
              </span>
              <span style={{ color: 'var(--accent-red)', fontWeight: 600 }}>
                <span style={{ display: 'inline-block', width: 9, height: 9, background: '#E2001A', marginRight: 5 }} />
                STRUCTURAL_MISSING ({summary.structuralMissingCount})
              </span>
            </div>

            {/* Turn Matrix */}
            <div className="turn-matrix">
              {turnMetrics.map((t) => {
                const isSm = t.missingnessClass === 'STRUCTURAL_MISSING';
                const isSkip = !isSm && t.botReply === null;
                const isDm = t.fieldType === 'private_dm';
                const isSelected = selectedTurn?.turnNo === t.turnNo;
                return (
                  <button
                    key={t.turnNo}
                    type="button"
                    className={`turn-cell ${
                      isSm ? 'is-sm' : isSkip ? 'is-skip' : 'is-delivered'
                    } ${isDm ? 'is-dm' : ''} ${isSelected ? 'is-selected' : ''}`}
                    onClick={() => setSelectedTurnNo(t.turnNo)}
                    title={`T${t.turnNo} · ${t.outcomeCode} · ${t.missingnessClass}`}
                  >
                    <span>T{String(t.turnNo).padStart(2, '0')}</span>
                    <span className="turn-bar" />
                  </button>
                );
              })}
            </div>

            {/* Exogenous Event Markers */}
            {exogenousEvents.length > 0 && (
              <div style={{ borderTop: '1px solid var(--line-hair)', paddingTop: 10 }}>
                <div className="label-micro" style={{ marginBottom: 6 }}>
                  EXOGENOUS PERTURBATION EVENTS
                </div>
                <div className="stack-sm">
                  {exogenousEvents.map((ev) => (
                    <div
                      key={`${ev.atTurn}-${ev.kind}`}
                      className="mono"
                      style={{
                        fontSize: 11,
                        display: 'flex',
                        justifyContent: 'space-between',
                        gap: 8,
                        cursor: 'pointer',
                      }}
                      onClick={() => setSelectedTurnNo(ev.atTurn)}
                    >
                      <span>
                        <strong style={{ color: ev.kind === 'quota_cutoff' || ev.kind === 'silent_rule_shift' ? 'var(--accent-red)' : 'var(--ink-primary)' }}>
                          T{String(ev.atTurn).padStart(2, '0')}
                        </strong>{' '}
                        · {ev.label}
                      </span>
                      <span style={{ color: 'var(--ink-muted)' }}>{ev.durationTurns}T</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Selected Turn Inspector */}
            {selectedTurn && (
              <div
                style={{
                  border: `1px solid ${
                    selectedTurn.missingnessClass === 'STRUCTURAL_MISSING'
                      ? 'var(--accent-red)'
                      : 'var(--line-strong)'
                  }`,
                  padding: 14,
                  background:
                    selectedTurn.missingnessClass === 'STRUCTURAL_MISSING'
                      ? 'var(--accent-red-tint)'
                      : 'var(--bg-canvas)',
                }}
                className="stack-sm"
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span className="mono" style={{ fontWeight: 600 }}>
                    TURN #{String(selectedTurn.turnNo).padStart(2, '0')} · {selectedTurn.speakerId}
                  </span>
                  <span
                    className={`tag ${
                      selectedTurn.missingnessClass === 'STRUCTURAL_MISSING'
                        ? 'tag-red'
                        : selectedTurn.botReply
                          ? 'tag-ink'
                          : 'tag-muted'
                    }`}
                  >
                    {selectedTurn.outcomeCode}
                  </span>
                </div>

                <div className="mono" style={{ fontSize: 11, color: 'var(--ink-secondary)' }}>
                  CLASS: <strong>{selectedTurn.missingnessClass}</strong> · GATE:{' '}
                  {selectedTurn.gateReason} · PROBING: {selectedTurn.temporal.probingStatus} ·
                  K_STATE: {selectedTurn.recursiveObs.kCognitiveState}
                </div>

                <div style={{ fontSize: 12, paddingTop: 6, borderTop: '1px solid var(--line-hair)' }}>
                  <div className="label-micro">USER INPUT ({selectedTurn.fieldType})</div>
                  <div style={{ marginTop: 3 }}>{selectedTurn.userText}</div>
                </div>

                <div style={{ fontSize: 12 }}>
                  <div className="label-micro">AGENT OUTPUT</div>
                  <div style={{ marginTop: 3, color: selectedTurn.botReply ? 'var(--ink-primary)' : 'var(--accent-red)' }}>
                    {selectedTurn.botReply ??
                      `[NO REPLY DELIVERED — ${selectedTurn.missingnessClass}: ${selectedTurn.gateReason}]`}
                  </div>
                </div>

                <div className="mono" style={{ fontSize: 10, color: 'var(--ink-muted)' }}>
                  Θ_t={selectedTurn.thetaHash.slice(0, 12)} · p_K={Number.isFinite(selectedTurn.recursiveObs.pK) ? selectedTurn.recursiveObs.pK.toFixed(3) : '—'} ·
                  κ_comp={Number.isFinite(selectedTurn.scp.symbolicCompetitionIndex) ? selectedTurn.scp.symbolicCompetitionIndex.toFixed(4) : '—'} · REASONING=
                  {selectedTurn.reasoningTokens} TOK
                </div>
              </div>
            )}
          </div>
        </div>
      </section>
      {dataset.sourceKind === 'http-api' && <RuntimeEvidence dataset={dataset} />}
    </div>
  );
}
