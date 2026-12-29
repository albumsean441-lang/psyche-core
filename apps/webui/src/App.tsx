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
  ResearchDataset,
} from './types/protocol';
import { Crystal, Icon, Wave } from './Visuals';
import { ContextGovernanceView } from './views/ContextGovernanceView';
import { EvolutionL0View } from './views/EvolutionL0View';
import { LivingMemoryView } from './views/LivingMemoryView';
import { SnaConfigView } from './views/SnaConfigView';
import { TicketsView } from './views/TicketsView';

type ViewId = 'context' | 'evolution' | 'memory' | 'sna' | 'tickets';

const NAV_ITEMS: readonly { id: ViewId; label: string; short: string }[] = [
  { id: 'context', label: '上下文总览', short: '上下文' },
  { id: 'evolution', label: '约束演化', short: '演化' },
  { id: 'sna', label: '社交场域', short: '社交' },
  { id: 'memory', label: '记忆与裁决', short: '记忆' },
  { id: 'tickets', label: '后台工单', short: '工单' },
];

// A self-contained file preview has no server or live credentials.
const previewOnly = window.location.protocol === 'file:';

function initialTheme() {
  try { return localStorage.getItem('psyche_core_theme') === 'dark' ? 'dark' : 'light'; }
  catch { return 'light'; }
}

export function App() {
  const [activeView, setActiveView] = useState<ViewId>(() =>
    NAV_ITEMS.find(item => '#' + item.id === window.location.hash.split('/')[0])?.id ?? 'context');
  const [dataset, setDataset] = useState<ResearchDataset>(() => createDefaultMockDataset());
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [toast, setToast] = useState<{ readonly text: string; readonly warn: boolean } | null>(null);
  const [authRequired, setAuthRequired] = useState<boolean>(false);
  const [showConnection, setShowConnection] = useState<boolean>(false);
  const [apiUrlDraft, setApiUrlDraft] = useState<string>(() => previewOnly ? '' : defaultApiClient.getSettings().baseUrl);
  const [apiTokenDraft, setApiTokenDraft] = useState<string>(() => previewOnly ? '' : defaultApiClient.getSettings().authToken);
  const [syncing, setSyncing] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dragDepthRef = useRef<number>(0);

  const isLive = dataset.sourceKind === 'http-api';

  const [theme, setTheme] = useState(initialTheme);
  const connection = useRef<HTMLDialogElement>(null);
  const { summary, experimentConfig: config } = dataset;
  const pendingCount = dataset.conflicts.filter(c => c.status === 'pending').length;
  const suspended = config.guardrailMode === 'suspended_research';
  const sourceName = isLive ? '实时 API' : dataset.sourceKind === 'local-files' ? '本地导入' : '演示数据';
  const runtimeInfo = (
    <dl className="runtime-info">
      <div><dt>护栏</dt><dd className={suspended ? 'paused' : ''} title={config.guardrailMode}>{suspended ? '研究模式 · 暂停' : '已启用'}</dd></div>
      <div><dt>决策</dt><dd>{config.decisionBackend}</dd></div>
      <div><dt>推理</dt><dd>{config.reasoningEffort ?? 'off'}</dd></div>
      <div><dt>L0</dt><dd title={summary.l0Hash}>{summary.l0Hash.slice(0, 12)}</dd></div>
      <div><dt>P6 缺失</dt><dd>{summary.structuralMissingCount} / {summary.totalTurns}</dd></div>
      {isLive && <div><dt>Sidecar</dt><dd>{dataset.health.sidecarReady ? '就绪' : 'TS 回退'}</dd></div>}
    </dl>
  );

  useEffect(() => {
    if (showConnection) connection.current?.showModal();
    else connection.current?.close();
  }, [showConnection]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('psyche_core_theme', theme); } catch { /* Session only. */ }
  }, [theme]);

  const syncFromLiveApi = useCallback(async (silentOnOffline = false) => {
    setSyncing(true);
    try {
      const res = await defaultApiClient.loadLiveDataset();
      if (res.dataset) {
        setDataset(res.dataset);
        setAuthRequired(false);
        setShowConnection(false);
        if (!silentOnOffline) {
          setToast({ text: `已连接实时服务 · ${res.dataset.sourceLabel}`, warn: false });
        }
      } else if (res.authRequired) {
        setAuthRequired(true);
        setShowConnection(true);
        setToast({ text: '请输入有效的 Bearer Token 以连接实时服务', warn: true });
      } else if (!silentOnOffline) {
        setToast({
          text: `连接失败 (${res.error ?? 'unreachable'}) · 保持当前数据集`,
          warn: true,
        });
      }
    } finally {
      setSyncing(false);
    }
  }, []);

  useEffect(() => {
    if (!previewOnly) void syncFromLiveApi(true);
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
          text: `已导入 · ${report.ingestedFiles.join(' / ')}${warnPart}`,
          warn: report.warnings.length > 0,
        });
      } else if (report.warnings.length > 0) {
        setToast({
          text: `未导入 · ${report.warnings.join('; ')}`,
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
    let updated;
    try {
      updated = await defaultApiClient.adjudicateConflict(conflictId, action, isLive, existing);
    } catch {
      setToast({ text: '未能保存裁决，请刷新后重试。', warn: true });
      return;
    }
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
        if (action === 'both_valid' && m.status === 'proposed' && !m.supersededBy &&
            (m.memId === updated.newMemId || m.memId === updated.oldMemId)) {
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
    setToast({ text: '已切回演示数据', warn: false });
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

      <aside className="side-rail">
        <div className="brand">
          <Crystal />
          <div><strong>PsycheCore</strong><small>OBSERVATORY</small></div>
        </div>
        <nav aria-label="主导航">
          {NAV_ITEMS.map(item => (
            <button key={item.id} className="nav-tab" type="button" aria-label={item.label}
              aria-current={activeView === item.id ? 'page' : undefined}
              onClick={() => {
                setActiveView(item.id);
                window.history.replaceState(null, '', '#' + item.id);
                window.scrollTo(0, 0);
              }}>
              <Icon name={item.id} size={19} />
              <span className="nav-long">{item.label}</span>
              <span className="nav-short">{item.short}</span>
              {item.id === 'memory' && pendingCount > 0 &&
                <span className="nav-count" title="待裁决的记忆冲突">{pendingCount}</span>}
              {item.id === 'tickets' && <span className="nav-count" title="全部工单">{dataset.tickets.length}</span>}
            </button>
          ))}
        </nav>
        <div className="sky"><Wave /></div>
        <div className="runtime-box">
          <div className="rail-label"><Icon name="pulse" size={16} />运行环境</div>
          {runtimeInfo}
        </div>
      </aside>

      <header className="masthead">
        <div className="masthead-inner">
          <h1>{NAV_ITEMS.find(item => item.id === activeView)?.label}</h1>
          <button type="button" className={`source-badge ${dataset.sourceKind}`} onClick={() => setShowConnection(true)}
            title={`查看数据来源与连接设置 · ${dataset.sourceLabel}`}>
            <span role="status">{sourceName}{authRequired && ' · 待认证'}</span>
            <Icon name="down" size={14} />
          </button>
          <div className="toolbar">
            <button type="button" className="icon-btn" title={theme === 'light' ? '切换到深色' : '切换到浅色'}
              onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}>
              <Icon name={theme === 'light' ? 'moon' : 'sun'} />
            </button>
            <button type="button" className="icon-btn" title="连接设置" onClick={() => setShowConnection(true)}>
              <Icon name="config" />
            </button>
            {!previewOnly && <button type="button" className={syncing ? 'icon-btn spinning' : 'icon-btn'} title="从实时 API 同步"
              disabled={syncing} onClick={() => void syncFromLiveApi(false)}>
              <Icon name="refresh" />
            </button>}
            <span className="toolbar-rule" />
            <button type="button" className="btn btn-primary" title="导入数据 · JSON / JSONL"
              onClick={() => fileInputRef.current?.click()}>
              <Icon name="upload" size={17} /><span>导入数据</span>
            </button>
          </div>
        </div>
      </header>

      <dialog className="connection" ref={connection} aria-labelledby="connection-title"
        onCancel={() => setShowConnection(false)}>
        <form className="stack-md" onSubmit={(e) => void handleSaveConnection(e)}>
          <div className="row-between">
            <h2 id="connection-title" className="section-title">数据来源与连接</h2>
            <button className="icon-btn" type="button" title="关闭" onClick={() => setShowConnection(false)}>
              <Icon name="close" />
            </button>
          </div>
          <div className="source-summary">
            <div className="row-between">
              <strong>{sourceName}</strong>
              {dataset.sourceKind !== 'mock' &&
                <button type="button" className="btn" disabled={syncing} onClick={() => {
                  handleSwitchMock();
                  setShowConnection(false);
                }}>切回演示</button>}
            </div>
            <div>{dataset.sourceLabel}</div>
            {isLive ? '操作会写入已连接的 SQLite 数据库。' :
              dataset.sourceKind === 'mock' ? '当前展示内置样例。可将 JSON / JSONL 文件拖到页面。' :
              '导入仅覆盖文件包含的内容，其余部分沿用导入前的数据。'}
            {dataset.sourceKind === 'local-files' && <div>{dataset.loadedFiles.join('、')}</div>}
            {runtimeInfo}
          </div>
          {previewOnly ? <small>当前为离线预览。连接实时服务请使用由 PsycheCore 提供的控制台。</small> : <>
            <label>API 地址
              <input type="text" className="swiss-input" placeholder="留空使用当前站点，例如 http://127.0.0.1:3789"
                value={apiUrlDraft} onChange={(e) => setApiUrlDraft(e.target.value)} />
            </label>
            <label>Bearer Token {authRequired ? '（需要认证）' : '（可选）'}
              <input type="password" className="swiss-input" autoComplete="off" placeholder="服务端启用鉴权时填写"
                value={apiTokenDraft} onChange={(e) => setApiTokenDraft(e.target.value)} />
            </label>
            <small>连接信息保存在当前浏览器中。更换地址前请核对令牌和目标服务。</small>
            {toast?.warn && <div className="form-warning" role="alert">{toast.text}</div>}
            <button type="submit" className="btn btn-primary" disabled={syncing}>{syncing ? '正在连接…' : '保存并连接'}</button>
          </>}
        </form>
      </dialog>

      {toast && !showConnection && (
        <div className={`ingest-toast ${toast.warn ? 'has-warn' : ''}`} role="status">
          <Icon name={toast.warn ? 'info' : 'check'} />
          <span>{toast.text}</span>
          <button type="button" className="icon-btn" title="关闭提示" onClick={() => setToast(null)}>
            <Icon name="close" />
          </button>
        </div>
      )}

      <main className="main-stage">
        {dataset.sourceKind === 'local-files' && (
          <div className="local-hint"><Icon name="info" size={16} />已导入 {dataset.loadedFiles.length} 个本地文件，文件未覆盖的内容沿用之前的数据。</div>
        )}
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
        {activeView === 'sna' && <SnaConfigView dataset={dataset} />}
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
            <div className="section-index">JSON / JSONL</div>
            <h2 className="section-title" style={{ fontSize: 28 }}>
              松开文件，导入观测数据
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
