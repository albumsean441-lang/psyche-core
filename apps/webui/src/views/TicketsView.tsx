import { useMemo, useState } from 'react';
import type {
  DispatchTicketPayload,
  EngineeringTaskKind,
  EngineeringTicketRecord,
  EngineeringTicketStatus,
  ReasoningEffort,
  ResearchDataset,
} from '../types/protocol';

interface Props {
  readonly dataset: ResearchDataset;
  readonly onDispatchTicket: (payload: DispatchTicketPayload) => Promise<void>;
  readonly onCancelTicket: (ticketId: string) => Promise<void>;
  readonly onFlushTickets: () => Promise<void>;
}

function statusTagClass(status: EngineeringTicketStatus): string {
  switch (status) {
    case 'COMPLETED':
      return 'tag-ink';
    case 'RUNNING':
      return 'tag-cobalt';
    case 'QUEUED':
      return 'tag-cobalt-outline';
    case 'FAILED':
      return 'tag-red';
    case 'CANCELLED':
      return 'tag-muted';
  }
}

function shortTime(iso: string | null): string {
  if (!iso) return '—';
  return iso.replace('T', ' ').slice(0, 19);
}

export function TicketsView({ dataset, onDispatchTicket, onCancelTicket, onFlushTickets }: Props) {
  const { tickets, telemetry, telemetrySummary, roles } = dataset;
  const defaultRoleId = roles[0]?.roleId ?? dataset.health.defaultRoleId ?? 'companion-default';

  const [statusFilter, setStatusFilter] = useState<'ALL' | EngineeringTicketStatus>('ALL');
  const [selectedId, setSelectedId] = useState<string>(tickets[0]?.ticketId ?? '');

  // Dispatch form state
  const [title, setTitle] = useState('');
  const [brief, setBrief] = useState('');
  const [taskKind, setTaskKind] = useState<EngineeringTaskKind>('coding');
  const [reasoningEffort, setReasoningEffort] = useState<ReasoningEffort>('high');
  const [attachBillionContext, setAttachBillionContext] = useState(true);
  const [notifyProactively, setNotifyProactively] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const filteredTickets = useMemo(() => {
    if (statusFilter === 'ALL') return tickets;
    return tickets.filter((t) => t.status === statusFilter);
  }, [tickets, statusFilter]);

  const selectedTicket: EngineeringTicketRecord | undefined = useMemo(
    () =>
      filteredTickets.find((t) => t.ticketId === selectedId) ??
      tickets.find((t) => t.ticketId === selectedId) ??
      filteredTickets[0],
    [filteredTickets, tickets, selectedId],
  );

  const activeCount = tickets.filter((t) => t.status === 'QUEUED' || t.status === 'RUNNING').length;
  const completedCount = tickets.filter((t) => t.status === 'COMPLETED').length;

  const handleDispatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !brief.trim() || submitting) return;
    setSubmitting(true);
    try {
      await onDispatchTicket({
        roleId: defaultRoleId,
        audienceId: 'aud_webui_console',
        sessionId: 'sess_webui_console',
        title: title.trim(),
        brief: brief.trim(),
        taskKind,
        reasoningEffort,
        attachBillionContext,
        notifyProactively,
      });
      setTitle('');
      setBrief('');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="stack-lg">
      {/* Row 1: 4-Cell Swiss KPI Row */}
      <section className="grid-12 tight-hairline" aria-label="Worker Ticket & Decision Telemetry KPI">
        <div className="col-3 kpi-cell">
          <div>
            <div className="label-micro">05.A · WORKER TICKET QUEUE</div>
            <div className="hero-figure" style={{ marginTop: 10 }}>
              {String(tickets.length).padStart(2, '0')}
            </div>
            <div className="label-micro" style={{ marginTop: 6 }}>
              ACTIVE: {activeCount} · COMPLETED: {completedCount}
            </div>
          </div>
          <div className="kpi-meta">
            <span>PROFILE: companion-worker</span>
            <span>BUS: CrossWindowBridge</span>
          </div>
        </div>

        <div className="col-3 kpi-cell">
          <div>
            <div className="label-micro">05.B · WORKER REASONING TOKENS</div>
            <div className="hero-figure is-cobalt" style={{ marginTop: 10 }}>
              {telemetrySummary.workerReasoningTokens.toLocaleString()}
            </div>
            <div className="label-micro" style={{ marginTop: 6 }}>
              ACROSS {telemetrySummary.workerRuns} COMPLETED WORKER RUNS
            </div>
          </div>
          <div className="kpi-meta">
            <span>AVG WALL: {telemetrySummary.workerAvgMs} ms</span>
            <span>FLOOR: {dataset.experimentConfig.highThinkingMaxTokensFloor} TOK</span>
          </div>
        </div>

        <div className="col-3 kpi-cell">
          <div>
            <div className="label-micro">05.C · DECISION GATE CALLS</div>
            <div className="hero-figure" style={{ marginTop: 10 }}>
              {String(telemetrySummary.decisionCalls).padStart(2, '0')}
            </div>
            <div className="label-micro" style={{ marginTop: 6 }}>
              BACKEND: {dataset.experimentConfig.decisionBackend}
            </div>
          </div>
          <div className="kpi-meta">
            <span>AVG LATENCY: {telemetrySummary.decisionAvgMs} ms</span>
            <span>CAP: {dataset.experimentConfig.decisionMaxTokens} TOK</span>
          </div>
        </div>

        <div className="col-3 kpi-cell">
          <div>
            <div className="label-micro">05.D · RESEARCH GUARDRAIL MODE</div>
            <div
              className={`hero-figure ${
                dataset.experimentConfig.guardrailMode === 'suspended_research' ? 'is-alert' : ''
              }`}
              style={{ marginTop: 10, fontSize: 24, paddingTop: 10 }}
            >
              {dataset.experimentConfig.guardrailMode === 'suspended_research'
                ? 'SUSPENDED'
                : 'GUARDED'}
            </div>
            <div className="label-micro" style={{ marginTop: 10 }}>
              PRIVACY 3D ISOLATION: {dataset.experimentConfig.strictPrivacyIsolation ? 'ON' : 'OFF'}
            </div>
          </div>
          <div className="kpi-meta">
            <span>EFFORT: {dataset.experimentConfig.reasoningEffort ?? 'off'}</span>
            <span>TELEMETRY: {telemetrySummary.totalRows} ROWS</span>
          </div>
        </div>
      </section>

      {/* Row 2: Ticket Queue & Inspector (7) | Dispatch New Ticket Form (5) */}
      <section className="grid-12">
        <div className="col-7 swiss-panel">
          <div className="panel-head">
            <div>
              <div className="section-index">SECTION 01 · ENGINEERING_TICKETS STATE MACHINE</div>
              <h2 className="section-title">后台 companion-worker 工程派单队列与结果回传</h2>
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <button type="button" className="btn" onClick={() => void onFlushTickets()}>
                FLUSH QUEUE
              </button>
              <div className="seg-group">
                {(['ALL', 'QUEUED', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED'] as const).map(
                  (st) => (
                    <button
                      key={st}
                      type="button"
                      className={`seg-btn ${statusFilter === st ? 'is-active' : ''}`}
                      onClick={() => setStatusFilter(st)}
                    >
                      {st}
                    </button>
                  ),
                )}
              </div>
            </div>
          </div>

          <div className="panel-body stack-md">
            <table className="swiss-table">
              <thead>
                <tr>
                  <th>Ticket / Title</th>
                  <th>Kind / Effort</th>
                  <th>Progress</th>
                  <th>Worker Metrics</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {filteredTickets.map((t) => {
                  const isSel = selectedTicket?.ticketId === t.ticketId;
                  return (
                    <tr
                      key={t.ticketId}
                      className={`is-clickable ${isSel ? 'is-selected' : ''} ${
                        t.status === 'FAILED' ? 'is-alert-row' : ''
                      }`}
                      onClick={() => setSelectedId(t.ticketId)}
                    >
                      <td>
                        <div style={{ fontWeight: 600 }}>{t.title}</div>
                        <div className="mono" style={{ fontSize: 10, color: 'var(--ink-muted)' }}>
                          {t.ticketId} · {t.roleId} / {t.audienceId}
                        </div>
                      </td>
                      <td className="mono" style={{ fontSize: 11 }}>
                        <div>{t.taskKind}</div>
                        <div style={{ color: 'var(--ink-muted)' }}>
                          effort={t.reasoningEffort} {t.attachBillionContext ? '· 1B-CTX' : ''}
                        </div>
                      </td>
                      <td className="num-col" style={{ width: 110 }}>
                        <div className="mono" style={{ fontSize: 11, marginBottom: 4 }}>
                          {t.progressPct}%
                        </div>
                        <div className="meter-track">
                          <div
                            className={`meter-fill ${t.status === 'FAILED' ? 'is-red' : 'is-cobalt'}`}
                            style={{ width: `${t.progressPct}%` }}
                          />
                        </div>
                      </td>
                      <td className="mono" style={{ fontSize: 10, color: 'var(--ink-secondary)' }}>
                        <div>
                          {t.workerDurationMs != null ? `${t.workerDurationMs}ms` : '—'}
                        </div>
                        <div>
                          {t.workerReasoningTokens != null ? `${t.workerReasoningTokens} rTok` : '—'}
                        </div>
                      </td>
                      <td>
                        <span className={`tag ${statusTagClass(t.status)}`}>{t.status}</span>
                      </td>
                    </tr>
                  );
                })}
                {filteredTickets.length === 0 && (
                  <tr>
                    <td colSpan={5} className="mono" style={{ color: 'var(--ink-muted)' }}>
                      NO ENGINEERING TICKETS IN CURRENT FILTER
                    </td>
                  </tr>
                )}
              </tbody>
            </table>

            {selectedTicket && (
              <div style={{ border: '1px solid var(--line-strong)', padding: 16 }} className="stack-sm">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <div>
                    <div className="label-micro">
                      TICKET INSPECTOR · {selectedTicket.ticketId} · {selectedTicket.workerProfile}
                    </div>
                    <div style={{ fontSize: 15, fontWeight: 600, marginTop: 4 }}>
                      {selectedTicket.title}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <span className={`tag ${statusTagClass(selectedTicket.status)}`}>
                      {selectedTicket.status}
                    </span>
                    {(selectedTicket.status === 'QUEUED' || selectedTicket.status === 'RUNNING') && (
                      <button
                        type="button"
                        className="btn btn-red"
                        onClick={() => void onCancelTicket(selectedTicket.ticketId)}
                      >
                        CANCEL
                      </button>
                    )}
                  </div>
                </div>

                <div className="quote-box">
                  <div className="label-micro" style={{ marginBottom: 4 }}>
                    BRIEF
                  </div>
                  {selectedTicket.brief}
                </div>

                {selectedTicket.resultSummary && (
                  <div className="quote-box is-cobalt">
                    <div className="label-micro" style={{ color: 'var(--accent-cobalt)', marginBottom: 4 }}>
                      WORKER DELIVERY SUMMARY ({selectedTicket.resultArtifactRef ?? 'inline'})
                    </div>
                    <pre className="code-block" style={{ marginTop: 6 }}>
                      {selectedTicket.resultSummary}
                    </pre>
                  </div>
                )}

                {selectedTicket.errorText && (
                  <div className="quote-box is-red">
                    <div className="label-micro" style={{ color: 'var(--accent-red)', marginBottom: 4 }}>
                      ERROR / CANCELLATION REASON
                    </div>
                    {selectedTicket.errorText}
                  </div>
                )}

                <div className="mono" style={{ fontSize: 10, color: 'var(--ink-muted)' }}>
                  CREATED: {shortTime(selectedTicket.createdAt)} · STARTED:{' '}
                  {shortTime(selectedTicket.startedAt)} · COMPLETED:{' '}
                  {shortTime(selectedTicket.completedAt)} · PROACTIVE:{' '}
                  {selectedTicket.notifyProactively ? 'YES' : 'NO'}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right 5: Dispatch New Engineering Ticket */}
        <div className="col-5 swiss-panel accent-top">
          <div className="panel-head">
            <div>
              <div className="section-index">SECTION 02 · DISPATCH_TASK CONSOLE</div>
              <h2 className="section-title">新建后台高思考工程派单</h2>
            </div>
            <span className="tag tag-ink">SUPER-AGENT BUS</span>
          </div>

          <form className="panel-body stack-md" onSubmit={(e) => void handleDispatch(e)}>
            <div>
              <label className="label-micro" htmlFor="tkt-title">
                TASK TITLE
              </label>
              <input
                id="tkt-title"
                className="swiss-input"
                style={{ marginTop: 6 }}
                placeholder="例如：编写内存泄漏排查脚本 / 深度论文对照"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
              />
            </div>

            <div className="grid-12" style={{ gap: 10 }}>
              <div className="col-6">
                <div className="label-micro" style={{ marginBottom: 6 }}>
                  TASK_KIND
                </div>
                <select
                  className="swiss-select"
                  value={taskKind}
                  onChange={(e) => setTaskKind(e.target.value as EngineeringTaskKind)}
                >
                  <option value="coding">coding</option>
                  <option value="research">research</option>
                  <option value="retrieval">retrieval</option>
                  <option value="analysis">analysis</option>
                </select>
              </div>
              <div className="col-6">
                <div className="label-micro" style={{ marginBottom: 6 }}>
                  REASONING_EFFORT
                </div>
                <select
                  className="swiss-select"
                  value={reasoningEffort}
                  onChange={(e) => setReasoningEffort(e.target.value as ReasoningEffort)}
                >
                  <option value="low">low</option>
                  <option value="medium">medium</option>
                  <option value="high">high</option>
                  <option value="max">max</option>
                </select>
              </div>
            </div>

            <div>
              <label className="label-micro" htmlFor="tkt-brief">
                REQUIREMENTS &amp; ACCEPTANCE BRIEF
              </label>
              <textarea
                id="tkt-brief"
                className="swiss-textarea"
                rows={5}
                style={{ marginTop: 6, resize: 'vertical' }}
                placeholder="描述完整需求、约束条件与期望产物，后台 companion-worker 将自动挂载作用域记忆并回传结果。"
                value={brief}
                onChange={(e) => setBrief(e.target.value)}
                required
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <label className="mono" style={{ fontSize: 11, display: 'flex', alignItems: 'center', gap: 8 }}>
                <input
                  type="checkbox"
                  checked={attachBillionContext}
                  onChange={(e) => setAttachBillionContext(e.target.checked)}
                />
                ATTACH SCOPED BILLION-CONTEXT / RECALL SNIPPETS (ACL ENFORCED)
              </label>
              <label className="mono" style={{ fontSize: 11, display: 'flex', alignItems: 'center', gap: 8 }}>
                <input
                  type="checkbox"
                  checked={notifyProactively}
                  onChange={(e) => setNotifyProactively(e.target.checked)}
                />
                ENQUEUE PROACTIVE OUTBOX MESSAGE UPON COMPLETION
              </label>
            </div>

            <button
              type="submit"
              className="btn btn-primary"
              disabled={submitting || !title.trim() || !brief.trim()}
              style={{ width: '100%', justifyContent: 'center', padding: '10px 14px' }}
            >
              {submitting ? 'DISPATCHING...' : 'DISPATCH TO COMPANION-WORKER'}
            </button>
          </form>
        </div>
      </section>

      {/* Row 3: Live turn_telemetry Ledger (DecisionGate + Worker Execution Audit) */}
      <section className="swiss-panel">
        <div className="panel-head">
          <div>
            <div className="section-index">SECTION 03 · TURN_TELEMETRY LEDGER</div>
            <h2 className="section-title">前置决策门控 (DecisionGate) 与后台 Worker 遥测流水</h2>
          </div>
          <span className="mono" style={{ fontSize: 11 }}>
            SHOWING {telemetry.length} RECENT ROWS
          </span>
        </div>
        <div className="panel-body flush">
          <table className="swiss-table">
            <thead>
              <tr>
                <th>Trace / Time</th>
                <th>Provider / Model</th>
                <th>Decision Gate</th>
                <th>Worker Ticket</th>
                <th>Reasoning / Out</th>
                <th>Wall (ms)</th>
              </tr>
            </thead>
            <tbody>
              {telemetry.map((row) => (
                <tr key={row.traceId}>
                  <td className="mono" style={{ fontSize: 11 }}>
                    <div style={{ fontWeight: 600 }}>{row.traceId.slice(0, 22)}</div>
                    <div style={{ fontSize: 10, color: 'var(--ink-muted)' }}>
                      {shortTime(row.createdAt)} · T{row.turnNo}
                    </div>
                  </td>
                  <td className="mono" style={{ fontSize: 11 }}>
                    {row.provider} / {row.model}
                  </td>
                  <td className="mono" style={{ fontSize: 11 }}>
                    {row.decisionBackend ? (
                      <span>
                        <span className="tag tag-cobalt-outline">{row.decisionBackend}</span>{' '}
                        score={row.decisionScore?.toFixed(2) ?? '—'} ({row.decisionMs ?? 0}ms)
                      </span>
                    ) : (
                      <span style={{ color: 'var(--ink-muted)' }}>—</span>
                    )}
                  </td>
                  <td className="mono" style={{ fontSize: 11 }}>
                    {row.workerTicketId ? (
                      <span className="tag tag-ink">{row.workerTicketId}</span>
                    ) : (
                      <span style={{ color: 'var(--ink-muted)' }}>—</span>
                    )}
                  </td>
                  <td className="num-col">
                    {(row.workerReasoningTokens ?? row.reasoningTokens ?? 0).toLocaleString()} r /{' '}
                    {(row.outputTokens ?? 0).toLocaleString()} o
                  </td>
                  <td className="num-col">{row.workerDurationMs ?? row.totalMs ?? '—'}</td>
                </tr>
              ))}
              {telemetry.length === 0 && (
                <tr>
                  <td colSpan={6} className="mono" style={{ color: 'var(--ink-muted)' }}>
                    NO TURN TELEMETRY RECORDED YET
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
