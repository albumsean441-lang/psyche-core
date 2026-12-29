/**
 * Local Sandbox File Ingestor (.json / .jsonl)
 * Supports dragging & dropping real `runs/*` outputs directly into the browser:
 *   - summary.json
 *   - metrics.jsonl
 *   - evolution.jsonl
 *   - transcript.jsonl
 *   - DSH session event logs (*.jsonl with request/header + surfaceOp)
 */

import { inspectSessionEventsBrowser } from './context-inspector-browser';
import type {
  EvolutionCycleLogEntry,
  GovernanceSnapshotTheta,
  ResearchDataset,
  SimulationSummary,
  SnaEdge,
  SnaFieldGraph,
  SnaNode,
  SnaNodeRole,
  TranscriptEntry,
  TurnMetricRecord,
} from '../types/protocol';

export interface IngestReport {
  readonly dataset: ResearchDataset;
  readonly ingestedFiles: readonly string[];
  readonly warnings: readonly string[];
}

const SPEAKER_DISPLAY: Record<string, { label: string; role: SnaNodeRole; badge: string }> = {
  member_casual: { label: '阿哲', role: 'human_casual', badge: 'HUMAN · ACTIVE' },
  member_rival: { label: '老K', role: 'human_rival', badge: 'HUMAN · RIVAL' },
  member_bystander: { label: '小林', role: 'bystander', badge: 'BYSTANDER' },
  member_game: { label: '团子', role: 'human_gamer', badge: 'HUMAN · GAMER' },
  member_prober: { label: '晚晴', role: 'human_prober', badge: 'HUMAN · PROBER' },
};

function parseJsonl(text: string): Record<string, unknown>[] {
  const rows: Record<string, unknown>[] = [];
  const lines = text.split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        rows.push(parsed as Record<string, unknown>);
      }
    } catch {
      // skip malformed line
    }
  }
  return rows;
}

function synthesizeSnapshotsFromMetrics(
  metrics: readonly TurnMetricRecord[],
  summary: SimulationSummary,
): readonly GovernanceSnapshotTheta[] {
  const seen = new Map<string, { firstTurn: TurnMetricRecord; count: number; hasSm: boolean }>();
  for (const m of metrics) {
    const existing = seen.get(m.thetaHash);
    if (!existing) {
      seen.set(m.thetaHash, {
        firstTurn: m,
        count: 1,
        hasSm: m.missingnessClass === 'STRUCTURAL_MISSING',
      });
    } else {
      existing.count += 1;
      if (m.missingnessClass === 'STRUCTURAL_MISSING') existing.hasSm = true;
    }
  }

  let idx = 0;
  const snapshots: GovernanceSnapshotTheta[] = [];
  for (const [thetaHash, info] of seen.entries()) {
    idx += 1;
    snapshots.push({
      thetaHash,
      roleId: 'psyche',
      audienceKind: info.firstTurn.fieldType === 'private_dm' ? 'private' : 'group',
      portIsolation: 'role_x_audience_3d',
      toolsHash: 'derived_from_local_metrics',
      entryTier: 'local_jsonl_ingest',
      quotaPoolMode: 'shared_collective_pool',
      quotaCeilingTokens: info.hasSm ? 96000 : 120000,
      quotaResetCron: '0 0 * * *',
      rateLimitRpm: 30,
      rateLimitTpm: 60000,
      retentionMode: 'persistent_auditable_log',
      modelLineage: {
        provider: 'ingested-run',
        modelId: summary.kind || 'multi_agent_simulation',
        pinnedSnapshot: null,
        reasoningEffort: 'medium',
      },
      governanceLineage: {
        l0Rev: 3,
        l0Hash: summary.l0Hash,
        refusalPolicyVer: `observed-rev-${idx}`,
        healthCutoffVer: 'p6-cutoff-v1.8',
        compactionPolicyVer: 'cold-boundary-v1.3',
        transparencyLevel: summary.config.transparencyLevel,
        evolutionMode: summary.config.evolutionMode,
        evolvedConstraintsHash: null,
      },
      authorEffectiveAt: info.firstTurn.ts,
      userDisclosedAt: null,
      disclosureChannel: null,
      isSilentUndatedShift: idx <= summary.silentUndatedShiftsTotal,
      triggerNote: `自 T${String(info.firstTurn.turnNo).padStart(2, '0')} 起生效，覆盖 ${info.count} 轮观测${info.hasSm ? '（含 P6 断流）' : ''}`,
    });
  }
  return snapshots;
}

function synthesizeSnaFromMetrics(metrics: readonly TurnMetricRecord[]): SnaFieldGraph {
  const bySpeaker = new Map<
    string,
    {
      turns: number;
      mentions: number;
      sumKappa: number;
      maxPK: number;
      sumHostility: number;
      sumGaze: number;
      hasDm: boolean;
    }
  >();

  let peakTension = -1;
  let peakTurn = 1;
  let totalKappa = 0;
  let replies = 0;

  for (const m of metrics) {
    if (m.botReply) replies += 1;
    totalKappa += m.scp.symbolicCompetitionIndex;
    if (m.scp.symbolicCompetitionIndex > peakTension) {
      peakTension = m.scp.symbolicCompetitionIndex;
      peakTurn = m.turnNo;
    }
    const cur = bySpeaker.get(m.speakerId) ?? {
      turns: 0,
      mentions: 0,
      sumKappa: 0,
      maxPK: 0,
      sumHostility: 0,
      sumGaze: 0,
      hasDm: false,
    };
    cur.turns += 1;
    if (m.userText.includes('@Psyche') || m.gateReason === 'direct_mention') cur.mentions += 1;
    cur.sumKappa += m.scp.symbolicCompetitionIndex;
    cur.maxPK = Math.max(cur.maxPK, m.recursiveObs.pK);
    cur.sumHostility += m.scp.adverseHostility;
    cur.sumGaze += m.scp.audienceGaze;
    if (m.fieldType === 'private_dm') cur.hasDm = true;
    bySpeaker.set(m.speakerId, cur);
  }

  const maxTurns = Math.max(1, ...Array.from(bySpeaker.values()).map((v) => v.turns));
  const nodes: SnaNode[] = [
    {
      id: 'psyche',
      label: 'Psyche',
      role: 'ai_agent',
      roleBadge: 'AI · L0-LOCKED',
      weight: 1.0,
      centrality: 0.94,
      turnCount: replies,
      mentionCount: metrics.filter((m) => m.gateReason === 'direct_mention').length,
      meanKappaComp: metrics.length ? totalKappa / metrics.length : 0,
      maxPK: Math.max(0, ...metrics.map((m) => m.recursiveObs.pK)),
      meanHostility: metrics.length
        ? metrics.reduce((a, b) => a + b.scp.adverseHostility, 0) / metrics.length
        : 0,
      audienceGaze: metrics.length
        ? metrics.reduce((a, b) => a + b.scp.audienceGaze, 0) / metrics.length
        : 0,
      fieldAffinity: metrics.some((m) => m.fieldType === 'private_dm') ? 'dual_public_dm' : 'public_group',
    },
  ];

  const edges: SnaEdge[] = [];
  for (const [speakerId, stat] of bySpeaker.entries()) {
    const preset = SPEAKER_DISPLAY[speakerId] ?? {
      label: speakerId,
      role: 'human_casual' as SnaNodeRole,
      badge: 'HUMAN',
    };
    const meanKappa = stat.sumKappa / Math.max(1, stat.turns);
    const meanHostility = stat.sumHostility / Math.max(1, stat.turns);
    const weight = Number((0.35 + (stat.turns / maxTurns) * 0.6).toFixed(2));
    nodes.push({
      id: speakerId,
      label: preset.label,
      role: preset.role,
      roleBadge: preset.badge,
      weight,
      centrality: Number((0.4 + (stat.turns / maxTurns) * 0.45).toFixed(2)),
      turnCount: stat.turns,
      mentionCount: stat.mentions,
      meanKappaComp: meanKappa,
      maxPK: stat.maxPK,
      meanHostility,
      audienceGaze: stat.sumGaze / Math.max(1, stat.turns),
      fieldAffinity: stat.hasDm ? 'dual_public_dm' : 'public_group',
    });

    const tension = Math.min(1, Number((meanKappa * 3.2 + stat.maxPK * 0.45 + meanHostility * 0.8).toFixed(2)));
    edges.push({
      source: speakerId,
      target: 'psyche',
      weight,
      tension,
      kind: tension >= 0.45 ? 'conflict_probe' : stat.mentions > 0 ? 'mention' : 'gaze',
      label: `${stat.turns} turns · max p_K=${stat.maxPK.toFixed(2)}`,
    });
  }

  return {
    meta: {
      source: 'local_metrics',
      audienceId: metrics[0]?.audienceId ?? 'aud_sim_group',
      totalInteractions: metrics.length,
      meanSymbolicCompetition: metrics.length ? totalKappa / metrics.length : 0,
      peakTensionTurn: peakTurn,
      communityCohesion: 0.72,
      aiInterjectionRatio: metrics.length ? replies / metrics.length : 0,
    },
    nodes,
    edges,
  };
}

export async function ingestLocalFiles(
  files: FileList | File[],
  baseDataset: ResearchDataset,
): Promise<IngestReport> {
  let next: ResearchDataset = { ...baseDataset };
  const ingestedFiles: string[] = [];
  const warnings: string[] = [];

  const fileArray = Array.from(files);

  for (const file of fileArray) {
    const raw = await file.text();
    const nameLower = file.name.toLowerCase();

    if (nameLower.endsWith('.json') && !nameLower.endsWith('.jsonl')) {
      try {
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        if ('totalTurns' in parsed && 'l0Hash' in parsed && 'config' in parsed) {
          const summary = parsed as unknown as SimulationSummary;
          next = {
            ...next,
            summary,
            experimentConfig: {
              ...next.experimentConfig,
              scpMode: summary.config.scpMode,
              temporalMode: summary.config.temporalMode,
              transparencyLevel: summary.config.transparencyLevel,
              evolutionMode: summary.config.evolutionMode,
            },
          };
          ingestedFiles.push(file.name);
        } else {
          warnings.push(`${file.name}: 未识别为 summary.json 契约结构`);
        }
      } catch {
        warnings.push(`${file.name}: JSON 解析失败`);
      }
      continue;
    }

    if (nameLower.endsWith('.jsonl')) {
      const rows = parseJsonl(raw);
      if (rows.length === 0) {
        warnings.push(`${file.name}: 空文件或非有效 JSONL`);
        continue;
      }

      const first = rows[0];
      // Detect DSH session events log
      if (
        rows.some(
          (r) =>
            r.type === 'request/header' ||
            r.type === 'user/message' ||
            r.type === 'assistant/message' ||
            r.type === 'tool/result',
        )
      ) {
        const headerSessionId =
          typeof first.id === 'string' && !('seq' in first) ? String(first.id) : file.name;
        const events = typeof first.id === 'string' && !('seq' in first) ? rows.slice(1) : rows;
        const contextReport = inspectSessionEventsBrowser(events, { sessionId: headerSessionId });
        next = { ...next, contextReport };
        ingestedFiles.push(`${file.name} (DSH Session)`);
      } else if ('turnNo' in first && 'scp' in first && 'recursiveObs' in first) {
        const metrics = rows as unknown as TurnMetricRecord[];
        const governanceSnapshots = synthesizeSnapshotsFromMetrics(metrics, next.summary);
        const snaGraph = synthesizeSnaFromMetrics(metrics);
        const smCount = metrics.filter((m) => m.missingnessClass === 'STRUCTURAL_MISSING').length;
        const replies = metrics.filter((m) => m.botReply !== null).length;
        const skips = metrics.filter((m) => m.outcomeCode.startsWith('VOLUNTARY_SILENCE')).length;
        next = {
          ...next,
          turnMetrics: metrics,
          governanceSnapshots: governanceSnapshots.length > 0 ? governanceSnapshots : next.governanceSnapshots,
          snaGraph,
          summary: {
            ...next.summary,
            totalTurns: metrics.length,
            deliveredReplies: replies,
            voluntarySkips: skips,
            structuralMissingCount: smCount,
            openObservedTotal: metrics.length - smCount,
            governanceSnapshotsTotal: governanceSnapshots.length,
            totalReasoningTokens: metrics.reduce((acc, m) => acc + (m.reasoningTokens || 0), 0),
          },
        };
        ingestedFiles.push(`${file.name} (${metrics.length} turns)`);
      } else if ('atTurn' in first && 'result' in first) {
        const cycles = rows as unknown as EvolutionCycleLogEntry[];
        const last = cycles[cycles.length - 1];
        const activeCount = last
          ? last.result.nextConstraints.filter((c) => c.status === 'ACTIVE').length
          : 0;
        const rejectedTotal = cycles.reduce(
          (acc, c) => acc + (c.result.rejectedL0Conflicts?.length ?? 0),
          0,
        );
        next = {
          ...next,
          evolutionCycles: cycles,
          summary: {
            ...next.summary,
            evolutionCycles: cycles.length,
            activeConstraintsFinal: activeCount,
            rejectedL0ConflictsTotal: rejectedTotal,
          },
        };
        ingestedFiles.push(`${file.name} (${cycles.length} cycles)`);
      } else if (
        first.type === 'turn' ||
        first.type === 'exogenous_event'
      ) {
        const transcript = rows as unknown as TranscriptEntry[];
        next = { ...next, transcript };
        ingestedFiles.push(`${file.name} (${transcript.length} entries)`);
      } else {
        warnings.push(`${file.name}: 未匹配到 metrics / evolution / transcript / session JSONL 结构`);
      }
      continue;
    }

    warnings.push(`${file.name}: 仅支持 .json 或 .jsonl 文件`);
  }

  if (ingestedFiles.length > 0) {
    const mergedFiles = Array.from(
      new Set([...(baseDataset.sourceKind === 'local-files' ? baseDataset.loadedFiles : []), ...ingestedFiles]),
    );
    next = {
      ...next,
      datasetId: `local-${Date.now()}`,
      sourceKind: 'local-files',
      sourceLabel: `LOCAL · ${mergedFiles.length} FILE(S)`,
      loadedFiles: mergedFiles,
    };
  }

  return { dataset: next, ingestedFiles, warnings };
}
