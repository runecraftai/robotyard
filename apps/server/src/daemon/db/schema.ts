import { sql } from 'drizzle-orm';
import { blob, check, foreignKey, index, integer, primaryKey, real, sqliteTable, text, unique, uniqueIndex, type AnySQLiteColumn } from 'drizzle-orm/sqlite-core';

/**
 * The daemon database, as Drizzle describes it.
 *
 * Generated table by table from `apps/server/tests/fixtures/schema/reference.json` —
 * the schema the S4 proof tree boots into a brand-new home and fills completely —
 * in the reference's own column order, with its declared types, NOT NULL flags,
 * defaults, primary keys, foreign keys with their actions, unique constraints,
 * partial indexes and CHECK expressions.
 *
 * Two things are deliberately not here, and the hand-written migration
 * `drizzle/0001_fts_and_triggers.sql` holds them: the two FTS5 virtual tables
 * (`memory_rules_fts`, `mission_search_fts`, whose shadow tables SQLite creates
 * itself) and the nine triggers. Drizzle's `sqlite-core` cannot describe either.
 *
 * Two ordinary tables are declared `WITHOUT ROWID` in the reference
 * (`mission_span_totals`, `mission_stats`) and are ordinary rowid tables here:
 * `sqlite-core` has no such declaration; 0000_baseline.sql retains their
 * WITHOUT ROWID clause from the reference.
 */

export const t_agent_messages = sqliteTable('agent_messages', {
  id: text('id').primaryKey(),
  from_mission: text('from_mission').notNull(),
  from_agent: text('from_agent').notNull(),
  to_agent: text('to_agent').notNull(),
  to_mission: text('to_mission'),
  kind: text('kind').notNull().default(sql`'msg'`),
  payload: text('payload').notNull(),
  in_reply_to: text('in_reply_to'),
  created_at: integer('created_at').notNull(),
  picked_at: integer('picked_at'),
  status: text('status').notNull().default(sql`'pending'`),
  owner_user_id: text('owner_user_id'),
  trace_id: text('trace_id'),
}, (t) => [
    index('idx_agent_messages_owner').on(t.owner_user_id),
    index('idx_msgs_from').on(t.from_mission),
    index('idx_msgs_pending').on(t.to_mission, t.to_agent).where(sql`status = 'pending'`),
    index('idx_msgs_reply').on(t.in_reply_to),
    index('idx_msgs_to_status').on(t.to_agent, t.status, t.created_at),
    foreignKey({ columns: [t.from_mission], foreignColumns: [t_missions.id as AnySQLiteColumn] }),
]);

export const t_agent_request_deliveries = sqliteTable('agent_request_deliveries', {
  request_id: text('request_id').primaryKey(),
  mission_id: text('mission_id').notNull(),
  event_id: integer('event_id').notNull(),
  settled_at: integer('settled_at'),
}, (t) => [
    index('idx_request_deliveries_open').on(t.mission_id).where(sql`settled_at IS NULL`),
    foreignKey({ columns: [t.mission_id], foreignColumns: [t_missions.id as AnySQLiteColumn] }).onDelete('cascade'),
    foreignKey({ columns: [t.request_id], foreignColumns: [t_agent_messages.id as AnySQLiteColumn] }).onDelete('cascade'),
]);

export const t_agent_session_fences = sqliteTable('agent_session_fences', {
  agent_name: text('agent_name').primaryKey(),
  fenced_at: integer('fenced_at').notNull(),
});

export const t_api_tokens = sqliteTable('api_tokens', {
  token_hash: text('token_hash').primaryKey(),
  user_id: text('user_id'),
  label: text('label'),
  scope: text('scope').notNull(),
  created_at: integer('created_at').notNull(),
  last_used_at: integer('last_used_at'),
  expires_at: integer('expires_at'),
  mission_id: text('mission_id'),
}, (t) => [
    index('idx_api_tokens_mission').on(t.mission_id),
    index('idx_api_tokens_user').on(t.user_id),
]);

export const t_approval_rules = sqliteTable('approval_rules', {
  id: text('id').primaryKey(),
  scope: text('scope').notNull(),
  owner_user_id: text('owner_user_id').notNull(),
  agent: text('agent').notNull(),
  mission_id: text('mission_id'),
  tool_name: text('tool_name').notNull(),
  command: text('command'),
  command_hash: text('command_hash'),
  content_state: text('content_state'),
  created_at: integer('created_at').notNull(),
}, (t) => [
    index('idx_approval_rules_agent').on(t.agent, t.owner_user_id, t.scope),
    index('idx_approval_rules_mission').on(t.mission_id).where(sql`mission_id IS NOT NULL`),
]);

export const t_audit_log = sqliteTable('audit_log', {
  id: text('id').primaryKey(),
  user_id: text('user_id'),
  action: text('action').notNull(),
  target: text('target'),
  at: integer('at').notNull(),
  ip: text('ip'),
  actor: text('actor'),
}, (t) => [
    index('idx_audit_log_at').on(t.at),
    index('idx_audit_log_user').on(t.user_id),
]);

export const t_backend_account_grants = sqliteTable('backend_account_grants', {
  account_id: text('account_id').notNull(),
  user_id: text('user_id').notNull(),
  granted_by: text('granted_by'),
  granted_at: integer('granted_at').notNull(),
}, (t) => [
    primaryKey({ columns: [t.account_id, t.user_id] }),
    index('idx_backend_account_grants_user').on(t.user_id),
    foreignKey({ columns: [t.account_id], foreignColumns: [t_backend_accounts.id as AnySQLiteColumn] }).onDelete('cascade'),
]);

export const t_backend_account_missions = sqliteTable('backend_account_missions', {
  mission_id: text('mission_id').primaryKey(),
  backend: text('backend').notNull(),
  account_id: text('account_id'),
  frozen_at: integer('frozen_at').notNull(),
});

export const t_backend_accounts = sqliteTable('backend_accounts', {
  id: text('id').primaryKey(),
  backend: text('backend').notNull(),
  name: text('name').notNull(),
  owner_user_id: text('owner_user_id'),
  status: text('status').notNull().default(sql`'active'`),
  created_by: text('created_by'),
  created_at: integer('created_at').notNull(),
  updated_at: integer('updated_at').notNull(),
  identity_key: text('identity_key'),
  identity_label: text('identity_label'),
}, (t) => [
    uniqueIndex('idx_backend_accounts_identity').on(t.backend, t.identity_key).where(sql`identity_key IS NOT NULL`),
    uniqueIndex('idx_backend_accounts_name').on(t.backend, sql`COALESCE(owner_user_id, '')`, sql`name COLLATE NOCASE`),
    index('idx_backend_accounts_owner').on(t.owner_user_id),
    check('backend_accounts_check_1', sql`status IN ('active', 'reauth')`),
]);

export const t_backend_cooldowns = sqliteTable('backend_cooldowns', {
  backend: text('backend').primaryKey(),
  until: integer('until').notNull(),
  quota_window: text('quota_window'),
  noted_at: integer('noted_at').notNull(),
  exact: integer('exact').notNull().default(sql`0`),
  kind: text('kind').notNull().default(sql`'rate_limit'`),
});

export const t_backend_overlays = sqliteTable('backend_overlays', {
  id: text('id').primaryKey(),
  disabled: integer('disabled').notNull().default(sql`0`),
  label: text('label'),
  icon: text('icon'),
  brand: text('brand'),
  rank: integer('rank'),
  models: text('models'),
  updated_at: integer('updated_at').notNull(),
});

export const t_browser_profiles = sqliteTable('browser_profiles', {
  id: text('id').primaryKey(),
  owner_user_id: text('owner_user_id'),
  name: text('name').notNull(),
  scope_kind: text('scope_kind').notNull(),
  scope_ref: text('scope_ref'),
  grants: text('grants').notNull().default(sql`'{}'`),
  created_at: integer('created_at').notNull(),
  updated_at: integer('updated_at').notNull(),
}, (t) => [
    index('idx_browser_profiles_owner').on(t.owner_user_id),
    uniqueIndex('idx_browser_profiles_scope').on(sql`COALESCE(owner_user_id, '')`, t.scope_kind, sql`COALESCE(scope_ref, '')`).where(sql`scope_kind <> 'custom'`),
    check('browser_profiles_check_1', sql`scope_kind IN ('general','project','agent','custom')`),
]);

export const t_browser_sessions = sqliteTable('browser_sessions', {
  project: text('project').primaryKey(),
  container_name: text('container_name').notNull(),
  cdp_port: integer('cdp_port').notNull(),
  novnc_port: integer('novnc_port').notNull(),
  status: text('status').notNull().default(sql`'stopped'`),
  started_at: integer('started_at'),
  stopped_at: integer('stopped_at'),
  last_used_at: integer('last_used_at'),
  open_tabs: text('open_tabs'),
  owner_user_id: text('owner_user_id'),
}, (t) => [
    index('idx_browser_sessions_owner').on(t.owner_user_id),
    index('idx_browser_sessions_status').on(t.status),
]);

export const t_command_requests = sqliteTable('command_requests', {
  id: text('id').primaryKey(),
  mission_id: text('mission_id').notNull(),
  owner_user_id: text('owner_user_id').notNull(),
  agent: text('agent').notNull(),
  command: text('command').notNull(),
  note: text('note'),
  session_id: text('session_id'),
  project: text('project'),
  mission_title: text('mission_title').notNull(),
  task_id: text('task_id'),
  choices: text('choices').notNull(),
  status: text('status').notNull().default(sql`'pending'`),
  created_at: integer('created_at').notNull(),
  resolved_at: integer('resolved_at'),
  origin_kind: text('origin_kind').notNull().default(sql`'agent'`),
  origin_id: text('origin_id'),
}, (t) => [
    index('idx_command_requests_mission').on(t.mission_id, t.created_at),
    index('idx_command_requests_owner').on(t.owner_user_id, t.status, t.created_at),
]);

export const t_dream_proposals = sqliteTable('dream_proposals', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  kind: text('kind').notNull(),
  project: text('project'),
  title: text('title').notNull(),
  body: text('body').notNull(),
  rationale: text('rationale'),
  effort: text('effort'),
  conviction: integer('conviction'),
  sources: text('sources'),
  status: text('status').notNull().default(sql`'pending'`),
  run_id: text('run_id'),
  created_at: integer('created_at').notNull(),
  decided_at: integer('decided_at'),
  snooze_until: integer('snooze_until'),
  owner_user_id: text('owner_user_id'),
}, (t) => [
    index('idx_dream_proposals_owner').on(t.owner_user_id),
    index('idx_dreams_status').on(t.status, t.kind),
]);

export const t_egress_known_hosts = sqliteTable('egress_known_hosts', {
  project_key: text('project_key').notNull(),
  host: text('host').notNull(),
  first_seen_at: integer('first_seen_at').notNull(),
  first_mission_id: text('first_mission_id').notNull(),
}, (t) => [
    primaryKey({ columns: [t.project_key, t.host] }),
    index('idx_egress_known_hosts_age').on(t.project_key, t.first_seen_at),
    index('idx_egress_known_hosts_mission').on(t.first_mission_id),
]);

export const t_egress_log = sqliteTable('egress_log', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  mission_id: text('mission_id').notNull(),
  method: text('method').notNull(),
  host: text('host').notNull(),
  port: integer('port').notNull(),
  status: integer('status').notNull(),
  bytes_out: integer('bytes_out').notNull(),
  bytes_in: integer('bytes_in').notNull(),
  started_at: integer('started_at').notNull(),
  duration_ms: integer('duration_ms').notNull(),
  error: text('error'),
}, (t) => [
    index('idx_egress_log_mission').on(t.mission_id, t.id),
    index('idx_egress_log_started').on(t.started_at),
]);

export const t_email_changes = sqliteTable('email_changes', {
  token_hash: text('token_hash').primaryKey(),
  user_id: text('user_id').notNull(),
  new_email: text('new_email').notNull(),
  created_at: integer('created_at').notNull(),
  expires_at: integer('expires_at').notNull(),
  confirmed_at: integer('confirmed_at'),
}, (t) => [
    index('idx_email_changes_expires').on(t.expires_at),
    index('idx_email_changes_user').on(t.user_id),
    foreignKey({ columns: [t.user_id], foreignColumns: [t_users.id as AnySQLiteColumn] }),
]);

export const t_events = sqliteTable('events', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  mission_id: text('mission_id').notNull(),
  type: text('type').notNull(),
  timestamp: integer('timestamp').notNull(),
  payload: text('payload').notNull(),
}, (t) => [
    index('idx_events_mission').on(t.mission_id, t.id),
    index('idx_events_mission_chat').on(t.mission_id, t.id).where(sql`type NOT IN ('tool_progress') AND NOT (type = 'system' AND (payload LIKE '{"type":"system","subtype":"thinking\_tokens"%' ESCAPE '\' OR payload LIKE '{"type":"system","subtype":"status"%' ESCAPE '\'))`),
    index('idx_events_timestamp').on(t.timestamp, t.mission_id),
    foreignKey({ columns: [t.mission_id], foreignColumns: [t_missions.id as AnySQLiteColumn] }),
]);

export const t_external_pr_reviews = sqliteTable('external_pr_reviews', {
  id: text('id').primaryKey(),
  project: text('project').notNull(),
  repo: text('repo').notNull(),
  pr_number: integer('pr_number').notNull(),
  state: text('state').notNull(),
  agent: text('agent').notNull(),
  brief: text('brief').notNull(),
  diff_path: text('diff_path'),
  head_sha: text('head_sha'),
  pr_updated_at: text('pr_updated_at'),
  mission_id: text('mission_id'),
  verdict: text('verdict'),
  report: text('report'),
  created_at: integer('created_at').notNull(),
  updated_at: integer('updated_at').notNull(),
  last_state: text('last_state'),
  last_agent: text('last_agent'),
  last_verdict: text('last_verdict'),
  last_report: text('last_report'),
  last_mission_id: text('last_mission_id'),
  last_pr_updated_at: text('last_pr_updated_at'),
  last_concluded_at: integer('last_concluded_at'),
}, (t) => [
    unique().on(t.project, t.repo, t.pr_number),
    index('external_pr_reviews_mission').on(t.mission_id),
]);

export const t_forge_conflicts = sqliteTable('forge_conflicts', {
  id: text('id').primaryKey(),
  project: text('project').notNull(),
  repo: text('repo').notNull(),
  pr_number: integer('pr_number').notNull(),
  head_repo: text('head_repo').notNull(),
  head_ref: text('head_ref').notNull(),
  head_sha: text('head_sha').notNull(),
  base_ref: text('base_ref').notNull(),
  base_sha: text('base_sha').notNull(),
  merged_tree: text('merged_tree').notNull(),
  files: text('files').notNull(),
  state: text('state').notNull(),
  scratch_dir: text('scratch_dir'),
  proposal_id: text('proposal_id'),
  resolved_tree: text('resolved_tree'),
  commit_sha: text('commit_sha'),
  commit_time: integer('commit_time'),
  created_by: text('created_by'),
  created_at: integer('created_at').notNull(),
  updated_at: integer('updated_at').notNull(),
}, (t) => [
    index('forge_conflicts_pull').on(t.project, t.repo, t.pr_number, t.state),
]);

export const t_forge_proposals = sqliteTable('forge_proposals', {
  id: text('id').primaryKey(),
  project: text('project').notNull(),
  repo: text('repo').notNull(),
  kind: text('kind').notNull(),
  target_type: text('target_type').notNull(),
  target_number: integer('target_number').notNull(),
  body: text('body').notNull(),
  state: text('state').notNull(),
  trigger: text('trigger').notNull(),
  idem_key: text('idem_key').notNull(),
  source_ref: text('source_ref'),
  created_by: text('created_by'),
  edited_by: text('edited_by'),
  published_by: text('published_by'),
  account: text('account'),
  result_url: text('result_url'),
  error_code: text('error_code'),
  error: text('error'),
  attempts: integer('attempts').notNull().default(sql`0`),
  created_at: integer('created_at').notNull(),
  updated_at: integer('updated_at').notNull(),
  published_at: integer('published_at'),
  payload: text('payload'),
}, (t) => [
    unique().on(t.project, t.idem_key),
    index('forge_proposals_project_state').on(t.project, t.state),
]);

export const t_host_sign_ins = sqliteTable('host_sign_ins', {
  backend: text('backend').primaryKey(),
  identity_key: text('identity_key').notNull(),
  identity_label: text('identity_label').notNull(),
  created_at: integer('created_at').notNull(),
  updated_at: integer('updated_at').notNull(),
});

export const t_integrations = sqliteTable('integrations', {
  id: text('id').primaryKey(),
  repo: text('repo').notNull(),
  branch: text('branch').notNull(),
  remote: text('remote').notNull(),
  target: text('target').notNull(),
  mode: text('mode').notNull(),
  project: text('project'),
  series_id: text('series_id'),
  state: text('state').notNull().default(sql`'branch'`),
  base_sha: text('base_sha'),
  head_sha: text('head_sha'),
  merge_sha: text('merge_sha'),
  pr_number: integer('pr_number'),
  pr_url: text('pr_url'),
  checks: text('checks'),
  last_polled_at: integer('last_polled_at'),
  created_at: integer('created_at').notNull(),
  updated_at: integer('updated_at').notNull(),
  landed_at: integer('landed_at'),
  notified_state: text('notified_state'),
  cleaned_at: integer('cleaned_at'),
  cleanup_started_at: integer('cleanup_started_at'),
  cleanup_token: text('cleanup_token'),
}, (t) => [
    unique().on(t.repo, t.branch),
]);

export const t_landing_repairs = sqliteTable('landing_repairs', {
  id: text('id').primaryKey(),
  integration_id: text('integration_id').notNull(),
  kind: text('kind').notNull(),
  task_id: text('task_id').notNull(),
  state: text('state').notNull(),
  head_before: text('head_before'),
  head_after: text('head_after'),
  error: text('error'),
  attempts: integer('attempts').notNull().default(sql`0`),
  created_by: text('created_by'),
  created_at: integer('created_at').notNull(),
  updated_at: integer('updated_at').notNull(),
}, (t) => [
    index('landing_repairs_integration').on(t.integration_id, t.created_at),
    index('landing_repairs_state').on(t.state),
]);

export const t_layout_proposals = sqliteTable('layout_proposals', {
  id: text('id').primaryKey(),
  kind: text('kind').notNull(),
  mission_id: text('mission_id').notNull(),
  owner_user_id: text('owner_user_id').notNull(),
  agent: text('agent').notNull(),
  payload: text('payload').notNull(),
  note: text('note'),
  project: text('project'),
  mission_title: text('mission_title').notNull(),
  task_id: text('task_id'),
  status: text('status').notNull().default(sql`'pending'`),
  created_at: integer('created_at').notNull(),
  resolved_at: integer('resolved_at'),
  origin_kind: text('origin_kind').notNull().default(sql`'agent'`),
  origin_id: text('origin_id'),
}, (t) => [
    index('idx_layout_proposals_mission').on(t.mission_id, t.created_at),
    index('idx_layout_proposals_owner').on(t.owner_user_id, t.status, t.created_at),
]);

export const t_learnings = sqliteTable('learnings', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  mission_id: text('mission_id'),
  agent: text('agent'),
  project: text('project'),
  role: text('role'),
  kind: text('kind').notNull(),
  text: text('text').notNull(),
  hash: text('hash'),
  ts: integer('ts').notNull(),
  status: text('status').notNull().default(sql`'raw'`),
}, (t) => [
    index('idx_learnings_kind_status').on(t.kind, t.status),
    index('idx_learnings_project_status').on(t.project, t.status),
]);

export const t_mcp_tokens = sqliteTable('mcp_tokens', {
  id: text('id').primaryKey(),
  token_hash: text('token_hash').notNull(),
  mission_id: text('mission_id').notNull(),
  agent_name: text('agent_name').notNull(),
  scopes: text('scopes').notNull(),
  issued_by: text('issued_by').notNull(),
  created_at: integer('created_at').notNull(),
  expires_at: integer('expires_at').notNull(),
  last_used_at: integer('last_used_at'),
}, (t) => [
    unique().on(t.token_hash),
    index('idx_mcp_tokens_mission').on(t.mission_id),
]);

export const t_memory_audit = sqliteTable('memory_audit', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  ts: integer('ts').notNull(),
  run_id: text('run_id'),
  scope: text('scope'),
  project: text('project'),
  agent: text('agent'),
  action: text('action').notNull(),
  rule_id: integer('rule_id'),
  target_rule_id: integer('target_rule_id'),
  candidate_text: text('candidate_text'),
  rationale: text('rationale'),
  reverted: integer('reverted').notNull().default(sql`0`),
}, (t) => [
    index('idx_audit_run').on(t.run_id),
]);

export const t_memory_proposals = sqliteTable('memory_proposals', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  scope: text('scope').notNull().default(sql`'project'`),
  project: text('project'),
  agent: text('agent'),
  kind: text('kind').notNull(),
  text: text('text').notNull(),
  rationale: text('rationale'),
  cluster_size: integer('cluster_size').notNull().default(sql`1`),
  source: text('source').notNull().default(sql`'synthesis'`),
  status: text('status').notNull().default(sql`'pending'`),
  created_at: integer('created_at').notNull(),
  decided_at: integer('decided_at'),
  owner_user_id: text('owner_user_id'),
}, (t) => [
    index('idx_memory_proposals_owner').on(t.owner_user_id),
    index('idx_proposals_status').on(t.status, t.project),
]);

export const t_memory_rules = sqliteTable('memory_rules', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  scope: text('scope').notNull(),
  project: text('project'),
  agent: text('agent'),
  kind: text('kind').notNull(),
  text: text('text').notNull(),
  source: text('source').notNull().default(sql`'manual'`),
  created_at: integer('created_at').notNull(),
  status: text('status').notNull().default(sql`'active'`),
  tier: text('tier').notNull().default(sql`'normal'`),
  supersedes: integer('supersedes'),
  support: integer('support').notNull().default(sql`1`),
  role: text('role'),
}, (t) => [
    index('idx_rules_agent').on(t.agent),
    index('idx_rules_role').on(t.role).where(sql`scope='role'`),
    index('idx_rules_scope_project').on(t.scope, t.project),
    index('idx_rules_status_tier').on(t.status, t.tier, t.scope),
]);

export const t_mission_prelude_fold = sqliteTable('mission_prelude_fold', {
  mission_id: text('mission_id').primaryKey(),
  version: integer('version').notNull(),
  up_to: integer('up_to').notNull(),
  state: text('state').notNull(),
  updated_at: integer('updated_at').notNull(),
}, (t) => [
    foreignKey({ columns: [t.mission_id], foreignColumns: [t_missions.id as AnySQLiteColumn] }).onDelete('cascade'),
]);

export const t_mission_remote_resume = sqliteTable('mission_remote_resume', {
  mission_id: text('mission_id').primaryKey(),
  state: text('state').notNull(),
  updated_at: integer('updated_at').notNull(),
}, (t) => [
    foreignKey({ columns: [t.mission_id], foreignColumns: [t_missions.id as AnySQLiteColumn] }).onDelete('cascade'),
]);

export const t_mission_search = sqliteTable('mission_search', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  mission_id: text('mission_id').notNull(),
  event_id: integer('event_id'),
  seq: integer('seq').notNull().default(sql`0`),
  role: text('role').notNull(),
  ts: integer('ts').notNull(),
  text: text('text').notNull(),
}, (t) => [
    uniqueIndex('idx_mission_search_event').on(t.event_id, t.seq).where(sql`event_id IS NOT NULL`),
    index('idx_mission_search_mission').on(t.mission_id),
    uniqueIndex('idx_mission_search_prompt').on(t.mission_id).where(sql`event_id IS NULL`),
]);

export const t_mission_search_state = sqliteTable('mission_search_state', {
  k: text('k').primaryKey(),
  v: integer('v').notNull(),
});

export const t_mission_span_totals = sqliteTable('mission_span_totals', {
  mission_id: text('mission_id').primaryKey().notNull(),
  spans: integer('spans').notNull(),
  tools: integer('tools').notNull(),
  errors: integer('errors').notNull(),
  duration_ms: integer('duration_ms').notNull(),
  tokens_in: integer('tokens_in').notNull(),
  tokens_out: integer('tokens_out').notNull(),
  cost_usd: real('cost_usd').notNull(),
});

export const t_mission_stats = sqliteTable('mission_stats', {
  mission_id: text('mission_id').primaryKey().notNull(),
  ready: integer('ready').notNull().default(sql`1`),
  backfill_cursor: integer('backfill_cursor').notNull().default(sql`0`),
  backfill_upto: integer('backfill_upto').notNull().default(sql`0`),
  event_count: integer('event_count').notNull().default(sql`0`),
  last_event_at: integer('last_event_at'),
  last_result_id: integer('last_result_id'),
  last_user_id: integer('last_user_id'),
  last_result_model: text('last_result_model'),
}, (t) => [
    index('idx_mission_stats_pending').on(t.ready).where(sql`ready = 0`),
]);

export const t_missions = sqliteTable('missions', {
  id: text('id').primaryKey(),
  agent_name: text('agent_name').notNull(),
  mission: text('mission').notNull(),
  status: text('status').notNull().default(sql`'running'`),
  started_at: integer('started_at').notNull(),
  ended_at: integer('ended_at'),
  exit_code: integer('exit_code'),
  source_channel: text('source_channel'),
  source_meta: text('source_meta'),
  total_cost_usd: real('total_cost_usd'),
  tokens_in: integer('tokens_in'),
  tokens_out: integer('tokens_out'),
  session_id: text('session_id'),
  summary: text('summary'),
  summary_at: integer('summary_at'),
  summary_event_id: integer('summary_event_id'),
  forked_from: text('forked_from'),
  backend_override: text('backend_override'),
  model_override: text('model_override'),
  title: text('title'),
  extra_skills: text('extra_skills'),
  extra_mcp_servers: text('extra_mcp_servers'),
  extra_allowed_tools: text('extra_allowed_tools'),
  cwd_override: text('cwd_override'),
  permission_mode_override: text('permission_mode_override'),
  parent_mission_id: text('parent_mission_id'),
  parent_agent: text('parent_agent'),
  task_id: text('task_id'),
  routine_id: text('routine_id'),
  documented_at: integer('documented_at'),
  mcp_servers_override: text('mcp_servers_override'),
  interrupted_reason: text('interrupted_reason'),
  reasoning_effort: text('reasoning_effort'),
  return_notified: integer('return_notified').notNull().default(sql`0`),
  title_source: text('title_source'),
  title_generation: integer('title_generation').notNull().default(sql`0`),
  owner_user_id: text('owner_user_id'),
  trace_id: text('trace_id'),
  workflow_run_id: text('workflow_run_id'),
  workflow_node_id: text('workflow_node_id'),
  browser_profile_id: text('browser_profile_id'),
  browser_profile_resolved: integer('browser_profile_resolved').notNull().default(sql`0`),
  user_engaged: integer('user_engaged').notNull().default(sql`0`),
  closure_ignored: integer('closure_ignored').notNull().default(sql`0`),
  history_purged_days: integer('history_purged_days'),
}, (t) => [
    index('idx_missions_ended').on(t.ended_at),
    index('idx_missions_owner').on(t.owner_user_id),
    index('idx_missions_owner_task').on(t.owner_user_id, t.task_id, t.started_at),
    index('idx_missions_parent').on(t.parent_mission_id),
    index('idx_missions_started').on(t.started_at),
    index('idx_missions_status').on(t.status),
    index('idx_missions_task').on(t.task_id),
    index('idx_missions_trace').on(t.trace_id),
    index('idx_missions_workflow_run').on(t.workflow_run_id).where(sql`workflow_run_id IS NOT NULL`),
]);

export const t_notifications = sqliteTable('notifications', {
  id: text('id').primaryKey(),
  type: text('type').notNull(),
  urgent: integer('urgent').notNull().default(sql`0`),
  title: text('title').notNull(),
  body: text('body'),
  task_id: text('task_id'),
  mission_id: text('mission_id'),
  anchor: text('anchor'),
  created_at: integer('created_at').notNull(),
  read_at: integer('read_at'),
  dismissed_at: integer('dismissed_at'),
  source: text('source'),
  dismiss_on: text('dismiss_on'),
  expires_at: integer('expires_at'),
  owner_user_id: text('owner_user_id'),
  message_code: text('message_code'),
}, (t) => [
    index('idx_notifications_active').on(t.dismissed_at, t.created_at),
    index('idx_notifications_mission').on(t.mission_id).where(sql`mission_id IS NOT NULL`),
    index('idx_notifications_owner').on(t.owner_user_id),
    index('idx_notifications_task').on(t.task_id).where(sql`task_id IS NOT NULL`),
]);

export const t_pipeline_run_steps = sqliteTable('pipeline_run_steps', {
  run_id: text('run_id').notNull(),
  step_id: text('step_id').notNull(),
  task_id: text('task_id').notNull(),
}, (t) => [
    primaryKey({ columns: [t.run_id, t.step_id] }),
    index('idx_pipeline_run_steps_task').on(t.task_id),
    foreignKey({ columns: [t.task_id], foreignColumns: [t_tasks.id as AnySQLiteColumn] }),
    foreignKey({ columns: [t.run_id], foreignColumns: [t_pipeline_runs.id as AnySQLiteColumn] }),
]);

export const t_pipeline_runs = sqliteTable('pipeline_runs', {
  id: text('id').primaryKey(),
  pipeline_id: text('pipeline_id').notNull(),
  input_payload: text('input_payload'),
  started_at: integer('started_at').notNull(),
  owner_user_id: text('owner_user_id'),
  plugin_id: text('plugin_id'),
}, (t) => [
    index('idx_pipeline_runs_pipeline').on(t.pipeline_id, t.started_at),
    index('idx_pipeline_runs_plugin').on(t.plugin_id).where(sql`plugin_id IS NOT NULL`),
    foreignKey({ columns: [t.pipeline_id], foreignColumns: [t_pipelines.id as AnySQLiteColumn] }),
]);

export const t_pipelines = sqliteTable('pipelines', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  description: text('description'),
  definition: text('definition').notNull(),
  created_at: integer('created_at').notNull(),
  updated_at: integer('updated_at').notNull(),
  owner_user_id: text('owner_user_id'),
}, (t) => [
    index('idx_pipelines_owner').on(t.owner_user_id),
]);

export const t_plugin_kv = sqliteTable('plugin_kv', {
  plugin_id: text('plugin_id').notNull(),
  key: text('key').notNull(),
  value: text('value').notNull(),
  updated_at: integer('updated_at').notNull(),
}, (t) => [
    primaryKey({ columns: [t.plugin_id, t.key] }),
]);

export const t_plugin_outbox = sqliteTable('plugin_outbox', {
  seq: integer('seq').primaryKey({ autoIncrement: true }),
  id: text('id').notNull(),
  plugin_id: text('plugin_id').notNull(),
  key: text('key'),
  method: text('method').notNull(),
  url: text('url'),
  url_secret: text('url_secret'),
  headers: text('headers').notNull(),
  body: text('body'),
  sign_secret: text('sign_secret'),
  auth_secret: text('auth_secret'),
  auth_header: text('auth_header'),
  auth_scheme: text('auth_scheme'),
  attempts: integer('attempts').notNull().default(sql`0`),
  next_at: integer('next_at').notNull(),
  delivered_at: integer('delivered_at'),
  failed_at: integer('failed_at'),
  last_error: text('last_error'),
  created_at: integer('created_at').notNull(),
}, (t) => [
    unique().on(t.id),
    index('idx_plugin_outbox_due').on(t.delivered_at, t.failed_at, t.next_at),
    index('idx_plugin_outbox_key').on(t.plugin_id, t.key, t.seq),
]);

export const t_project_todo = sqliteTable('project_todo', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  text: text('text').notNull(),
  project: text('project'),
  status: text('status').notNull().default(sql`'open'`),
  notes: text('notes'),
  created_at: integer('created_at').notNull(),
  updated_at: integer('updated_at').notNull(),
  done_at: integer('done_at'),
  promoted_task_id: text('promoted_task_id'),
  owner_user_id: text('owner_user_id'),
  author: text('author'),
  urgency: text('urgency'),
  progress: text('progress'),
}, (t) => [
    index('idx_project_todo_owner').on(t.owner_user_id),
    index('idx_project_todo_status').on(t.status, t.created_at),
]);

export const t_projects = sqliteTable('projects', {
  slug: text('slug').primaryKey(),
  name: text('name'),
  color: text('color'),
  icon: text('icon'),
  workspace: text('workspace'),
  cwd: text('cwd'),
  speech: text('speech'),
  kind: text('kind'),
  status: text('status').notNull().default(sql`'active'`),
  last_activity: integer('last_activity'),
  created_at: integer('created_at').notNull(),
  updated_at: integer('updated_at').notNull(),
  revenue_potential: integer('revenue_potential'),
  revenue_locked: integer('revenue_locked').notNull().default(sql`0`),
  progress: integer('progress'),
  score_rationale: text('score_rationale'),
  score_updated_at: integer('score_updated_at'),
  grepai_watch: text('grepai_watch'),
  created_by: text('created_by'),
  integration: text('integration'),
  extra_dirs: text('extra_dirs'),
}, (t) => [
    index('idx_projects_status_activity').on(t.status, t.last_activity),
]);

export const t_push_deliveries = sqliteTable('push_deliveries', {
  notification_id: text('notification_id').notNull(),
  subscription_id: text('subscription_id').notNull(),
  status: text('status').notNull(),
  sent_at: integer('sent_at').notNull(),
  error: text('error'),
}, (t) => [
    primaryKey({ columns: [t.notification_id, t.subscription_id] }),
    index('idx_push_deliveries_sub').on(t.subscription_id),
]);

export const t_push_subscriptions = sqliteTable('push_subscriptions', {
  id: text('id').primaryKey(),
  endpoint: text('endpoint').notNull(),
  p256dh: text('p256dh').notNull(),
  auth: text('auth').notNull(),
  device_label: text('device_label'),
  created_at: integer('created_at').notNull(),
  last_seen_at: integer('last_seen_at').notNull(),
  last_error: text('last_error'),
}, (t) => [
    unique().on(t.endpoint),
]);

export const t_routines = sqliteTable('routines', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  agent_name: text('agent_name').notNull(),
  prompt: text('prompt').notNull(),
  task_type: text('task_type').notNull().default(sql`'chore'`),
  cron_expr: text('cron_expr').notNull(),
  enabled: integer('enabled').notNull().default(sql`1`),
  project: text('project'),
  last_run_at: integer('last_run_at'),
  next_run_at: integer('next_run_at'),
  created_at: integer('created_at').notNull(),
  updated_at: integer('updated_at').notNull(),
  migrated_at: integer('migrated_at'),
}, (t) => [
    index('idx_routines_enabled_next').on(t.enabled, t.next_run_at),
]);

export const t_secret_access = sqliteTable('secret_access', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  secret_id: text('secret_id').notNull(),
  name: text('name').notNull(),
  mission_id: text('mission_id'),
  agent: text('agent'),
  at: integer('at').notNull(),
  kind: text('kind').notNull(),
  outcome: text('outcome').notNull(),
  detail: text('detail'),
}, (t) => [
    index('idx_secret_access_at').on(t.at),
    index('idx_secret_access_secret').on(t.secret_id, t.at),
]);

export const t_secret_grants = sqliteTable('secret_grants', {
  secret_id: text('secret_id').notNull(),
  scope_kind: text('scope_kind').notNull(),
  scope_ref: text('scope_ref'),
}, (t) => [
    primaryKey({ columns: [t.secret_id, t.scope_kind, t.scope_ref] }),
    uniqueIndex('ux_secret_grants').on(t.secret_id, t.scope_kind, sql`COALESCE(scope_ref, '')`),
    foreignKey({ columns: [t.secret_id], foreignColumns: [t_secrets.id as AnySQLiteColumn] }).onDelete('cascade'),
]);

export const t_secret_requests = sqliteTable('secret_requests', {
  id: text('id').primaryKey(),
  mission_id: text('mission_id').notNull(),
  owner_user_id: text('owner_user_id').notNull(),
  agent: text('agent').notNull(),
  name: text('name').notNull(),
  reason: text('reason').notNull(),
  lifetime: text('lifetime').notNull(),
  broker_spec: text('broker_spec'),
  browser_origin: text('browser_origin'),
  project: text('project'),
  mission_title: text('mission_title').notNull(),
  status: text('status').notNull().default(sql`'pending'`),
  secret_id: text('secret_id'),
  created_at: integer('created_at').notNull(),
  expires_at: integer('expires_at').notNull(),
  resolved_at: integer('resolved_at'),
  spent_at: integer('spent_at'),
  erased_at: integer('erased_at'),
}, (t) => [
    index('idx_secret_requests_mission').on(t.mission_id, t.name, t.status),
    index('idx_secret_requests_open').on(t.status, t.erased_at),
]);

export const t_secrets = sqliteTable('secrets', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  value_enc: text('value_enc').notNull(),
  mode: text('mode').notNull(),
  broker_spec: text('broker_spec'),
  note: text('note'),
  created_at: integer('created_at').notNull(),
  updated_at: integer('updated_at').notNull(),
  created_by: text('created_by'),
}, (t) => [
    index('idx_secrets_name').on(t.name),
]);

export const t_series_fallbacks = sqliteTable('series_fallbacks', {
  series_id: text('series_id').notNull(),
  scope: text('scope').notNull(),
  backend: text('backend'),
  model: text('model'),
  updated_at: integer('updated_at').notNull(),
}, (t) => [
    primaryKey({ columns: [t.series_id, t.scope] }),
]);

export const t_series_group_fallbacks = sqliteTable('series_group_fallbacks', {
  series_id: text('series_id').notNull(),
  plan_group: text('plan_group').notNull(),
  scope: text('scope').notNull(),
  backend: text('backend'),
  model: text('model'),
  updated_at: integer('updated_at').notNull(),
}, (t) => [
    primaryKey({ columns: [t.series_id, t.plan_group, t.scope] }),
]);

export const t_series_group_roles = sqliteTable('series_group_roles', {
  series_id: text('series_id').notNull(),
  plan_group: text('plan_group').notNull(),
  scope: text('scope').notNull(),
  backend: text('backend'),
  model: text('model'),
  updated_at: integer('updated_at').notNull(),
}, (t) => [
    primaryKey({ columns: [t.series_id, t.plan_group, t.scope] }),
]);

export const t_series_landing = sqliteTable('series_landing', {
  series_id: text('series_id').primaryKey(),
  resolves_issues: integer('resolves_issues').notNull(),
  updated_at: integer('updated_at').notNull(),
  project: text('project'),
  repo: text('repo'),
  branch: text('branch'),
  branch_kind: text('branch_kind'),
  mode: text('mode'),
  base_ref: text('base_ref'),
  finish: text('finish'),
});

export const t_series_roles = sqliteTable('series_roles', {
  series_id: text('series_id').notNull(),
  scope: text('scope').notNull(),
  backend: text('backend'),
  model: text('model'),
  updated_at: integer('updated_at').notNull(),
}, (t) => [
    primaryKey({ columns: [t.series_id, t.scope] }),
]);

export const t_sessions = sqliteTable('sessions', {
  token_hash: text('token_hash').primaryKey(),
  user_id: text('user_id').notNull(),
  created_at: integer('created_at').notNull(),
  expires_at: integer('expires_at').notNull(),
  last_seen: integer('last_seen').notNull(),
  user_agent: text('user_agent'),
}, (t) => [
    index('idx_sessions_expires').on(t.expires_at),
    index('idx_sessions_user').on(t.user_id),
    foreignKey({ columns: [t.user_id], foreignColumns: [t_users.id as AnySQLiteColumn] }),
]);

export const t_settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updated_at: integer('updated_at').notNull(),
});

export const t_skill_attachments = sqliteTable('skill_attachments', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  skill: text('skill').notNull(),
  scope: text('scope').notNull(),
  target: text('target').notNull().default(sql`''`),
  mode: text('mode').notNull().default(sql`'include'`),
  exclude: integer('exclude').notNull().default(sql`0`),
  created_at: integer('created_at').notNull(),
  updated_at: integer('updated_at').notNull(),
}, (t) => [
    unique().on(t.skill, t.scope, t.target),
    index('idx_skill_attachments_scope').on(t.scope, t.target),
]);

export const t_skill_reads = sqliteTable('skill_reads', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  skill: text('skill').notNull(),
  mission_id: text('mission_id').notNull(),
  agent: text('agent').notNull(),
  at: integer('at').notNull(),
}, (t) => [
    index('idx_skill_reads_agent').on(t.agent, t.at),
    index('idx_skill_reads_at').on(t.at),
]);

export const t_task_external_ref = sqliteTable('task_external_ref', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  task_id: text('task_id').notNull(),
  provider: text('provider').notNull(),
  ref: text('ref').notNull(),
  url: text('url'),
  label: text('label'),
  plugin_id: text('plugin_id'),
  created_at: integer('created_at').notNull(),
}, (t) => [
    unique().on(t.provider, t.ref),
    index('idx_task_external_ref_task').on(t.task_id),
    foreignKey({ columns: [t.task_id], foreignColumns: [t_tasks.id as AnySQLiteColumn] }).onDelete('cascade'),
]);

export const t_tasks = sqliteTable('tasks', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  description: text('description'),
  agent_name: text('agent_name').notNull(),
  status: text('status').notNull().default(sql`'PENDING'`),
  priority: integer('priority').notNull().default(sql`3`),
  deps: text('deps').notNull().default(sql`'[]'`),
  mission_id: text('mission_id'),
  created_at: integer('created_at').notNull(),
  updated_at: integer('updated_at').notNull(),
  scheduled_at: integer('scheduled_at'),
  blocked_reason: text('blocked_reason'),
  done_comment: text('done_comment'),
  extra_skills: text('extra_skills'),
  extra_mcp_servers: text('extra_mcp_servers'),
  extra_allowed_tools: text('extra_allowed_tools'),
  type: text('type').notNull().default(sql`'chore'`),
  worktree_path: text('worktree_path'),
  branch_name: text('branch_name'),
  base_branch: text('base_branch'),
  merged_commit_sha: text('merged_commit_sha'),
  pipeline: text('pipeline'),
  backend_override: text('backend_override'),
  model_override: text('model_override'),
  permission_mode_override: text('permission_mode_override'),
  fallback_backend_override: text('fallback_backend_override'),
  fallback_model_override: text('fallback_model_override'),
  routine_id: text('routine_id'),
  trigger_id: text('trigger_id'),
  iteration: integer('iteration').notNull().default(sql`1`),
  verification_root_id: text('verification_root_id'),
  group_id: text('group_id'),
  plan_group: text('plan_group'),
  group_notified: integer('group_notified').notNull().default(sql`0`),
  return_notified: integer('return_notified').notNull().default(sql`0`),
  silent_return: integer('silent_return').notNull().default(sql`0`),
  mirror: integer('mirror').notNull().default(sql`0`),
  chain_ran: integer('chain_ran').notNull().default(sql`0`),
  chain_started_at: integer('chain_started_at'),
  chain_attempts: integer('chain_attempts').notNull().default(sql`0`),
  creator_mission_id: text('creator_mission_id'),
  series_id: text('series_id'),
  interrupted_reason: text('interrupted_reason'),
  requeue_count: integer('requeue_count').notNull().default(sql`0`),
  quota_resets_at: integer('quota_resets_at'),
  blind_quota_deaths: integer('blind_quota_deaths').notNull().default(sql`0`),
  project: text('project'),
  owner_user_id: text('owner_user_id'),
  trace_id: text('trace_id'),
  todo_id: integer('todo_id'),
  done_summary: text('done_summary'),
  started_at: integer('started_at'),
  parent_task_id: text('parent_task_id'),
  blocked_reason_code: text('blocked_reason_code'),
  integration_mode: text('integration_mode'),
  base_ref: text('base_ref'),
  landing: text('landing'),
}, (t) => [
    index('idx_tasks_group').on(t.group_id).where(sql`group_id IS NOT NULL`),
    index('idx_tasks_mission').on(t.mission_id),
    index('idx_tasks_owner').on(t.owner_user_id),
    index('idx_tasks_routine').on(t.routine_id),
    index('idx_tasks_series').on(t.series_id).where(sql`series_id IS NOT NULL`),
    index('idx_tasks_status').on(t.status),
    index('idx_tasks_todo_id').on(t.todo_id),
    foreignKey({ columns: [t.mission_id], foreignColumns: [t_missions.id as AnySQLiteColumn] }),
]);

export const t_teams = sqliteTable('teams', {
  id: text('id').primaryKey(),
  owner_user_id: text('owner_user_id'),
  name: text('name').notNull(),
  color: text('color'),
  created_at: integer('created_at').notNull(),
}, (t) => [
    index('idx_teams_owner').on(t.owner_user_id),
]);

export const t_todo_external_ref = sqliteTable('todo_external_ref', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  todo_id: integer('todo_id').notNull(),
  provider: text('provider').notNull(),
  ref: text('ref').notNull(),
  url: text('url'),
  label: text('label'),
  plugin_id: text('plugin_id'),
  created_at: integer('created_at').notNull(),
}, (t) => [
    unique().on(t.provider, t.ref),
    index('idx_todo_external_ref_todo').on(t.todo_id),
    foreignKey({ columns: [t.todo_id], foreignColumns: [t_project_todo.id as AnySQLiteColumn] }).onDelete('cascade'),
]);

export const t_todo_outcome = sqliteTable('todo_outcome', {
  todo_id: integer('todo_id').primaryKey(),
  resolution: text('resolution'),
  public_note: text('public_note'),
  duplicate_of: text('duplicate_of'),
  updated_at: integer('updated_at').notNull(),
}, (t) => [
    foreignKey({ columns: [t.todo_id], foreignColumns: [t_project_todo.id as AnySQLiteColumn] }).onDelete('cascade'),
]);

export const t_trace_spans = sqliteTable('trace_spans', {
  id: text('id').primaryKey(),
  trace_id: text('trace_id').notNull(),
  mission_id: text('mission_id').notNull(),
  parent_span_id: text('parent_span_id'),
  workflow_run_id: text('workflow_run_id'),
  workflow_node_id: text('workflow_node_id'),
  seq: integer('seq').notNull(),
  kind: text('kind').notNull(),
  name: text('name').notNull(),
  status: text('status').notNull(),
  started_at: integer('started_at').notNull(),
  ended_at: integer('ended_at'),
  duration_ms: integer('duration_ms'),
  input: text('input'),
  output: text('output'),
  error: text('error'),
  tokens_in: integer('tokens_in'),
  tokens_out: integer('tokens_out'),
  cost_usd: real('cost_usd'),
  event_id_start: integer('event_id_start'),
  event_id_end: integer('event_id_end'),
}, (t) => [
    index('idx_spans_mission').on(t.mission_id, t.seq),
    index('idx_spans_mission_agg').on(t.mission_id, t.kind, t.status, t.duration_ms),
    index('idx_spans_open').on(t.status).where(sql`status = 'running'`),
    index('idx_spans_run').on(t.workflow_run_id, t.workflow_node_id, t.started_at),
    index('idx_spans_trace').on(t.trace_id, t.started_at),
    foreignKey({ columns: [t.mission_id], foreignColumns: [t_missions.id as AnySQLiteColumn] }),
]);

export const t_trigger_dedupe = sqliteTable('trigger_dedupe', {
  trigger_id: text('trigger_id').notNull(),
  key: text('key').notNull(),
  at: integer('at').notNull(),
}, (t) => [
    primaryKey({ columns: [t.trigger_id, t.key] }),
]);

export const t_trigger_deliveries = sqliteTable('trigger_deliveries', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  trigger_id: text('trigger_id').notNull(),
  at: integer('at').notNull(),
  status: text('status').notNull(),
  reason: text('reason'),
  delivery_key: text('delivery_key'),
  excerpt: text('excerpt'),
  result: text('result'),
}, (t) => [
    index('idx_trigger_deliveries_trigger').on(t.trigger_id, t.id),
]);

export const t_trigger_outbox = sqliteTable('trigger_outbox', {
  id: text('id').primaryKey(),
  trigger_id: text('trigger_id').notNull(),
  url: text('url').notNull(),
  body: text('body').notNull(),
  attempts: integer('attempts').notNull().default(sql`0`),
  next_at: integer('next_at').notNull(),
  delivered_at: integer('delivered_at'),
  failed_at: integer('failed_at'),
  last_error: text('last_error'),
  created_at: integer('created_at').notNull(),
}, (t) => [
    index('idx_trigger_outbox_due').on(t.delivered_at, t.failed_at, t.next_at),
]);

export const t_triggers = sqliteTable('triggers', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  slug: text('slug'),
  source: text('source').notNull(),
  enabled: integer('enabled').notNull().default(sql`1`),
  config: text('config').notNull().default(sql`'{}'`),
  filter: text('filter'),
  actions: text('actions').notNull().default(sql`'[]'`),
  secret: text('secret'),
  owner_user_id: text('owner_user_id'),
  created_by: text('created_by').notNull().default(sql`'user'`),
  creator_agent: text('creator_agent'),
  acting_agent: text('acting_agent'),
  grants: text('grants'),
  last_run_at: integer('last_run_at'),
  next_run_at: integer('next_run_at'),
  created_at: integer('created_at').notNull(),
  updated_at: integer('updated_at').notNull(),
  outbound_secret: text('outbound_secret'),
  approved_at: integer('approved_at'),
  script_pins: text('script_pins'),
  extra_skills: text('extra_skills'),
  extra_mcp_servers: text('extra_mcp_servers'),
  extra_allowed_tools: text('extra_allowed_tools'),
}, (t) => [
    uniqueIndex('idx_triggers_slug').on(t.slug).where(sql`slug IS NOT NULL`),
    index('idx_triggers_source_next').on(t.source, t.enabled, t.next_run_at),
]);

export const t_ui_documents = sqliteTable('ui_documents', {
  id: text('id').primaryKey(),
  mission_id: text('mission_id').notNull(),
  owner_user_id: text('owner_user_id').notNull(),
  origin_kind: text('origin_kind').notNull(),
  origin_id: text('origin_id'),
  title: text('title').notNull(),
  html: text('html').notNull(),
  bridge: text('bridge').notNull().default(sql`'timon'`),
  height: integer('height'),
  expects_reply: integer('expects_reply').notNull().default(sql`0`),
  status: text('status').notNull(),
  reply: text('reply'),
  resolved_by_kind: text('resolved_by_kind'),
  resolved_by_id: text('resolved_by_id'),
  resolved_at: integer('resolved_at'),
  ref_provider: text('ref_provider'),
  ref: text('ref'),
  project: text('project'),
  mission_title: text('mission_title').notNull(),
  task_id: text('task_id'),
  created_at: integer('created_at').notNull(),
}, (t) => [
    index('idx_ui_documents_mission').on(t.mission_id, t.created_at),
    index('idx_ui_documents_owner').on(t.owner_user_id, t.status, t.created_at),
    uniqueIndex('idx_ui_documents_ref').on(t.origin_id, t.ref_provider, t.ref).where(sql`ref IS NOT NULL`),
]);

export const t_ui_layout = sqliteTable('ui_layout', {
  owner: text('owner').notNull().default(sql`''`),
  scope: text('scope').notNull(),
  value: text('value').notNull(),
  updated_at: integer('updated_at').notNull(),
}, (t) => [
    primaryKey({ columns: [t.owner, t.scope] }),
]);

export const t_user_prefs = sqliteTable('user_prefs', {
  user_id: text('user_id').primaryKey(),
  theme: text('theme').notNull(),
  layout: text('layout').notNull(),
  scheme: text('scheme').notNull(),
  updated_at: integer('updated_at').notNull(),
  mission_title_model: text('mission_title_model'),
  model_favorites: text('model_favorites'),
  plan_presets: text('plan_presets'),
  dismissed_notices: text('dismissed_notices'),
  theme_kept: integer('theme_kept'),
});

export const t_users = sqliteTable('users', {
  id: text('id').primaryKey(),
  email: text('email').notNull(),
  name: text('name').notNull(),
  password_hash: text('password_hash').notNull(),
  status: text('status').notNull().default(sql`'active'`),
  is_superadmin: integer('is_superadmin').notNull().default(sql`0`),
  created_at: integer('created_at').notNull(),
  last_login_at: integer('last_login_at'),
  avatar_url: text('avatar_url'),
  welcome_stage: text('welcome_stage'),
  email_unverified: integer('email_unverified').notNull().default(sql`0`),
}, (t) => [
    unique().on(t.email),
    index('idx_users_status').on(t.status),
]);

export const t_workflow_run_nodes = sqliteTable('workflow_run_nodes', {
  run_id: text('run_id').notNull(),
  node_id: text('node_id').notNull(),
  attempt: integer('attempt').notNull().default(sql`1`),
  status: text('status').notNull(),
  mission_id: text('mission_id'),
  input: text('input'),
  output: text('output'),
  error: text('error'),
  taken_port: text('taken_port'),
  started_at: integer('started_at'),
  ended_at: integer('ended_at'),
  tokens_in: integer('tokens_in'),
  tokens_out: integer('tokens_out'),
}, (t) => [
    primaryKey({ columns: [t.run_id, t.node_id, t.attempt] }),
    index('idx_wf_nodes_mission').on(t.mission_id),
]);

export const t_workflow_runs = sqliteTable('workflow_runs', {
  id: text('id').primaryKey(),
  workflow_id: text('workflow_id').notNull(),
  version: integer('version').notNull(),
  status: text('status').notNull(),
  trigger: text('trigger').notNull(),
  input: text('input'),
  context: text('context').notNull(),
  error: text('error'),
  started_at: integer('started_at').notNull(),
  ended_at: integer('ended_at'),
  owner_user_id: text('owner_user_id'),
  tokens_in: integer('tokens_in'),
  tokens_out: integer('tokens_out'),
  cost_usd: real('cost_usd'),
}, (t) => [
    index('idx_wf_runs_open').on(t.status).where(sql`status IN ('running','waiting')`),
    index('idx_wf_runs_owner').on(t.owner_user_id),
    index('idx_wf_runs_wf').on(t.workflow_id, t.started_at),
    index('idx_workflow_runs_owner').on(t.owner_user_id),
]);

export const t_workflow_script_pins = sqliteTable('workflow_script_pins', {
  workflow_id: text('workflow_id').primaryKey(),
  pins: text('pins').notNull(),
});

export const t_workflow_triggers = sqliteTable('workflow_triggers', {
  workflow_id: text('workflow_id').notNull(),
  node_id: text('node_id').notNull(),
  kind: text('kind').notNull(),
  token: text('token'),
  next_run_at: integer('next_run_at'),
  last_run_at: integer('last_run_at'),
}, (t) => [
    primaryKey({ columns: [t.workflow_id, t.node_id] }),
]);

export const t_workflow_versions = sqliteTable('workflow_versions', {
  workflow_id: text('workflow_id').notNull(),
  version: integer('version').notNull(),
  definition: text('definition').notNull(),
  published_at: integer('published_at').notNull(),
  published_by: text('published_by'),
}, (t) => [
    primaryKey({ columns: [t.workflow_id, t.version] }),
]);

export const t_workflows = sqliteTable('workflows', {
  id: text('id').primaryKey(),
  slug: text('slug').notNull(),
  name: text('name').notNull(),
  description: text('description'),
  project: text('project'),
  owner_user_id: text('owner_user_id'),
  draft: text('draft').notNull(),
  published_version: integer('published_version'),
  enabled: integer('enabled').notNull().default(sql`1`),
  created_at: integer('created_at').notNull(),
  updated_at: integer('updated_at').notNull(),
  agent_name: text('agent_name'),
}, (t) => [
    unique().on(t.slug),
    index('idx_workflows_owner').on(t.owner_user_id),
]);

export const t_workspaces = sqliteTable('workspaces', {
  slug: text('slug').primaryKey(),
  name: text('name').notNull(),
  color: text('color'),
  lead_agent: text('lead_agent'),
  created_at: integer('created_at').notNull(),
  updated_at: integer('updated_at').notNull(),
});
