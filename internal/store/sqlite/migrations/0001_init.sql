-- Balto keeps every record as a JSON document in one table (plan decision P1). The team is
-- extracted into a column so that every team's data can be found and checked by one index.
CREATE TABLE docs (
  collection TEXT NOT NULL,
  id TEXT NOT NULL,
  data TEXT NOT NULL CHECK (json_valid(data)),
  team_id TEXT GENERATED ALWAYS AS (json_extract(data, '$.teamId')) VIRTUAL,
  PRIMARY KEY (collection, id)
) STRICT;

CREATE INDEX docs_team ON docs (collection, team_id);
CREATE INDEX docs_merge_request ON docs (collection, json_extract(data, '$.mergeRequestId'));
CREATE INDEX docs_member ON docs (collection, json_extract(data, '$.memberId'));

-- Raw events (observations) and audit entries are append-only (constitution article 9, rule 6).
CREATE TRIGGER docs_append_only_update BEFORE UPDATE ON docs
WHEN OLD.collection IN ('rawEvents', 'auditEntries')
BEGIN
  SELECT RAISE(ABORT, 'append-only document');
END;

CREATE TRIGGER docs_append_only_delete BEFORE DELETE ON docs
WHEN OLD.collection IN ('rawEvents', 'auditEntries')
BEGIN
  SELECT RAISE(ABORT, 'append-only document');
END;

-- One worker sends at a time, even with two processes on one file (ROADMAP section 3.6).
CREATE TABLE worker_lease (
  name TEXT PRIMARY KEY,
  holder TEXT NOT NULL,
  expires_at INTEGER NOT NULL
) STRICT;
