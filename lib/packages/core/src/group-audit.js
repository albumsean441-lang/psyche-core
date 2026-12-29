import { createHash } from 'node:crypto';
                                                                   
                                                                   
                                                         

                                                                    
const labels = ['open_group_hook','implicit_question_or_problem','related_group_followup',
  'confirmed_conversation_followup','substantive_group_context','engaging_topic','open_question_or_help'];

// Audit only a real decision to admit an unsolicited turn, before DSH gets it.
// Classifier reasons may contain arbitrary text. Store only a known category.
export function auditAdmission(storage                 , scope      , event       , at       ,
  decision                         , term        , reserve        ) {
  const keys=[scope.roleId,scope.audienceId,scope.sessionId];
  const id=createHash('sha256').update(JSON.stringify([...keys,event])).digest('hex');
  const detail={
    backend:decision.backend, fallback:decision.fallbackUsed, failure:decision.classifierFailure,
    purpose:term ? 'term' : decision.participation ?? labels.find(k=>decision.reason.includes(k)) ?? 'threshold',
    strategy:decision.social?.strategy, metrics:decision.social?.metrics, samples:decision.social?.samples,
    learned:decision.social?.learned, corroborated:decision.social?.corroborated, reserve,
  };
  storage.atomic(()=>{
    storage.connection.prepare('INSERT OR IGNORE INTO group_admission_audit '+
      '(admission_id,role_id,audience_id,session_id,admitted_at,score,threshold,decision_json) VALUES (?,?,?,?,?,?,?,?)')
      .run(id,...keys,at,decision.unscored ? null : decision.score,decision.threshold,JSON.stringify(detail));
    storage.connection.prepare('DELETE FROM group_admission_audit WHERE rowid IN ('+
      'SELECT rowid FROM group_admission_audit WHERE role_id=? AND audience_id=? AND session_id=? '+
      'ORDER BY admitted_at DESC,rowid DESC LIMIT -1 OFFSET 100)').run(...keys);
  });
  return id;
}

                                                                     
export function advanceAdmission(storage                 , id                 , stage      ,
  extra                                                           ) {
  if(!id) return;
  // A late duplicate generation or silence signal may not replace a receipt.
  storage.connection.prepare('UPDATE group_admission_audit SET stage=?,trimmed=max(trimmed,?),'+
    'action=coalesce(?,action), receipt_id=? WHERE admission_id=? AND '+
    "(stage='admitted' OR (stage='drafted' AND ?!='drafted') OR (stage='silent' AND ?='withheld'))")
    .run(stage,extra?.trimmed?1:0,extra?.action??null,extra?.receipt??null,id,stage,stage);
}

function parse(value        ) {
  try { const parsed=JSON.parse(String(value)); return parsed && typeof parsed==='object' ? parsed : {}; }
  catch { return {}; }
}

export function groupAdmissionView(storage                 , scope      , sessionOnly        ) {
  const rows=storage.connection.prepare(`
    SELECT a.*,o.outcome_code,o.notes_json
    FROM group_admission_audit a LEFT JOIN channel_observations o
      ON a.receipt_id=o.obs_id AND a.role_id=o.role_id AND a.audience_id=o.audience_id AND a.session_id=o.session_id
    WHERE a.role_id=? AND a.audience_id=? AND (? IS NULL OR a.session_id=?)
    ORDER BY a.admitted_at DESC,a.rowid DESC LIMIT 100`).all(
      scope.roleId,scope.audienceId,sessionOnly?scope.sessionId:null,scope.sessionId);
  const counts={admitted:0,drafted:0,silent:0,withheld:0,dry_run:0,local:0,delivered:0,interrupted:0,failed:0,unknown:0};
  let trimmed=0;
  const items=rows.map(r=>{
    const d=parse(r.decision_json), n=parse(r.notes_json);
    const receipt=r.stage==='receipt' && n.source==='companion_bridge_v1' && n.actKind==='interjection' && n.deliveryMode==='external' &&
      n.admissionId===r.admission_id && typeof n.generationTraceId==='string' && !!n.generationTraceId;
    const full=receipt && r.outcome_code==='DELIVERED_OK' && n.interrupted===false &&
      Number.isSafeInteger(n.deliveredCount) && n.deliveredCount>0 && n.deliveredCount===n.totalCount;
    const status                    =full?'delivered':receipt
      ? r.outcome_code==='DELIVERED_INTERRUPTED' || n.interrupted ? 'interrupted'
        : r.outcome_code==='DELIVERED_OK' ? 'unknown':'failed'
      : ['admitted','drafted','silent','withheld','dry_run','local'].includes(String(r.stage))
        ? r.stage                       :'unknown';
    counts[status]++;
    if(r.trimmed) trimmed++;
    const here=r.session_id===scope.sessionId;
    const label=full && !n.groupOnly && (n.alignmentEvidence?.label ?? n.actionResponse?.label);
    return {
      at:r.admitted_at, score:r.score, threshold:r.threshold, status, trimmed:!!r.trimmed,
      backend:d.backend, fallback:d.fallback, failure:d.failure, purpose:d.purpose, strategy:d.strategy,
      metrics:d.metrics, samples:d.samples, learned:d.learned, corroborated:d.corroborated, reserve:d.reserve,
      action:r.action, here,
      ...(receipt && {sent:n.deliveredCount,total:n.totalCount,code:r.outcome_code}),
      ...(full && here && typeof n.planId==='string' && {planId:n.planId}),
      ...(['positive','negative','confirmed','corrected'].includes(label) && {feedback:label}),
    };
  });
  return {total:items.length,counts,trimmed,items:items.slice(0,12)};
}


//# sourceURL=packages\core\src\group-audit.ts