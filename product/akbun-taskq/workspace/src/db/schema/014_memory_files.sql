-- A bot's memory becomes a directory of files: index.md is loaded at the start of every turn, notes/ and progress/
-- are read when needed. Every change keeps a revision, so the user can see what a bot changed and when.
CREATE TABLE team_memory_files (
  agent TEXT NOT NULL,
  path TEXT NOT NULL,
  body TEXT NOT NULL,
  revision INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (agent, path)
);

CREATE TABLE team_memory_revisions (
  agent TEXT NOT NULL,
  path TEXT NOT NULL,
  revision INTEGER NOT NULL,
  body TEXT,                -- NULL records a deletion
  updated_by TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (agent, path, revision)
);

INSERT INTO team_memory_files (agent, path, body, revision, updated_by, updated_at)
  SELECT name, 'index.md', memory, 1, name, created_at FROM team_agents WHERE memory <> '';
INSERT INTO team_memory_revisions (agent, path, revision, body, updated_by, updated_at)
  SELECT agent, path, revision, body, updated_by, updated_at FROM team_memory_files;
UPDATE team_agents SET memory = '';
