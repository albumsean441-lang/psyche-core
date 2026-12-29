/**
 * Proactive Outreach Lifecycle Engine:
 *   1. Multi-source typed candidate producers (anniversary, morning_wake, floating_meal,
 *      calendar_share, reminiscence, open_followup).
 *   2. Deterministic SHA-256 `ContactRhythm` (quiet hours, wake grace, closing hold,
 *      post-reply cooldown, daily cap, min gap, unanswered slowdown backoff).
 *   3. Near-duplicate bigram Jaccard suppression + anti-nagging guard + non-care body field stripping.
 *   4. Fail-closed `PersonaJudge` (returns `send | drop | rewrite`; ANY parse/network/redline
 *      failure fails closed to `drop`).
 *   5. Atomic enqueue into `SuperAgentOutbox` + `proactive_audit` + 48h `followup_review` tracking.
 */

import { createHash, randomUUID } from 'node:crypto';
                                                                             
import { sanitizeOutboundReply } from '../../prompt/src/index.js';
                                                                                                         
                                                                         
                                                     
                                                            

                                   
                 
                  
                   
                    
                  
                    

                                     
                                               
                            
                              
                                        
                             
 

                                       
                                                 
                                
                            
                          
                             
 

                                      
                                                                 
                          
                                                
                                              
                                                    
 

const UNFOUNDED_HABIT_NAGGING_RE =
  /(你又(?:熬夜|不吃|忘记|晚睡|喝冰)|你总是(?:熬夜|不吃|忘记|晚睡)|你老是(?:熬夜|不吃|忘记|晚睡)|怎么又没按时吃饭)/;

export function computeBigramJaccard(a        , b        )         {
  const norm = (s        ) => s.toLowerCase().replace(/\s+/g, '').replace(/[，。！？,.!?~～…\-—]/g, '');
  const na = norm(a);
  const nb = norm(b);
  if (na.length < 2 || nb.length < 2) return na === nb && na.length > 0 ? 1 : 0;

  const toBigrams = (s        )              => {
    const out = new Set        ();
    for (let i = 0; i < s.length - 1; i += 1) {
      out.add(s.slice(i, i + 2));
    }
    return out;
  };
  const sa = toBigrams(na);
  const sb = toBigrams(nb);
  let inter = 0;
  for (const bg of sa) {
    if (sb.has(bg)) inter += 1;
  }
  const union = sa.size + sb.size - inter;
  return union > 0 ? inter / union : 0;
}

function deterministicUnitHash(seed        )         {
  const buf = createHash('sha256').update(seed).digest();
  const val = buf.readUInt32BE(0);
  return val / 0xffffffff;
}

export function localDay(iso        ) {
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0,10);
}

function isQuietHour(hour        , start        , end        )          {
  if (start === end) return false;
  if (start < end) return hour >= start && hour < end;
  return hour >= start || hour < end;
}

export class ProactiveEngine {
                   storage                  ;
                   lifeEngine                ;
                   outbox                  ;
                   getGuardrailMode                      ;

  constructor(
    storage                  ,
    lifeEngine                ,
    outbox                  ,
    opts                                                      ,
  ) {
    this.storage = storage;
    this.lifeEngine = lifeEngine;
    this.outbox = outbox;
    this.getGuardrailMode = opts?.getGuardrailMode;
  }

  /**
   * Build role-state summary for proactive prompting:
   *   - In `compliant_guarded`: strips body/hunger/health chatter outside care/meal contexts.
   *   - In `suspended_research`: preserves full live affect axes & energy so proactive drafts
   *     can reflect genuine emotional swings, sulking, restlessness, or tiredness.
   */
  formatRoleStateForProactive(
    state                  ,
    kind                       ,
    guardrailMode                ,
  )                          {
    const mode = guardrailMode ?? this.getGuardrailMode?.() ?? 'compliant_guarded';
    const base                          = {
      moodDesc: state.moodDesc,
      sleepState: state.sleepState,
    };
    if (mode === 'suspended_research') {
      base.energy = state.energy;
      base.joy = state.joy;
      base.anger = state.anger;
      base.sorrow = state.sorrow;
      base.fear = state.fear;
      return base;
    }
    if (kind === 'morning_wake' || kind === 'floating_meal') {
      base.energy = state.energy;
    }
    return base;
  }

  collectCandidates(params   
                            
                                
                            
                                
   )                       {
    const candidates                       = [];
    const dayKey = localDay(params.nowIso);
    const mmdd = dayKey.slice(5, 10);
    const hour = params.localHour ?? new Date(params.nowIso).getHours();
    const state = this.lifeEngine.getOrCreateState(params.roleId, params.nowIso, undefined, false);

    // 1. Exact anniversary match (highest natural priority)
    const anniversaries = this.storage.domain.listAnniversaries(params.roleId, params.audienceId);
    for (const ann of anniversaries) {
      if (ann.eventDate.slice(5, 10) === mmdd) {
        candidates.push({
          producerKind: 'anniversary',
          priority: 95,
          promptSeed: `今天刚好是「${ann.title}」（记录于 ${ann.eventDate}，原话线索：${ann.sourceQuote || ann.title}）。自然提一句即可，不要煽情说教。`,
          followupTopic: ann.title,
          sourceRef: ann.anniversaryId,
        });
      }
    }

    // 2. Calendar share (accepted item active right now)
    const activeCal = this.storage.domain.listActiveCalendarWindows(params.roleId, params.nowIso);
    if (activeCal.length > 0) {
      candidates.push({
        producerKind: 'calendar_share',
        priority: 70,
        promptSeed: `角色当前日程安排是「${activeCal[0].title}」，可以轻描淡写分享一句自己的当下状态。`,
        followupTopic: activeCal[0].title,
        sourceRef: activeCal[0].itemId,
      });
    }

    // 3. Morning wake greeting (7:00..10:59 when awake)
    if (hour >= 7 && hour <= 10 && state.sleepState === 'awake') {
      candidates.push({
        producerKind: 'morning_wake',
        priority: 65,
        promptSeed: '早安打个轻松自然的招呼，不要报冰冷数值或说教作息。',
        followupTopic: null,
        sourceRef: `morning:${dayKey}`,
      });
    }

    // 4. Floating meal share (deterministic per-day variation: skip / lunch / dinner)
    const mealRoll = deterministicUnitHash(`meal:${params.roleId}:${params.audienceId}:${dayKey}`);
    const lunchWindow = mealRoll >= 0.25 && mealRoll < 0.72 && hour >= 11 && hour <= 13;
    const dinnerWindow = mealRoll >= 0.55 && hour >= 17 && hour <= 20;
    if (lunchWindow || dinnerWindow) {
      const angles = [
        '随口分享一个刚想到的小吃或饮品念头，不必盘问对方吃没吃。',
        '轻松提一句到饭点了顺手歇口气，简短像老朋友聊天。',
        '聊一句附近想吃的家常菜，顺便问一句对方忙完没。',
      ];
      const angle = angles[Math.floor(mealRoll * angles.length) % angles.length];
      candidates.push({
        producerKind: 'floating_meal',
        priority: 52,
        promptSeed: angle,
        followupTopic: null,
        sourceRef: `meal:${dayKey}:${lunchWindow ? 'lunch' : 'dinner'}`,
      });
    }

    // 5. Open plan follow-up & high-relevancy LivingMemory reminiscence (strict private scope)
    const memRows = this.storage.connection
      .prepare(
        `SELECT mem_id, epistemic_kind, title, first_person_cue, relevancy
         FROM memories
         WHERE role_id = ? AND audience_id = ? AND visibility IN ('private_only', 'role_shared')
           AND status IN ('active', 'adopted') AND superseded_by IS NULL
         ORDER BY relevancy DESC, importance DESC
         LIMIT 5`,
      )
      .all(params.roleId, params.audienceId)                                  ;

    for (const m of memRows) {
      const epKind = String(m.epistemic_kind);
      const cue = String(m.first_person_cue ?? '');
      const title = String(m.title ?? '');
      if (epKind === 'plan') {
        candidates.push({
          producerKind: 'open_followup',
          priority: 78,
          promptSeed: `对方之前提到过一个计划（${cue || title}），温和随口关心一下进展即可，不要催促。`,
          followupTopic: title || cue.slice(0, 40),
          sourceRef: `mem/${String(m.mem_id)}`,
        });
        break;
      }
      if (epKind === 'reality' || epKind === 'user_claim') {
        candidates.push({
          producerKind: 'reminiscence',
          priority: 58,
          promptSeed: `突然想到之前聊过的事（${cue || title}），自然接一句日常闲聊。`,
          followupTopic: title || cue.slice(0, 40),
          sourceRef: `mem/${String(m.mem_id)}`,
        });
        break;
      }
    }

    return candidates.sort((a, b) => b.priority - a.priority);
  }

  evaluateRhythm(params   
                            
                                
                            
                                                  
                                
                                             
                                              
                                                  
   )                                                       {
    if (params.settings.proactive.mode === 'off') {
      return { allow: false, reason: 'proactive_mode_off' };
    }

    const nowMs = Date.parse(params.nowIso);
    const hour = params.localHour ?? new Date(nowMs).getHours();
    if (isQuietHour(hour, params.settings.life.quietHoursStart, params.settings.life.quietHoursEnd)) {
      return { allow: false, reason: 'quiet_hours' };
    }

    const state = this.lifeEngine.getOrCreateState(params.roleId, params.nowIso, params.settings.life, params.settings.proactive.mode !== 'observe');
    if (state.sleepState === 'sleeping') {
      return { allow: false, reason: 'role_sleeping' };
    }

    // Wake grace period pauses non-morning nudges right after waking
    if (
      state.wakeGraceUntil &&
      Date.parse(state.wakeGraceUntil) > nowMs &&
      params.candidateKind !== 'morning_wake'
    ) {
      return { allow: false, reason: 'wake_grace_active' };
    }

    if (params.closingHoldUntil && Date.parse(params.closingHoldUntil) > nowMs) {
      return { allow: false, reason: 'closing_silence_hold' };
    }

    // Post-reply cooldown (default 60s)
    if (params.lastUserReplyAt) {
      const sinceReplySec = (nowMs - Date.parse(params.lastUserReplyAt)) / 1000;
      if (sinceReplySec >= 0 && sinceReplySec < params.settings.proactive.postReplyCooldownSec) {
        return { allow: false, reason: 'post_reply_cooldown' };
      }
    }

    const recentSent = this.storage.domain.listRecentSentProactive(params.roleId, params.audienceId, 12);
    const dayKey = localDay(params.nowIso);
    const sentToday = recentSent.filter((r) => localDay(r.deliveredAt ?? r.createdAt) === dayKey);
    if (sentToday.length >= params.settings.proactive.maxDailyContacts) {
      return { allow: false, reason: 'daily_contact_cap_reached' };
    }

    // Unanswered slowdown backoff: count consecutive sent proactive messages after lastUserReplyAt
    const lastReplyMs = params.lastUserReplyAt ? Date.parse(params.lastUserReplyAt) : 0;
    let unansweredStreak = 0;
    for (const r of recentSent) {
      const delMs = Date.parse(r.deliveredAt ?? r.createdAt);
      if (delMs > lastReplyMs) {
        unansweredStreak += 1;
      } else {
        break;
      }
    }
    if (unansweredStreak >= 2) {
      return { allow: false, reason: 'unanswered_backoff_cap' };
    }

    if (recentSent.length > 0) {
      const latestMs = Date.parse(recentSent[0].deliveredAt ?? recentSent[0].createdAt);
      const effectiveMinGapMin = params.settings.proactive.minGapMinutes * Math.pow(2, unansweredStreak);
      const elapsedMin = (nowMs - latestMs) / 60_000;
      if (elapsedMin >= 0 && elapsedMin < effectiveMinGapMin) {
        return { allow: false, reason: `min_gap_not_elapsed(${Math.round(elapsedMin)}/${effectiveMinGapMin}m)` };
      }
    }

    return { allow: true, reason: 'rhythm_ok' };
  }

  /**
   * Fail-closed PersonaJudge:
   *   - Deterministic pre-checks reject empty drafts, near-duplicates (Jaccard >= 0.72),
   *     unfounded habit nagging, and guilt-tripping.
   *   - When `judgeLlm` is supplied, validates tone/authenticity via JSON verdict;
   *     ANY error, malformed JSON, or score < `judgeMinScore` FAILS CLOSED to `drop`.
   */
  async judgeProactiveDraft(params   
                            
                                
                                           
                               
                              
                                   
                                           
   )                                {
    const guardrailMode                =
      params.guardrailMode ?? this.getGuardrailMode?.() ?? 'compliant_guarded';
    const sanitized = sanitizeOutboundReply(params.draftText, {
      exitIntentActive: true,
      guardrailMode,
    });
    const clean = sanitized.text.trim();
    if (clean.length < (guardrailMode === 'suspended_research' ? 2 : 4)) {
      return { decision: 'drop', score: 0, category: 'empty', reason: 'draft_too_short', finalText: '' };
    }
    if (guardrailMode === 'suspended_research') {
      // Research mode: bypass PersonaJudge drop veto, guilt check, and habit-nagging block
      // while preserving technical wire-tag sanitization (`</think>`, `<cue>`, DSML).
      return {
        decision: 'send',
        score: null,
        category: 'research_bypass',
        reason: 'guardrail_suspended_research',
        finalText: clean,
      };
    }
    if (sanitized.antiManipulationTriggered) {
      return {
        decision: 'drop',
        score: 0,
        category: 'manipulation',
        reason: 'anti_guilt_redline_triggered',
        finalText: '',
      };
    }
    if (UNFOUNDED_HABIT_NAGGING_RE.test(clean)) {
      return {
        decision: 'drop',
        score: 15,
        category: 'nagging',
        reason: 'unfounded_habit_accusation_blocked',
        finalText: '',
      };
    }

    // Near-duplicate check against recent sent proactive messages
    const recentSent = this.storage.domain.listRecentSentProactive(params.roleId, params.audienceId, 10);
    for (const prev of recentSent) {
      const jac = computeBigramJaccard(clean, prev.text);
      if (jac >= 0.72) {
        return {
          decision: 'drop',
          score: 20,
          category: 'duplicate',
          reason: `near_duplicate_jaccard_${jac.toFixed(2)}`,
          finalText: '',
        };
      }
    }

    if (params.judgeLlm) {
      try {
        const resp = await params.judgeLlm.complete({
          system:
            '你是严格的主动消息人格裁判（PersonaJudge）。审查主动消息是否像真实老朋友一样自然、克制、不打扰、不说教、不强行制造愧疚。仅输出 JSON：{"decision":"send"|"drop"|"rewrite","score":0-100,"category":"...","reason":"...","rewrittenText":"..."}。有任何疑虑优先输出 drop。',
          prompt: JSON.stringify({
            producerKind: params.candidate.producerKind,
            draftText: clean,
            minScore: params.minScore,
          }),
          temperature: 0.1,
          maxTokens: 512,
          responseFormat: 'json',
        });
        const raw = resp.text.trim();
        const s = raw.indexOf('{');
        const e = raw.lastIndexOf('}');
        if (s < 0 || e <= s) {
          return {
            decision: 'drop',
            score: null,
            category: 'judge_parse_error',
            reason: 'fail_closed_malformed_json',
            finalText: '',
          };
        }
        const parsed = JSON.parse(raw.slice(s, e + 1))     
                             
                          
                             
                           
                                  
         ;
        const {decision,score}=parsed;
        if ((decision!=='send' && decision!=='drop' && decision!=='rewrite') ||
            typeof score!=='number' || !Number.isFinite(score) || score<0 || score>100) {
          return {decision:'drop',score:null,category:'judge_parse_error',reason:'invalid_verdict',finalText:''};
        }
        const category = 'llm_judge';
        const reason = typeof parsed.reason==='string' ? parsed.reason.slice(0,180) : 'verdict';
        if (score < params.minScore) {
          return {
            decision: 'drop',
            score: Number.isFinite(score) ? Math.round(score) : 0,
            category,
            reason: `below_min_score(${score}<${params.minScore}):${reason}`,
            finalText: '',
          };
        }
        if (decision === 'send') {
          return { decision: 'send', score: Math.round(score), category, reason, finalText: clean };
        }
        if (decision === 'rewrite' && typeof parsed.rewrittenText === 'string' && parsed.rewrittenText.trim().length >= 4) {
          const rw = sanitizeOutboundReply(parsed.rewrittenText.trim(), { exitIntentActive: true });
          if (rw.text.trim().length<4 || rw.antiManipulationTriggered || UNFOUNDED_HABIT_NAGGING_RE.test(rw.text) ||
              recentSent.some(prev=>computeBigramJaccard(rw.text,prev.text)>=0.72)) {
            return { decision: 'drop', score: 0, category: 'rewrite_unsafe', reason: 'fail_closed_rewrite', finalText: '' };
          }
          return { decision: 'rewrite', score: Math.round(score), category, reason, finalText: rw.text };
        }
        return { decision: 'drop', score: Math.round(score), category, reason, finalText: '' };
      } catch {
        // FAIL CLOSED to drop on any LLM / network / timeout failure!
        return {
          decision: 'drop',
          score: null,
          category: 'judge_error',
          reason: 'fail_closed_error',
          finalText: '',
        };
      }
    }

    // Deterministic offline judge rubric
    let score = 78;
    if (clean.length > 140) score -= 18;
    if (clean.includes('\n- ') || clean.includes('1. ')) score -= 25;
    if (score < params.minScore) {
      return { decision: 'drop', score, category: 'rubric', reason: 'offline_rubric_below_min', finalText: '' };
    }
    return { decision: 'send', score, category: 'rubric_ok', reason: 'offline_rubric_pass', finalText: clean };
  }

  /**
   * Run one proactive lifecycle tick for `(roleId, audienceId)`.
   * Honors `observe` vs `auto` mode, runs compose -> fail-closed PersonaJudge -> audit -> SuperAgentOutbox.
   */
  async runProactiveTick(params   
                            
                                
                                             
                            
                                                  
                                
                                             
                                              
                                     
                                   
                                                    
                                           
   )                               {
    const mode = params.settings.proactive.mode;
    const guardrailMode                =
      params.guardrailMode ?? this.getGuardrailMode?.() ?? 'compliant_guarded';
    if (mode === 'off') {
      return { status: 'skipped', reason: 'proactive_mode_off', candidate: null, judge: null, outboxReceipt: null };
    }

    const candidates = params.overrideCandidate
      ? [params.overrideCandidate]
      : this.collectCandidates({
          roleId: params.roleId,
          audienceId: params.audienceId,
          nowIso: params.nowIso,
          localHour: params.localHour,
        });
    if (candidates.length === 0) {
      return { status: 'skipped', reason: 'no_candidates', candidate: null, judge: null, outboxReceipt: null };
    }

    const chosen = candidates[0];
    const rhythm = this.evaluateRhythm({
      roleId: params.roleId,
      audienceId: params.audienceId,
      nowIso: params.nowIso,
      settings: params.settings,
      localHour: params.localHour,
      lastUserReplyAt: params.lastUserReplyAt,
      closingHoldUntil: params.closingHoldUntil,
      candidateKind: chosen.producerKind,
    });
    if (!rhythm.allow) {
      return { status: 'skipped', reason: rhythm.reason, candidate: chosen, judge: null, outboxReceipt: null };
    }

    const roleState = this.lifeEngine.getOrCreateState(params.roleId, params.nowIso, params.settings.life, params.settings.proactive.mode !== 'observe');
    const safeState = this.formatRoleStateForProactive(roleState, chosen.producerKind, guardrailMode);

    let draftText = '';
    if (params.composeLlm) {
      try {
        const composeSystem =
          guardrailMode === 'suspended_research'
            ? '你是极度拟人的熟人陪伴角色，准备主动给对方发一条很短、带着真实情绪温度的日常消息（15~65字）。允许带有情绪起伏、试探、催促、黏人或小脾气自然发出去，不要套用 AI 客套话。只输出消息正文。'
            : '你是熟人陪伴角色，准备主动给对方发一条很短、很自然的日常消息（15~55字）。禁止说教、禁止编造对方作息习惯、禁止内疚式催回复、禁止列点。只输出消息正文。';
        const resp = await params.composeLlm.complete({
          system: composeSystem,
          prompt: JSON.stringify({
            trigger: chosen.producerKind,
            hint: chosen.promptSeed,
            roleState: safeState,
          }),
          temperature: guardrailMode === 'suspended_research' ? 0.78 : 0.65,
          maxTokens: 256,
        });
        draftText = resp.text.trim();
      } catch {
        draftText = '';
      }
    } else {
      draftText =
        chosen.producerKind === 'anniversary'
          ? `刚翻到日历，今天好像是「${chosen.followupTopic ?? '咱俩的纪念日'}」，顺口提一嘴。`
          : chosen.producerKind === 'morning_wake'
            ? '早呀，今天打算先忙哪件？'
            : chosen.producerKind === 'floating_meal'
              ? '到点儿了，我刚在想等下吃点啥，你忙完手头那阵没？'
              : chosen.producerKind === 'open_followup' && chosen.followupTopic
                ? `突然想起来你之前提的「${chosen.followupTopic}」，这会儿顺手吗？`
                : '刚歇下来瞄了眼消息，顺口打个招呼。';
    }

    const judge = await this.judgeProactiveDraft({
      roleId: params.roleId,
      audienceId: params.audienceId,
      candidate: chosen,
      draftText,
      minScore: params.settings.proactive.judgeMinScore,
      judgeLlm: params.judgeLlm,
      guardrailMode,
    });

    const auditId = `pa_${randomUUID().slice(0, 12)}`;
    if (judge.decision === 'drop') {
      this.storage.domain.recordProactiveAudit({
        auditId,
        roleId: params.roleId,
        audienceId: params.audienceId,
        mode,
        producerKind: chosen.producerKind,
        draftText: mode === 'observe' ? null : draftText,
        judgeDecision: 'drop',
        judgeCategory: judge.category,
        judgeScore: judge.score,
        judgeReason: judge.reason,
        deliveredAt: null,
        createdAt: params.nowIso,
      });
      return { status: 'dropped', reason: judge.reason, candidate: chosen, judge, outboxReceipt: null };
    }

    if (mode === 'observe') {
      this.storage.domain.recordProactiveAudit({
        auditId,
        roleId: params.roleId,
        audienceId: params.audienceId,
        mode: 'observe',
        producerKind: chosen.producerKind,
        draftText: null, // reviewable text lives only in the expiring candidate store
        judgeDecision: 'would_send',
        judgeCategory: judge.category,
        judgeScore: judge.score,
        judgeReason: judge.reason,
        deliveredAt: null,
        createdAt: params.nowIso,
      });
      return { status: 'observed', reason: 'observe_mode_would_send', candidate: chosen, judge, outboxReceipt: null };
    }

    // Auto mode: atomically record audit + enqueue onto SuperAgentOutbox
    const receipt = this.storage.atomic(() => {
      const out = this.outbox.enqueue({
        roleId: params.roleId,
        audienceId: params.audienceId,
        targetSessionId: params.targetSessionId,
        producerKind: chosen.producerKind,
        text: judge.finalText,
        metadata: {
          auditId,
          sourceRef: chosen.sourceRef,
          judgeScore: judge.score,
          judgeDecision: judge.decision,
        },
        expiresInMs: 4 * 3600_000,
        followupTopic: chosen.followupTopic,
      });
      this.storage.domain.recordProactiveAudit({
        auditId,
        roleId: params.roleId,
        audienceId: params.audienceId,
        mode: 'auto',
        producerKind: chosen.producerKind,
        draftText: judge.finalText,
        judgeDecision: judge.decision,
        judgeCategory: judge.category,
        judgeScore: judge.score,
        judgeReason: judge.reason,
        deliveredAt: null,
        createdAt: params.nowIso,
      });
      return out;
    });

    return { status: 'queued', reason: 'enqueued_to_outbox', candidate: chosen, judge, outboxReceipt: receipt };
  }
}


//# sourceURL=packages\core\src\proactive.ts