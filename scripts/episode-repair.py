"""Audit exact duplicate digests or reversibly merge them in a maintenance window.

Default is a read-only count. Both write modes require a fresh SQLite backup.
No body, handle, session or participant is printed. No rows are deleted.
"""
import argparse
import datetime
import json
import os
from pathlib import Path
import sqlite3
import uuid

# Restrict to single-anchor, active, unedited episodes. Keep the earliest
# canonical row with derived links where available. Old handles remain valid.
PLAN = """
WITH candidates AS (
 SELECT m.mem_id, m.role_id, m.audience_id, m.visibility, m.owner_person_id,
        a.session_id, a.start_seq, a.end_seq, a.excerpt_sha256, a.speaker_person_id,
        m.content, m.ingested_at, EXISTS(
          SELECT 1 FROM recall_edges e WHERE e.src_handle = r.handle
          AND e.edge_type = 'derived_from'
        ) AS linked
 FROM memories m JOIN episodic_anchors a USING(mem_id)
 JOIN recall_objects r ON r.target_pk = m.mem_id AND r.object_type = 'episode_digest'
      AND r.target_table = 'memories' AND r.handle = 'ep/' || substr(m.mem_id, 4)
      AND r.role_id=m.role_id AND r.audience_id=m.audience_id AND r.visibility=m.visibility
 WHERE m.source_kind='episode_digest' AND m.kind='episode' AND m.status='active'
   AND m.source_session_id=a.session_id AND m.essential=0 AND m.valid_to IS NULL
   AND m.closed_at IS NULL AND m.superseded_by IS NULL AND m.archive_reason IS NULL
   AND m.archived_at IS NULL AND m.content <> ''
   AND m.mem_id IN (SELECT mem_id FROM episodic_anchors GROUP BY mem_id HAVING count(*)=1)
), ranked AS (
 SELECT mem_id, first_value(mem_id) OVER (
     PARTITION BY role_id,audience_id,visibility,owner_person_id,session_id,start_seq,end_seq,
                  excerpt_sha256,speaker_person_id,content
     ORDER BY linked DESC,ingested_at,mem_id) AS keeper
 FROM candidates
)
SELECT mem_id, keeper FROM ranked WHERE mem_id <> keeper
"""

def check(db):
    if db.execute("PRAGMA quick_check").fetchall() != [("ok",)]:
        raise RuntimeError("database integrity check failed")
    if db.execute("PRAGMA foreign_key_check").fetchone() is not None:
        raise RuntimeError("foreign key violation")

def run(path, backup=None, restore=None):
    uri = Path(path).resolve().as_uri()
    read = sqlite3.connect(uri + "?mode=ro", uri=True)
    if not backup:
        try:
            if restore:
                raise ValueError("rollback requires a backup")
            return {"would_merge": len(read.execute(PLAN).fetchall())}
        finally:
            read.close()
    db = sqlite3.connect(uri + "?mode=rw", uri=True, isolation_level=None, timeout=5)
    try:
        db.execute("PRAGMA foreign_keys=ON")
        db.execute("BEGIN IMMEDIATE")
        check(db)
        # Separate read connection snapshots the committed state while writes are locked.
        os.close(os.open(backup, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600))
        copy = sqlite3.connect(backup)
        try:
            read.backup(copy)
            check(copy)
        finally:
            copy.close()
        if restore:
            tag = "episode-dedup:" + str(uuid.UUID(restore))
            changes = db.execute("""
                UPDATE memories SET status='active',superseded_by=NULL,
                  archive_reason=NULL,archived_at=NULL
                WHERE archive_reason=? AND status='merged' AND source_kind='episode_digest'
                  AND closed_at IS NULL AND valid_to IS NULL
                  AND EXISTS (SELECT 1 FROM memories k WHERE k.mem_id=memories.superseded_by
                    AND k.status='active' AND k.role_id=memories.role_id
                    AND k.audience_id=memories.audience_id AND k.visibility=memories.visibility
                    AND k.content=memories.content)
            """, (tag,)).rowcount
            result = {"restored": changes}
        else:
            pairs = db.execute(PLAN).fetchall()
            batch = str(uuid.uuid4())
            tag = "episode-dedup:" + batch
            at = datetime.datetime.now(datetime.timezone.utc).isoformat()
            changed = db.executemany("""
                UPDATE memories SET status='merged',superseded_by=?,archive_reason=?,archived_at=?
                WHERE mem_id=? AND status='active' AND superseded_by IS NULL
            """, ((keeper, tag, at, mid) for mid, keeper in pairs)).rowcount
            if changed != len(pairs) or db.execute(PLAN).fetchone():
                raise RuntimeError("merge postcondition failed")
            result = {"merged": changed, "batch": batch}
        check(db)
        db.commit()
        return result
    finally:
        db.close()
        read.close()

if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("database")
    cli.add_argument("--backup", help="apply changes after creating this new backup")
    cli.add_argument("--restore", help="reverse one merge batch by UUID")
    options = cli.parse_args()
    print(json.dumps(run(options.database, options.backup, options.restore)))
