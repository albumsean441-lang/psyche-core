import { participationHint,                    } from './group-participation.js';
import { actionHint,                   } from './social-decision.js';
import { createHash, randomUUID } from 'node:crypto';
                                                                                  
import { PREFERENCES,                                  } from './turn-intent.js';

                                                                      
                                        
                                                                              
                                                                                       
                                                                             
                           
                                                                                       
                                      
  

const hash = (...parts          ) => createHash('sha256').update(JSON.stringify(parts)).digest('hex');
const bounds = (n        ) => Math.max(0, Math.min(3, n));
const keyOf = (s       ) => [s.roleId, s.audienceId, s.personId]         ;
const quietStyle = ()              => ({warmth:0, tension:0, candidate:false, replay:true});
const RECEIPT_WINDOW = 600_000;

export function turnTone(input   
                              
                                                                              
                                                                         
 ) {
  const {group,addressed,intent,style,conflict,calm}=input;
  if (addressed && intent.toneComplaint) {
    return style?.tone ?? '认真回应语气反馈，必要时直接重说本意，不辩解、不怪群友。';
  }
  const guide = input.socialAction ? actionHint[input.socialAction] : '';
  if (group && !addressed && input.participation && (input.participation === 'repair' ||
      (input.participation === 'company' && !conflict) || (!calm && !conflict))) {
    return participationHint[input.participation] + guide + '一句就够，不评人、不猜动机。没有贴切的话就调用 group_skip。';
  }
  if (conflict) return '[实时情绪与关系动力学] ' + conflict;
  if (style?.tone && (intent.preference?.key === 'noTeasing' ||
      (style.tension >= 0.75 && !intent.restrained))) return style.tone;
  if (intent.speculate) return '只谈能确定的言行。没法知道别人的想法就直说，别猜动机、给人下评语或打趣。';
  if (calm) return (input.socialAction === 'inform' ? guide : '') + '先回应眼前的事，纠正就直接改。别打趣、反问、品评人或替人猜心思。';
  if (!group) return;
  if (!addressed) return guide + '只接当前发言者的问题或分享。别把其他人的话或图片算到他头上，不评人、不猜动机。如果只是评价、附和或凑笑点，调用 group_skip。';
  return '回应对方问的事。无需点评人或猜动机。对方明确邀你开玩笑时，笑点放在事情上。';
}

/** A transient relationship state, separate from the role's shared energy and schedule. */
export function nextAffect(previous                                , elapsedMs        ,
  intent            , friction         ) {
  const minutes = Math.max(0, elapsedMs) / 60_000;
  const warmth = previous.warmth * 2 ** (-minutes / 90);
  const tension = previous.tension * 2 ** (-minutes / 120);
  const hurt = friction || (intent.hostile && !intent.quiet);
  return {
    warmth: bounds(warmth + (hurt ? -0.5 : intent.confirmed || intent.repair ? 0.5 : 0)),
    tension: bounds(tension + (hurt ? 1 : intent.repair ? -Math.min(1, tension * 0.35) : 0)),
  };
}

export class GroupSocialHabitService {
                   storage                  ;
                   issued = new Map                ();
  constructor(storage                  ) { this.storage = storage; }

  /** Called only on an identified, directly addressed, admitted human turn. */
  issueEvidence(source        )         {
    const token = randomUUID();
    this.issued.set(token, source);
    if (this.issued.size > 512) this.issued.delete(this.issued.keys().next().value );
    return token;
  }

  /** Consume a single, scope-bound approval. Content comes exclusively from the original turn. */
  learnHabit(input   
                                                                                                 
                               
   )                       {
    const [token] = input.evidenceHandles;
    const evidence = this.issued.get(token);
    const now = Date.parse(input.nowIso);
    if (input.evidenceHandles.length !== 1 || !evidence || !evidence.personId ||
        input.roleId !== evidence.roleId || input.audienceId !== evidence.audienceId ||
        input.memberHandle !== evidence.personId || !Number.isFinite(now) ||
        Math.abs(now - evidence.nowMs) > 120_000) throw new Error('Invalid or expired personal habit evidence');
    this.issued.delete(token);
    const pref = evidence.intent.preference;
    if (!pref || input.mode === 'off') return null;
    const scope = keyOf(evidence);
    const db = this.storage.connection;
    const tag = 'speaker.v1.' + pref.key;
    const old = db.prepare(`SELECT habit_id, evidence_handles_json, status, created_at, negative_receipts, positive_receipts
      FROM group_habits WHERE role_id=? AND audience_id=? AND member_handle=? AND label=?
      AND status!='RETIRED' LIMIT 1`).get(...scope,tag)     
                                                                                            
                                                             
                   ;
    if (pref.revoke) {
      if (old) {
        db.prepare("UPDATE group_habits SET status='RETIRED',updated_at=? WHERE habit_id=?").run(input.nowIso,old.habit_id);
        db.prepare('DELETE FROM group_habit_attempts WHERE habit_id=?').run(old.habit_id);
      }
      return null;
    }
    const proofs           = old ? JSON.parse(old.evidence_handles_json) : [];
    const proof = hash(...scope, evidence.eventKey);
    if (proofs.includes(proof)) return null;
    proofs.push(proof);
    const blocked = old && old.negative_receipts >= 2 && old.negative_receipts > old.positive_receipts;
    const active = !blocked && input.mode === 'apply' && proofs.length >= 2;
    const row                = {
      habitId: old?.habit_id ?? 'ghb_' + randomUUID(), roleId:input.roleId, audienceId:input.audienceId,
      label:tag, situation:PREFERENCES[pref.key].label, action:PREFERENCES[pref.key].directive,
      boundaries:'本人直接表达，仅限本群和本人', cuesJson:'[]', evidenceHandlesJson:JSON.stringify(proofs.slice(-12)),
      memberHandle:input.memberHandle, positiveReceipts:old?.positive_receipts ?? 0, neutralReceipts:0,
      negativeReceipts:old?.negative_receipts ?? 0, status:active?'ACTIVE':'PAUSED',
      createdAt:old?.created_at ?? input.nowIso, updatedAt:input.nowIso,
    };
    this.storage.domain.upsertGroupHabit(row);
    return row;
  }

  observe(s           
                                                                            
                                                                
   )              {
    const now = Date.parse(s.nowIso);
    if (!s.personId || !s.eventKey || !Number.isFinite(now)) return quietStyle();
    return this.storage.transaction(db => {
      const scope = keyOf(s);
      const previous = db.prepare('SELECT * FROM speaker_interaction_state WHERE role_id=? AND audience_id=? AND person_id=?')
        .get(...scope)                     ;
      const seen           = previous ? JSON.parse(previous.recent_keys) : [];
      const key = hash(...scope,s.eventKey);
      if ((previous && previous.last_ms > now) || seen.includes(key)) {
        if (s.token) this.issued.delete(s.token);
        return quietStyle();
      }
      const state = nextAffect(previous ?? {warmth:0,tension:0}, now - (previous?.last_ms ?? now),
        s.intent,s.friction);
      // A correction concerns our wording, not the member's disposition.
      if (s.direct && s.intent.toneComplaint) state.tension = Math.max(1, state.tension);
      db.prepare(`INSERT INTO speaker_interaction_state(role_id,audience_id,person_id,last_ms,warmth,tension,recent_keys)
        VALUES(?,?,?,?,?,?,?) ON CONFLICT(role_id,audience_id,person_id) DO UPDATE SET
        last_ms=excluded.last_ms,warmth=excluded.warmth,tension=excluded.tension,recent_keys=excluded.recent_keys`)
        .run(...scope,now,state.warmth,state.tension,JSON.stringify([...seen,key].slice(-32)));
      const style              = {...state,candidate:false,replay:false};
      if (s.direct && state.tension >= 0.75) {
        style.tone = '对这位发言人保持平和，先回应当前内容，避免打趣或翻旧账。';
      } else if (s.direct && state.warmth >= 1) {
        style.tone = '对这位发言人可以自然亲切些，仍尊重对方的边界。';
      }
      if (s.direct && s.intent.preference?.key === 'noTeasing' && !s.intent.preference.revoke) {
        style.tone = PREFERENCES.noTeasing.directive;
      } else if (s.direct && s.intent.toneComplaint) {
        style.tone = '对方在指出你的语气。简短接纳，必要时直白重说原意。别辩解、猜对方心理、怪群友带坏、反问或补笑话。';
      }
      if (!s.group || !s.direct || s.mode === 'off') return style;
      const source = s.token && this.issued.get(s.token);
      if (source && source.eventKey === s.eventKey && source.intent === s.intent &&
          Math.abs(now-source.nowMs) <= 120_000) {
        const changed = this.learnHabit({roleId:s.roleId,audienceId:s.audienceId,memberHandle:s.personId,
          evidenceHandles:[s.token ],nowIso:s.nowIso,mode:s.mode});
        style.candidate = changed?.status === 'PAUSED';
      }
      if (s.mode !== 'apply' || s.intent.preference || s.intent.feedback) return style;
      const active = db.prepare(`SELECT habit_id,label FROM group_habits WHERE role_id=? AND audience_id=?
        AND member_handle=? AND status='ACTIVE' AND label IN ('speaker.v1.noTeasing','speaker.v1.concise','speaker.v1.noQuestions')
        ORDER BY (label='speaker.v1.noTeasing') DESC, updated_at DESC LIMIT 1`).get(...scope)   
                                                  ;
      if (active) {
        style.habitId = active.habit_id;
        style.directive = PREFERENCES[active.label.slice('speaker.v1.'.length)              ].directive;
      }
      return style;
    });
  }

  // Register only after the matching cue was emitted and the whole reply really arrived.
  delivered(scope       , habitId        , ids                   , sent        ) {
    if (!ids.length || !Number.isFinite(sent)) return;
    this.storage.connection.prepare(`INSERT INTO group_habit_attempts(role_id,audience_id,person_id,habit_id,sent_ms,receipt_hashes)
      SELECT role_id,audience_id,member_handle,habit_id,?,? FROM group_habits
      WHERE role_id=? AND audience_id=? AND member_handle=? AND habit_id=? AND status='ACTIVE'
      ON CONFLICT(role_id,audience_id,person_id) DO UPDATE SET habit_id=excluded.habit_id,
      sent_ms=excluded.sent_ms,receipt_hashes=excluded.receipt_hashes WHERE excluded.sent_ms>sent_ms`)
      .run(sent,JSON.stringify(ids.filter(Boolean).slice(-32).map(id=>hash(id))),...keyOf(scope),habitId);
  }

  feedback(scope       , intent            , quote        , nowIso        ) {
    if (!intent.feedback || !quote) return false;
    const outcome = intent.feedback;
    return this.storage.transaction(db => {
      const p = keyOf(scope);
      const trial = db.prepare('SELECT * FROM group_habit_attempts WHERE role_id=? AND audience_id=? AND person_id=?')
        .get(...p)                       ;
      const age = Date.parse(nowIso) - (trial?.sent_ms ?? 0);
      if (!trial || !(age > 0 && age <= RECEIPT_WINDOW) || !JSON.parse(trial.receipt_hashes).includes(hash(quote))) return false;
      db.prepare('DELETE FROM group_habit_attempts WHERE role_id=? AND audience_id=? AND person_id=?').run(...p);
      this.storage.domain.recordGroupHabitFeedback(trial.habit_id,outcome,nowIso);
      db.prepare(`UPDATE group_habits SET status='PAUSED' WHERE habit_id=? AND status='ACTIVE'
        AND negative_receipts >= 2 AND negative_receipts > positive_receipts`).run(trial.habit_id);
      return true;
    });
  }

  listActive(roleId        , audienceId        )                  {
    return this.storage.domain.listGroupHabits(roleId, audienceId, true);
  }
}


//# sourceURL=packages\core\src\speaker-style.ts