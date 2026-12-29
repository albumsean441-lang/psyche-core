                                                                   

const kinds=['anniversary','morning_wake','floating_meal','calendar_share','reminiscence','open_followup'];
const reviews=['research_bypass','empty','manipulation','nagging','duplicate','rewrite_unsafe',
  'judge_parse_error','judge_error','rubric','rubric_ok','llm_judge'];
const outboxStates=['pending','cancelled','expired','channel_gone','channel_ignored']         ;
                                                                             

function delivery(status        , mode        , at        )          {
  if (status==='sent') return mode==='external' && Number.isFinite(Date.parse(String(at))) ? 'delivered':'unverified';
  if (status==='channel_ignored' && (mode==='dry_run' || mode==='unverified')) return mode;
  return outboxStates.find(k=>k===status) ?? 'unverified';
}

// Independent windows: several candidates may never enter the outbox and
// manual tests or background tasks need not originate in a persona review.
export function contactAuditView(storage                 , role       , room       ) {
  const db=storage.connection;
  const audited=db.prepare(`WITH a AS (
      SELECT * FROM proactive_audit WHERE role_id=? AND audience_id=? ORDER BY created_at DESC,rowid DESC LIMIT 100
    ), links AS (
      SELECT CASE WHEN json_valid(metadata_json) THEN json_extract(metadata_json,'$.auditId') END AS ref,
        count(*) AS n,max(message_id) AS message_id
      FROM proactive_outbox WHERE role_id=? AND audience_id=? GROUP BY ref
    )
    SELECT a.created_at,a.producer_kind,a.judge_decision,a.judge_score,a.judge_category,a.mode,a.delivered_at,
      o.status,o.delivered_at AS settled,
      CASE WHEN json_valid(o.metadata_json) THEN json_extract(o.metadata_json,'$.deliveryMode') END AS delivery
    FROM a LEFT JOIN links l ON a.audit_id=l.ref AND l.n=1 AND a.mode='auto'
      LEFT JOIN proactive_outbox o ON o.message_id=l.message_id AND o.role_id=a.role_id AND o.audience_id=a.audience_id
        AND o.producer_kind=a.producer_kind AND o.text=a.draft_text
    ORDER BY a.created_at DESC`).all(role,room,role,room);
  const counts={observed:0,dropped:0,queued:0,bypassed:0,rewritten:0,delivered:0};
  const items=audited.map(row=>{
    const category=reviews.find(c=>c===row.judge_category) ?? 'unknown';
    const bypass=category==='research_bypass';
    if(bypass) counts.bypassed++;
    const decision=row.judge_decision==='drop'?'dropped':row.mode==='observe'?'observed':'queued';
    counts[decision]++;
    if(row.judge_decision==='rewrite') counts.rewritten++;
    let result=decision==='queued'?delivery(row.status,row.delivery,row.settled):undefined;
    if(result==='delivered'){
      if(row.settled===row.delivered_at) counts.delivered++;
      else result='unverified';
    }
    return {at:row.created_at,trigger:kinds.includes(String(row.producer_kind))?row.producer_kind:'other',
      decision,category,mode:row.mode,rewritten:row.judge_decision==='rewrite',result,
      score:bypass || category==='judge_error' || category==='judge_parse_error' ? null : row.judge_score};
  });
  const pending=db.prepare("SELECT count(*) AS total,count(reviewed_at) AS reviewed FROM research_candidates "+
    "WHERE role_id=? AND audience_id=? AND kind='contact'").get(role,room) ;
  const queue=db.prepare(`SELECT status,delivered_at,
    CASE WHEN json_valid(metadata_json) THEN json_extract(metadata_json,'$.deliveryMode') END AS delivery
    FROM proactive_outbox WHERE role_id=? AND audience_id=? ORDER BY created_at DESC,rowid DESC LIMIT 100`).all(role,room);
  const results                        ={pending:0,cancelled:0,expired:0,channel_gone:0,channel_ignored:0,
    dry_run:0,unverified:0,delivered:0};
  for(const row of queue) results[delivery(row.status,row.delivery,row.delivered_at)]++;
  return {total:items.length,counts,items:items.slice(0,12),candidates:pending,
    outbox:{total:queue.length,counts:results}};
}


//# sourceURL=packages\core\src\contact-audit.ts