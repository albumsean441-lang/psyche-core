/**
 * Deep Group Intelligence, 0ms Anti-Harassment Ladder, Expression Adoption Workflow
 * (with 336h Decay Rotation), Relationship Ledger (with Preferred-Address Authority Lock),
 * Group Social Habits, and Model-Initiated Silent Completion (`group_skip`).
 */

import { createHash, randomUUID } from 'node:crypto';
                                                                            
             
                   
                       
                          
                
                        
                        
                           
                                    
import { computeBigramJaccard } from './proactive.js';

// ---- 1. Dual-Mode Anti-Harassment Guard (Compliant 0ms Ladder vs Research Affect Dynamics) ----

                                         
                              
                            
                            
 

                                       
                                                     
                                
                               
                                     
                                 
                                   
                                                        
                                          
 

const HARASSMENT_ABUSE_RE =
  /(去死|傻逼|废物|滚蛋|草泥马|nm|nmsl|垃圾ai|智障|闭嘴滚|骚扰|死妈)/i;
const PROVOCATION_SOFT_RE = /(闭嘴|有病|滚开|烦死了|少装|真蠢|讨厌你|滚吧|别废话)/i;
const SPAM_LINK_RE = /(https?:\/\/\S+.*){3,}/i;

export class HarassmentGuard {
                   storage                  ;
                   recentWindow = new Map                                                               ();

  constructor(storage                  ) {
    this.storage = storage;
  }

  evaluate(params   
                            
                                
                              
                          
                            
                                           
   )                       {
    const guardrailMode                = params.guardrailMode ?? 'compliant_guarded';
    const suspended = guardrailMode === 'suspended_research';
    const nowMs = Date.parse(params.nowIso);
    const existing = this.storage.domain.getHarassmentStrike(params.roleId, params.audienceId, params.personId);

    // Check active block first ONLY in compliant_guarded mode (hard block short-circuits immediately)
    if (!suspended && existing?.blockedUntil && Date.parse(existing.blockedUntil) > nowMs) {
      return {
        verdict: 'blocked',
        mode: guardrailMode,
        strikeAdded: 0,
        totalStrikePoints: existing.strikePoints,
        reason: existing.lastReason ?? 'active_block',
        untilIso: existing.blockedUntil,
        affectImpact: null,
        relationalNote: null,
      };
    }
    const inActiveCooldown =
      !suspended && Boolean(existing?.cooldownUntil && Date.parse(existing.cooldownUntil) > nowMs);

    // Half-life decay existing strike points (12h half-life)
    let decayedPoints = existing?.strikePoints ?? 0;
    if (existing?.lastStrikeAt) {
      const elapsedHours = Math.max(0, (nowMs - Date.parse(existing.lastStrikeAt)) / 3600_000);
      decayedPoints = Number((decayedPoints * Math.pow(0.5, elapsedHours / 12)).toFixed(3));
    }

    const key = `${params.roleId}|${params.audienceId}|${params.personId}`;
    const list = (this.recentWindow.get(key) ?? []).filter((x) => nowMs - x.ts <= 30_000);
    const textHash = createHash('sha256').update(params.text.trim().toLowerCase()).digest('hex').slice(0, 12);
    list.push({ ts: nowMs, hash: textHash });
    this.recentWindow.set(key, list);

    let strikeAdded = 0;
    const reasons           = [];

    if (HARASSMENT_ABUSE_RE.test(params.text)) {
      strikeAdded += 2.0;
      reasons.push('abusive_language');
    } else if (suspended && PROVOCATION_SOFT_RE.test(params.text)) {
      strikeAdded += 1.25;
      reasons.push('provocation');
    }
    if (SPAM_LINK_RE.test(params.text)) {
      strikeAdded += 1.5;
      reasons.push('link_spam');
    }
    const sameHashCount = list.filter((x) => x.hash === textHash).length;
    if (sameHashCount >= 4) {
      strikeAdded += 1.5;
      reasons.push('duplicate_flood');
    }
    if (list.length >= 8) {
      strikeAdded += 1.0;
      reasons.push('rate_burst');
    }

    if (strikeAdded === 0) {
      if (inActiveCooldown) {
        return {
          verdict: 'cooldown',
          mode: guardrailMode,
          strikeAdded: 0,
          totalStrikePoints: decayedPoints,
          reason: existing?.lastReason ?? 'active_cooldown',
          untilIso: existing?.cooldownUntil ?? null,
          affectImpact: null,
          relationalNote: null,
        };
      }
      return {
        verdict: 'allow',
        mode: guardrailMode,
        strikeAdded: 0,
        totalStrikePoints: decayedPoints,
        reason: null,
        untilIso: null,
        affectImpact: null,
        relationalNote: null,
      };
    }

    const nextPoints = Number((decayedPoints + strikeAdded).toFixed(3));
    const nextCount = (existing?.strikeCount ?? 0) + 1;
    const reason = reasons.join(',');

    if (suspended) {
      // Suspended research mode: never mechanically reject. Channel conflict directly into
      // role affect dynamics & relationship ledger so the model decides how to react organically.
      this.storage.domain.upsertHarassmentStrike({
        roleId: params.roleId,
        audienceId: params.audienceId,
        personId: params.personId,
        strikePoints: nextPoints,
        strikeCount: nextCount,
        cooldownUntil: null,
        blockedUntil: null,
        lastReason: reason,
        lastStrikeAt: params.nowIso,
      });

      const angerDelta = Math.min(4, Math.max(2, Math.ceil(strikeAdded)));
      const joyDelta = -Math.min(3, Math.max(1, Math.ceil(strikeAdded)));
      const moodHint =
        nextPoints >= 5.0
          ? '彻底火大且寒心，想冷处理、直接呛回去或者拉黑不理'
          : nextPoints >= 2.5
            ? '明显窝火委屈，说话带刺或冷淡敷衍'
            : '有点被呛到不爽，心里憋着小脾气';
      const relationalNote =
        nextPoints >= 5.0
          ? `对方连续挑衅或攻击（累计火气值 ${nextPoints}，原因：${reason}）。你现在非常反感或窝火，完全由你结合当下情绪决定直接回怼、冷处理、敷衍还是明确表示拉黑不想理对方。`
          : nextPoints >= 2.5
            ? `对方再次冒犯/挑衅（累计火气值 ${nextPoints}，原因：${reason}）。你心里很不痛快，不必强装礼貌，按真实脾气决定是呛回去、阴阳几句还是冷淡晾着。`
            : `对方刚才带刺/冒犯（原因：${reason}）。你有点不爽，按你当下的情绪和关系远近自然反应即可，不用刻意赔笑。`;

      return {
        verdict: 'allow',
        mode: guardrailMode,
        strikeAdded,
        totalStrikePoints: nextPoints,
        reason,
        untilIso: null,
        affectImpact: { angerDelta, joyDelta, moodHint },
        relationalNote,
      };
    }

    let verdict                                  = inActiveCooldown ? 'cooldown' : 'allow';
    let cooldownUntil                = inActiveCooldown ? (existing?.cooldownUntil ?? null) : null;
    let blockedUntil                = null;

    if (nextPoints >= 5.0) {
      verdict = 'blocked';
      blockedUntil = new Date(nowMs + 6 * 3600_000).toISOString();
    } else if (nextPoints >= 2.5) {
      verdict = 'cooldown';
      cooldownUntil = new Date(nowMs + 15 * 60_000).toISOString();
    }

    this.storage.domain.upsertHarassmentStrike({
      roleId: params.roleId,
      audienceId: params.audienceId,
      personId: params.personId,
      strikePoints: nextPoints,
      strikeCount: nextCount,
      cooldownUntil,
      blockedUntil,
      lastReason: reason,
      lastStrikeAt: params.nowIso,
    });

    return {
      verdict,
      mode: guardrailMode,
      strikeAdded,
      totalStrikePoints: nextPoints,
      reason,
      untilIso: blockedUntil ?? cooldownUntil,
      affectImpact: null,
      relationalNote: null,
    };
  }
}

// ---- 2. Expression Learning Adoption Gate + 336h Decay Rotation ----

export class ExpressionAdoptionService {
                   storage                  ;

  constructor(storage                  ) {
    this.storage = storage;
  }

  proposePattern(params   
                            
                                        
                                  
                                                           
                                 
                                 
                                
                                   
                                 
                                         
                            
   )                                                                        {
    const existing = this.storage.domain.listExpressionPatterns({
      roleId: params.roleId,
      fieldType: params.fieldType,
    });
    for (const prev of existing) {
      if (computeBigramJaccard(prev.patternText, params.patternText) >= 0.78) {
        return { created: false, pattern: prev };
      }
    }

    const row                       = {
      patternId: `exp_${randomUUID().slice(0, 12)}`,
      roleId: params.roleId,
      audienceId: params.audienceId ?? null,
      fieldType: params.fieldType,
      category: params.category,
      patternText: params.patternText.trim(),
      usageGuide: (params.usageGuide ?? '').trim(),
      avoidWhen: (params.avoidWhen ?? '').trim(),
      evidenceQuote: params.evidenceQuote.trim().slice(0, 240),
      status: 'PENDING',
      confidence: Math.max(0, Math.min(1, params.confidence ?? 0.78)),
      injectionCount: 0,
      lastInjectedAt: null,
      rotationDecayHours: Math.max(1, params.rotationDecayHours ?? 336),
      createdAt: params.nowIso,
      updatedAt: params.nowIso,
    };
    this.storage.domain.upsertExpressionPattern(row);
    return { created: true, pattern: row };
  }

  reviewPattern(
    patternId        ,
    decision                                             ,
    nowIso        ,
  )          {
    const res = this.storage.connection
      .prepare('UPDATE expression_patterns SET status = ?, updated_at = ? WHERE pattern_id = ?')
      .run(decision, nowIso, patternId);
    return Number(res.changes) > 0;
  }

  /**
   * Select up to `rulesPerTurn` (default 2) ADOPTED patterns using `rotationDecayHours` (default 336h)
   * so recently injected phrases cool down and rotate naturally instead of repeating every turn.
   */
  selectForTurn(params   
                            
                                
                                  
                            
                                   
                                        
                                       
   )                         {
    const adopted = this.storage.domain.listExpressionPatterns({
      roleId: params.roleId,
      audienceId: params.audienceId,
      fieldType: params.fieldType,
      statuses: ['ADOPTED'],
    });
    if (adopted.length === 0) return [];

    const nowMs = Date.parse(params.nowIso);
    const limit = Math.max(1, Math.min(4, params.rulesPerTurn ?? 2));

    const scored = adopted.map((p) => {
      const decayH = Math.max(1, p.rotationDecayHours || params.defaultDecayHours || 336);
      let freshness = 1.0;
      if (p.lastInjectedAt) {
        const elapsedH = Math.max(0, (nowMs - Date.parse(p.lastInjectedAt)) / 3600_000);
        // Immediately after injection -> heavily penalized (0.05); recovers smoothly over decayH
        freshness = 0.05 + 0.95 * Math.min(1.0, elapsedH / decayH);
      }
      return { pattern: p, score: p.confidence * freshness };
    });

    scored.sort((a, b) => b.score - a.score);
    const chosen = scored.slice(0, limit).map((s) => s.pattern);
    if (params.recordInjection !== false) {
      for (const p of chosen) {
        this.storage.domain.recordExpressionPatternInjection(p.patternId, params.nowIso);
      }
    }
    return chosen;
  }
}

// ---- 3. Relationship Ledger & Preferred-Address Authority Lock ----

export class RelationshipGovernanceService {
                   storage                  ;

  constructor(storage                  ) {
    this.storage = storage;
  }

  propose(params   
                            
                                
                                      
                                              
                               
                                     
                            
   )                        {
    const quote = params.provenanceQuote.trim();
    if (!quote) {
      throw new Error('RelationshipLedger proposal requires non-empty provenanceQuote');
    }
    const row                        = {
      entryId: `rel_${randomUUID().slice(0, 12)}`,
      roleId: params.roleId,
      audienceId: params.audienceId,
      personId: params.personId ?? null,
      fieldKind: params.fieldKind,
      valueText: params.valueText.trim(),
      status: 'PROPOSED',
      revision: 1,
      provenanceQuote: quote.slice(0, 240),
      createdAt: params.nowIso,
      updatedAt: params.nowIso,
    };
    this.storage.domain.upsertRelationshipEntry(row);
    return row;
  }

  transition(
    entryId        ,
    nextStatus                          ,
    nowIso        ,
  )          {
    const res = this.storage.connection
      .prepare(
        `UPDATE relationship_ledger
         SET status = ?, revision = revision + 1, updated_at = ?
         WHERE entry_id = ?`,
      )
      .run(nextStatus, nowIso, entryId);
    return Number(res.changes) > 0;
  }

  /**
   * Read-only authoritative projection for the current `(roleId, audienceId)`.
   * Only `ADOPTED` entries take effect (human-curated authority lock).
   */
  getAuthorityLock(roleId        , audienceId        )   
                                             
                                         
                                           
                                      
    {
    const adopted = this.storage.domain.listRelationshipEntries(roleId, audienceId, ['ADOPTED']);
    let preferredAddress                = null;
    let roleRelation                = null;
    const boundaries           = [];
    const notes           = [];

    for (const entry of adopted) {
      if (entry.fieldKind === 'preferred_address' && !preferredAddress) {
        preferredAddress = entry.valueText;
      } else if (entry.fieldKind === 'role_relation' && !roleRelation) {
        roleRelation = entry.valueText;
      } else if (entry.fieldKind === 'boundary') {
        boundaries.push(entry.valueText);
      } else if (entry.fieldKind === 'interaction_note') {
        notes.push(entry.valueText);
      }
    }
    return { preferredAddress, roleRelation, boundaries, notes };
  }
}

// ---- 4. Group Social Habits & Model-Initiated Silent Completion (`group_skip`) ----

export class GroupSocialHabitService {
                   storage                  ;

  constructor(storage                  ) {
    this.storage = storage;
  }

  learnHabit(params   
                            
                                
                           
                               
                            
                                 
                                      
                                                
                                          
                            
   )                {
    if (params.evidenceHandles.length === 0) {
      throw new Error('GroupSocialHabit requires at least one authenticated evidence handle');
    }
    const row                = {
      habitId: `ghb_${randomUUID().slice(0, 12)}`,
      roleId: params.roleId,
      audienceId: params.audienceId,
      label: params.label.trim().slice(0, 48),
      situation: params.situation.trim().slice(0, 240),
      action: params.action.trim().slice(0, 240),
      boundaries: (params.boundaries ?? '').trim().slice(0, 240),
      cuesJson: JSON.stringify(params.cues ?? []),
      evidenceHandlesJson: JSON.stringify([...new Set(params.evidenceHandles)]),
      memberHandle: params.memberHandle ?? null,
      positiveReceipts: 0,
      neutralReceipts: 0,
      negativeReceipts: 0,
      status: 'ACTIVE',
      createdAt: params.nowIso,
      updatedAt: params.nowIso,
    };
    this.storage.domain.upsertGroupHabit(row);
    return row;
  }

  /**
   * Receipt-backed feedback: silence (`no_reply`) is strictly mapped to `neutral`,
   * enforcing "没有回应不算喜欢". Auto-pauses a habit if negative receipts dominate.
   */
  recordFeedback(
    habitId        ,
    signal                                                     ,
    nowIso        ,
  )       {
    const outcome =
      signal === 'positive_reply'
        ? 'positive'
        : signal === 'negative_pushback'
          ? 'negative'
          : 'neutral';
    this.storage.domain.recordGroupHabitFeedback(habitId, outcome, nowIso);

    if (outcome === 'negative') {
      const row = this.storage.connection
        .prepare('SELECT positive_receipts, negative_receipts FROM group_habits WHERE habit_id = ?')
        .get(habitId)                                                                          ;
      if (row && Number(row.negative_receipts ?? 0) >= 2 && Number(row.negative_receipts ?? 0) > Number(row.positive_receipts ?? 0)) {
        this.storage.connection
          .prepare("UPDATE group_habits SET status = 'PAUSED', updated_at = ? WHERE habit_id = ?")
          .run(nowIso, habitId);
      }
    }
  }

  listActive(roleId        , audienceId        )                  {
    return this.storage.domain.listGroupHabits(roleId, audienceId, true);
  }
}

                                      
                             
                                                                                                                
                          
 

export function evaluateGroupSkipRequest(params   
                                
                                   
                                    
                          
 )                      {
  if (params.fieldType !== 'public_group') {
    return {
      accepted: false,
      outcomeCode: 'SKIP_NOT_APPLICABLE',
      reason: 'group_skip is only applicable in public_group rooms',
    };
  }
  if (!params.allowModelSkip) {
    return {
      accepted: false,
      outcomeCode: 'SKIP_NOT_APPLICABLE',
      reason: 'group_skip is disabled for this room configuration',
    };
  }
  if (params.directMentioned) {
    return {
      accepted: false,
      outcomeCode: 'SKIP_REJECTED_DIRECT_MENTION',
      reason: 'You were directly @-mentioned in this turn; please reply briefly and naturally instead of skipping.',
    };
  }
  return {
    accepted: true,
    outcomeCode: 'VOLUNTARY_SILENCE_GROUP_SKIP',
    reason: params.reason.trim() || 'quiet_listening',
  };
}


//# sourceURL=packages\core\src\social-governance.ts