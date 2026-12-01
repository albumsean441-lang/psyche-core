/**
 * Structured Versioned User Profile Manager (`memory_profiles` + `memory_profile_history`).
 *
 * Closely aligned with `lxfight-s-Astrbot-Plugins/astrbot_plugin_livingmemory` (v2.10.0, AGPL-3.0):
 *   - Fixed 4 sections: `basic`, `preferences`, `status`, `task_preferences`
 *   - List sections (`preferences`, `task_preferences`) support `set` / `append` / `remove`
 *   - Scalar sections (`basic`, `status`) support `set` / `remove`
 *   - Confidence + evidence gating: high-confidence verified updates apply immediately and
 *     create an append-only versioned snapshot; unverified or low-confidence updates enter
 *     the `pending` human review queue.
 */

import { randomUUID } from 'node:crypto';
             
                  
                       
                     
                         
                          
                    
                                     
                                                                   

export const PROFILE_SECTIONS                                = [
  'basic',
  'preferences',
  'status',
  'task_preferences',
];

export const LIST_PROFILE_SECTIONS = new Set                    ([
  'preferences',
  'task_preferences',
]);

const MAX_FIELD_CHARS = 40;
const MAX_VALUE_CHARS = 200;
const MAX_LIST_ITEMS = 24;
const MAX_PENDING_ITEMS = 50;
const MAX_HISTORY_KEEP = 60;

                                  
                                
                                        
                                 
                                             
 

export function createEmptyProfileDocument()                  {
  return {
    basic: {},
    preferences: {},
    status: {},
    task_preferences: {},
  };
}

export function normalizeProfileField(raw         )                {
  if (typeof raw !== 'string') return null;
  const cleaned = raw
    .replace(/[\r\n\t\x00-\x1f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned || cleaned.length > MAX_FIELD_CHARS) return null;
  if (!/^[\p{L}\p{N}_\-\.\s]{1,40}$/u.test(cleaned)) return null;
  return cleaned;
}

export function normalizeProfileValue(raw         )                {
  if (typeof raw !== 'string') return null;
  const cleaned = raw
    .replace(/[\r\n\t\x00-\x1f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return null;
  return cleaned.slice(0, MAX_VALUE_CHARS);
}

function normalizeSection(raw         )                            {
  const s = String(raw ?? '').trim()                      ;
  return PROFILE_SECTIONS.includes(s) ? s : null;
}

function normalizeOperation(raw         )                       {
  const op = String(raw ?? 'set').trim().toLowerCase();
  if (op === 'append' || op === 'remove' || op === 'set') return op;
  return 'set';
}

function parseProfileDocument(rawJson                           )                         {
  const empty                         = {
    basic: {},
    preferences: {},
    status: {},
    task_preferences: {},
  };
  if (!rawJson) return empty;
  try {
    const parsed = JSON.parse(rawJson)                           ;
    if (!parsed || typeof parsed !== 'object') return empty;
    for (const sec of ['basic', 'status']         ) {
      const obj = parsed[sec];
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
        for (const [k, v] of Object.entries(obj                           )) {
          const nk = normalizeProfileField(k);
          const nv = normalizeProfileValue(v);
          if (nk && nv) empty[sec][nk] = nv;
        }
      }
    }
    for (const sec of ['preferences', 'task_preferences']         ) {
      const obj = parsed[sec];
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
        for (const [k, v] of Object.entries(obj                           )) {
          const nk = normalizeProfileField(k);
          if (!nk) continue;
          const rawList = Array.isArray(v) ? v : typeof v === 'string' ? [v] : [];
          const dedup           = [];
          const seen = new Set        ();
          for (const item of rawList) {
            const nv = normalizeProfileValue(item);
            if (!nv) continue;
            const lower = nv.toLowerCase();
            if (seen.has(lower)) continue;
            seen.add(lower);
            dedup.push(nv);
            if (dedup.length >= MAX_LIST_ITEMS) break;
          }
          if (dedup.length > 0) empty[sec][nk] = dedup;
        }
      }
    }
    return empty;
  } catch {
    return empty;
  }
}

function parsePendingList(rawJson                           )                           {
  if (!rawJson) return [];
  try {
    const parsed = JSON.parse(rawJson);
    if (!Array.isArray(parsed)) return [];
    const out                           = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const rec = item                           ;
      const section = normalizeSection(rec.section);
      const field = normalizeProfileField(rec.field);
      const value = normalizeProfileValue(rec.value);
      if (!section || !field || !value) continue;
      const evidence = Array.isArray(rec.evidence)
        ? rec.evidence.map((e) => String(e).trim()).filter(Boolean)
        : [];
      out.push({
        section,
        field,
        value,
        operation: normalizeOperation(rec.operation),
        evidence,
        confidence: Math.max(0, Math.min(1, Number(rec.confidence ?? 0.5) || 0.5)),
        proposedAt: typeof rec.proposedAt === 'string' ? rec.proposedAt : undefined,
        reason: typeof rec.reason === 'string' ? rec.reason : undefined,
      });
    }
    return out;
  } catch {
    return [];
  }
}

function applyMutationToDoc(
  doc                        ,
  candidate   
                                         
                           
                           
                                             
   ,
)                                                               {
  const { section, field, value, operation } = candidate;
  if (LIST_PROFILE_SECTIONS.has(section)) {
    const bucket = doc[section                                      ];
    const cur = bucket[field] ? [...bucket[field]] : [];
    const valLower = value.toLowerCase();

    if (operation === 'remove') {
      const next = cur.filter((x) => x.toLowerCase() !== valLower);
      if (next.length === cur.length) {
        return { changed: false, summaryToken: '' };
      }
      if (next.length === 0) {
        delete bucket[field];
      } else {
        bucket[field] = next;
      }
      return { changed: true, summaryToken: `-${section}.${field}:${value.slice(0, 24)}` };
    }

    if (operation === 'set') {
      if (cur.length === 1 && cur[0].toLowerCase() === valLower) {
        return { changed: false, summaryToken: '' };
      }
      bucket[field] = [value];
      return { changed: true, summaryToken: `=${section}.${field}:${value.slice(0, 24)}` };
    }

    // append
    if (cur.some((x) => x.toLowerCase() === valLower)) {
      return { changed: false, summaryToken: '' };
    }
    const next = [...cur, value].slice(-MAX_LIST_ITEMS);
    bucket[field] = next;
    return { changed: true, summaryToken: `+${section}.${field}:${value.slice(0, 24)}` };
  }

  // scalar section: basic | status
  const bucket = doc[section                      ];
  if (operation === 'remove') {
    if (!(field in bucket)) return { changed: false, summaryToken: '' };
    delete bucket[field];
    return { changed: true, summaryToken: `-${section}.${field}` };
  }
  if (bucket[field] === value) {
    return { changed: false, summaryToken: '' };
  }
  bucket[field] = value;
  return { changed: true, summaryToken: `=${section}.${field}:${value.slice(0, 24)}` };
}

                                           
                          
                              
                                    
                                                      
                          
                                         
                                             
                                  
 

                                            
                                      
                                
                                      
                                
                                               
 

export class ProfileManager {
                   storage                  ;

  constructor(storage                  ) {
    this.storage = storage;
  }

          mapProfileRow(row                         )                    {
    return {
      profileId: String(row.profile_id),
      roleId: String(row.role_id),
      audienceId: String(row.audience_id),
      personId: String(row.person_id ?? ''),
      version: Number(row.version ?? 1),
      profile: parseProfileDocument(String(row.profile_json ?? '')),
      pending: parsePendingList(String(row.pending_json ?? '')),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  getOrCreateProfile(
    roleId        ,
    audienceId        ,
    personId                           ,
    nowIso        ,
  )                    {
    const pid = (personId ?? '').trim();
    return this.storage.atomic((db) => {
      const existing = db
        .prepare(
          `SELECT * FROM memory_profiles
           WHERE role_id = ? AND audience_id = ? AND person_id = ?`,
        )
        .get(roleId, audienceId, pid)                                       ;
      if (existing) {
        return this.mapProfileRow(existing);
      }

      const profileId = `prf_${randomUUID().slice(0, 12)}`;
      const emptyJson = JSON.stringify(createEmptyProfileDocument());
      db.prepare(
        `INSERT INTO memory_profiles(
          profile_id, role_id, audience_id, person_id, version, profile_json, pending_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, 1, ?, '[]', ?, ?)`,
      ).run(profileId, roleId, audienceId, pid, emptyJson, nowIso, nowIso);

      db.prepare(
        `INSERT INTO memory_profile_history(history_id, profile_id, version, profile_json, change_summary, created_at)
         VALUES (?, ?, 1, ?, 'init', ?)`,
      ).run(`ph_${randomUUID().slice(0, 12)}`, profileId, emptyJson, nowIso);

      const created = db
        .prepare('SELECT * FROM memory_profiles WHERE profile_id = ?')
        .get(profileId)                           ;
      return this.mapProfileRow(created);
    });
  }

  getProfileById(profileId        )                           {
    const row = this.storage.connection
      .prepare('SELECT * FROM memory_profiles WHERE profile_id = ?')
      .get(profileId)                                       ;
    return row ? this.mapProfileRow(row) : null;
  }

  listProfiles(params   
                             
                                 
                            
    = {})                      {
    let sql = 'SELECT * FROM memory_profiles WHERE 1 = 1';
    const args            = [];
    if (params.roleId && params.roleId !== 'ALL') {
      sql += ' AND role_id = ?';
      args.push(params.roleId);
    }
    if (params.audienceId && params.audienceId !== 'ALL') {
      sql += ' AND audience_id = ?';
      args.push(params.audienceId);
    }
    sql += ' ORDER BY updated_at DESC LIMIT ?';
    args.push(Math.max(1, Math.min(200, params.limit ?? 50)));
    const rows = this.storage.connection
      .prepare(sql)
      .all(...(args         ))                             ;
    return rows.map((r) => this.mapProfileRow(r));
  }

  getProfileHistory(profileId        , limit = 30)                            {
    const rows = this.storage.connection
      .prepare(
        `SELECT * FROM memory_profile_history
         WHERE profile_id = ?
         ORDER BY version DESC, created_at DESC
         LIMIT ?`,
      )
      .all(profileId, Math.max(1, Math.min(100, limit)))                             ;
    return rows.map((r) => ({
      historyId: String(r.history_id),
      profileId: String(r.profile_id),
      version: Number(r.version ?? 1),
      profile: parseProfileDocument(String(r.profile_json ?? '')),
      changeSummary: String(r.change_summary ?? ''),
      createdAt: String(r.created_at),
    }));
  }

  applyUpdates(input                          )                            {
    const threshold = Math.max(0.1, Math.min(1.0, input.autoApproveThreshold ?? 0.6));
    const pid = (input.personId ?? '').trim();

    return this.storage.atomic((db) => {
      const current = this.getOrCreateProfile(input.roleId, input.audienceId, pid, input.nowIso);
      const doc = parseProfileDocument(JSON.stringify(current.profile));
      const pending = [...current.pending];
      const appliedSummaries           = [];
      let appliedCount = 0;
      let queuedPendingCount = 0;
      let skippedCount = 0;

      const checkMemStmt = db.prepare(
        `SELECT mem_id FROM memories
         WHERE mem_id = ? AND role_id = ? AND audience_id = ? AND status IN ('active', 'adopted')`,
      );

      for (const raw of input.updates) {
        const section = normalizeSection(raw.section);
        const field = normalizeProfileField(raw.field);
        const value = normalizeProfileValue(raw.value);
        if (!section || !field || !value) {
          skippedCount += 1;
          continue;
        }
        const operation = normalizeOperation(raw.operation);
        const confidence = Math.max(0, Math.min(1, Number(raw.confidence ?? 0.7) || 0.7));
        const evidence = Array.isArray(raw.evidence)
          ? raw.evidence.map((e) => String(e).trim()).filter(Boolean)
          : [];

        let evidenceVerified = false;
        for (const ev of evidence) {
          const cleanId = ev.startsWith('mem/') ? ev.slice(4) : ev;
          const row = checkMemStmt.get(cleanId, input.roleId, input.audienceId)   
                                 
                       ;
          if (row?.mem_id) {
            evidenceVerified = true;
            break;
          }
          if (input.allowDirectToolEvidence && ev.length >= 2) {
            evidenceVerified = true;
            break;
          }
        }

        const canAutoApply =
          Boolean(input.forceApprove) || (confidence >= threshold && evidenceVerified);

        if (canAutoApply) {
          const res = applyMutationToDoc(doc, { section, field, value, operation });
          if (res.changed) {
            appliedCount += 1;
            if (res.summaryToken) appliedSummaries.push(res.summaryToken);
          } else {
            skippedCount += 1;
          }
        } else {
          const duplicate = pending.some(
            (p) =>
              p.section === section &&
              p.field === field &&
              p.operation === operation &&
              p.value.toLowerCase() === value.toLowerCase(),
          );
          if (!duplicate) {
            pending.push({
              section,
              field,
              value,
              operation,
              evidence,
              confidence,
              proposedAt: input.nowIso,
              reason:
                raw.reason ??
                (!evidenceVerified
                  ? 'evidence_unverified_pending_review'
                  : `confidence_${confidence.toFixed(2)}_below_${threshold.toFixed(2)}`),
            });
            queuedPendingCount += 1;
          } else {
            skippedCount += 1;
          }
        }
      }

      const trimmedPending = pending.slice(-MAX_PENDING_ITEMS);
      const nextVersion = appliedCount > 0 ? current.version + 1 : current.version;
      const nextProfileJson = JSON.stringify(doc);
      const nextPendingJson = JSON.stringify(trimmedPending);

      if (appliedCount > 0 || queuedPendingCount > 0) {
        db.prepare(
          `UPDATE memory_profiles
           SET version = ?, profile_json = ?, pending_json = ?, updated_at = ?
           WHERE profile_id = ?`,
        ).run(nextVersion, nextProfileJson, nextPendingJson, input.nowIso, current.profileId);
      }

      if (appliedCount > 0) {
        db.prepare(
          `INSERT INTO memory_profile_history(history_id, profile_id, version, profile_json, change_summary, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        ).run(
          `ph_${randomUUID().slice(0, 12)}`,
          current.profileId,
          nextVersion,
          nextProfileJson,
          appliedSummaries.join(', ').slice(0, 300),
          input.nowIso,
        );
        db.prepare(
          `DELETE FROM memory_profile_history
           WHERE profile_id = ? AND history_id NOT IN (
             SELECT history_id FROM memory_profile_history
             WHERE profile_id = ? ORDER BY version DESC LIMIT ?
           )`,
        ).run(current.profileId, current.profileId, MAX_HISTORY_KEEP);
      }

      const updatedRow = db
        .prepare('SELECT * FROM memory_profiles WHERE profile_id = ?')
        .get(current.profileId)                           ;

      return {
        profile: this.mapProfileRow(updatedRow),
        appliedCount,
        queuedPendingCount,
        skippedCount,
        appliedSummaries,
      };
    });
  }

  decidePending(
    profileId        ,
    pendingIndex        ,
    decision                      ,
    nowIso        ,
  )                           {
    return this.storage.atomic((db) => {
      const row = db
        .prepare('SELECT * FROM memory_profiles WHERE profile_id = ?')
        .get(profileId)                                       ;
      if (!row) return null;
      const current = this.mapProfileRow(row);
      if (pendingIndex < 0 || pendingIndex >= current.pending.length) {
        return null;
      }

      const target = current.pending[pendingIndex];
      const remaining = current.pending.filter((_, idx) => idx !== pendingIndex);
      const doc = parseProfileDocument(JSON.stringify(current.profile));

      let nextVersion = current.version;
      let summary = `reject:${target.section}.${target.field}`;

      if (decision === 'approve') {
        const res = applyMutationToDoc(doc, target);
        if (res.changed) {
          nextVersion = current.version + 1;
          summary = `approve:${res.summaryToken}`;
        }
      }

      const nextProfileJson = JSON.stringify(doc);
      db.prepare(
        `UPDATE memory_profiles
         SET version = ?, profile_json = ?, pending_json = ?, updated_at = ?
         WHERE profile_id = ?`,
      ).run(nextVersion, nextProfileJson, JSON.stringify(remaining), nowIso, profileId);

      if (nextVersion !== current.version) {
        db.prepare(
          `INSERT INTO memory_profile_history(history_id, profile_id, version, profile_json, change_summary, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        ).run(
          `ph_${randomUUID().slice(0, 12)}`,
          profileId,
          nextVersion,
          nextProfileJson,
          summary.slice(0, 300),
          nowIso,
        );
      }

      const updated = db
        .prepare('SELECT * FROM memory_profiles WHERE profile_id = ?')
        .get(profileId)                           ;
      return this.mapProfileRow(updated);
    });
  }

  updateManual(
    profileId        ,
    nextProfile                 ,
    changeSummary        ,
    nowIso        ,
  )                           {
    return this.storage.atomic((db) => {
      const row = db
        .prepare('SELECT * FROM memory_profiles WHERE profile_id = ?')
        .get(profileId)                                       ;
      if (!row) return null;
      const current = this.mapProfileRow(row);
      const sanitized = parseProfileDocument(JSON.stringify(nextProfile));
      const nextProfileJson = JSON.stringify(sanitized);
      const nextVersion = current.version + 1;

      db.prepare(
        `UPDATE memory_profiles
         SET version = ?, profile_json = ?, updated_at = ?
         WHERE profile_id = ?`,
      ).run(nextVersion, nextProfileJson, nowIso, profileId);

      db.prepare(
        `INSERT INTO memory_profile_history(history_id, profile_id, version, profile_json, change_summary, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).run(
        `ph_${randomUUID().slice(0, 12)}`,
        profileId,
        nextVersion,
        nextProfileJson,
        (changeSummary || 'manual_edit').slice(0, 300),
        nowIso,
      );

      const updated = db
        .prepare('SELECT * FROM memory_profiles WHERE profile_id = ?')
        .get(profileId)                           ;
      return this.mapProfileRow(updated);
    });
  }

  renderPromptBlock(
    roleId        ,
    audienceId        ,
    personId                           ,
    maxChars = 320,
  )         {
    const pid = (personId ?? '').trim();
    const row = this.storage.connection
      .prepare(
        `SELECT * FROM memory_profiles
         WHERE role_id = ? AND audience_id = ? AND person_id = ?`,
      )
      .get(roleId, audienceId, pid)                                       ;
    if (!row) return '';
    const record = this.mapProfileRow(row);
    const lines           = [];

    const basicPairs = Object.entries(record.profile.basic);
    if (basicPairs.length > 0) {
      lines.push(`基础: ${basicPairs.map(([k, v]) => `${k}=${v}`).join('; ')}`);
    }
    const statusPairs = Object.entries(record.profile.status);
    if (statusPairs.length > 0) {
      lines.push(`近况: ${statusPairs.map(([k, v]) => `${k}=${v}`).join('; ')}`);
    }
    const prefPairs = Object.entries(record.profile.preferences);
    if (prefPairs.length > 0) {
      lines.push(`偏好: ${prefPairs.map(([k, vals]) => `${k}=[${vals.join('/')}]`).join('; ')}`);
    }
    const taskPairs = Object.entries(record.profile.task_preferences);
    if (taskPairs.length > 0) {
      lines.push(
        `协作习惯: ${taskPairs.map(([k, vals]) => `${k}=[${vals.join('/')}]`).join('; ')}`,
      );
    }

    if (lines.length === 0) return '';
    const joined = lines.join(' | ');
    const clipped = joined.length > maxChars ? `${joined.slice(0, maxChars - 1)}…` : joined;
    return `用户画像(v${record.version}): ${clipped}`;
  }
}


//# sourceURL=packages\memory\src\profile-manager.ts