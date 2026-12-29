import { createHash } from 'node:crypto';
                                                                   
import { actionHint,                                        } from './social-decision.js';
import { readTurnIntent } from './turn-intent.js';

                                                  

// Deliberately abstain on questions, reports of another speaker, mixed feedback
// and ironic suffixes. A mention alone cannot identify a delivered answer.
export function explicitAlignment(raw        )                        {
  if (!raw || raw.length > 100 || /[?？\r\n“”"'「」『』<>]/u.test(raw)) return;
  const text = raw.normalize('NFKC').trim()
    .replace(/^@?(?:普赛珂|PsycheCore|机器人)[\s,、:]+/iu, '')
    .replace(/[!。.~\s]+$/u, '');
  if (/^(?:对,?就是这个|说得对|没错|是这个意思|(?:问题)?解决了|(?:确实|很)?有帮助|真的帮到我了|谢谢你|多谢|exactly|that worked)$/iu.test(text)) return 'confirmed';
  if (/^(?:不是这个(?:意思)?|你(?:刚才|又)?(?:弄错|搞错|理解错|记错|听错|说错|误会)了?|答非所问|you (?:misunderstood|got it wrong))$/iu.test(text)) return 'corrected';
}

                      
                                                                  
                                                           
  

// Attach evidence to its cause even if the incoming reply never reaches the
// model. No second transcript or independently retained identity table.
export function observeQuotedAlignment(storage                  , p               )                        {
  if (!p.quote?.trim() || !p.event?.trim() || !p.person || !Number.isFinite(p.at)) return;
  const quote = p.quote;
  const label = explicitAlignment(p.text);
  const intent = readTurnIntent(p.text);
  const response = intent.quiet || intent.feedback === 'negative' ? 'negative' :
    intent.feedback === 'positive' ? 'positive' : undefined;
  if (!label && !response) return;
  const lo = new Date(p.at - 600_000).toISOString();
  const hi = new Date(p.at).toISOString();
  const event = createHash('sha256').update(JSON.stringify([p.role,p.audience,p.session,p.event])).digest('hex');
  const db = storage.connection;
  const scope = [p.role,p.audience,p.session];
  return storage.transaction(() => {
    // Resolve the quote before checking authorship. Ambiguous provider IDs
    // must not silently select the newest speaker.
    const matches = db.prepare(
      "SELECT obs_id,person_id,notes_json FROM channel_observations " +
      "WHERE role_id=? AND audience_id=? AND session_id=? AND outcome_code='DELIVERED_OK' " +
      "AND julianday(occurred_at) BETWEEN julianday(?) AND julianday(?) AND json_valid(notes_json) " +
      "AND json_extract(notes_json,'$.source')='companion_bridge_v1' " +
      "AND EXISTS (SELECT 1 FROM json_each(notes_json,CASE WHEN json_type(notes_json,'$.providerQuoteIds')='array' " +
      "THEN '$.providerQuoteIds' ELSE '$.providerMessageIds' END) WHERE value=?) LIMIT 2"
    ).all(...scope,lo,hi,quote);
    if (matches.length !== 1 || matches[0].person_id !== p.person) return;
    const n = JSON.parse(String(matches[0].notes_json));
    if (!n.generationTraceId || n.groupOnly || n.interrupted || n.alignmentEvidence || n.actionResponse ||
        !['direct_reply','interjection'].includes(n.actKind) || !Number.isSafeInteger(n.deliveredCount) ||
        n.deliveredCount < 1 || n.deliveredCount !== n.totalCount) return;
    if (!label && !(n.actKind === 'interjection' && Object.hasOwn(actionHint,n.socialAction))) return;
    // A request to stop concerns participation, not factual correctness.
    const field = label ? '$.alignmentEvidence' : '$.actionResponse';
    const write = db.prepare(
      "UPDATE channel_observations SET notes_json=json_set(notes_json,?,json(?)) " +
      "WHERE obs_id=? AND json_extract(notes_json,'$.alignmentEvidence') IS NULL AND json_extract(notes_json,'$.actionResponse') IS NULL " +
      "AND NOT EXISTS (SELECT 1 FROM channel_observations WHERE role_id=? AND audience_id=? AND session_id=? " +
      "AND json_valid(notes_json) AND (json_extract(notes_json,'$.alignmentEvidence.event')=? OR json_extract(notes_json,'$.actionResponse.event')=?))"
    ).run(field,JSON.stringify({label:label ?? response,event,at:hi}),String(matches[0].obs_id),...scope,event,event);
    return write.changes === 1 ? label : undefined;
  });
}

/** Read only verified responses attached to delivered actions. No new table,
 * no cross-session transfer, no negative label for silence or an ordinary @. */
export function actionFeedback(storage                 , role       , room       , session       , now       ) {
  const result                = {};
  if (!Number.isFinite(now)) return result;
  const rows = storage.connection.prepare(
    "SELECT notes_json FROM channel_observations WHERE audience_id=? AND role_id=? AND session_id=? " +
    "AND outcome_code='DELIVERED_OK' AND person_id IS NOT NULL AND occurred_at BETWEEN ? AND ? " +
    "ORDER BY occurred_at DESC LIMIT 128"
  ).all(room,role,session,new Date(now-30*86400_000).toISOString(),new Date(now).toISOString());
  for (const row of rows) {
    let n;
    try { n = JSON.parse(String(row.notes_json)); } catch { continue; }
    if (n?.source !== 'companion_bridge_v1' || !n.generationTraceId || n.actKind !== 'interjection' ||
        !Object.hasOwn(actionHint,n.socialAction) || n.groupOnly || n.interrupted || !Number.isSafeInteger(n.deliveredCount) ||
        n.deliveredCount < 1 || n.deliveredCount !== n.totalCount) continue;
    const evidence = n.alignmentEvidence ?? n.actionResponse;
    if (!evidence?.event || !(Date.parse(evidence.at) <= now)) continue;
    const key = n.socialAction                ;
    const counts = result[key] ??= {positive:0,negative:0};
    if (evidence.label === 'confirmed' || evidence.label === 'positive') counts.positive++;
    if (evidence.label === 'corrected' || evidence.label === 'negative') counts.negative++;
  }
  return result;
}


//# sourceURL=packages\core\src\group-evidence.ts