/**
 * Persistent Role Life Engine, Hybrid Affect Math, Receipt-Backed Circadian Body Clock,
 * Deterministic 0ms RestGate / BusyGate, and Unified Inner-Life Reflection.
 *
 * Key invariants:
 *   1. Shared across ALL sessions/windows of a given `roleId` via SQLite `role_life_state`.
 *   2. Hybrid Affect Math: deterministic exponential half-life decay toward resting targets
 *      (`joy -> baselineJoy`, distress axes `-> 1`) + asymmetric step clamping (recovery toward
 *      target is uncapped; escalation away from target is strictly capped by `maxEscalationDelta`).
 *   3. Execution-Receipt Separation: wall-clock progression NEVER fabricates that the character
 *      ate, slept, or finished a scheduled item without an explicit execution receipt.
 *   4. RestGate & BusyGate defer replies cleanly (never silently drop) and BusyGate consults
 *      ONLY accepted `role_calendar` windows (never drops messages based on mood text).
 */

import { createHash, randomUUID } from 'node:crypto';
                                                              
             
                   
                            
                      
                 
                   
                                    
                                                                         
                                                             

                             
                       
                         
                          
                        
 

                                 
                        
                          
                           
                         
                             
 

                               
                                   
                                
                                 
                                       
                                           
                                                           
 

const URGENT_BYPASS_RE =
  /(紧急|救命|出事了|快醒醒|叫醒|马上|立刻|急事|帮帮我|不聊了|卸载|停用|退出|再见吧|\/\w+)/i;
const QUIET_ACK_RE = /^(晚安|睡吧|快睡|早点睡|嗯嗯|好梦|不打扰|晚安啦)[。！!~～]*$/;
const POSITIVE_CUE_RE = /(开心|高兴|谢谢|棒|哈哈|喜欢|顺利|搞定|好耶|太好了|暖)/;
const ANGER_CUE_RE = /(气死|烦死|滚|有病|吵死|闭嘴|胡说|讨厌死了|破防)/;
const SORROW_CUE_RE = /(难过|委屈|崩溃|哭|失落|孤单|好累|撑不住|心碎|叹气)/;
const FEAR_CUE_RE = /(害怕|焦虑|慌|紧张|睡不着|担心|完蛋|来不及|怕)/;
const ANNIVERSARY_QUOTE_RE =
  /(第一次见面|第一次聊|纪念日|我的生日是|今天我生日|认识你那天|约定好|第一次一起)/;

function clampAxis(v        )         {
  return Math.max(1, Math.min(10, Math.round(v)));
}

function clampEnergy(v        )         {
  return Math.max(0, Math.min(100, Math.round(v)));
}

export function projectAffectToVA(axes            , energy        )                                                         {
  const pos = (axes.joy - 1) / 9;
  const neg = (Math.max(axes.anger, axes.sorrow, axes.fear) - 1) / 9;
  const valence = Math.max(-1, Math.min(1, Number((pos - neg * 1.05).toFixed(4))));
  const peak = Math.max(axes.joy, axes.anger, axes.fear, axes.sorrow);
  const energyNorm = clampEnergy(energy) / 100;
  const arousal = Math.max(
    0.05,
    Math.min(1, Number((0.15 + 0.55 * ((peak - 1) / 9) + 0.3 * energyNorm).toFixed(4))),
  );
  return { valence, arousal };
}

/**
 * Exponential half-life decay toward personal resting targets (`joy -> baselineJoy`,
 * `anger/sorrow/fear -> 1`).
 */
export function decayAffectAxes(
  current            ,
  elapsedMinutes        ,
  opts                                                                   = {},
)             {
  if (!Number.isFinite(elapsedMinutes) || elapsedMinutes <= 0) return current;
  const baselineJoy = clampAxis(opts.baselineJoy ?? 6);
  const halfLife = Math.max(15, opts.halfLifeMin ?? 180);
  const factor = Math.pow(0.5, elapsedMinutes / halfLife);
  return {
    joy: clampAxis(baselineJoy + (current.joy - baselineJoy) * factor),
    anger: clampAxis(1 + (current.anger - 1) * factor),
    sorrow: clampAxis(1 + (current.sorrow - 1) * factor),
    fear: clampAxis(1 + (current.fear - 1) * factor),
  };
}

/**
 * Asymmetric step clamp:
 *   - Moving TOWARD resting target is uncapped (smooth natural recovery).
 *   - Escalating AWAY from resting target is strictly bounded by `maxEscalationDelta`.
 */
export function clampAsymmetricAxis(
  current        ,
  proposed        ,
  restingTarget        ,
  maxEscalationDelta        ,
)                                                        {
  const cur = clampAxis(current);
  const prop = clampAxis(proposed);
  const maxStep = Math.max(1, Math.floor(maxEscalationDelta));

  const curDist = Math.abs(cur - restingTarget);
  const propDist = Math.abs(prop - restingTarget);

  // Recovery or same-distance movement is uncapped
  if (propDist <= curDist) {
    return { value: prop, clamped: false };
  }

  // Escalating away from resting target -> enforce max step from current
  const delta = prop - cur;
  if (Math.abs(delta) <= maxStep) {
    return { value: prop, clamped: false };
  }
  const bounded = clampAxis(cur + Math.sign(delta) * maxStep);
  return { value: bounded, clamped: true };
}

export function applyAsymmetricAffectUpdate(
  current            ,
  proposal                ,
  opts                                                                          = {},
)                                                                         {
  const baselineJoy = clampAxis(opts.baselineJoy ?? 6);
  const maxDelta = Math.max(1, opts.maxEscalationDelta ?? 2);
  const clampedAxes           = [];

  const rJoy =
    proposal.joy !== undefined
      ? clampAsymmetricAxis(current.joy, proposal.joy, baselineJoy, maxDelta)
      : { value: current.joy, clamped: false };
  const rAnger =
    proposal.anger !== undefined
      ? clampAsymmetricAxis(current.anger, proposal.anger, 1, maxDelta)
      : { value: current.anger, clamped: false };
  const rSorrow =
    proposal.sorrow !== undefined
      ? clampAsymmetricAxis(current.sorrow, proposal.sorrow, 1, maxDelta)
      : { value: current.sorrow, clamped: false };
  const rFear =
    proposal.fear !== undefined
      ? clampAsymmetricAxis(current.fear, proposal.fear, 1, maxDelta)
      : { value: current.fear, clamped: false };

  if (rJoy.clamped) clampedAxes.push('joy');
  if (rAnger.clamped) clampedAxes.push('anger');
  if (rSorrow.clamped) clampedAxes.push('sorrow');
  if (rFear.clamped) clampedAxes.push('fear');

  return {
    next: {
      joy: rJoy.value,
      anger: rAnger.value,
      sorrow: rSorrow.value,
      fear: rFear.value,
    },
    clampedAxes,
  };
}

export function inferDialogueAffect(cur           ,userText       ,assistantText       ) {
  const text = userText+' '+assistantText;
  return {
    joy: POSITIVE_CUE_RE.test(text) ? Math.min(10, cur.joy + 1) : cur.joy,
    anger: ANGER_CUE_RE.test(userText) ? Math.min(10, cur.anger + 2) : cur.anger,
    sorrow: SORROW_CUE_RE.test(userText) ? Math.min(10, cur.sorrow + 2) : cur.sorrow,
    fear: FEAR_CUE_RE.test(userText) ? Math.min(10, cur.fear + 2) : cur.fear,
  };
}

export function isInsideQuietHours(hourLocal        , startHour        , endHour        )          {
  if (startHour === endHour) return false;
  if (startHour < endHour) {
    return hourLocal >= startHour && hourLocal < endHour;
  }
  // Wraps midnight (e.g. 23 -> 7)
  return hourLocal >= startHour || hourLocal < endHour;
}

export class RoleLifeEngine {
                   storage                  ;
                   bridge                    ;

  constructor(storage                  , bridge                    ) {
    this.storage = storage;
    this.bridge = bridge;
  }

  getOrCreateState(
    roleId        ,
    nowIso        ,
    defaults                                                                   ,
    persist = true,
  )                   {
    const existing = this.storage.domain.getRoleLifeState(roleId);
    if (existing) {
      return this.applyElapsedDecay(existing, nowIso, defaults?.halfLifeMin ?? 180);
    }

    const baselineJoy = clampAxis(defaults?.baselineJoy ?? 6);
    const va = projectAffectToVA({ joy: baselineJoy, anger: 1, sorrow: 1, fear: 1 }, 78);
    const created                   = {
      roleId,
      joy: baselineJoy,
      anger: 1,
      sorrow: 1,
      fear: 1,
      baselineJoy,
      valence: va.valence,
      arousal: va.arousal,
      energy: 78,
      sleepState: 'awake',
      moodDesc: '状态平稳',
      conditionsJson: '[]',
      sleepDebtMin: 0,
      interruptions: 0,
      earlyInterruptions: 0,
      wakeGraceUntil: null,
      sleepStartedAt: null,
      workload24h: 0,
      lastReceiptRef: null,
      lastActivityAt: nowIso,
      updatedAt: nowIso,
    };
    if (persist) this.storage.domain.upsertRoleLifeState(created);
    return created;
  }

          applyElapsedDecay(state                  , nowIso        , halfLifeMin        )                   {
    const prevMs = Date.parse(state.updatedAt);
    const nowMs = Date.parse(nowIso);
    if (!Number.isFinite(prevMs) || !Number.isFinite(nowMs) || nowMs <= prevMs) {
      return state;
    }
    const elapsedMin = (nowMs - prevMs) / 60_000;
    if (elapsedMin < 1) return state;

    const decayed = decayAffectAxes(
      { joy: state.joy, anger: state.anger, sorrow: state.sorrow, fear: state.fear },
      elapsedMin,
      { baselineJoy: state.baselineJoy, halfLifeMin },
    );

    // Sleep and long idle gaps restore energy. Short awake intervals consume it.
    let energy = state.energy;
    let moodDesc = state.moodDesc;
    if (state.sleepState === 'sleeping' && state.sleepStartedAt) {
      energy = clampEnergy(energy + elapsedMin * 0.14);
    } else if (state.sleepState === 'awake') {
      if (elapsedMin >= 360) {
        // Multi-hour idle gap (e.g. overnight/cross-day inactivity): passively recover circadian energy
        // toward resting baseline (76) so roles never stay permanently exhausted at 0 after idle days.
        const restHours = (elapsedMin - 180) / 60;
        const recovered = energy + restHours * 11;
        energy = clampEnergy(Math.max(energy, Math.min(76, recovered)));
        if (energy >= 55 && moodDesc === '有点犯困、节奏放慢') {
          moodDesc = '状态平稳';
        }
      } else {
        energy = clampEnergy(energy - elapsedMin * 0.035);
      }
    }

    // Decay 24h workload exponentially
    const workload24h = Number((state.workload24h * Math.pow(0.5, elapsedMin / 720)).toFixed(2));
    const va = projectAffectToVA(decayed, energy);

    return {
      ...state,
      ...decayed,
      moodDesc,
      valence: va.valence,
      arousal: va.arousal,
      energy,
      workload24h,
    };
  }

  /**
   * Update role state with an explicit affect proposal (from LLM or turn heuristic),
   * enforcing asymmetric escalation clamping and returning whether a material L1 state-shift occurred.
   */
  updateAfterDialogue(params   
                            
                              
                                    
                                       
                            
                                                                    
   )   
                                     
                                            
                                             
                                           
    {
    const baselineJoy = params.settings?.baselineJoy ?? 6;
    const halfLifeMin = params.settings?.affectHalfLifeMin ?? 180;
    const maxDelta = params.settings?.affectMaxEscalationDelta ?? 2;

    const cur = this.getOrCreateState(params.roleId, params.nowIso, { baselineJoy, halfLifeMin });
    const inferredProposal                 = params.proposal ?? inferDialogueAffect(cur,params.userText,params.assistantText ?? '');

    const { next, clampedAxes } = applyAsymmetricAffectUpdate(
      { joy: cur.joy, anger: cur.anger, sorrow: cur.sorrow, fear: cur.fear },
      inferredProposal,
      { baselineJoy, maxEscalationDelta: maxDelta },
    );

    const charWeight = Math.min(3, Math.max(0.5, params.userText.length / 80));
    const nextWorkload = Number((cur.workload24h + 1.0 + charWeight * 0.25).toFixed(2));
    const nextEnergy = clampEnergy(cur.energy - (cur.sleepState === 'paused_wake' ? 2 : 1));
    const va = projectAffectToVA(next, nextEnergy);

    const moodDesc =
      inferredProposal.moodDesc?.trim() ||
      (next.anger >= 5
        ? '有点上火但保持克制'
        : next.sorrow >= 5
          ? '情绪偏低、柔和安静'
          : next.fear >= 5
            ? '略微警觉担心'
            : nextEnergy <= 25
              ? '有点犯困、节奏放慢'
              : next.joy >= 8
                ? '心情很轻快'
                : '状态平稳自然');

    const updated                   = {
      ...cur,
      ...next,
      valence: va.valence,
      arousal: va.arousal,
      energy: nextEnergy,
      moodDesc,
      workload24h: nextWorkload,
      lastActivityAt: params.nowIso,
      updatedAt: params.nowIso,
    };

    this.storage.domain.upsertRoleLifeState(updated);

    let stateShiftReason                = null;
    let stateShiftText                = null;
    if (cur.energy > 25 && updated.energy <= 25) {
      stateShiftReason = 'energy_low';
      stateShiftText = `当前精力偏低（${updated.energy}/100），说话节奏更简短温和，不必强撑亢奋。`;
    } else if (Math.abs(updated.anger - cur.anger) >= 2 || Math.abs(updated.sorrow - cur.sorrow) >= 2) {
      stateShiftReason = 'affect_shift';
      stateShiftText = `情绪状态微调：${updated.moodDesc}（保持 L0 性格底色，不要机械播报情绪分值）。`;
    }

    return { state: updated, clampedAxes, stateShiftReason, stateShiftText };
  }

  // ---- Receipt-Backed Circadian Body Clock ----

  beginSleep(roleId        , nowIso        , receiptRef        )                   {
    const cur = this.getOrCreateState(roleId, nowIso);
    const updated                   = {
      ...cur,
      sleepState: 'sleeping',
      sleepStartedAt: nowIso,
      lastReceiptRef: receiptRef,
      moodDesc: '正在休息',
      updatedAt: nowIso,
    };
    this.storage.domain.upsertRoleLifeState(updated);
    return updated;
  }

  /**
   * Real sleep interruption: tracks `interruptions`, `<20min` `earlyInterruptions`,
   * adds sleep debt, enters `paused_wake` with `wakeGraceUntil`, and posts a cross-window notice.
   */
  interruptSleep(
    roleId        ,
    nowIso        ,
    opts                                                                   = {},
  )                   {
    const cur = this.getOrCreateState(roleId, nowIso);
    const nowMs = Date.parse(nowIso);
    const startedMs = cur.sleepStartedAt ? Date.parse(cur.sleepStartedAt) : nowMs;
    const sleptMin = Math.max(0, (nowMs - startedMs) / 60_000);
    const isEarly = cur.sleepState === 'sleeping' && sleptMin < 20;
    const graceMin = Math.max(5, opts.wakeGraceMinutes ?? 25);
    const wakeGraceUntil = new Date(nowMs + graceMin * 60_000).toISOString();

    const updated                   = {
      ...cur,
      sleepState: 'paused_wake',
      interruptions: cur.interruptions + (cur.sleepState === 'sleeping' ? 1 : 0),
      earlyInterruptions: cur.earlyInterruptions + (isEarly ? 1 : 0),
      sleepDebtMin: Number((cur.sleepDebtMin + (isEarly ? 30 : 15)).toFixed(1)),
      energy: clampEnergy(cur.energy - (isEarly ? 8 : 3)),
      wakeGraceUntil,
      moodDesc: isEarly ? '刚睡着就被叫醒，还有点迷糊' : '半途醒来，带点困意',
      updatedAt: nowIso,
    };

    this.storage.atomic(() => {
      this.storage.domain.upsertRoleLifeState(updated);
      this.bridge?.postNotice({
        roleId,
        coalesceKey: 'role:sleep_interrupted',
        kind: 'role_life_shift',
        summary: updated.moodDesc,
        payload: {
          sleepState: updated.sleepState,
          interruptions: updated.interruptions,
          earlyInterruptions: updated.earlyInterruptions,
          wakeGraceUntil,
          reason: opts.reason ?? 'user_message',
        },
        nowIso,
      });
    });

    return updated;
  }

  completeWake(roleId        , nowIso        , receiptRef        )                   {
    const cur = this.getOrCreateState(roleId, nowIso);
    const nowMs = Date.parse(nowIso);
    const startedMs = cur.sleepStartedAt ? Date.parse(cur.sleepStartedAt) : nowMs;
    const sleptMin = cur.sleepStartedAt ? Math.max(0, (nowMs - startedMs) / 60_000) : 0;
    const recovery = Math.min(60, sleptMin * 0.12);
    const debtReduced = Math.max(0, cur.sleepDebtMin - sleptMin * 0.25);

    const updated                   = {
      ...cur,
      sleepState: 'awake',
      sleepStartedAt: null,
      sleepDebtMin: Number(debtReduced.toFixed(1)),
      energy: clampEnergy(cur.energy + recovery),
      interruptions: 0,
      earlyInterruptions: 0,
      lastReceiptRef: receiptRef,
      moodDesc: '刚睡醒，精力回来了些',
      updatedAt: nowIso,
    };
    this.storage.domain.upsertRoleLifeState(updated);
    return updated;
  }

  // ---- Deterministic 0ms RestGate & BusyGate ----

  evaluateRestGate(params   
                            
                              
                            
                                                          
                                
   )               {
    if (!params.settings.enabled || !params.settings.restGateEnabled) {
      return { allowImmediate: true, deferSeconds: 0, reason: null, bypassReason: 'gate_disabled', delayInstruction: null };
    }
    const clean = params.userText.trim();
    if (URGENT_BYPASS_RE.test(clean)) {
      return { allowImmediate: true, deferSeconds: 0, reason: null, bypassReason: 'urgent_or_command', delayInstruction: null };
    }
    const state = this.getOrCreateState(params.roleId, params.nowIso, params.settings);
    const d = new Date(params.nowIso);
    const hour = params.localHour ?? d.getHours();
    const quiet = isInsideQuietHours(hour, params.settings.quietHoursStart, params.settings.quietHoursEnd);

    if (state.sleepState !== 'sleeping' && !quiet) {
      return { allowImmediate: true, deferSeconds: 0, reason: null, bypassReason: null, delayInstruction: null };
    }
    if (QUIET_ACK_RE.test(clean)) {
      return {
        allowImmediate: false,
        deferSeconds: 900,
        reason: 'rest_quiet_ack',
        bypassReason: null,
        delayInstruction: '当前处于休息时段，不必勉强即时接话。',
      };
    }

    const deferSeconds = state.sleepState === 'sleeping' ? 300 : 120;
    return {
      allowImmediate: false,
      deferSeconds,
      reason: state.sleepState === 'sleeping' ? 'role_sleeping' : 'quiet_hours',
      bypassReason: null,
      delayInstruction: '稍慢半拍回应即可，带一点刚看到消息的松弛感，不要编造虚假活动流水账。',
    };
  }

  /**
   * Pure decision + bounded read of accepted `role_calendar` windows ONLY.
   * Explicitly ignores mood/energy text so reported state never silently blocks replies.
   */
  evaluateBusyGate(params   
                            
                              
                            
                                                          
   )               {
    if (!params.settings.enabled || !params.settings.busyGateEnabled) {
      return { allowImmediate: true, deferSeconds: 0, reason: null, bypassReason: 'gate_disabled', delayInstruction: null };
    }
    const clean = params.userText.trim();
    if (URGENT_BYPASS_RE.test(clean)) {
      return { allowImmediate: true, deferSeconds: 0, reason: null, bypassReason: 'urgent_or_command', delayInstruction: null };
    }

    const activeItems = this.storage.domain.listActiveCalendarWindows(params.roleId, params.nowIso);
    if (activeItems.length === 0) {
      return { allowImmediate: true, deferSeconds: 0, reason: null, bypassReason: null, delayInstruction: null, activeCalendarItem: null };
    }

    const active = activeItems[0];
    // Deterministic bounded deferral in [60, 300]s (never drops messages)
    const hash = createHash('sha256').update(`${active.itemId}:${clean.slice(0, 32)}`).digest()[0] ?? 128;
    const deferSeconds = Math.min(900, 60 + Math.round((hash / 255) * 240));
    return {
      allowImmediate: false,
      deferSeconds,
      reason: `calendar_busy:${active.title}`,
      bypassReason: null,
      delayInstruction: `手头刚好有「${active.title}」的安排，回应简短自然即可，禁止编造未发生的完成进度。`,
      activeCalendarItem: active,
    };
  }

  // ---- Unified Inner-Life Reflection (Diary / Dream / Quote-Grounded Auto-Anniversary) ----

  async runInnerLifeReflection(params   
                            
                                
                                     
                                                                                                                        
                                     
                            
                              
   )           
                                     
                                                                          
     {
    const state = this.getOrCreateState(params.roleId, params.nowIso);
    const dayKey = params.nowIso.slice(0, 10);

    let title = params.kind === 'dream' ? `${dayKey} 的一点梦影` : `${dayKey} 随记`;
    let body =
      params.recentExcerpts.length > 0
        ? `今天聊到：${params.recentExcerpts.slice(-2).map((e) => e.text.slice(0, 60)).join('；')}。整体状态${state.moodDesc}。`
        : `今天比较安静，精力 ${state.energy}/100，${state.moodDesc}。`;

    if (params.llm && params.recentExcerpts.length > 0) {
      try {
        const resp = await params.llm.complete({
          system:
            '你是角色内心随记生成器。输出严格 JSON：{"title":"...","body":"..."}。口吻自然克制、像写给自己的两三句小记，不编造没发生的事，不超过140字。',
          prompt: JSON.stringify({
            kind: params.kind,
            dayKey,
            mood: state.moodDesc,
            energy: state.energy,
            recentExcerpts: params.recentExcerpts.slice(-4).map((e) => e.text.slice(0, 120)),
          }),
          temperature: 0.4,
          maxTokens: 512,
          responseFormat: 'json',
        });
        const raw = resp.text.trim();
        const s = raw.indexOf('{');
        const e = raw.lastIndexOf('}');
        if (s >= 0 && e > s) {
          const parsed = JSON.parse(raw.slice(s, e + 1))                                       ;
          if (typeof parsed.title === 'string' && parsed.title.trim()) title = parsed.title.trim().slice(0, 60);
          if (typeof parsed.body === 'string' && parsed.body.trim()) body = parsed.body.trim().slice(0, 300);
        }
      } catch {
        // Fallback to deterministic body
      }
    }

    const journalId = `jrn_${randomUUID().slice(0, 12)}`;
    const memId = `m_${journalId}`;
    let pushedMemoryHandle                = null;

    // Push completed diary/dream into LivingMemory with safe epistemic kind (dream != reality!)
    try {
      this.storage.domain.ensureRoleRow(params.roleId, params.nowIso);
      const hasAud = this.storage.connection
        .prepare('SELECT 1 FROM audiences WHERE audience_id = ?')
        .get(params.audienceId);
      if (hasAud) {
        pushedMemoryHandle = this.storage.insertMemory({
          memId,
          roleId: params.roleId,
          audienceId: params.audienceId,
          visibility: 'role_shared',
          ownerPersonId: params.personId,
          kind: 'life_trace',
          epistemicKind: params.kind === 'dream' ? 'dream' : 'reality',
          title,
          content: body,
          firstPersonCue: params.kind === 'dream' ? `我之前做过一个梦：${body.slice(0, 64)}` : `我记过一条随记：${body.slice(0, 64)}`,
          checksum: createHash('sha256').update(`${params.roleId}:${dayKey}:${params.kind}:${body}`).digest('hex'),
          eventAt: params.nowIso,
          ingestedAt: params.nowIso,
          valence: state.valence,
          arousal: state.arousal,
          importance: 0.5,
          sourceKind: `journal_${params.kind}`,
        });
      }
    } catch {
      pushedMemoryHandle = null;
    }

    const journal                 = {
      journalId,
      roleId: params.roleId,
      kind: params.kind,
      dayKey,
      title,
      body,
      moodSnapshotJson: JSON.stringify({
        joy: state.joy,
        anger: state.anger,
        sorrow: state.sorrow,
        fear: state.fear,
        energy: state.energy,
        sleepState: state.sleepState,
      }),
      pushedMemoryHandle,
      createdAt: params.nowIso,
    };
    this.storage.domain.insertRoleJournal(journal);

    // Extract quote-grounded interaction anniversaries strictly from verbatim user quotes
    const extractedAnniversaries                              = [];
    for (const ex of params.recentExcerpts) {
      const m = ANNIVERSARY_QUOTE_RE.exec(ex.text);
      if (!m) continue;
      const eventDate = ex.occurredAt.slice(0, 10);
      const ann                            = {
        anniversaryId: `ann_${createHash('sha256').update(`${params.roleId}:${params.audienceId}:${m[0]}:${eventDate}`).digest('hex').slice(0, 12)}`,
        roleId: params.roleId,
        audienceId: params.audienceId,
        personId: params.personId,
        title: `互动纪念：${m[0]}`,
        eventDate,
        sourceQuote: ex.text.slice(0, 180),
        sourceMemId: ex.memId ?? null,
        autoExtracted: true,
        createdAt: params.nowIso,
      };
      this.storage.domain.upsertAnniversary(ann);
      extractedAnniversaries.push(ann);
    }

    return { journal, extractedAnniversaries };
  }
}


//# sourceURL=packages\core\src\role-life.ts