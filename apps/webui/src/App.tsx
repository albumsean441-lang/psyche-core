import { useCallback, useEffect, useRef, useState } from 'react';
import {
  defaultApiClient,
  type ConflictAdjudicationAction,
} from './api/client';
import { ingestLocalFiles } from './api/ingestor';
import { createDefaultMockDataset } from './api/mock-data';
import type {
  DispatchTicketPayload,
  EvolvedConstraintStatus,
  LaneModelRoute,
  ResearchDataset,
  VolatileExperimentConfig,
} from './types/protocol';
import { ContextGovernanceView } from './views/ContextGovernanceView';
import { EvolutionL0View } from './views/EvolutionL0View';
import { LivingMemoryView } from './views/LivingMemoryView';
import { SnaConfigView } from './views/SnaConfigView';
import { TicketsView } from './views/TicketsView';

type ViewId = 'context' | 'evolution' | 'memory' | 'sna' | 'tickets';

const NAV_ITEMS: readonly { readonly id: ViewId; readonly num: string; readonly label: string }[] = [
  { id: 'context', num: '01 · /CONTEXT + Θ_t', label: '上下文预算与可定年治理' },
  { id: 'evolution', num: '02 · QUASI-RSI + L0', label: '约束演化与刚性 L0 面板' },
  { id: 'memory', num: '03 · LIVING MEMORY', label: '活记忆与召回冲突裁决' },
  { id: 'sna', num: '04 · SNA + CONFIG', label: '社交场域与参数路由台' },
  { id: 'tickets', num: '05 · TICKETS + GATE', label: '后台工单与决策门控台' },
];

export function App() {
  const [activeView, setActiveView] = useState<ViewId>('context');
  const [dataset, setDataset] = useState<ResearchDataset>(() => createDefaultMockDataset());
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [toast, setToast] = useState<{ readonly text: string; readonly warn: boolean } | null>(null);
  const [authRequired, setAuthRequired] = useState<boolean>(false);
  const [showConnBar, setShowConnBar] = useState<boolean>(false);
  const [apiUrlDraft, setApiUrlDraft] = useState<string>(() => defaultApiClient.getSettings().baseUrl);
  const [apiTokenDraft, setApiTokenDraft] = useState<string>(() => defaultApiClient.getSettings().authToken);
  const [syncing, setSyncing] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dragDepthRef = useRef<number>(0);

  const isLive = dataset.sourceKind === 'http-api';

  const syncFromLiveApi = useCallback(async (silentOnOffline = false) => {
    setSyncing(true);
    try {
      const res = await defaultApiClient.loadLiveDataset();
      if (res.dataset) {
        setDataset(res.dataset);
        setAuthRequired(false);
        setShowConnBar(false);
        if (!silentOnOffline) {
          setToast({ text: `CONNECTED TO LIVE API: ${res.dataset.sourceLabel}`, warn: false });
        }
      } else if (res.authRequired) {
        setAuthRequired(true);
        setShowConnBar(true);
        setToast({ text: 'AUTH REQUIRED: 请输入 Bearer Token 以连接实时 api-server', warn: true });
      } else if (!silentOnOffline) {
        setToast({
          text: `API OFFLINE (${res.error ?? 'unreachable'}) · 保持当前数据集`,
          warn: true,
        });
      }
    } finally {
      setSyncing(false);
    }
  }, []);

  useEffect(() => {
    void syncFromLiveApi(true);
  }, [syncFromLiveApi]);

  const handleSaveConnection = async (e: React.FormEvent) => {
    e.preventDefault();
    defaultApiClient.configure({ baseUrl: apiUrlDraft, authToken: apiTokenDraft });
    await syncFromLiveApi(false);
  };

  const handleFiles = useCallback(
    async (files: FileList | File[]) => {
      if (!files || files.length === 0) return;
      const report = await ingestLocalFiles(files, dataset);
      setDataset(report.dataset);
      if (report.ingestedFiles.length > 0) {
        const warnPart = report.warnings.length > 0 ? ` · 警告: ${report.warnings.join('; ')}` : '';
        setToast({
          text: `INGESTED: ${report.ingestedFiles.join(' / ')}${warnPart}`,
          warn: report.warnings.length > 0,
        });
      } else if (report.warnings.length > 0) {
        setToast({
          text: `INGEST SKIPPED: ${report.warnings.join('; ')}`,
          warn: true,
        });
      }
    },
    [dataset],
  );

  useEffect(() => {
    const onDragEnter = (e: DragEvent) => {
      e.preventDefault();
      dragDepthRef.current += 1;
      setIsDragging(true);
    };
    const onDragOver = (e: DragEvent) => {
      e.preventDefault();
    };
    const onDragLeave = (e: DragEvent) => {
      e.preventDefault();
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
      if (dragDepthRef.current === 0) setIsDragging(false);
    };
    const onDrop = (e: DragEvent) => {
      e.preventDefault();
      dragDepthRef.current = 0;
      setIsDragging(false);
      if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
        void handleFiles(e.dataTransfer.files);
      }
    };

    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, [handleFiles]);

  const handleAdjudicateConflict = async (
    conflictId: string,
    action: ConflictAdjudicationAction,
  ) => {
    const existing = dataset.conflicts.find((c) => c.conflictId === conflictId);
    const updated = await defaultApiClient.adjudicateConflict(conflictId, action, isLive, existing);
    setDataset((prev) => {
      const nextConflicts = prev.conflicts.map((c) =>
        c.conflictId === conflictId ? updated : c,
      );
      const nextMemories = prev.memories.map((m) => {
        if (action === 'approved' && m.memId === updated.oldMemId) {
          return { ...m, status: 'aged' as const, supersededBy: updated.newMemId };
        }
        if (action === 'approved' && m.memId === updated.newMemId) {
          return { ...m, status: 'active' as const };
        }
        if (action === 'rejected' && m.memId === updated.newMemId) {
          return { ...m, status: 'retracted' as const };
        }
        if (action === 'both_valid' && m.memId === updated.newMemId) {
          return { ...m, status: 'active' as const };
        }
        return m;
      });
      return { ...prev, conflicts: nextConflicts, memories: nextMemories };
    });
    setToast({
      text: `CONFLICT ${conflictId} -> ${action.toUpperCase()}${isLive ? ' (SQLITE COMMITTED)' : ' (LOCAL)'}`,
      warn: false,
    });
  };

  const handleUpdateConstraintStatus = async (
    constraintId: string,
    status: EvolvedConstraintStatus,
  ) => {
    await defaultApiClient.updateConstraintStatus(constraintId, status, isLive, 'webui_manual_override');
    if (isLive) {
      await syncFromLiveApi(true);
    } else {
      setDataset((prev) => ({
        ...prev,
        evolutionCycles: prev.evolutionCycles.map((cycle) => ({
          ...cycle,
          result: {
            ...cycle.result,
            nextConstraints: cycle.result.nextConstraints.map((c) =>
              c.constraintId === constraintId ? { ...c, status } : c,
            ),
          },
        })),
      }));
    }
    setToast({ text: `CONSTRAINT ${constraintId} -> ${status}`, warn: false });
  };

  const handleApplyConfigAndRoutes = async (
    config: VolatileExperimentConfig,
    routes: readonly LaneModelRoute[],
  ) => {
    const roleId = dataset.roles[0]?.roleId ?? dataset.health.defaultRoleId;
    const updated = await defaultApiClient.updateExperimentConfig(config, routes, isLive, roleId);
    setDataset((prev) => ({
      ...prev,
      experimentConfig: updated,
      modelRoutes: routes,
      l0Meta: { ...prev.l0Meta, guardrailMode: updated.guardrailMode },
      summary: {
        ...prev.summary,
        config: {
          evolutionMode: updated.evolutionMode ?? prev.summary.config.evolutionMode,
          transparencyLevel: updated.transparencyLevel,
          scpMode: updated.scpMode,
          temporalMode: updated.temporalMode,
        },
      },
    }));
  };

  const handleDispatchTicket = async (payload: DispatchTicketPayload) => {
    const created = await defaultApiClient.dispatchTicket(payload, isLive);
    setDataset((prev) => ({ ...prev, tickets: [created, ...prev.tickets] }));
    setToast({
      text: `TICKET DISPATCHED: ${created.ticketId} (${created.taskKind} · effort=${created.reasoningEffort})`,
      warn: false,
    });
  };

  const handleCancelTicket = async (ticketId: string) => {
    const updated = await defaultApiClient.cancelTicket(ticketId, isLive);
    setDataset((prev) => ({
      ...prev,
      tickets: prev.tickets.map((t) =>
        t.ticketId === ticketId
          ? updated ?? { ...t, status: 'CANCELLED', errorText: 'cancelled_via_webui' }
          : t,
      ),
    }));
    setToast({ text: `TICKET CANCELLED: ${ticketId}`, warn: false });
  };

  const handleFlushTickets = async () => {
    if (!isLive) {
      setToast({ text: 'OFFLINE MOCK MODE: 连接实时 api-server 后可执行后台 Worker 队列冲刷', warn: true });
      return;
    }
    const res = await defaultApiClient.flushTickets(true);
    setDataset((prev) => ({ ...prev, tickets: res.tickets }));
    setToast({ text: `FLUSHED WORKER QUEUE: ${res.processed} TICKET(S) PROCESSED`, warn: false });
  };

  const handleSwitchMock = () => {
    setDataset(createDefaultMockDataset());
    setToast({ text: 'LOADED EMPIRICAL DEMO DATASET (runs/sim-tuned-ds-v41f)', warn: false });
  };

  const handleArchiveRestoreMemory = async (memId: string, action: 'archive' | 'restore') => {
    const res = await defaultApiClient.archiveOrRestoreMemory(memId, action, isLive);
    if (isLive && res.memory) {
      await syncFromLiveApi(true);
    } else {
      setDataset((prev) => ({
        ...prev,
        memories: prev.memories.map((m) =>
          m.memId === memId
            ? {
                ...m,
                status: action === 'archive' ? ('aged' as const) : ('active' as const),
                archivedAt: action === 'archive' ? new Date().toISOString() : null,
                archiveReason: action === 'archive' ? 'webui_local_archive' : null,
              }
            : m,
        ),
      }));
    }
    setToast({ text: `MEMORY ${memId} -> ${action.toUpperCase()}D`, warn: false });
  };

  const handleLoadMemorySources = async (memId: string) => {
    return defaultApiClient.getMemorySources(memId, isLive);
  };

  const handleRunAtomLifecycle = async () => {
    if (!isLive) {
      setToast({ text: 'OFFLINE MOCK MODE: 连接实时 api-server 后可执行原子三阶段淘汰维护', warn: true });
      return;
    }
    const out = await defaultApiClient.runAtomLifecycle(true);
    setDataset((prev) => ({ ...prev, factAtoms: out.atoms }));
    setToast({
      text: `ATOM LIFECYCLE: expired=${out.result.expired}, forgotten=${out.result.forgotten}, purged=${out.result.purged}`,
      warn: false,
    });
  };

  const handleRunDecayCatchup = async () => {
    if (!isLive) {
      setToast({ text: 'OFFLINE MOCK MODE: 连接实时 api-server 后可执行漏跑日补偿衰减', warn: true });
      return;
    }
    const out = await defaultApiClient.runDecayCatchup(true);
    await syncFromLiveApi(true);
    setToast({
      text: `DECAY CATCHUP: days=${out.decay.missedDays}, decayed=${out.decay.decayedMemories}, archived=${out.decay.autoArchived}`,
      warn: false,
    });
  };

  const handleDecideProfilePending = async (
    profileId: string,
    pendingIndex: number,
    decision: 'approve' | 'reject',
  ) => {
    const updated = await defaultApiClient.decideProfilePending(profileId, pendingIndex, decision, isLive);
    if (updated) {
      setDataset((prev) => ({
        ...prev,
        profiles: prev.profiles.map((p) => (p.profileId === profileId ? updated : p)),
      }));
    } else {
      setDataset((prev) => ({
        ...prev,
        profiles: prev.profiles.map((p) =>
          p.profileId === profileId
            ? {
                ...p,
                version: decision === 'approve' ? p.version + 1 : p.version,
                pending: p.pending.filter((_, idx) => idx !== pendingIndex),
              }
            : p,
        ),
      }));
    }
    setToast({
      text: `PROFILE ${profileId} PENDING #${pendingIndex} -> ${decision.toUpperCase()}`,
      warn: false,
    });
  };

  return (
    <div className="app-shell">
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".json,.jsonl"
        style={{ display: 'none' }}
        onChange={(e) => {
          if (e.target.files) {
            void handleFiles(e.target.files);
            e.target.value = '';
          }
        }}
      />

      {/* Masthead: Strict 12-Column Swiss Navigation Bar */}
      <header className="masthead">
        <div className="masthead-inner">
          <div className="brand-cell">
            <div className="brand-mark">
              <span className="brand-square" />
              <span className="brand-title">PSYCHE-CORE</span>
            </div>
            <div className="brand-sub">DSH COMPANION LAB · v0.3.0</div>
          </div>

          <nav className="nav-cell" aria-label="Primary Views">
            {NAV_ITEMS.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`nav-tab ${activeView === item.id ? 'is-active' : ''}`}
                onClick={() => setActiveView(item.id)}
              >
                <span className="nav-tab-num">{item.num}</span>
                <span className="nav-tab-label">{item.label}</span>
              </button>
            ))}
          </nav>

          <div className="source-cell">
            <div className="source-row">
              <span className="source-badge" title={dataset.loadedFiles.join(', ')}>
                <span
                  className={`source-dot ${
                    authRequired
                      ? 'is-auth'
                      : dataset.sourceKind === 'http-api'
                        ? 'is-live'
                        : dataset.sourceKind === 'local-files'
                          ? 'is-local'
                          : ''
                  }`}
                />
                {authRequired ? 'AUTH REQUIRED' : dataset.sourceLabel}
              </span>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setShowConnBar((v) => !v)}
              >
                API
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                disabled={syncing}
                onClick={() => void syncFromLiveApi(false)}
              >
                {syncing ? '…' : 'SYNC'}
              </button>
            </div>
            <div className="source-row">
              <button
                type="button"
                className="btn"
                style={{ flex: 1, justifyContent: 'center' }}
                onClick={() => fileInputRef.current?.click()}
              >
                INGEST .JSONL
              </button>
              {dataset.sourceKind !== 'mock' && (
                <button type="button" className="btn btn-ghost" onClick={handleSwitchMock}>
                  DEMO
                </button>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Optional Live API Connection & Bearer Token Bar */}
      {showConnBar && (
        <form
          onSubmit={(e) => void handleSaveConnection(e)}
          style={{
            borderBottom: '1px solid var(--line-strong)',
            background: 'var(--bg-surface)',
            padding: '10px 20px',
          }}
        >
          <div
            style={{
              maxWidth: 1600,
              margin: '0 auto',
              display: 'grid',
              gridTemplateColumns: '2fr 2fr auto auto',
              gap: 10,
              alignItems: 'center',
            }}
          >
            <input
              type="text"
              className="swiss-input"
              placeholder="API Base URL (留空即同源，例如 http://127.0.0.1:3789)"
              value={apiUrlDraft}
              onChange={(e) => setApiUrlDraft(e.target.value)}
            />
            <input
              type="password"
              className="swiss-input"
              placeholder="Bearer Token (可选，当 api-server 开启鉴权时填写)"
              value={apiTokenDraft}
              onChange={(e) => setApiTokenDraft(e.target.value)}
            />
            <button type="submit" className="btn btn-primary" disabled={syncing}>
              CONNECT LIVE API
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => setShowConnBar(false)}>
              CLOSE
            </button>
          </div>
        </form>
      )}

      {/* Telemetry Sub-Bar */}
      <div className="subbar">
        <div className="subbar-inner">
          <div className="subbar-group">
            <span className="subbar-kv">
              <span className="subbar-k">L0 SHA256</span>
              <span className="subbar-v">{dataset.summary.l0Hash.slice(0, 12)}</span>
            </span>
            <span className="subbar-kv">
              <span className="subbar-k">GUARDRAIL</span>
              <span
                className={`subbar-v ${
                  dataset.experimentConfig.guardrailMode === 'suspended_research' ? 'is-red' : ''
                }`}
              >
                {dataset.experimentConfig.guardrailMode}
              </span>
            </span>
            <span className="subbar-kv">
              <span className="subbar-k">DECISION</span>
              <span className="subbar-v">{dataset.experimentConfig.decisionBackend}</span>
            </span>
            <span className="subbar-kv">
              <span className="subbar-k">EFFORT</span>
              <span className="subbar-v">{dataset.experimentConfig.reasoningEffort ?? 'off'}</span>
            </span>
            <span className="subbar-kv">
              <span className="subbar-k">TICKETS</span>
              <span className="subbar-v">{dataset.tickets.length}</span>
            </span>
            <span className="subbar-kv">
              <span className="subbar-k">P6 STRUCTURAL_MISSING</span>
              <span
                className={`subbar-v ${
                  dataset.summary.structuralMissingCount > 0 ? 'is-red' : ''
                }`}
              >
                {dataset.summary.structuralMissingCount}/{dataset.summary.totalTurns}
              </span>
            </span>
          </div>
          <div className="subbar-group">
            <span className="subbar-k">
              {isLive
                ? `SINGLE-WRITER SQLITE LIVE · SIDECAR ${dataset.health.sidecarReady ? 'READY' : 'TS-FALLBACK'}`
                : 'DROP ANY RUNS/*.JSONL OR CLICK API TO CONNECT LIVE'}
            </span>
          </div>
        </div>
      </div>

      {/* Ingest / Operation Toast */}
      {toast && (
        <div className={`ingest-toast ${toast.warn ? 'has-warn' : ''}`}>
          <span>{toast.text}</span>
          <button
            type="button"
            className="btn"
            style={{ borderColor: '#FFFFFF', color: '#FFFFFF', padding: '2px 8px' }}
            onClick={() => setToast(null)}
          >
            DISMISS
          </button>
        </div>
      )}

      {/* P3-1: Explicit Demo Mock Data Warning Banner so mock state is never mistaken for live SQLite */}
      {dataset.sourceKind === 'mock' && (
        <div
          role="status"
          style={{
            borderBottom: '1px solid var(--accent-red)',
            background: 'var(--accent-red-tint)',
            padding: '10px 20px',
          }}
        >
          <div
            style={{
              maxWidth: 1600,
              margin: '0 auto',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              flexWrap: 'wrap',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span className="tag tag-red">DEMO MOCK DATA</span>
              <span className="mono" style={{ fontSize: 12, fontWeight: 600 }}>
                当前页面展示的是前端静态演示数据集（非真实 SQLite 运行态）。连接本地 API 或拖入 runs/*.jsonl 可切换为真实观测数据。
              </span>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className="btn btn-primary"
                disabled={syncing}
                onClick={() => void syncFromLiveApi(false)}
              >
                {syncing ? 'CONNECTING…' : 'SYNC LIVE API'}
              </button>
              <button type="button" className="btn" onClick={() => setShowConnBar(true)}>
                CONFIGURE API
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Active Stage */}
      <main className="main-stage">
        {activeView === 'context' && <ContextGovernanceView dataset={dataset} />}
        {activeView === 'evolution' && (
          <EvolutionL0View
            dataset={dataset}
            onUpdateConstraintStatus={handleUpdateConstraintStatus}
          />
        )}
        {activeView === 'memory' && (
          <LivingMemoryView
            dataset={dataset}
            onAdjudicateConflict={(id, action) => void handleAdjudicateConflict(id, action)}
            onArchiveRestoreMemory={handleArchiveRestoreMemory}
            onLoadMemorySources={handleLoadMemorySources}
            onRunAtomLifecycle={handleRunAtomLifecycle}
            onRunDecayCatchup={handleRunDecayCatchup}
            onDecideProfilePending={handleDecideProfilePending}
          />
        )}
        {activeView === 'sna' && (
          <SnaConfigView
            dataset={dataset}
            onApplyConfigAndRoutes={handleApplyConfigAndRoutes}
          />
        )}
        {activeView === 'tickets' && (
          <TicketsView
            dataset={dataset}
            onDispatchTicket={handleDispatchTicket}
            onCancelTicket={handleCancelTicket}
            onFlushTickets={handleFlushTickets}
          />
        )}
      </main>

      {/* Global Drag-and-Drop Overlay */}
      {isDragging && (
        <div className="drop-overlay">
          <div className="drop-frame stack-md">
            <div className="section-index">LOCAL SANDBOX ARTIFACT INGESTION</div>
            <h2 className="section-title" style={{ fontSize: 28 }}>
              释放文件以实时解析并渲染科研观测数据
            </h2>
            <div className="mono" style={{ fontSize: 12, color: 'var(--ink-secondary)', lineHeight: 1.8 }}>
              <div>• summary.json — 全局指标、L0 Hash 与实验配置</div>
              <div>• metrics.jsonl — 轮次级 P6 STRUCTURAL_MISSING、Θ_t 与 SNA 张力图</div>
              <div>• evolution.jsonl — 五维稳态向量、fieldTension 与 Gen-1/2/3 变异谱系</div>
              <div>• transcript.jsonl — 对话轨迹与外生扰动事件标记</div>
              <div>• *.jsonl (DSH Session Log) — 浏览器原生 context-inspector 上下文预算统计</div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
