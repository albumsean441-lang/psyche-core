/**
 * Lightweight Engineering Ticket State Machine & Background `companion-worker` Dispatcher.
 *
 * Built directly on Super-Agent primitives (`DurableEffectRunner`, `SuperAgentOutbox`,
 * `CrossWindowBridge`):
 *   - Ticket lifecycle: QUEUED -> RUNNING -> COMPLETED | FAILED | CANCELLED
 *   - Foreground persona dispatches long coding / research / retrieval tasks via `dispatch_task`
 *     without blocking conversational flow.
 *   - Background `companion-worker` runs with full `reasoningEffort: 'high' | 'max'` and optional
 *     `billion-context` scoped recall excerpts, reporting intermediate progress and final summaries
 *     back to the foreground via coalescing `CrossWindowBridge` notices so the main persona delivers
 *     updates in natural character voice.
 *   - Worker wall-clock duration (`workerDurationMs`) and reasoning tokens (`workerReasoningTokens`)
 *     are durably logged into `turn_telemetry`.
 */

import { randomUUID } from 'node:crypto';
                                                                                                 
             
                   
                      
                       
                          
                                    
                                                                                                    
import { LaterError } from './superagent-bus.js';

                                        
                                 
                                       
                                    
                                 
                             
                          
 

                                       
                               
        
                                                                    
                                                       
    
                                    

                                      
                          
                              
                             
                         
                         
                                          
                                  
                                             
                                          
                                       
                           
 

const VALID_TRANSITIONS                                                                                = {
  QUEUED: ['RUNNING', 'CANCELLED', 'FAILED'],
  RUNNING: ['COMPLETED', 'FAILED', 'CANCELLED'],
  COMPLETED: [],
  FAILED: [],
  CANCELLED: [],
};

export function canTransitionTicket(
  from                         ,
  to                         ,
)          {
  return VALID_TRANSITIONS[from].includes(to);
}

export class EngineeringTicketManager {
                   storage                  ;
                   effects                     ;
                   bridge                   ;
                   outbox                  ;
                   nowMs              ;
                   resolveWorkerLlm                                                           ;
                   getStrictPrivacy                ;
          executor                                ;

  constructor(
    storage                  ,
    effects                     ,
    bridge                   ,
    outbox                  ,
    opts   
                                    
                                                                                           
                                                
                                                  
      = {},
  ) {
    this.storage = storage;
    this.effects = effects;
    this.bridge = bridge;
    this.outbox = outbox;
    this.nowMs = opts.nowMs ?? (() => Date.now());
    this.resolveWorkerLlm = opts.resolveWorkerLlm;
    this.getStrictPrivacy = opts.getStrictPrivacy;
    this.executor = opts.executor ?? null;

    this.effects.handle(
      'engineering_ticket',
      async (_payload, ticketId) => {
        await this.executeTicket(ticketId);
      },
      {
        limit: () => 2,
        retryMs: [2000, 60_000],
      },
    );
  }

  setExecutor(executor                                )       {
    this.executor = executor;
  }

  /**
   * Atomically create a `QUEUED` engineering ticket and enqueue its durable worker effect.
   */
  dispatch(input                     )                       {
    const nowIso = input.nowIso ?? new Date(this.nowMs()).toISOString();
    const ticket                       = {
      ticketId: `tkt_${randomUUID().slice(0, 12)}`,
      roleId: input.roleId,
      audienceId: input.audienceId,
      sessionId: input.sessionId,
      title: input.title.trim().slice(0, 120) || '后台工程任务',
      brief: input.brief.trim().slice(0, 4000),
      taskKind: input.taskKind ?? 'coding',
      status: 'QUEUED',
      workerProfile: input.workerProfile?.trim() || 'companion-worker',
      reasoningEffort: input.reasoningEffort ?? 'high',
      attachBillionContext: input.attachBillionContext !== false,
      notifyProactively: Boolean(input.notifyProactively),
      progressPct: 0,
      progressSummary: '已入队等待后台 worker 启动',
      resultSummary: null,
      resultArtifactRef: null,
      errorText: null,
      workerDurationMs: null,
      workerReasoningTokens: null,
      workerOutputTokens: null,
      createdAt: nowIso,
      startedAt: null,
      updatedAt: nowIso,
      completedAt: null,
    };

    return this.storage.atomic(() => {
      this.storage.domain.insertEngineeringTicket(ticket);
      this.effects.enqueue(
        'engineering_ticket',
        ticket.ticketId,
        {
          roleId: ticket.roleId,
          audienceId: ticket.audienceId,
          sessionId: ticket.sessionId,
          taskKind: ticket.taskKind,
        },
        this.nowMs(),
      );
      return ticket;
    });
  }

  cancel(ticketId        , reason = 'cancelled_by_caller')                              {
    const nowIso = new Date(this.nowMs()).toISOString();
    return this.storage.atomic(() => {
      const existing = this.storage.domain.getEngineeringTicket(ticketId);
      if (!existing || !canTransitionTicket(existing.status, 'CANCELLED')) {
        return existing;
      }
      this.effects.cancel('engineering_ticket', ticketId);
      return this.storage.domain.updateEngineeringTicket(ticketId, {
        status: 'CANCELLED',
        errorText: reason,
        completedAt: nowIso,
        updatedAt: nowIso,
      });
    });
  }

  reportProgress(ticketId        , pct        , summary        )                              {
    const nowIso = new Date(this.nowMs()).toISOString();
    const boundedPct = Math.max(0, Math.min(99, Math.round(pct)));
    const cleanSummary = summary.trim().slice(0, 240);
    return this.storage.atomic(() => {
      const existing = this.storage.domain.getEngineeringTicket(ticketId);
      if (!existing || (existing.status !== 'QUEUED' && existing.status !== 'RUNNING')) {
        return existing;
      }
      const updated = this.storage.domain.updateEngineeringTicket(ticketId, {
        progressPct: boundedPct,
        progressSummary: cleanSummary,
        updatedAt: nowIso,
      });
      if (updated) {
        this.bridge.postNotice({
          roleId: updated.roleId,
          targetAudienceId: updated.audienceId,
          targetSessionId: updated.sessionId,
          coalesceKey: `ticket:${ticketId}:progress`,
          kind: 'worker_progress',
          summary: `[后台任务进度 ${boundedPct}%] 「${updated.title}」：${cleanSummary}（可顺口同步一句进展，不必念工单编号）`,
          payload: {
            ticketId,
            title: updated.title,
            progressPct: boundedPct,
            progressSummary: cleanSummary,
          },
          nowIso,
        });
      }
      return updated;
    });
  }

  getTicket(ticketId        )                              {
    return this.storage.domain.getEngineeringTicket(ticketId);
  }

  listTickets(params   
                            
                                 
                                                           
                            
   )                         {
    return this.storage.domain.listEngineeringTickets(params);
  }

  async flushDue()                  {
    return this.effects.runDueOnce('engineering_ticket');
  }

          collectBillionContextSnippets(ticket                      )           {
    if (!ticket.attachBillionContext) return [];
    const strictPrivacy = this.getStrictPrivacy ? this.getStrictPrivacy() : true;
    const isIsolatedAudience = ticket.audienceId.startsWith('isolated:');
    const visList                     = isIsolatedAudience
      ? ['session_isolated', 'private_only', 'group_public', 'role_shared']
      : ['private_only', 'group_public', 'role_shared'];
    const ph = visList.map(() => '?').join(',');
    const rows = (
      strictPrivacy
        ? this.storage.connection
            .prepare(
              `SELECT handle, object_type, preview_text
               FROM recall_objects
               WHERE role_id = ? AND audience_id = ? AND visibility IN (${ph})
               ORDER BY created_at DESC LIMIT 8`,
            )
            .all(ticket.roleId, ticket.audienceId, ...visList)
        : this.storage.connection
            .prepare(
              `SELECT handle, object_type, preview_text
               FROM recall_objects
               WHERE role_id = ? AND visibility IN (${ph})
               ORDER BY created_at DESC LIMIT 8`,
            )
            .all(ticket.roleId, ...visList)
    )                                                                           ;

    return rows.map((r) => `[${String(r.handle ?? '')} | ${String(r.object_type ?? '')}] ${String(r.preview_text ?? '')}`);
  }

          async runDefaultLlmWorker(
    ticket                      ,
    ctx   
                                                                      
                                                         
     ,
  )                                 {
    const workerLlm = this.resolveWorkerLlm?.(ticket);
    if (!workerLlm) {
      throw new LaterError('No companion-worker LLM or custom executor attached yet', 15_000);
    }

    ctx.reportProgress(20, '已接入高思考推理模型与长上下文检索，开始分析与拆解任务');
    const contextBlock =
      ctx.billionContextSnippets.length > 0
        ? `\n\n[Mounted billion-context / Recall Snippets]\n${ctx.billionContextSnippets.join('\n')}`
        : '';

    const resp = await workerLlm.complete({
      system:
        `你是后台专职工程执行体 (${ticket.workerProfile})。你的职责是高精度完成编码、调试、长文本检索或科研分析，不受前台闲聊字数限制。请直接输出结构清晰的结论、代码与关键验证点。`,
      prompt: `任务类型: ${ticket.taskKind}\n标题: ${ticket.title}\n详细需求:\n${ticket.brief}${contextBlock}`,
      temperature: 0.25,
      maxTokens: ticket.reasoningEffort === 'max' ? 16384 : 12288,
      reasoningEffort: ticket.reasoningEffort,
      heavyTask: true,
    });

    ctx.reportProgress(85, '主体推理与产物生成完成，正在整理交付摘要');
    const reasoningTokens = Number(resp.reasoningTokens ?? resp.usage?.reasoningTokens ?? 0);
    const outputTokens = Number(resp.usage?.completionTokens ?? Math.ceil(resp.text.length / 2));
    return {
      resultSummary: resp.text.trim(),
      artifactRef: `ticket/${ticket.ticketId}`,
      reasoningTokens,
      outputTokens,
      provider: resp.provider,
      model: resp.model,
    };
  }

          async executeTicket(ticketId        )                {
    const ticket = this.storage.domain.getEngineeringTicket(ticketId);
    if (!ticket || ticket.status !== 'QUEUED') return;

    const startWallMs = Date.now();
    const startedIso = new Date(this.nowMs()).toISOString();
    const running = this.storage.domain.updateEngineeringTicket(ticketId, {
      status: 'RUNNING',
      progressPct: 10,
      progressSummary: `${ticket.workerProfile} 已接单开始执行（reasoningEffort=${ticket.reasoningEffort}）`,
      startedAt: startedIso,
      updatedAt: startedIso,
    });
    if (!running) return;

    const billionContextSnippets = this.collectBillionContextSnippets(running);
    const reportProgress = (pct        , summary        ) => {
      this.reportProgress(ticketId, pct, summary);
    };

    try {
      const execResult = this.executor
        ? await this.executor(running, { reportProgress, billionContextSnippets })
        : await this.runDefaultLlmWorker(running, { reportProgress, billionContextSnippets });

      const durationMs = Math.max(1, Date.now() - startWallMs);
      const completedIso = new Date(this.nowMs()).toISOString();
      const reasoningTokens = Math.max(0, Math.round(execResult.reasoningTokens ?? 0));
      const outputTokens = Math.max(
        0,
        Math.round(execResult.outputTokens ?? Math.ceil(execResult.resultSummary.length / 2)),
      );

      this.storage.atomic(() => {
        const latest = this.storage.domain.getEngineeringTicket(ticketId);
        if (!latest || latest.status === 'CANCELLED') return;

        this.storage.domain.updateEngineeringTicket(ticketId, {
          status: 'COMPLETED',
          progressPct: 100,
          progressSummary: '执行完成',
          resultSummary: execResult.resultSummary,
          resultArtifactRef: execResult.artifactRef ?? `ticket/${ticketId}`,
          workerDurationMs: durationMs,
          workerReasoningTokens: reasoningTokens,
          workerOutputTokens: outputTokens,
          completedAt: completedIso,
          updatedAt: completedIso,
        });

        this.bridge.postNotice({
          roleId: latest.roleId,
          targetAudienceId: latest.audienceId,
          targetSessionId: latest.sessionId,
          coalesceKey: `ticket:${ticketId}:done`,
          kind: 'worker_completed',
          summary: `[后台工程交付] 「${latest.title}」已完成（耗时 ${durationMs}ms，思考 ${reasoningTokens} tok）。核心结果：\n${execResult.resultSummary.slice(0, 600)}\n（请结合你的真实人设口吻自然交付给对方，工程细节和代码可完整展开，不要暴露内部工单编号。）`,
          payload: {
            ticketId,
            title: latest.title,
            taskKind: latest.taskKind,
            artifactRef: execResult.artifactRef ?? `ticket/${ticketId}`,
            workerDurationMs: durationMs,
            workerReasoningTokens: reasoningTokens,
          },
          nowIso: completedIso,
        });

        if (latest.notifyProactively) {
          this.outbox.enqueue({
            roleId: latest.roleId,
            audienceId: latest.audienceId,
            targetSessionId: latest.sessionId,
            producerKind: 'worker_completed',
            text: `刚刚后台跑完「${latest.title}」啦：${execResult.resultSummary.slice(0, 240)}`,
            metadata: { ticketId, artifactRef: execResult.artifactRef ?? null },
            followupTopic: latest.title,
          });
        }

        this.storage.domain.recordTurnTelemetry({
          traceId: `worker_${ticketId}`,
          sessionId: latest.sessionId,
          roleId: latest.roleId,
          audienceId: latest.audienceId,
          turnNo: 0,
          stepNo: 1,
          provider: execResult.provider ?? 'companion-worker',
          model: execResult.model ?? latest.workerProfile,
          outputTokens,
          reasoningTokens,
          usageSource: execResult.reasoningTokens !== undefined ? 'provider_report' : 'estimated',
          totalMs: durationMs,
          l3Emitted: false,
          workerTicketId: ticketId,
          workerDurationMs: durationMs,
          workerReasoningTokens: reasoningTokens,
          sidecarTrace: {
            workerProfile: latest.workerProfile,
            taskKind: latest.taskKind,
            reasoningEffort: latest.reasoningEffort,
            attachBillionContext: latest.attachBillionContext,
            billionContextCount: billionContextSnippets.length,
          },
          createdAt: completedIso,
        });
      });
    } catch (err) {
      if (err instanceof LaterError) {
        // Revert to QUEUED so DurableEffectRunner retries cleanly without marking FAILED
        const nowIso = new Date(this.nowMs()).toISOString();
        this.storage.domain.updateEngineeringTicket(ticketId, {
          status: 'QUEUED',
          progressSummary: `暂缓等待重试：${err.message}`,
          updatedAt: nowIso,
        });
        throw err;
      }

      const durationMs = Math.max(1, Date.now() - startWallMs);
      const failedIso = new Date(this.nowMs()).toISOString();
      const errMsg = err instanceof Error ? err.message : String(err);

      this.storage.atomic(() => {
        this.storage.domain.updateEngineeringTicket(ticketId, {
          status: 'FAILED',
          errorText: errMsg.slice(0, 1000),
          workerDurationMs: durationMs,
          completedAt: failedIso,
          updatedAt: failedIso,
        });
        this.bridge.postNotice({
          roleId: running.roleId,
          targetAudienceId: running.audienceId,
          targetSessionId: running.sessionId,
          coalesceKey: `ticket:${ticketId}:done`,
          kind: 'worker_failed',
          summary: `[后台工程受阻] 「${running.title}」执行失败（${errMsg.slice(0, 180)}）。请用自然口吻告诉对方卡在了哪并询问是否调整方案。`,
          payload: { ticketId, title: running.title, error: errMsg.slice(0, 300) },
          nowIso: failedIso,
        });
        this.storage.domain.recordTurnTelemetry({
          traceId: `worker_${ticketId}`,
          sessionId: running.sessionId,
          roleId: running.roleId,
          audienceId: running.audienceId,
          turnNo: 0,
          stepNo: 1,
          provider: 'companion-worker',
          model: running.workerProfile,
          totalMs: durationMs,
          workerTicketId: ticketId,
          workerDurationMs: durationMs,
          workerReasoningTokens: 0,
          sidecarTrace: { status: 'FAILED', error: errMsg.slice(0, 240) },
          createdAt: failedIso,
        });
      });
    }
  }
}


//# sourceURL=packages\core\src\ticket-worker.ts