                                                                 
import { randomUUID } from 'node:crypto';
                                                                   
                                                                       
import { fingerprint } from './research-observer.js';
import { contactAuditView } from './contact-audit.js';

// This endpoint has no transport, policy mutation, or code execution capability.
// The caller must first pass DSH host route admission.
export async function reviewRoute(req                 , res                , storage                  , ledger                  ) {
  const reply = (status       , data        = {}) => {
    res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
    res.end(JSON.stringify(data));
  };
  const db = storage.connection;
  try {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const scopes = db.prepare('SELECT role_id, audience_id FROM session_bindings WHERE lane=\'persona\' '+
      "UNION SELECT role_id,audience_id FROM research_candidates UNION SELECT role_id,'role_self' FROM roles")
      .all().map(r=>({key:fingerprint([r.role_id,r.audience_id]),role:String(r.role_id),audience:String(r.audience_id)}));
    const selected = url.searchParams.get('scope');
    const scope = selected ? scopes.find(v=>v.key===selected) : scopes[0];
    if (!scope) return reply(selected || req.method!=='GET' ? 404 : 200,{scopes,items:[]});
    const {role,audience} = scope;
    const now = new Date().toISOString();
    if (req.method === 'POST') {
      if (!selected || req.headers['x-psyche-settings']!=='1' ||
        !/^application\/json\b/i.test(req.headers['content-type'] ?? '') ||
        (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site']!=='same-origin')) return reply(403);
      let body='';
      req.setEncoding('utf8');
      for await (const chunk of req) {
        body+=chunk;
        if (body.length>2048) return reply(413);
      }
      const {action,id,title,start,end} = JSON.parse(body);
      if (action==='review' || action==='delete') {
        const filter = ' WHERE id=? AND role_id=? AND audience_id=?';
        const result = action==='review' ?
          db.prepare('UPDATE research_candidates SET reviewed_at=coalesce(reviewed_at,?)'+filter).run(now,id,role,audience) :
          db.prepare('DELETE FROM research_candidates'+filter).run(id,role,audience);
        if (!result.changes) return reply(404);
      } else if (action==='calendar' && audience==='role_self') {
        if (typeof title!=='string' || !title.trim() || title.length>64 || /[\r\n<>]/.test(title) ||
          !(Date.parse(end)>Date.parse(start))) return reply(400);
        storage.domain.upsertCalendarItem({itemId:'manual_'+randomUUID(),roleId:role,title:title.trim(),
          startAt:new Date(start).toISOString(),endAt:new Date(end).toISOString(),status:'accepted',kind:'manual',
          createdAt:now,updatedAt:now,notesJson:'{}'});
      } else if (action==='cancel' && audience==='role_self') {
        db.prepare("UPDATE role_calendar SET status='cancelled',updated_at=? WHERE item_id=? AND role_id=? AND kind='manual'").run(now,id,role);
      } else if (action==='disclosed' && audience==='role_self') {
        const last = db.prepare('SELECT theta_hash,user_disclosed_at FROM governance_snapshots WHERE role_id=? ORDER BY author_effective_at DESC,rowid DESC LIMIT 1').get(role);
        if (!last || last.theta_hash!==id || last.user_disclosed_at) return reply(409);
        ledger.markThetaDisclosed(id,now,'operator_attested');
      } else return reply(400);
    } else if (req.method!=='GET') return reply(405);
    const offset = Math.min(100000,Math.max(0,Math.floor(Number(url.searchParams.get('offset')) || 0)));
    const items = db.prepare('SELECT id,kind,created_at,reviewed_at,person_id,body FROM research_candidates WHERE role_id=? AND audience_id=? '+
      'ORDER BY reviewed_at IS NOT NULL,created_at DESC,rowid DESC LIMIT 11 OFFSET ?').all(role,audience,offset);
    const stats = db.prepare("SELECT slot,value_json,updated_at FROM observation_state WHERE role_id=? AND audience_id=? AND slot IN ('audit','contact','sleep','l0')")
      .all(role,audience).map(r=>({name:r.slot,at:r.updated_at,data:JSON.parse(String(r.value_json))}));
    const costs = db.prepare('SELECT day,task,bucket,provider,reported,estimated FROM task_spend WHERE role_id=? ORDER BY day DESC LIMIT 12').all(role);
    const theta = audience==='role_self' ? db.prepare('SELECT theta_hash,author_effective_at,user_disclosed_at,governance_lineage_json FROM governance_snapshots '+
      'WHERE role_id=? ORDER BY author_effective_at DESC,rowid DESC LIMIT 1').get(role) : undefined;
    const calendar = audience==='role_self' ? storage.domain.listCalendarItems(role,40).filter(v=>v.kind==='manual' && v.status==='accepted') : [];
    const counts = db.prepare("SELECT count(*) AS generated,sum(CASE WHEN usage_source='provider_report' THEN 1 ELSE 0 END) AS reported,"+
      "count(decision_score) AS scored,sum(prompt_tokens) AS prompt,sum(output_tokens) AS output FROM turn_telemetry "+
      "WHERE role_id=? AND audience_id=? AND output_tokens>0 AND julianday(created_at)>=julianday(?)-1").get(role,audience,now);
    const outcomes = db.prepare("SELECT outcome_code,count(*) AS count FROM channel_observations WHERE role_id=? AND audience_id=? "+
      "AND julianday(occurred_at)>=julianday(?)-1 GROUP BY outcome_code").all(role,audience,now);
    const contact=audience==='role_self'?undefined:contactAuditView(storage,role,audience);
    // Old observation templates assigned a sentinel 100 when the judge was bypassed.
    // Keep the stored candidates intact, but don't display a fabricated assessment.
    for(const item of items) if(item.kind==='contact') {
      const data=JSON.parse(String(item.body));
      if(data?.reason==='guardrail_suspended_research') item.body=JSON.stringify({...data,score:null});
    }
    reply(200,{scopes,scope:scope.key,items:items.slice(0,10),more:items.length>10,stats,calendar,counts,outcomes,costs,theta,contact});
  } catch { reply(400); }
}


//# sourceURL=packages\core\src\review-route.ts