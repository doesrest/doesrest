CREATE TABLE keys (
  id TEXT PRIMARY KEY,
  workspace TEXT NOT NULL,
  name TEXT NOT NULL,
  scope TEXT NOT NULL CHECK (scope IN ('agent', 'full')),
  hash TEXT NOT NULL UNIQUE,
  hint TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  used_at INTEGER
);
CREATE INDEX keys_by_workspace ON keys (workspace, created_at);

CREATE TABLE models (
  id TEXT PRIMARY KEY,
  workspace TEXT NOT NULL,
  name TEXT NOT NULL,
  api TEXT NOT NULL CHECK (api IN ('openai', 'anthropic')),
  url TEXT NOT NULL,
  model TEXT NOT NULL,
  sealed_key TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX models_by_workspace ON models (workspace, created_at);

CREATE TABLE connections (
  id TEXT PRIMARY KEY,
  workspace TEXT NOT NULL,
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  sealed_token TEXT,
  tools TEXT NOT NULL DEFAULT '[]',
  rules TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL
);
CREATE INDEX connections_by_workspace ON connections (workspace, created_at);

CREATE TABLE agents (
  id TEXT PRIMARY KEY,
  workspace TEXT NOT NULL,
  name TEXT NOT NULL,
  instructions TEXT NOT NULL,
  runner TEXT NOT NULL CHECK (runner IN ('hosted', 'outside')),
  model_id TEXT REFERENCES models (id) ON DELETE SET NULL,
  look INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  removed_at INTEGER
);
CREATE INDEX agents_by_workspace ON agents (workspace, created_at);

CREATE TABLE schedules (
  id TEXT PRIMARY KEY,
  workspace TEXT NOT NULL,
  name TEXT NOT NULL,
  brief TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('time', 'webhook')),
  timing TEXT,
  token_hash TEXT UNIQUE,
  next_at INTEGER,
  last_at INTEGER,
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);
CREATE INDEX schedules_by_workspace ON schedules (workspace, created_at);
CREATE INDEX schedules_due ON schedules (active, next_at);

CREATE TABLE goals (
  id TEXT PRIMARY KEY,
  workspace TEXT NOT NULL,
  title TEXT NOT NULL,
  brief TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('planning', 'draft', 'running', 'paused', 'done', 'stopped')),
  auto_start INTEGER NOT NULL DEFAULT 0,
  schedule_id TEXT,
  result TEXT,
  problem TEXT,
  tokens INTEGER NOT NULL DEFAULT 0,
  token_limit INTEGER NOT NULL,
  lease_until INTEGER,
  created_at INTEGER NOT NULL,
  started_at INTEGER,
  finished_at INTEGER
);
CREATE INDEX goals_by_workspace ON goals (workspace, created_at);
CREATE INDEX goals_by_status ON goals (status, lease_until);

CREATE TABLE tasks (
  id TEXT PRIMARY KEY,
  workspace TEXT NOT NULL,
  goal_id TEXT NOT NULL REFERENCES goals (id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  title TEXT NOT NULL,
  brief TEXT NOT NULL,
  agent_id TEXT NOT NULL REFERENCES agents (id),
  needs TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL CHECK (status IN ('waiting', 'ready', 'working', 'asking', 'done', 'failed', 'skipped')),
  result TEXT,
  problem TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  tokens INTEGER NOT NULL DEFAULT 0,
  lease TEXT,
  lease_until INTEGER,
  ready_at INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  started_at INTEGER,
  finished_at INTEGER
);
CREATE INDEX tasks_by_goal ON tasks (goal_id, position);
CREATE INDEX tasks_by_status ON tasks (status, ready_at);

CREATE TABLE steps (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id TEXT NOT NULL REFERENCES tasks (id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('turn', 'started', 'outcome', 'note')),
  call_id TEXT,
  body TEXT NOT NULL,
  tokens INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX steps_by_task ON steps (task_id, id);

CREATE TABLE questions (
  id TEXT PRIMARY KEY,
  workspace TEXT NOT NULL,
  goal_id TEXT NOT NULL REFERENCES goals (id) ON DELETE CASCADE,
  task_id TEXT REFERENCES tasks (id) ON DELETE CASCADE,
  call_id TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('question', 'approval', 'failure', 'limit')),
  title TEXT NOT NULL,
  detail TEXT,
  options TEXT NOT NULL DEFAULT '[]',
  answer TEXT,
  answered_by TEXT,
  created_at INTEGER NOT NULL,
  answered_at INTEGER
);
CREATE INDEX questions_open ON questions (workspace, answered_at, created_at);
CREATE INDEX questions_by_task ON questions (task_id, call_id);
