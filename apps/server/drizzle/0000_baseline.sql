-- Drizzle baseline for the full-boot reference. Preserve the SQLite DDL for
-- inline UNIQUE, collations and expression indexes, and WITHOUT ROWID tables:
-- changing those would change sqlite_master or the constraints of the reference.
CREATE TABLE agent_messages (
  id TEXT PRIMARY KEY,
  from_mission TEXT NOT NULL,
  from_agent TEXT NOT NULL,
  to_agent TEXT NOT NULL,
  to_mission TEXT,
  kind TEXT NOT NULL DEFAULT 'msg',
  payload TEXT NOT NULL,
  in_reply_to TEXT,
  created_at INTEGER NOT NULL,
  picked_at INTEGER,
  status TEXT NOT NULL DEFAULT 'pending', owner_user_id TEXT, trace_id TEXT,
  FOREIGN KEY (from_mission) REFERENCES missions(id)
);
--> statement-breakpoint
CREATE TABLE agent_request_deliveries (
  request_id TEXT PRIMARY KEY REFERENCES agent_messages(id) ON DELETE CASCADE,
  mission_id TEXT NOT NULL REFERENCES missions(id) ON DELETE CASCADE,
  event_id INTEGER NOT NULL,
  settled_at INTEGER
);
--> statement-breakpoint
CREATE TABLE agent_session_fences (
  agent_name TEXT PRIMARY KEY,
  fenced_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE api_tokens (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT,
  label TEXT,
  scope TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_used_at INTEGER,
  expires_at INTEGER,
  mission_id TEXT
);
--> statement-breakpoint
CREATE TABLE approval_rules (
  id TEXT PRIMARY KEY,
  scope TEXT NOT NULL,
  owner_user_id TEXT NOT NULL,
  agent TEXT NOT NULL,
  mission_id TEXT,
  tool_name TEXT NOT NULL,
  command TEXT,
  command_hash TEXT,
  content_state TEXT,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE audit_log (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  action TEXT NOT NULL,
  target TEXT,
  at INTEGER NOT NULL,
  ip TEXT
, actor TEXT);
--> statement-breakpoint
CREATE TABLE backend_account_grants (
  account_id TEXT NOT NULL REFERENCES backend_accounts(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  granted_by TEXT,
  granted_at INTEGER NOT NULL,
  PRIMARY KEY (account_id, user_id)
);
--> statement-breakpoint
CREATE TABLE backend_account_missions (
  mission_id TEXT PRIMARY KEY,
  backend TEXT NOT NULL,
  account_id TEXT,
  frozen_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE backend_accounts (
  id TEXT PRIMARY KEY,
  backend TEXT NOT NULL,
  name TEXT NOT NULL,
  owner_user_id TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'reauth')),
  created_by TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
, identity_key TEXT, identity_label TEXT);
--> statement-breakpoint
CREATE TABLE backend_cooldowns (
  backend TEXT PRIMARY KEY,
  until INTEGER NOT NULL,
  quota_window TEXT,
  noted_at INTEGER NOT NULL
, exact INTEGER NOT NULL DEFAULT 0, kind TEXT NOT NULL DEFAULT 'rate_limit');
--> statement-breakpoint
CREATE TABLE backend_overlays (
  id TEXT PRIMARY KEY,
  disabled INTEGER NOT NULL DEFAULT 0,
  label TEXT, icon TEXT, brand TEXT, rank INTEGER,
  models TEXT,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE browser_profiles (
  id TEXT PRIMARY KEY,
  owner_user_id TEXT,
  name TEXT NOT NULL,
  scope_kind TEXT NOT NULL CHECK (scope_kind IN ('general','project','agent','custom')),
  scope_ref TEXT,
  grants TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE browser_sessions (
  project TEXT PRIMARY KEY,
  container_name TEXT NOT NULL,
  cdp_port INTEGER NOT NULL,
  novnc_port INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'stopped',
  started_at INTEGER,
  stopped_at INTEGER
, last_used_at INTEGER, open_tabs TEXT, owner_user_id TEXT);
--> statement-breakpoint
CREATE TABLE command_requests (
  id TEXT PRIMARY KEY,
  mission_id TEXT NOT NULL,
  owner_user_id TEXT NOT NULL,
  agent TEXT NOT NULL,
  command TEXT NOT NULL,
  note TEXT,
  session_id TEXT,
  project TEXT,
  mission_title TEXT NOT NULL,
  task_id TEXT,
  choices TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at INTEGER NOT NULL,
  resolved_at INTEGER
, origin_kind TEXT NOT NULL DEFAULT 'agent', origin_id TEXT);
--> statement-breakpoint
CREATE TABLE dream_proposals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,              -- 'improve' | 'opportunity'
  project TEXT,                    -- target slug (improve) or suggestion (opportunity)
  title TEXT NOT NULL,             -- short title (dedup key, normalised)
  body TEXT NOT NULL,              -- the content of the proposal
  rationale TEXT,                  -- why it serves the ultimate goal
  effort TEXT,                     -- S|M|L estimate (optional)
  conviction INTEGER,              -- 0-100, the agent's conviction level (optional)
  sources TEXT,                    -- JSON array of URLs (opportunity phase)
  status TEXT NOT NULL DEFAULT 'pending', -- pending | accepted | rejected | snoozed
  run_id TEXT,                     -- groups the batch of one night
  created_at INTEGER NOT NULL,
  decided_at INTEGER,
  snooze_until INTEGER
, owner_user_id TEXT);
--> statement-breakpoint
CREATE TABLE egress_known_hosts (
  project_key TEXT NOT NULL,
  host TEXT NOT NULL,
  first_seen_at INTEGER NOT NULL,
  first_mission_id TEXT NOT NULL,
  PRIMARY KEY (project_key, host)
);
--> statement-breakpoint
CREATE TABLE egress_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  mission_id TEXT NOT NULL,
  method TEXT NOT NULL,
  host TEXT NOT NULL,
  port INTEGER NOT NULL,
  status INTEGER NOT NULL,
  bytes_out INTEGER NOT NULL,
  bytes_in INTEGER NOT NULL,
  started_at INTEGER NOT NULL,
  duration_ms INTEGER NOT NULL,
  error TEXT
);
--> statement-breakpoint
CREATE TABLE email_changes (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  new_email TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  confirmed_at INTEGER,
  FOREIGN KEY (user_id) REFERENCES users(id)
);
--> statement-breakpoint
CREATE TABLE events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  mission_id TEXT NOT NULL,
  type TEXT NOT NULL,
  timestamp INTEGER NOT NULL,
  payload TEXT NOT NULL,
  FOREIGN KEY (mission_id) REFERENCES missions(id)
);
--> statement-breakpoint
CREATE TABLE external_pr_reviews (
  id TEXT PRIMARY KEY,
  project TEXT NOT NULL,
  repo TEXT NOT NULL,
  pr_number INTEGER NOT NULL,
  state TEXT NOT NULL,
  agent TEXT NOT NULL,
  brief TEXT NOT NULL,
  diff_path TEXT,
  head_sha TEXT,
  pr_updated_at TEXT,
  mission_id TEXT,
  verdict TEXT,
  report TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL, last_state TEXT, last_agent TEXT, last_verdict TEXT, last_report TEXT, last_mission_id TEXT, last_pr_updated_at TEXT, last_concluded_at INTEGER,
  UNIQUE (project, repo, pr_number)
);
--> statement-breakpoint
CREATE TABLE forge_conflicts (
  id TEXT PRIMARY KEY,
  project TEXT NOT NULL,
  repo TEXT NOT NULL,
  pr_number INTEGER NOT NULL,
  head_repo TEXT NOT NULL,
  head_ref TEXT NOT NULL,
  head_sha TEXT NOT NULL,
  base_ref TEXT NOT NULL,
  base_sha TEXT NOT NULL,
  merged_tree TEXT NOT NULL,
  files TEXT NOT NULL,
  state TEXT NOT NULL,
  scratch_dir TEXT,
  proposal_id TEXT,
  resolved_tree TEXT,
  commit_sha TEXT,
  commit_time INTEGER,
  created_by TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE forge_proposals (
  id TEXT PRIMARY KEY,
  project TEXT NOT NULL,
  repo TEXT NOT NULL,
  kind TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_number INTEGER NOT NULL,
  body TEXT NOT NULL,
  state TEXT NOT NULL,
  trigger TEXT NOT NULL,
  idem_key TEXT NOT NULL,
  source_ref TEXT,
  created_by TEXT,
  edited_by TEXT,
  published_by TEXT,
  account TEXT,
  result_url TEXT,
  error_code TEXT,
  error TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  published_at INTEGER, payload TEXT,
  UNIQUE (project, idem_key)
);
--> statement-breakpoint
CREATE TABLE host_sign_ins (
  backend TEXT PRIMARY KEY,
  identity_key TEXT NOT NULL,
  identity_label TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE integrations (
  id TEXT PRIMARY KEY,
  repo TEXT NOT NULL,
  branch TEXT NOT NULL,
  remote TEXT NOT NULL,
  target TEXT NOT NULL,
  mode TEXT NOT NULL,
  project TEXT,
  series_id TEXT,
  state TEXT NOT NULL DEFAULT 'branch',
  base_sha TEXT,
  head_sha TEXT,
  merge_sha TEXT,
  pr_number INTEGER,
  pr_url TEXT,
  checks TEXT,
  last_polled_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL, landed_at INTEGER, notified_state TEXT, cleaned_at INTEGER, cleanup_started_at INTEGER, cleanup_token TEXT,
  UNIQUE (repo, branch)
);
--> statement-breakpoint
CREATE TABLE landing_repairs (
  id TEXT PRIMARY KEY,
  integration_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  task_id TEXT NOT NULL,
  state TEXT NOT NULL,
  head_before TEXT,
  head_after TEXT,
  error TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_by TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE layout_proposals (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  mission_id TEXT NOT NULL,
  owner_user_id TEXT NOT NULL,
  agent TEXT NOT NULL,
  payload TEXT NOT NULL,
  note TEXT,
  project TEXT,
  mission_title TEXT NOT NULL,
  task_id TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at INTEGER NOT NULL,
  resolved_at INTEGER
, origin_kind TEXT NOT NULL DEFAULT 'agent', origin_id TEXT);
--> statement-breakpoint
CREATE TABLE learnings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  mission_id TEXT,
  agent TEXT,
  project TEXT,
  role TEXT,
  kind TEXT NOT NULL,
  text TEXT NOT NULL,
  hash TEXT,
  ts INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'raw'
);
--> statement-breakpoint
CREATE TABLE mcp_tokens (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  mission_id TEXT NOT NULL,
  agent_name TEXT NOT NULL,
  scopes TEXT NOT NULL,
  issued_by TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  last_used_at INTEGER
);
--> statement-breakpoint
CREATE TABLE memory_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts INTEGER NOT NULL,
  run_id TEXT,
  scope TEXT,
  project TEXT,
  agent TEXT,
  action TEXT NOT NULL,          -- new | merge | supersede | reject | retier | rescope
  rule_id INTEGER,               -- rule created/affected
  target_rule_id INTEGER,        -- rule merged/replaced (if any)
  candidate_text TEXT,           -- text of the fact/candidate concerned
  rationale TEXT,
  reverted INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE TABLE memory_proposals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  scope TEXT NOT NULL DEFAULT 'project',
  project TEXT,
  agent TEXT,
  kind TEXT NOT NULL,
  text TEXT NOT NULL,
  rationale TEXT,
  cluster_size INTEGER NOT NULL DEFAULT 1,
  source TEXT NOT NULL DEFAULT 'synthesis',
  status TEXT NOT NULL DEFAULT 'pending', -- pending | accepted | rejected
  created_at INTEGER NOT NULL,
  decided_at INTEGER
, owner_user_id TEXT);
--> statement-breakpoint
CREATE TABLE memory_rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  scope TEXT NOT NULL,            -- project | agent | global
  project TEXT,
  agent TEXT,
  kind TEXT NOT NULL,            -- decision | pitfall | preference
  text TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'manual', -- manual | synthesis
  created_at INTEGER NOT NULL
, status TEXT NOT NULL DEFAULT 'active', tier TEXT NOT NULL DEFAULT 'normal', supersedes INTEGER, support INTEGER NOT NULL DEFAULT 1, role TEXT);
--> statement-breakpoint
CREATE TABLE mission_prelude_fold (
  mission_id TEXT PRIMARY KEY REFERENCES missions(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  up_to INTEGER NOT NULL,
  state TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE mission_remote_resume (
  mission_id TEXT PRIMARY KEY REFERENCES missions(id) ON DELETE CASCADE,
  state TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE mission_search (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  mission_id TEXT NOT NULL,
  event_id INTEGER,
  seq INTEGER NOT NULL DEFAULT 0,
  role TEXT NOT NULL,            -- prompt | assistant | user
  ts INTEGER NOT NULL,
  text TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE mission_search_state (
  k TEXT PRIMARY KEY,
  v INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE mission_span_totals (
  mission_id TEXT PRIMARY KEY,
  spans INTEGER NOT NULL,
  tools INTEGER NOT NULL,
  errors INTEGER NOT NULL,
  duration_ms INTEGER NOT NULL,
  tokens_in INTEGER NOT NULL,
  tokens_out INTEGER NOT NULL,
  cost_usd REAL NOT NULL
) WITHOUT ROWID;
--> statement-breakpoint
CREATE TABLE mission_stats (
  mission_id TEXT PRIMARY KEY,
  ready INTEGER NOT NULL DEFAULT 1,
  backfill_cursor INTEGER NOT NULL DEFAULT 0,
  backfill_upto INTEGER NOT NULL DEFAULT 0,
  event_count INTEGER NOT NULL DEFAULT 0,
  last_event_at INTEGER,
  last_result_id INTEGER,
  last_user_id INTEGER,
  last_result_model TEXT
) WITHOUT ROWID;
--> statement-breakpoint
CREATE TABLE missions (
  id TEXT PRIMARY KEY,
  agent_name TEXT NOT NULL,
  mission TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'running',
  started_at INTEGER NOT NULL,
  ended_at INTEGER,
  exit_code INTEGER,
  source_channel TEXT,
  source_meta TEXT,
  total_cost_usd REAL,
  tokens_in INTEGER,
  tokens_out INTEGER
, session_id TEXT, summary TEXT, summary_at INTEGER, summary_event_id INTEGER, forked_from TEXT, backend_override TEXT, model_override TEXT, title TEXT, extra_skills TEXT, extra_mcp_servers TEXT, extra_allowed_tools TEXT, cwd_override TEXT, permission_mode_override TEXT, parent_mission_id TEXT, parent_agent TEXT, task_id TEXT, routine_id TEXT, documented_at INTEGER, mcp_servers_override TEXT, interrupted_reason TEXT, reasoning_effort TEXT, return_notified INTEGER NOT NULL DEFAULT 0, title_source TEXT, title_generation INTEGER NOT NULL DEFAULT 0, owner_user_id TEXT, trace_id TEXT, workflow_run_id TEXT, workflow_node_id TEXT, browser_profile_id TEXT, browser_profile_resolved INTEGER NOT NULL DEFAULT 0, user_engaged INTEGER NOT NULL DEFAULT 0, closure_ignored INTEGER NOT NULL DEFAULT 0, history_purged_days INTEGER);
--> statement-breakpoint
CREATE TABLE notifications (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  urgent INTEGER NOT NULL DEFAULT 0,
  title TEXT NOT NULL,
  body TEXT,
  task_id TEXT,
  mission_id TEXT,
  anchor TEXT,
  created_at INTEGER NOT NULL,
  read_at INTEGER,
  dismissed_at INTEGER
, source TEXT, dismiss_on TEXT, expires_at INTEGER, owner_user_id TEXT, message_code TEXT);
--> statement-breakpoint
CREATE TABLE pipeline_run_steps (
  run_id TEXT NOT NULL,
  step_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  PRIMARY KEY (run_id, step_id),
  FOREIGN KEY (run_id) REFERENCES pipeline_runs(id),
  FOREIGN KEY (task_id) REFERENCES tasks(id)
);
--> statement-breakpoint
CREATE TABLE pipeline_runs (
  id TEXT PRIMARY KEY,
  pipeline_id TEXT NOT NULL,
  input_payload TEXT,
  started_at INTEGER NOT NULL, owner_user_id TEXT, plugin_id TEXT,
  FOREIGN KEY (pipeline_id) REFERENCES pipelines(id)
);
--> statement-breakpoint
CREATE TABLE pipelines (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  definition TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
, owner_user_id TEXT);
--> statement-breakpoint
CREATE TABLE plugin_kv (
  plugin_id TEXT NOT NULL,
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (plugin_id, key)
);
--> statement-breakpoint
CREATE TABLE plugin_outbox (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  plugin_id TEXT NOT NULL,
  key TEXT,
  method TEXT NOT NULL,
  url TEXT,
  url_secret TEXT,
  headers TEXT NOT NULL,
  body TEXT,
  sign_secret TEXT,
  auth_secret TEXT,
  auth_header TEXT,
  auth_scheme TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_at INTEGER NOT NULL,
  delivered_at INTEGER,
  failed_at INTEGER,
  last_error TEXT,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE project_todo (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  text TEXT NOT NULL,
  project TEXT,                        -- target project slug (optional)
  status TEXT NOT NULL DEFAULT 'open', -- open | done | promoted
  notes TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  done_at INTEGER,
  -- Task born from this idea (Kanban part 3/4). IT, not the status, records the
  -- promotion: a PATCH of the status could put the idea back to open, and
  -- without this link it would be promoted a second time, orphaning the first.
  promoted_task_id TEXT
, owner_user_id TEXT, author TEXT, urgency TEXT, progress TEXT);
--> statement-breakpoint
CREATE TABLE projects (
  slug TEXT PRIMARY KEY,
  name TEXT,
  color TEXT,
  icon TEXT,
  workspace TEXT,
  cwd TEXT,
  speech TEXT,
  kind TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  last_activity INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
, revenue_potential INTEGER, revenue_locked INTEGER NOT NULL DEFAULT 0, progress INTEGER, score_rationale TEXT, score_updated_at INTEGER, grepai_watch TEXT, created_by TEXT, integration TEXT, extra_dirs TEXT);
--> statement-breakpoint
CREATE TABLE push_deliveries (
  notification_id TEXT NOT NULL,
  subscription_id TEXT NOT NULL,
  status TEXT NOT NULL,          -- sent | failed | gone
  sent_at INTEGER NOT NULL,
  error TEXT,
  PRIMARY KEY (notification_id, subscription_id)
);
--> statement-breakpoint
CREATE TABLE push_subscriptions (
  id TEXT PRIMARY KEY,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  device_label TEXT,
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  last_error TEXT
);
--> statement-breakpoint
CREATE TABLE routines (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  agent_name TEXT NOT NULL,
  prompt TEXT NOT NULL,
  task_type TEXT NOT NULL DEFAULT 'chore',
  cron_expr TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  project TEXT,
  last_run_at INTEGER,
  next_run_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
, migrated_at INTEGER);
--> statement-breakpoint
CREATE TABLE secret_access (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  secret_id  TEXT NOT NULL,
  name       TEXT NOT NULL,
  mission_id TEXT,
  agent      TEXT,
  at         INTEGER NOT NULL,
  kind       TEXT NOT NULL,             -- 'inject' | 'broker' | 'reveal' | 'create' | 'request' | 'erase' | 'fill'
  outcome    TEXT NOT NULL,             -- 'ok' | 'denied'
  detail     TEXT                       -- why it was denied; never a value
);
--> statement-breakpoint
CREATE TABLE secret_grants (
  secret_id   TEXT NOT NULL,
  scope_kind  TEXT NOT NULL,              -- 'global' | 'project' | 'agent' | 'backend'
  scope_ref   TEXT,                       -- project slug, agent name, backend id, NULL if global
  PRIMARY KEY (secret_id, scope_kind, scope_ref),
  FOREIGN KEY (secret_id) REFERENCES secrets(id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE secret_requests (
  id TEXT PRIMARY KEY,
  mission_id TEXT NOT NULL,
  owner_user_id TEXT NOT NULL,
  agent TEXT NOT NULL,
  name TEXT NOT NULL,
  reason TEXT NOT NULL,
  lifetime TEXT NOT NULL,
  broker_spec TEXT,
  browser_origin TEXT,
  project TEXT,
  mission_title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  secret_id TEXT,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  resolved_at INTEGER,
  spent_at INTEGER,
  erased_at INTEGER
);
--> statement-breakpoint
CREATE TABLE secrets (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,              -- ^[A-Z][A-Z0-9_]*$
  value_enc   TEXT NOT NULL,
  mode        TEXT NOT NULL,              -- 'inject' | 'broker'
  broker_spec TEXT,                       -- JSON, required when mode='broker' (§6.2)
  note        TEXT,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
, created_by TEXT);
--> statement-breakpoint
CREATE TABLE series_fallbacks (
  series_id TEXT NOT NULL,
  scope TEXT NOT NULL,
  backend TEXT,
  model TEXT,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (series_id, scope)
);
--> statement-breakpoint
CREATE TABLE series_group_fallbacks (
  series_id TEXT NOT NULL,
  plan_group TEXT NOT NULL,
  scope TEXT NOT NULL,
  backend TEXT,
  model TEXT,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (series_id, plan_group, scope)
);
--> statement-breakpoint
CREATE TABLE series_group_roles (
  series_id TEXT NOT NULL,
  plan_group TEXT NOT NULL,
  scope TEXT NOT NULL,
  backend TEXT,
  model TEXT,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (series_id, plan_group, scope)
);
--> statement-breakpoint
CREATE TABLE series_landing (
  series_id TEXT PRIMARY KEY,
  resolves_issues INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
, project TEXT, repo TEXT, branch TEXT, branch_kind TEXT, mode TEXT, base_ref TEXT, finish TEXT);
--> statement-breakpoint
CREATE TABLE series_roles (
  series_id TEXT NOT NULL,
  scope TEXT NOT NULL,
  backend TEXT,
  model TEXT,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (series_id, scope)
);
--> statement-breakpoint
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  last_seen INTEGER NOT NULL,
  user_agent TEXT,
  FOREIGN KEY (user_id) REFERENCES users(id)
);
--> statement-breakpoint
CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE skill_attachments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  skill TEXT NOT NULL,
  scope TEXT NOT NULL,           -- global | project | role | agent
  target TEXT NOT NULL DEFAULT '',
  mode TEXT NOT NULL DEFAULT 'include', -- include (catalogue line) | import (whole body)
  exclude INTEGER NOT NULL DEFAULT 0,   -- 1 = removes the skill inherited from a wider scope
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(skill, scope, target)
);
--> statement-breakpoint
CREATE TABLE skill_reads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  skill TEXT NOT NULL,
  mission_id TEXT NOT NULL,
  agent TEXT NOT NULL,
  at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE task_external_ref (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  ref TEXT NOT NULL,
  url TEXT,
  label TEXT,
  plugin_id TEXT,
  created_at INTEGER NOT NULL,
  UNIQUE(provider, ref)
);
--> statement-breakpoint
CREATE TABLE tasks (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT,
  agent_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING',
  priority INTEGER NOT NULL DEFAULT 3,
  deps TEXT NOT NULL DEFAULT '[]',
  mission_id TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  scheduled_at INTEGER,
  blocked_reason TEXT,
  done_comment TEXT,
  extra_skills TEXT,
  extra_mcp_servers TEXT,
  extra_allowed_tools TEXT, type TEXT NOT NULL DEFAULT 'chore', worktree_path TEXT, branch_name TEXT, base_branch TEXT, merged_commit_sha TEXT, pipeline TEXT, backend_override TEXT, model_override TEXT, permission_mode_override TEXT, fallback_backend_override TEXT, fallback_model_override TEXT, routine_id TEXT, trigger_id TEXT, iteration INTEGER NOT NULL DEFAULT 1, verification_root_id TEXT, group_id TEXT, plan_group TEXT, group_notified INTEGER NOT NULL DEFAULT 0, return_notified INTEGER NOT NULL DEFAULT 0, silent_return INTEGER NOT NULL DEFAULT 0, mirror INTEGER NOT NULL DEFAULT 0, chain_ran INTEGER NOT NULL DEFAULT 0, chain_started_at INTEGER, chain_attempts INTEGER NOT NULL DEFAULT 0, creator_mission_id TEXT, series_id TEXT, interrupted_reason TEXT, requeue_count INTEGER NOT NULL DEFAULT 0, quota_resets_at INTEGER, blind_quota_deaths INTEGER NOT NULL DEFAULT 0, project TEXT, owner_user_id TEXT, trace_id TEXT, todo_id INTEGER, done_summary TEXT, started_at INTEGER, parent_task_id TEXT, blocked_reason_code TEXT, integration_mode TEXT, base_ref TEXT, landing TEXT,
  FOREIGN KEY (mission_id) REFERENCES missions(id)
);
--> statement-breakpoint
CREATE TABLE teams (
  id TEXT PRIMARY KEY,
  owner_user_id TEXT,
  name TEXT NOT NULL,
  color TEXT,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE todo_external_ref (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  todo_id INTEGER NOT NULL REFERENCES project_todo(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  ref TEXT NOT NULL,
  url TEXT,
  label TEXT,
  plugin_id TEXT,
  created_at INTEGER NOT NULL,
  UNIQUE(provider, ref)
);
--> statement-breakpoint
CREATE TABLE todo_outcome (
  todo_id INTEGER PRIMARY KEY REFERENCES project_todo(id) ON DELETE CASCADE,
  resolution TEXT,
  public_note TEXT,
  duplicate_of TEXT,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE trace_spans (
  id TEXT PRIMARY KEY,
  trace_id TEXT NOT NULL,
  mission_id TEXT NOT NULL,
  parent_span_id TEXT,
  workflow_run_id TEXT,
  workflow_node_id TEXT,
  seq INTEGER NOT NULL,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  status TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  ended_at INTEGER,
  duration_ms INTEGER,
  input TEXT,
  output TEXT,
  error TEXT,
  tokens_in INTEGER,
  tokens_out INTEGER,
  cost_usd REAL,
  event_id_start INTEGER,
  event_id_end INTEGER,
  FOREIGN KEY (mission_id) REFERENCES missions(id)
);
--> statement-breakpoint
CREATE TABLE trigger_dedupe (
  trigger_id TEXT NOT NULL,
  key TEXT NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (trigger_id, key)
);
--> statement-breakpoint
CREATE TABLE trigger_deliveries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  trigger_id TEXT NOT NULL,
  at INTEGER NOT NULL,
  status TEXT NOT NULL,
  reason TEXT,
  delivery_key TEXT,
  excerpt TEXT,
  result TEXT
);
--> statement-breakpoint
CREATE TABLE trigger_outbox (
  id TEXT PRIMARY KEY,
  trigger_id TEXT NOT NULL,
  url TEXT NOT NULL,
  body TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_at INTEGER NOT NULL,
  delivered_at INTEGER,
  failed_at INTEGER,
  last_error TEXT,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE triggers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT,
  source TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  config TEXT NOT NULL DEFAULT '{}',
  filter TEXT,
  actions TEXT NOT NULL DEFAULT '[]',
  secret TEXT,
  owner_user_id TEXT,
  created_by TEXT NOT NULL DEFAULT 'user',
  creator_agent TEXT,
  -- Agent whose delegation list bounds the task actions, re-checked at every
  -- run; follows the last editor like grants. NULL = a human's trigger.
  acting_agent TEXT,
  grants TEXT,
  last_run_at INTEGER,
  next_run_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
, outbound_secret TEXT, approved_at INTEGER, script_pins TEXT, extra_skills TEXT, extra_mcp_servers TEXT, extra_allowed_tools TEXT);
--> statement-breakpoint
CREATE TABLE ui_documents (
  id TEXT PRIMARY KEY,
  mission_id TEXT NOT NULL,
  owner_user_id TEXT NOT NULL,
  origin_kind TEXT NOT NULL,
  origin_id TEXT,
  title TEXT NOT NULL,
  html TEXT NOT NULL,
  bridge TEXT NOT NULL DEFAULT 'timon',
  height INTEGER,
  expects_reply INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL,
  reply TEXT,
  resolved_by_kind TEXT,
  resolved_by_id TEXT,
  resolved_at INTEGER,
  ref_provider TEXT,
  ref TEXT,
  project TEXT,
  mission_title TEXT NOT NULL,
  task_id TEXT,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE ui_layout (
  owner TEXT NOT NULL DEFAULT '',
  scope TEXT NOT NULL,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (owner, scope)
);
--> statement-breakpoint
CREATE TABLE user_prefs (
  user_id TEXT PRIMARY KEY,
  theme TEXT NOT NULL,
  layout TEXT NOT NULL,
  scheme TEXT NOT NULL,
  updated_at INTEGER NOT NULL
, mission_title_model TEXT, model_favorites TEXT, plan_presets TEXT, dismissed_notices TEXT, theme_kept INTEGER);
--> statement-breakpoint
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  is_superadmin INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  last_login_at INTEGER
, avatar_url TEXT, welcome_stage TEXT, email_unverified INTEGER NOT NULL DEFAULT 0);
--> statement-breakpoint
CREATE TABLE workflow_run_nodes (
  run_id TEXT NOT NULL, node_id TEXT NOT NULL, attempt INTEGER NOT NULL DEFAULT 1, status TEXT NOT NULL,
  mission_id TEXT, input TEXT, output TEXT, error TEXT, taken_port TEXT, started_at INTEGER, ended_at INTEGER,
  tokens_in INTEGER, tokens_out INTEGER, PRIMARY KEY (run_id, node_id, attempt)
);
--> statement-breakpoint
CREATE TABLE workflow_runs (
  id TEXT PRIMARY KEY, workflow_id TEXT NOT NULL, version INTEGER NOT NULL, status TEXT NOT NULL,
  trigger TEXT NOT NULL, input TEXT, context TEXT NOT NULL, error TEXT, started_at INTEGER NOT NULL,
  ended_at INTEGER, owner_user_id TEXT, tokens_in INTEGER, tokens_out INTEGER, cost_usd REAL
);
--> statement-breakpoint
CREATE TABLE workflow_script_pins (workflow_id TEXT PRIMARY KEY, pins TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE workflow_triggers (
  workflow_id TEXT NOT NULL, node_id TEXT NOT NULL, kind TEXT NOT NULL, token TEXT,
  next_run_at INTEGER, last_run_at INTEGER, PRIMARY KEY (workflow_id, node_id)
);
--> statement-breakpoint
CREATE TABLE workflow_versions (
  workflow_id TEXT NOT NULL, version INTEGER NOT NULL, definition TEXT NOT NULL,
  published_at INTEGER NOT NULL, published_by TEXT, PRIMARY KEY (workflow_id, version)
);
--> statement-breakpoint
CREATE TABLE workflows (
  id TEXT PRIMARY KEY, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL, description TEXT,
  project TEXT, owner_user_id TEXT, draft TEXT NOT NULL, published_version INTEGER,
  enabled INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
  agent_name TEXT
);
--> statement-breakpoint
CREATE TABLE workspaces (
  slug TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  color TEXT,
  lead_agent TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX external_pr_reviews_mission ON external_pr_reviews(mission_id);
--> statement-breakpoint
CREATE INDEX forge_conflicts_pull ON forge_conflicts(project, repo, pr_number, state);
--> statement-breakpoint
CREATE INDEX forge_proposals_project_state ON forge_proposals(project, state);
--> statement-breakpoint
CREATE INDEX idx_agent_messages_owner ON agent_messages(owner_user_id);
--> statement-breakpoint
CREATE INDEX idx_api_tokens_mission ON api_tokens(mission_id);
--> statement-breakpoint
CREATE INDEX idx_api_tokens_user ON api_tokens(user_id);
--> statement-breakpoint
CREATE INDEX idx_approval_rules_agent ON approval_rules(agent, owner_user_id, scope);
--> statement-breakpoint
CREATE INDEX idx_approval_rules_mission ON approval_rules(mission_id) WHERE mission_id IS NOT NULL;
--> statement-breakpoint
CREATE INDEX idx_audit_log_at ON audit_log(at);
--> statement-breakpoint
CREATE INDEX idx_audit_log_user ON audit_log(user_id);
--> statement-breakpoint
CREATE INDEX idx_audit_run ON memory_audit(run_id);
--> statement-breakpoint
CREATE INDEX idx_backend_account_grants_user ON backend_account_grants(user_id);
--> statement-breakpoint
CREATE UNIQUE INDEX idx_backend_accounts_identity
  ON backend_accounts(backend, identity_key) WHERE identity_key IS NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX idx_backend_accounts_name
  ON backend_accounts(backend, COALESCE(owner_user_id, ''), name COLLATE NOCASE);
--> statement-breakpoint
CREATE INDEX idx_backend_accounts_owner ON backend_accounts(owner_user_id);
--> statement-breakpoint
CREATE INDEX idx_browser_profiles_owner ON browser_profiles(owner_user_id);
--> statement-breakpoint
CREATE UNIQUE INDEX idx_browser_profiles_scope ON browser_profiles(
  COALESCE(owner_user_id, ''), scope_kind, COALESCE(scope_ref, '')
) WHERE scope_kind <> 'custom';
--> statement-breakpoint
CREATE INDEX idx_browser_sessions_owner ON browser_sessions(owner_user_id);
--> statement-breakpoint
CREATE INDEX idx_browser_sessions_status ON browser_sessions(status);
--> statement-breakpoint
CREATE INDEX idx_command_requests_mission ON command_requests(mission_id, created_at);
--> statement-breakpoint
CREATE INDEX idx_command_requests_owner ON command_requests(owner_user_id, status, created_at);
--> statement-breakpoint
CREATE INDEX idx_dream_proposals_owner ON dream_proposals(owner_user_id);
--> statement-breakpoint
CREATE INDEX idx_dreams_status ON dream_proposals(status, kind);
--> statement-breakpoint
CREATE INDEX idx_egress_known_hosts_age ON egress_known_hosts(project_key, first_seen_at);
--> statement-breakpoint
CREATE INDEX idx_egress_known_hosts_mission ON egress_known_hosts(first_mission_id);
--> statement-breakpoint
CREATE INDEX idx_egress_log_mission ON egress_log(mission_id, id);
--> statement-breakpoint
CREATE INDEX idx_egress_log_started ON egress_log(started_at);
--> statement-breakpoint
CREATE INDEX idx_email_changes_expires ON email_changes(expires_at);
--> statement-breakpoint
CREATE INDEX idx_email_changes_user ON email_changes(user_id);
--> statement-breakpoint
CREATE INDEX idx_events_mission ON events(mission_id, id);
--> statement-breakpoint
CREATE INDEX idx_events_mission_chat ON events(mission_id, id) WHERE type NOT IN ('tool_progress') AND NOT (type = 'system' AND (payload LIKE '{"type":"system","subtype":"thinking\_tokens"%' ESCAPE '\' OR payload LIKE '{"type":"system","subtype":"status"%' ESCAPE '\'));
--> statement-breakpoint
CREATE INDEX idx_events_timestamp ON events(timestamp, mission_id);
--> statement-breakpoint
CREATE INDEX idx_layout_proposals_mission ON layout_proposals(mission_id, created_at);
--> statement-breakpoint
CREATE INDEX idx_layout_proposals_owner ON layout_proposals(owner_user_id, status, created_at);
--> statement-breakpoint
CREATE INDEX idx_learnings_kind_status ON learnings(kind, status);
--> statement-breakpoint
CREATE INDEX idx_learnings_project_status ON learnings(project, status);
--> statement-breakpoint
CREATE INDEX idx_mcp_tokens_mission ON mcp_tokens(mission_id);
--> statement-breakpoint
CREATE INDEX idx_memory_proposals_owner ON memory_proposals(owner_user_id);
--> statement-breakpoint
CREATE UNIQUE INDEX idx_mission_search_event ON mission_search(event_id, seq)
  WHERE event_id IS NOT NULL;
--> statement-breakpoint
CREATE INDEX idx_mission_search_mission ON mission_search(mission_id);
--> statement-breakpoint
CREATE UNIQUE INDEX idx_mission_search_prompt ON mission_search(mission_id)
  WHERE event_id IS NULL;
--> statement-breakpoint
CREATE INDEX idx_mission_stats_pending ON mission_stats(ready) WHERE ready = 0;
--> statement-breakpoint
CREATE INDEX idx_missions_ended ON missions(ended_at);
--> statement-breakpoint
CREATE INDEX idx_missions_owner ON missions(owner_user_id);
--> statement-breakpoint
CREATE INDEX idx_missions_owner_task ON missions(owner_user_id, task_id, started_at);
--> statement-breakpoint
CREATE INDEX idx_missions_parent ON missions(parent_mission_id);
--> statement-breakpoint
CREATE INDEX idx_missions_started ON missions(started_at);
--> statement-breakpoint
CREATE INDEX idx_missions_status ON missions(status);
--> statement-breakpoint
CREATE INDEX idx_missions_task ON missions(task_id);
--> statement-breakpoint
CREATE INDEX idx_missions_trace ON missions(trace_id);
--> statement-breakpoint
CREATE INDEX idx_missions_workflow_run ON missions(workflow_run_id) WHERE workflow_run_id IS NOT NULL;
--> statement-breakpoint
CREATE INDEX idx_msgs_from ON agent_messages(from_mission);
--> statement-breakpoint
CREATE INDEX idx_msgs_pending ON agent_messages(to_mission, to_agent) WHERE status = 'pending';
--> statement-breakpoint
CREATE INDEX idx_msgs_reply ON agent_messages(in_reply_to);
--> statement-breakpoint
CREATE INDEX idx_msgs_to_status ON agent_messages(to_agent, status, created_at);
--> statement-breakpoint
CREATE INDEX idx_notifications_active ON notifications(dismissed_at, created_at DESC);
--> statement-breakpoint
CREATE INDEX idx_notifications_mission ON notifications(mission_id) WHERE mission_id IS NOT NULL;
--> statement-breakpoint
CREATE INDEX idx_notifications_owner ON notifications(owner_user_id);
--> statement-breakpoint
CREATE INDEX idx_notifications_task ON notifications(task_id) WHERE task_id IS NOT NULL;
--> statement-breakpoint
CREATE INDEX idx_pipeline_run_steps_task ON pipeline_run_steps(task_id);
--> statement-breakpoint
CREATE INDEX idx_pipeline_runs_pipeline ON pipeline_runs(pipeline_id, started_at DESC);
--> statement-breakpoint
CREATE INDEX idx_pipeline_runs_plugin ON pipeline_runs(plugin_id) WHERE plugin_id IS NOT NULL;
--> statement-breakpoint
CREATE INDEX idx_pipelines_owner ON pipelines(owner_user_id);
--> statement-breakpoint
CREATE INDEX idx_plugin_outbox_due ON plugin_outbox(delivered_at, failed_at, next_at);
--> statement-breakpoint
CREATE INDEX idx_plugin_outbox_key ON plugin_outbox(plugin_id, key, seq);
--> statement-breakpoint
CREATE INDEX idx_project_todo_owner ON project_todo(owner_user_id);
--> statement-breakpoint
CREATE INDEX idx_project_todo_status ON project_todo(status, created_at);
--> statement-breakpoint
CREATE INDEX idx_projects_status_activity ON projects(status, last_activity DESC);
--> statement-breakpoint
CREATE INDEX idx_proposals_status ON memory_proposals(status, project);
--> statement-breakpoint
CREATE INDEX idx_push_deliveries_sub ON push_deliveries(subscription_id);
--> statement-breakpoint
CREATE INDEX idx_request_deliveries_open
  ON agent_request_deliveries(mission_id) WHERE settled_at IS NULL;
--> statement-breakpoint
CREATE INDEX idx_routines_enabled_next ON routines(enabled, next_run_at);
--> statement-breakpoint
CREATE INDEX idx_rules_agent ON memory_rules(agent);
--> statement-breakpoint
CREATE INDEX idx_rules_role ON memory_rules(role) WHERE scope='role';
--> statement-breakpoint
CREATE INDEX idx_rules_scope_project ON memory_rules(scope, project);
--> statement-breakpoint
CREATE INDEX idx_rules_status_tier ON memory_rules(status, tier, scope);
--> statement-breakpoint
CREATE INDEX idx_secret_access_at ON secret_access(at);
--> statement-breakpoint
CREATE INDEX idx_secret_access_secret ON secret_access(secret_id, at DESC);
--> statement-breakpoint
CREATE INDEX idx_secret_requests_mission ON secret_requests(mission_id, name, status);
--> statement-breakpoint
CREATE INDEX idx_secret_requests_open ON secret_requests(status, erased_at);
--> statement-breakpoint
CREATE INDEX idx_secrets_name ON secrets(name);
--> statement-breakpoint
CREATE INDEX idx_sessions_expires ON sessions(expires_at);
--> statement-breakpoint
CREATE INDEX idx_sessions_user ON sessions(user_id);
--> statement-breakpoint
CREATE INDEX idx_skill_attachments_scope ON skill_attachments(scope, target);
--> statement-breakpoint
CREATE INDEX idx_skill_reads_agent ON skill_reads(agent, at);
--> statement-breakpoint
CREATE INDEX idx_skill_reads_at ON skill_reads(at);
--> statement-breakpoint
CREATE INDEX idx_spans_mission ON trace_spans(mission_id, seq);
--> statement-breakpoint
CREATE INDEX idx_spans_mission_agg ON trace_spans(mission_id, kind, status, duration_ms);
--> statement-breakpoint
CREATE INDEX idx_spans_open ON trace_spans(status) WHERE status = 'running';
--> statement-breakpoint
CREATE INDEX idx_spans_run ON trace_spans(workflow_run_id, workflow_node_id, started_at);
--> statement-breakpoint
CREATE INDEX idx_spans_trace ON trace_spans(trace_id, started_at);
--> statement-breakpoint
CREATE INDEX idx_task_external_ref_task ON task_external_ref(task_id);
--> statement-breakpoint
CREATE INDEX idx_tasks_group ON tasks(group_id) WHERE group_id IS NOT NULL;
--> statement-breakpoint
CREATE INDEX idx_tasks_mission ON tasks(mission_id);
--> statement-breakpoint
CREATE INDEX idx_tasks_owner ON tasks(owner_user_id);
--> statement-breakpoint
CREATE INDEX idx_tasks_routine ON tasks(routine_id);
--> statement-breakpoint
CREATE INDEX idx_tasks_series ON tasks(series_id) WHERE series_id IS NOT NULL;
--> statement-breakpoint
CREATE INDEX idx_tasks_status ON tasks(status);
--> statement-breakpoint
CREATE INDEX idx_tasks_todo_id ON tasks(todo_id);
--> statement-breakpoint
CREATE INDEX idx_teams_owner ON teams(owner_user_id);
--> statement-breakpoint
CREATE INDEX idx_todo_external_ref_todo ON todo_external_ref(todo_id);
--> statement-breakpoint
CREATE INDEX idx_trigger_deliveries_trigger ON trigger_deliveries(trigger_id, id);
--> statement-breakpoint
CREATE INDEX idx_trigger_outbox_due ON trigger_outbox(delivered_at, failed_at, next_at);
--> statement-breakpoint
CREATE UNIQUE INDEX idx_triggers_slug ON triggers(slug) WHERE slug IS NOT NULL;
--> statement-breakpoint
CREATE INDEX idx_triggers_source_next ON triggers(source, enabled, next_run_at);
--> statement-breakpoint
CREATE INDEX idx_ui_documents_mission ON ui_documents(mission_id, created_at);
--> statement-breakpoint
CREATE INDEX idx_ui_documents_owner ON ui_documents(owner_user_id, status, created_at);
--> statement-breakpoint
CREATE UNIQUE INDEX idx_ui_documents_ref ON ui_documents(origin_id, ref_provider, ref) WHERE ref IS NOT NULL;
--> statement-breakpoint
CREATE INDEX idx_users_status ON users(status);
--> statement-breakpoint
CREATE INDEX idx_wf_nodes_mission ON workflow_run_nodes(mission_id);
--> statement-breakpoint
CREATE INDEX idx_wf_runs_open ON workflow_runs(status) WHERE status IN ('running','waiting');
--> statement-breakpoint
CREATE INDEX idx_wf_runs_owner ON workflow_runs(owner_user_id);
--> statement-breakpoint
CREATE INDEX idx_wf_runs_wf ON workflow_runs(workflow_id, started_at DESC);
--> statement-breakpoint
CREATE INDEX idx_workflow_runs_owner ON workflow_runs(owner_user_id);
--> statement-breakpoint
CREATE INDEX idx_workflows_owner ON workflows(owner_user_id);
--> statement-breakpoint
CREATE INDEX landing_repairs_integration ON landing_repairs(integration_id, created_at);
--> statement-breakpoint
CREATE INDEX landing_repairs_state ON landing_repairs(state);
--> statement-breakpoint
CREATE UNIQUE INDEX ux_secret_grants
  ON secret_grants(secret_id, scope_kind, COALESCE(scope_ref, ''));
