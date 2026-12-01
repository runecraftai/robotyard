import { readFileSync, statSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';

import { Elysia } from 'elysia';

import {
  DAEMON_DEFAULT_HOST,
  DAEMON_DEFAULT_PORT,
  PRODUCT_NAME,
  SELECTED_PROVIDER,
  SESSION_COOKIE,
  isSelectedProvider,
  isSelectedProviderAccount,
} from '@robotyard/contracts';

/**
 * The gateway: the only HTTP surface a browser talks to.
 *
 * Its compiler options live in `tsconfig.gateway.json`, which excludes the daemon
 * sources, so a gateway file that imports daemon code fails `tsc -b` instead of
 * shipping. It reads no database, holds no identity, and never invents one: the
 * browser's own cookie is the only credential that crosses to the daemon.
 *
 * The relay is bounded on purpose. Every browser route of slice S1 is listed
 * below with its methods, the fields it accepts and the fields the daemon's
 * answer is projected to; anything else under `/api` is a JSON 404, and a listed
 * path reached with another method is a 405. Host, Origin and fetch metadata are
 * checked first — before the route and the method — so a rebound domain or a
 * cross-site page never reaches the daemon at all, and neither does an action
 * the approved Surface does not offer.
 */

export type GatewayOptions = {
  /** Origin of the private local daemon, e.g. `http://127.0.0.1:4310`. */
  upstream?: string;
  /** The built SPA to serve; absent means API only (dev serving is Vite's). */
  webRoot?: string | null;
};

/** How one field of a documented body may be typed. */
type FieldType = 'string' | 'array' | 'strings' | 'object' | 'boolean';

/** The body a listed route accepts: these keys, these types, these literals. */
type BodyShape = {
  keys: readonly string[];
  required?: readonly string[];
  types?: Readonly<Record<string, FieldType>>;
  /** Keys whose null is a value of its own (a field cleared on purpose). */
  nullish?: readonly string[];
  values?: Readonly<Record<string, readonly (string | number | boolean)[]>>;
};

/** What a guard may read besides the body: the daemon it is about to relay to. */
type GuardContext = { upstream: string };

/** A refusal of its own (`status`, `code`), or `null` when the request may pass. */
type GuardVerdict = { status: number; code: string } | null;

type Relayed = {
  methods: readonly string[];
  path: RegExp;
  /** The query parameters the Surface names; any other one is refused. */
  query?: readonly string[];
  /** The error code of a refused query (documented per route). */
  queryCode?: string;
  /** An attempt is named on every browser sign-in read and action. */
  loginAttempt?: true;
  /** The route that issues that attempt: never cached, and a body it cannot project is a `502`. */
  issuesAttempt?: true;
  /** The JSON body the Surface names, for the methods that carry one. */
  body?: BodyShape;
  /** The largest body this route accepts, in UTF-8 bytes; above it is `413 too_large`. */
  maxBodyBytes?: number;
  /** A refusal decided from the (validated) body, with its documented code. */
  guard?: (body: Record<string, unknown>, request: Request, context: GuardContext) => GuardVerdict | Promise<GuardVerdict>;
  /** The documented projection of the daemon's answer. */
  project: (body: unknown) => unknown;
};

const USER_FIELDS = ['id', 'email', 'name', 'status', 'is_superadmin', 'created_at', 'last_login_at', 'avatar_url'] as const;
const AGENT_FIELDS = ['name', 'look', 'role', 'backend', 'model', 'permission_mode', 'skills', 'mcp_servers', 'directives', 'cwd'] as const;
const MISSION_FIELDS = ['id', 'agent_name', 'source_channel', 'started_at', 'last_event_at', 'status'] as const;
const MISSION_VIEW_FIELDS = ['id', 'agent_name', 'status', 'running', 'turn_active', 'turn_complete', 'has_more', 'oldest_event_id', 'newest_event_id', 'reset', 'prelude', 'resolutions'] as const;
/** The one provider page a device-code prompt may send the browser to: exact origin and path. */
const DEVICE_CODE_URL = 'https://auth.openai.com/codex/device';
/** The Codex declaration's device code (`ABCD-12345`): four to eight groups, one dash. */
const DEVICE_CODE = /^[A-Z0-9]{4,8}-[A-Z0-9]{4,8}$/;
/** The failure classes the daemon names; prose never crosses. */
const LOGIN_FAILURES: readonly string[] = [
  'expired', 'cancelled', 'code_rejected', 'duplicate', 'mismatch',
  'not_signed_in', 'cli_failed', 'cli_missing', 'unsupported', 'not_saved',
];
const PROVIDER_CLI_FIELDS = ['provider', 'name', 'label', 'installed', 'ready', 'reason'] as const;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The named fields of a JSON object; unknown ones never reach the browser. */
function pick(value: unknown, keys: readonly string[]): Record<string, unknown> | null {
  if (!isObject(value)) return null;
  const out: Record<string, unknown> = {};
  for (const key of keys) if (value[key] !== undefined) out[key] = value[key];
  return out;
}

function pickList(value: unknown, project: (item: unknown) => unknown): unknown[] {
  if (!Array.isArray(value)) return [];
  return value.map(project).filter((item) => item !== null);
}

const bool = (value: unknown): boolean => value === true;
const text = (value: unknown): string | null => (typeof value === 'string' ? value : null);
const number = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);

const projectUser = (value: unknown) => pick(value, USER_FIELDS);
/** The Surface's `Account`: `{id,instanceId,backend,name,status,ready}`, from the daemon's own names. */
const projectAccount = (value: unknown) => {
  if (!isObject(value)) return null;
  return {
    id: text(value.id),
    instanceId: text(value.instance),
    backend: text(value.backend),
    name: text(value.name),
    status: text(value.state),
    ready: value.connected === true,
  };
};

/**
 * The interactive sign-in, projected to the Surface's flat view.
 *
 * The daemon's answer is a `LoginView`: a state, a nested `prompt`, a failure,
 * the account's identity and times. Only the state, the expiry, a stable failure
 * class and — for a real, unexpired device-code prompt of the selected lane on
 * the one provider page — the URL and the code cross. `verifying` is a pending
 * `waiting` with no hints; `failed` + `cancelled` is `cancelled`; terminal
 * states carry no hints. Anything unexpected fails closed: `waiting`, no link.
 */
function projectLogin(value: unknown): unknown {
  if (!isObject(value)) return null;
  const state = text(value.state);
  const expiresAt = number(value.expiresAt);
  const base = { attemptId: text(value.attemptId), ...(expiresAt === null ? {} : { expiresAt }) };
  if (state === 'failed') {
    const failure = text(value.failure);
    return {
      state: failure === 'cancelled' ? 'cancelled' : 'failed',
      ...(failure !== null && LOGIN_FAILURES.includes(failure) ? { reason: failure } : {}),
      ...base,
    };
  }
  if (state === 'connected') return { state: 'connected', ...base };
  if (state === 'starting') return { state: 'starting', ...base };
  if (state === 'stopping') return { state: 'stopping', ...base };
  if (state !== 'waiting' && state !== 'verifying') return { state: 'unknown', ...base };

  const prompt = isObject(value.prompt) ? value.prompt : null;
  const expired = expiresAt === null || expiresAt <= Date.now();
  const lane = isSelectedProvider(text(value.backend));
  const url = text(prompt?.url);
  const code = text(prompt?.code);
  const hints =
    !expired
    && lane
    && prompt?.kind === 'device-code'
    && url === DEVICE_CODE_URL
    && code !== null
    && DEVICE_CODE.test(code);
  if (state === 'verifying') return { state: 'waiting', ...base };
  // Suppressing an expired or unsupported hint is not a process-exit verdict.
  if (!hints) return { state: 'unknown', ...base };
  return { state: 'waiting', verificationUrl: url, userCode: code, ...base };
}

/** The sign-in attempt's identity, issued by the daemon with its own clock (R1). */
const LOGIN_ATTEMPT_ID = /^\d{13}\.[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

function projectLoginAttempt(body: unknown) {
  const attemptId = isObject(body) && isObject(body.attempt) ? text(body.attempt.attemptId) : null;
  return attemptId !== null && LOGIN_ATTEMPT_ID.test(attemptId) ? { attempt: { attemptId } } : null;
}

function projectLoginCancellation(body: unknown) {
  const value = isObject(body) && isObject(body.cancellation) ? body.cancellation : null;
  if (value === null) return null;
  const outcome = text(value.outcome);
  if (outcome !== 'stopping' && outcome !== 'stopped' && outcome !== 'connected' && outcome !== 'unknown') return null;
  return { cancellation: { attemptId: text(value.attemptId), outcome } };
}

const projectMissionEvent = (value: unknown) =>
  isObject(value) ? { ...pick(value, ['id', 'type', 'timestamp']), payload: projectEventPayload(value.payload) } : null;

/**
 * The payload of a mission event, to what the welcome reads: the message text
 * in each dialect the daemon normalises, and the origin that keeps a
 * daemon-authored `user` event out of the owner's bubbles. A tool event's own
 * arguments (paths, commands) never cross.
 */
function projectEventPayload(payload: unknown): unknown {
  if (typeof payload === 'string') return { text: payload };
  if (!isObject(payload)) return null;
  const out = pick(payload, ['text', 'result', 'content']) ?? {};
  if (isObject(payload.message)) out.message = pick(payload.message, ['content']);
  if (isObject(payload.origin)) out.origin = pick(payload.origin, ['kind', 'from']);
  return out;
}

const projectMission = (value: unknown) => pick(value, MISSION_FIELDS);

function projectMainAgent(value: unknown): unknown {
  if (!isObject(value)) return null;
  return {
    status: value.status === 'complete' ? 'complete' : 'pending',
    available: bool(value.available),
    named: bool(value.named),
    configured: bool(value.configured),
    name: text(value.name),
    avatarUrl: text(value.avatarUrl),
    tour: value.tour !== false,
    // The welcome's teammates are a name and a role; nothing else of the row crosses.
    team: Array.isArray(value.team)
      ? pickList(value.team, (member) => (isObject(member) ? pick(member, ['name', 'role']) : null))
      : [],
  };
}

function projectAgent(value: unknown): unknown {
  const agent = pick(value, [...AGENT_FIELDS, '_killed', 'warnings']);
  if (agent === null || !isObject(value)) return agent;
  // The daemon spells it `reasoning_effort`; the Surface documents `reasoningEffort`.
  const effort = text(value.reasoningEffort ?? value.reasoning_effort);
  return effort === null ? agent : { ...agent, reasoningEffort: effort };
}

function projectService(value: unknown): unknown {
  if (!isObject(value)) return null;
  const mode = value.sessionMode === 'session' || value.sessionMode === 'always' ? value.sessionMode : null;
  const installed = bool(value.installed);
  const ok = bool(value.ok);
  const foreign = bool(value.foreign);
  // The daemon's reason is prose about this machine (a path, a command's output).
  // Only a stable code crosses: the unit in place belongs to someone else, is
  // registered but not usable, or there is nothing to say.
  const reason = foreign ? 'service_foreign' : installed && !ok ? 'service_not_ready' : null;
  return {
    ok,
    installed,
    offSession: typeof value.offSession === 'boolean' ? value.offSession : null,
    lingering: typeof value.lingering === 'boolean' ? value.lingering : null,
    sessionMode: mode,
    sessionModeSupported: bool(value.sessionModeSupported),
    foreign,
    reason,
  };
}

function projectProviderClis(value: unknown): unknown {
  if (!isObject(value)) return null;
  const backends = pickList(value.backends, (card) => {
    const picked = pick(card, [...PROVIDER_CLI_FIELDS, 'path', 'signedIn']);
    if (picked === null) return null;
    const provider = text(picked.provider) ?? text(picked.name) ?? '';
    const installed = typeof picked.path === 'string' && picked.path !== '';
    const selected = isSelectedProvider(provider);
    // Readiness of the lane is the ACCOUNT's, never a discovered binary nor the
    // host's own CLI login (F6-a): the daemon's answer is the one sign-in check
    // a card may read, and it already looks only at what RobotYard holds.
    const signedIn = picked.signedIn === true;
    return {
      provider,
      name: picked.name,
      label: picked.label,
      installed,
      ready: installed && selected && signedIn,
      reason: !installed
        ? 'The CLI was not found on this machine.'
        : !selected
          ? 'This build runs the selected provider only.'
          : signedIn
            ? null
            : 'No sign-in RobotYard holds: connect the provider account first.',
    };
  });
  // No vendor install job and no update probe is offered by this browser surface.
  return { backends, jobs: {}, updateCheck: false };
}

function projectCatalog(value: unknown): unknown {
  if (!isObject(value)) return null;
  // The one lane, on the account RobotYard holds: the bare backend would run on
  // the host's own CLI login, so it is not a choice this catalogue offers.
  const backends = pickList(value.backends, (entry) => {
    if (!isObject(entry) || !isObject(entry.account) || !isSelectedProvider(text(entry.id))) return null;
    return {
      id: entry.id,
      label: entry.label,
      models: pickList(entry.models, (model) => {
        if (!isObject(model)) return null;
        return {
          id: model.slug,
          label: model.label ?? model.slug,
          efforts: Array.isArray(model.supportedReasoningLevels) ? model.supportedReasoningLevels : [],
        };
      }),
      defaultModel: text(entry.defaultModel),
      permissionModes: Array.isArray(entry.supportedPermissionModes) ? entry.supportedPermissionModes : [],
      // Readiness of the lane is the account's, and the account endpoints carry
      // it (a discovered executable is not readiness). An entry outside the lane
      // is not offered at all.
      ready: true,
    };
  });
  return { backends };
}

function projectMissionList(value: unknown): unknown {
  if (!isObject(value)) return null;
  return {
    missions: pickList(value.missions, projectMission),
    has_more: bool(value.has_more),
    next_cursor: text(value.next_cursor),
  };
}

function projectMissionView(value: unknown): unknown {
  if (!isObject(value)) return null;
  const view = pick(value, MISSION_VIEW_FIELDS) ?? {};
  if (Array.isArray(value.events)) view.events = pickList(value.events, projectMissionEvent);
  if (isObject(value.prelude)) {
    const prelude = pick(value.prelude, ['messages', 'events']);
    view.prelude = isObject(prelude) && Array.isArray(value.prelude.events)
      ? { ...prelude, events: pickList(value.prelude.events, projectMissionEvent) }
      : prelude;
  }
  if (Array.isArray(value.resolutions)) view.resolutions = pickList(value.resolutions, projectMissionEvent);
  return view;
}

const projectOk = (value: unknown) => ({ ok: bool(isObject(value) ? value.ok : false) });

/** A browser may only read the session cookie's name, never its value. It is
 *  a cheap pre-check — no cookie, no reason to ask the daemon who is calling —
 *  never an authorisation: what the name is worth is the daemon's answer. */
function hasSessionCookie(request: Request): boolean {
  const cookie = request.headers.get('cookie');
  if (cookie === null) return false;
  return cookie.split(';').some((part) => part.trim().startsWith(`${SESSION_COOKIE}=`) && part.trim().length > SESSION_COOKIE.length + 1);
}

/**
 * The exhaustive browser contract of slice S1 (`## Surface` of the approved
 * family plan). Extending it — a method, a field, a projection — is a reviewed
 * change, not a route addition.
 */
const RELAYED: readonly Relayed[] = [
  {
    methods: ['GET'], path: /^\/api\/auth\/me$/, query: [],
    project: (body) => {
      const me = isObject(body) ? body : {};
      return {
        user: me.user === null || me.user === undefined ? null : projectUser(me.user),
        needsSetup: bool(me.needsSetup),
        setupRequiresToken: bool(me.setupRequiresToken),
        setupRequiresLicense: false,
        setupRequiresEmailCode: false,
        prefs: { scheme: isObject(me.prefs) && me.prefs.scheme === 'light' ? 'light' : 'dark' },
        emailUnverified: false,
      };
    },
  },
  {
    methods: ['POST'], path: /^\/api\/auth\/setup$/, query: [],
    body: {
      keys: ['email', 'name', 'password', 'scheme', 'setupToken'],
      required: ['email', 'name', 'password'],
      types: { email: 'string', name: 'string', password: 'string', scheme: 'string', setupToken: 'string' },
      values: { scheme: ['light', 'dark'] },
    },
    project: (body) => ({ user: projectUser(isObject(body) ? body.user : null) }),
  },
  {
    methods: ['POST'], path: /^\/api\/auth\/login$/, query: [],
    body: { keys: ['email', 'password'], required: ['email', 'password'], types: { email: 'string', password: 'string' } },
    project: (body) => ({ user: projectUser(isObject(body) ? body.user : null) }),
  },
  {
    methods: ['POST'], path: /^\/api\/auth\/logout$/, query: [],
    body: { keys: [] },
    project: () => ({ ok: true }),
  },
  {
    methods: ['PUT'], path: /^\/api\/prefs$/, query: [],
    body: { keys: ['scheme'], required: ['scheme'], types: { scheme: 'string' }, values: { scheme: ['light', 'dark'] } },
    // The daemon answers the account's whole preference row (`{prefs:{scheme,…}}`);
    // the browser reads the scheme only. A body without it keeps the documented
    // answer shape and reads as the default rather than inventing "light".
    project: (body) => {
      const prefs = isObject(body) && isObject(body.prefs) ? body.prefs : null;
      const scheme = prefs?.scheme ?? (isObject(body) ? body.scheme : null);
      return { scheme: scheme === 'light' ? 'light' : 'dark' };
    },
  },
  {
    methods: ['GET'], path: /^\/api\/capabilities$/, query: [],
    project: (body) => {
      const capabilities = isObject(body) ? body : {};
      const surfaces = isObject(capabilities.surfaces) ? capabilities.surfaces : null;
      const pages = Array.isArray(surfaces?.pages) ? surfaces.pages : [];
      return {
        firstRun: bool(capabilities.firstRun),
        mainAgentOnboarding: bool(capabilities.mainAgentOnboarding),
        restartOnboarding: bool(capabilities.restartOnboarding),
        teamOnboarding: bool(capabilities.teamOnboarding),
        botsAvailable: surfaces === null || surfaces.all === true || pages.includes('/bots'),
      };
    },
  },
  {
    methods: ['POST'], path: /^\/api\/onboarding$/, query: [],
    body: {
      keys: ['action', 'mode'],
      required: ['action'],
      types: { action: 'string', mode: 'string' },
      values: { action: ['service-status', 'install-service'], mode: ['session'] },
    },
    guard: async (body, request, context) => {
      if (body.action === 'service-status') return null;
      if (body.mode !== 'session') return { status: 400, code: 'invalid_request' };
      // `install-service` is the signed-in (A) action of the Surface. The
      // Commander's decision of 2026-11-29 (D1=O1) settled the order — the local
      // account first, the service choice after it — so a session is exactly what
      // the install needs.
      //
      // The NAME of a cookie is not that session: a value the browser made up is
      // still a `timon_session` cookie. So the daemon is asked who is behind it,
      // with the caller's own cookie, and the action is relayed only for a real
      // account. A home with no account answers `user: null`, so a forged cookie
      // stops here — before the relay, and so before any host command behind it
      // (B1). No cookie at all needs no question: the same 401, no upstream call.
      if (!hasSessionCookie(request)) return { status: 401, code: 'unauthorized' };
      const seen = await relayedRead(context.upstream, '/api/auth/me', request);
      if (seen === null || seen.status !== 200) return { status: 502, code: 'upstream_unavailable' };
      if (!isObject(seen.body) || !isObject(seen.body.user)) return { status: 401, code: 'unauthorized' };
      return null;
    },
    project: projectService,
  },
  {
    methods: ['POST'], path: /^\/api\/setup$/, query: [],
    body: {
      keys: ['edition', 'profile', 'supervisor', 'appEnabled'],
      required: ['edition', 'profile', 'supervisor', 'appEnabled'],
      types: { edition: 'string', profile: 'string', supervisor: 'string' },
      values: { edition: ['expert'], profile: ['linux-desktop'], supervisor: ['systemd-user'], appEnabled: [false] },
    },
    project: (body) => {
      const answer = isObject(body) ? body : {};
      return {
        firstSetup: bool(answer.firstSetup),
        restartRequired: bool(answer.restartRequired),
        teamOnboarding: bool(answer.teamOnboarding),
      };
    },
  },
  {
    methods: ['GET'], path: /^\/api\/setup\/restart$/, query: [],
    project: (body) => {
      const status = isObject(body) ? body : {};
      return {
        pending: bool(status.pending),
        supervisor: status.supervisor === 'systemd-user' ? 'systemd-user' : null,
        canSelfRestart: bool(status.canSelfRestart),
        command: text(status.command),
      };
    },
  },
  {
    methods: ['POST'], path: /^\/api\/setup\/restart$/, query: [],
    body: { keys: [] },
    project: (body) => {
      const answer = isObject(body) ? body : {};
      return { restarting: bool(answer.restarting), alreadyRequested: bool(answer.alreadyRequested) };
    },
  },
  {
    methods: ['GET'], path: /^\/api\/host\/provider-clis$/, query: [],
    project: projectProviderClis,
  },
  {
    methods: ['POST'], path: /^\/api\/host\/provider-clis\/check$/, query: [],
    body: { keys: [] },
    project: projectProviderClis,
  },
  {
    methods: ['GET'], path: /^\/api\/backends\/accounts$/, query: [],
    project: (body) => ({
      accounts: pickList(isObject(body) ? body.accounts : null, projectAccount),
      // The one lane this product offers, whatever the daemon registered.
      backends: [SELECTED_PROVIDER],
    }),
  },
  {
    methods: ['POST'], path: /^\/api\/backends\/accounts$/, query: [],
    body: {
      keys: ['backend', 'name'],
      required: ['backend', 'name'],
      types: { backend: 'string', name: 'string' },
      values: { backend: [SELECTED_PROVIDER] },
    },
    project: (body) => ({ account: projectAccount(isObject(body) ? body.account : null) }),
  },
  {
    methods: ['POST'], path: /^\/api\/backends\/accounts\/[^/]+\/login\/attempt$/, query: [], issuesAttempt: true,
    body: { keys: [] },
    project: projectLoginAttempt,
  },
  {
    methods: ['POST', 'GET'], path: /^\/api\/backends\/accounts\/[^/]+\/login$/, query: ['attemptId'], loginAttempt: true,
    body: { keys: [] },
    project: (body) => ({ login: projectLogin(isObject(body) ? body.login : null) }),
  },
  {
    methods: ['DELETE'], path: /^\/api\/backends\/accounts\/[^/]+\/login$/, query: ['attemptId'], loginAttempt: true,
    body: { keys: [] },
    project: projectLoginCancellation,
  },
  {
    methods: ['POST'], path: /^\/api\/backends\/accounts\/[^/]+\/login\/code$/, query: [],
    body: { keys: ['code'], required: ['code'], types: { code: 'string' } },
    project: (body) => ({ login: projectLogin(isObject(body) ? body.login : null) }),
  },
  {
    methods: ['GET'], path: /^\/api\/backends\/catalog$/, query: [],
    project: projectCatalog,
  },
  {
    methods: ['GET'], path: /^\/api\/onboarding\/profile$/, query: [],
    project: (body) => ({
      profile: text(isObject(body) ? body.profile : null),
      at: number(isObject(body) ? body.at : null),
    }),
  },
  {
    methods: ['PUT'], path: /^\/api\/onboarding\/profile$/, query: [], maxBodyBytes: 256,
    body: { keys: ['profile'], required: ['profile'], types: { profile: 'string' }, values: { profile: ['developer', 'automation', 'beginner'] } },
    project: (body) => ({
      profile: text(isObject(body) ? body.profile : null),
      at: number(isObject(body) ? body.at : null),
    }),
  },
  {
    methods: ['GET'], path: /^\/api\/onboarding\/usage-kind$/, query: [],
    project: (body) => ({
      usageKind: text(isObject(body) ? body.usageKind : null),
      at: number(isObject(body) ? body.at : null),
    }),
  },
  {
    methods: ['PUT'], path: /^\/api\/onboarding\/usage-kind$/, query: [], maxBodyBytes: 256,
    body: { keys: ['usageKind'], required: ['usageKind'], types: { usageKind: 'string' }, values: { usageKind: ['solo', 'team', 'agency'] } },
    project: (body) => ({
      usageKind: text(isObject(body) ? body.usageKind : null),
      at: number(isObject(body) ? body.at : null),
    }),
  },
  {
    methods: ['GET'], path: /^\/api\/setup\/main-agent$/, query: [],
    project: projectMainAgent,
  },
  {
    methods: ['POST'], path: /^\/api\/setup\/main-agent$/, query: [],
    body: { keys: ['skip'], required: ['skip'], values: { skip: [true] } },
    project: projectMainAgent,
  },
  {
    methods: ['POST'], path: /^\/api\/setup\/main-agent\/name$/, query: [],
    body: { keys: ['name'], required: ['name'], types: { name: 'string' } },
    project: (body) => ({ name: text(isObject(body) ? body.name : null) }),
  },
  {
    methods: ['POST'], path: /^\/api\/setup\/main-agent\/chat$/, query: [],
    body: { keys: ['locale'], types: { locale: 'string' } },
    project: (body) => {
      const answer = isObject(body) ? body : {};
      return { mission_id: text(answer.mission_id), agent: text(answer.agent), resumed: bool(answer.resumed) };
    },
  },
  {
    methods: ['POST'], path: /^\/api\/setup\/main-agent\/avatar$/, query: [],
    body: {
      keys: ['id', 'avatarUrl', 'skipped'],
      required: ['id'],
      types: { id: 'string', avatarUrl: 'string' },
      values: { skipped: [true] },
    },
    guard: (body) => (('avatarUrl' in body) !== ('skipped' in body) ? null : { status: 400, code: 'invalid_request' }),
    project: projectOk,
  },
  {
    methods: ['GET'], path: /^\/api\/agents\/[^/]+$/, query: [],
    project: projectAgent,
  },
  {
    methods: ['PATCH'], path: /^\/api\/agents\/[^/]+\/config$/, query: [],
    body: {
      keys: ['look', 'backend', 'model', 'reasoningEffort', 'permission_mode', 'skills', 'mcp_servers', 'directives', 'cwd'],
      types: {
        look: 'object', backend: 'string', model: 'string', reasoningEffort: 'string',
        permission_mode: 'string', skills: 'strings', mcp_servers: 'strings', directives: 'string', cwd: 'string',
      },
      nullish: ['look', 'reasoningEffort', 'directives', 'model'],
    },
    guard: (body) => ('backend' in body && !isSelectedProviderAccount(text(body.backend))
      ? { status: 400, code: 'agent_update_refused' }
      : null),
    project: projectAgent,
  },
  {
    methods: ['GET'], path: /^\/api\/host\/directories$/, query: ['path'], queryCode: 'invalid_query',
    project: (body) => {
      const answer = isObject(body) ? body : {};
      return {
        path: text(answer.path),
        parent: text(answer.parent),
        home: text(answer.home),
        // The daemon lists `entries`; the browser contract calls them `directories`.
        directories: pickList(answer.entries ?? answer.directories, (entry) => (isObject(entry) ? pick(entry, ['path', 'name', 'hidden']) : null)),
      };
    },
  },
  {
    methods: ['GET'], path: /^\/api\/skills$/, query: ['cwd'], queryCode: 'invalid_query',
    project: (body) => ({
      skills: pickList(isObject(body) ? body.skills : null, (skill) => (isObject(skill) ? pick(skill, ['id', 'title', 'shadowed']) : null)),
    }),
  },
  {
    methods: ['GET'], path: /^\/api\/mcp$/, query: [],
    project: (body) => ({
      servers: pickList(isObject(body) ? body.servers : null, (server) => (isObject(server) ? pick(server, ['id', 'name', 'source']) : null)),
    }),
  },
  {
    methods: ['GET'], path: /^\/api\/missions$/, query: ['agent', 'limit'], queryCode: 'invalid_query',
    project: projectMissionList,
  },
  {
    methods: ['POST'], path: /^\/api\/missions$/, query: [],
    body: { keys: ['agent_name', 'mission'], required: ['agent_name', 'mission'], types: { agent_name: 'string', mission: 'string' } },
    // The seat's sheet comes first: its save is what binds the provider account
    // to the main agent and writes the configuration (`configured.v1`). A door
    // opened before it would start whatever provider the fresh seat happens to
    // name, on no sign-in of this product (F1-ter, F1-quater). The fact is read
    // from the daemon, never inferred here.
    guard: async (_body, request, context) => {
      const seat = await mainSeatConfigured(request, context.upstream);
      if (seat === null) return { status: 502, code: 'upstream_unavailable' };
      if (seat.status === 401) return { status: 401, code: 'unauthorized' };
      if (seat.status !== 200) return { status: 502, code: 'upstream_unavailable' };
      return seat.configured ? null : { status: 409, code: 'config_not_saved' };
    },
    project: (body) => {
      const answer = isObject(body) ? body : {};
      return { mission_id: text(answer.mission_id), agent_name: text(answer.agent_name) };
    },
  },
  {
    methods: ['GET'], path: /^\/api\/missions\/[^/]+$/, query: ['view', 'tail', 'before', 'after'], queryCode: 'invalid_query',
    project: projectMissionView,
  },
  {
    methods: ['GET'], path: /^\/api\/missions\/[^/]+\/stream$/, query: ['client'], queryCode: 'invalid_query',
    project: (body) => body,
  },
  {
    methods: ['POST'], path: /^\/api\/agents\/[^/]+\/send$/, query: [],
    body: { keys: ['input'], required: ['input'], types: { input: 'string' } },
    project: (body) => {
      const answer = isObject(body) ? body : {};
      return { ok: bool(answer.ok), ...(answer.resumed === true ? { resumed: true } : {}) };
    },
  },
  {
    methods: ['GET'], path: /^\/api\/permissions$/, query: ['mission_id'], queryCode: 'invalid_query',
    project: (body) => ({
      pending: pickList(isObject(body) ? body.pending : null, (entry) => (isObject(entry) ? pick(entry, ['id', 'mission_id', 'tool', 'scopes']) : null)),
    }),
  },
  {
    methods: ['POST'], path: /^\/api\/permissions\/[^/]+\/resolve$/, query: [],
    body: { keys: ['behavior', 'scope'], required: ['behavior'], types: { behavior: 'string', scope: 'string' }, values: { behavior: ['allow', 'deny'], scope: ['session', 'always'] } },
    project: projectOk,
  },
];

/** The document URLs of the SPA: an unlisted path is a 404, not a shell for every URL. */
const DOCUMENT_PATHS: ReadonlySet<string> = new Set([
  '/',
  '/onboarding',
  '/login',
  '/bots',
  '/setup/agent',
]);

/**
 * The public documents' Content-Security-Policy: document-only, so the bundled
 * assets and the API relay are untouched. Inline STYLES are allowed because the
 * source layout and the token sheet are written inline; inline SCRIPTS are not,
 * and nothing may load from another origin. `connect-src 'self'` keeps the
 * same-origin fetch and the mission stream, and the mascot's SVG→canvas bitmap
 * is a `blob:`/inline image, not a fetch.
 */
const DOCUMENT_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'";

/** Headers the browser may send upstream. Everything else is dropped, `authorization` included. */
const FORWARDED = ['accept', 'accept-language', 'content-type', 'cookie', 'origin', 'user-agent'];

/** Upstream headers the browser receives. Everything else stays on the private hop. */
const RETURNED = [
  'allow',
  'cache-control',
  'content-type',
  'retry-after',
  'www-authenticate',
];

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.css': 'text/css; charset=utf-8',
  // The document itself: without it a browser downloads the shell instead of rendering it.
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.woff': 'font/woff',
  '.js': 'text/javascript; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};

const MUTATING = (method: string): boolean => method !== 'GET' && method !== 'HEAD';

/** The browser's error body: `{error, code}`, never an internal path or a daemon detail. */
function json(status: number, code: string, error: string, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify({ error, code }), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });
}

const invalidRequest = (): Response => json(400, 'invalid_request', 'invalid request');

/** The hostname a Host/Origin value names, lowercased, without a port or a trailing dot. */
function hostnameOf(value: string): string | null {
  const trimmed = value.trim().toLowerCase();
  const withoutPort = trimmed.startsWith('[')
    ? trimmed.slice(1, trimmed.indexOf(']') === -1 ? undefined : trimmed.indexOf(']'))
    : (trimmed.split(':')[0] ?? '');
  const name = withoutPort.replace(/\.$/, '');
  return name === '' ? null : name;
}

/**
 * Names that can only resolve on this machine: a page on another site cannot
 * make `localhost` or a `127.0.0.1` address point at it from the public DNS, and
 * a rebinding page always keeps its own name in `Host`.
 */
function loopbackName(name: string | null): boolean {
  return name === 'localhost' || name === '127.0.0.1' || name === '::1';
}

/**
 * Host, Origin and fetch-metadata checks, run before the route and the method.
 * Nothing upstream has been called when this refuses, which is the whole point:
 * the daemon only ever sees a request a same-origin browser on this machine
 * could have made. `null` means it may pass.
 */
function refuse(request: Request, url: URL): Response | null {
  const forbidden = json(403, 'origin_forbidden', 'origin forbidden');
  const host = request.headers.get('host') ?? url.host;
  if (!loopbackName(hostnameOf(host))) return forbidden;
  if (request.headers.get('sec-fetch-site') === 'cross-site') return forbidden;
  const origin = request.headers.get('origin');
  if (origin !== null) {
    let parsed: URL;
    try {
      parsed = new URL(origin);
    } catch {
      return forbidden;
    }
    if (!loopbackName(hostnameOf(parsed.host)) || parsed.host.toLowerCase() !== host.toLowerCase()) {
      return forbidden;
    }
    return null;
  }
  // A browser mutation always carries Origin; a request that hid it is exactly the one to refuse.
  return MUTATING(request.method) ? forbidden : null;
}

function findRoute(pathname: string, method: string): { route: Relayed } | { allow: string[] } | undefined {
  const onPath = RELAYED.filter((route) => route.path.test(pathname));
  if (onPath.length === 0) return undefined;
  // Path AND method: two entries on the same path are two routes, never one
  // shadowing the other (the second one used to answer 405 to every write it
  // documented, the provider card's Connect among them).
  const exact = onPath.find((route) => route.methods.includes(method));
  if (exact !== undefined) return { route: exact };
  return { allow: [...new Set(onPath.flatMap((route) => route.methods))] };
}

/** Copy the session cookie and each distinct `Set-Cookie` header, never folding them into one. */
function relayedHeaders(upstream: Response): Headers {
  const headers = new Headers();
  for (const name of RETURNED) {
    const value = upstream.headers.get(name);
    if (value !== null) headers.set(name, value);
  }
  for (const cookie of upstream.headers.getSetCookie()) headers.append('set-cookie', cookie);
  const type = upstream.headers.get('content-type') ?? '';
  if (type.startsWith('application/json') && !headers.has('cache-control')) {
    headers.set('cache-control', 'no-store');
  }
  return headers;
}

/** The query parameters the Surface names; anything else never reaches the daemon. */
function refuseQuery(url: URL, route: Relayed): Response | null {
  const allowed = route.query ?? [];
  if (route.loginAttempt) {
    const [attempt, extra] = url.searchParams.getAll('attemptId');
    if (attempt === undefined || extra !== undefined || !LOGIN_ATTEMPT_ID.test(attempt)) return invalidRequest();
  }
  for (const key of url.searchParams.keys()) {
    if (!allowed.includes(key)) {
      const code = route.queryCode ?? 'invalid_request';
      return json(400, code, errorText(400, code));
    }
  }
  return null;
}

/** The documented JSON body: these keys, these types, these literals, nothing else. */
function checkBody(shape: BodyShape, raw: string): { body: Record<string, unknown> } | Response {
  let parsed: unknown;
  try {
    parsed = raw.trim() === '' ? {} : JSON.parse(raw);
  } catch {
    return invalidRequest();
  }
  if (!isObject(parsed)) return invalidRequest();
  for (const key of Object.keys(parsed)) if (!shape.keys.includes(key)) return invalidRequest();
  for (const key of shape.required ?? []) if (!(key in parsed)) return invalidRequest();
  for (const [key, type] of Object.entries(shape.types ?? {})) {
    const value = parsed[key];
    if (value === undefined) continue;
    if (value === null && (shape.nullish ?? []).includes(key)) continue;
    const matches = type === 'array' ? Array.isArray(value)
      : type === 'strings' ? Array.isArray(value) && value.every((item) => typeof item === 'string')
        : type === 'object' ? isObject(value)
          : type === 'boolean' ? typeof value === 'boolean'
            : typeof value === 'string';
    if (!matches) return invalidRequest();
  }
  for (const [key, allowed] of Object.entries(shape.values ?? {})) {
    const value = parsed[key];
    if (value !== undefined && !allowed.includes(value as string | number | boolean)) return invalidRequest();
  }
  return { body: parsed };
}

/** A stable API error name (`apiError`'s own grammar: snake_case, no prose). */
const ERROR_CODE = /^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/;

/**
 * The daemon's error body, normalized to the browser contract without altering
 * the status, `Retry-After` or `Set-Cookie`: `{error, code, params?}`. The TEXT
 * is the gateway's own, keyed by the code: the daemon's prose can name a path, a
 * command's output or a credential, so only a stable CODE crosses, and the only
 * parameters that cross are the documented, structural ones. A body whose code
 * field is absent (or whose `error` is a sentence) becomes `request_failed`: a
 * message is never promoted to a code.
 */
function normalizeError(status: number, body: unknown): unknown {
  if (!isObject(body)) return { error: errorText(status, null), code: 'request_failed' };
  const named = errorCode(text(body.code)) ?? errorCode(text(body.error)) ?? 'request_failed';
  const params = isObject(body.params)
    ? Object.fromEntries(Object.entries(body.params).filter((entry): entry is [string, string | number] =>
      SAFE_PARAMS.includes(entry[0]) && (typeof entry[1] === 'string' || typeof entry[1] === 'number')))
    : undefined;
  return params === undefined || Object.keys(params).length === 0
    ? { error: errorText(status, named), code: named }
    : { error: errorText(status, named), code: named, params };
}

function errorCode(value: string | null): string | null {
  return value !== null && ERROR_CODE.test(value) ? value : null;
}

/** The parameters a refusal may carry to the browser: names of body fields, never a value. */
const SAFE_PARAMS: readonly string[] = ['fields'];

/** The browser-facing text of a refusal, by the status and the code the daemon named. */
function errorText(status: number, code: string | null): string {
  const known: Readonly<Record<string, string>> = {
    unauthorized: 'Sign in again to continue.',
    origin_forbidden: 'This request was refused.',
    not_found: 'Not found.',
    method_not_allowed: 'That action is not available in this version.',
    invalid_request: 'Some details are missing or invalid.',
    invalid_fields: 'Some details are missing or invalid.',
    setup_fields_required: 'Some details are missing or invalid.',
    unsupported_media_type: 'This request was refused.',
    too_many_attempts: 'Too many attempts. Try again in a moment.',
    too_large: 'That choice is too large to save.',
    service_not_ready: 'The background service is not ready yet.',
    no_provider: 'The AI provider is not connected yet.',
    invalid_profile: 'That answer could not be saved. Try again.',
    invalid_usage_kind: 'That answer could not be saved. Try again.',
    throttled: 'Too many attempts. Try again in a moment.',
    chat_unavailable: 'The AI provider is not available right now. Check its connection and try again.',
    provider_not_ready: 'The AI provider is not connected yet.',
    setup_already_configured: 'This installation is already configured.',
    steps_pending: 'Finish the previous setup steps first.',
    backend_account_conflict: 'An account of this provider already exists: sign that one in.',
    service_mode_unavailable: 'The background service cannot be installed in this version.',
    config_not_saved: 'Save your agent\u2019s settings first.',
    step_not_pending: 'This step is already complete.',
    agent_update_refused: 'Those settings could not be saved.',
    name_taken: 'That name is already taken.',
    upstream_unavailable: 'The local daemon did not answer.',
    request_failed: 'The request failed. Try again.',
  };
  if (code !== null && known[code] !== undefined) return known[code];
  if (status === 401) return known.unauthorized!;
  if (status === 403) return known.origin_forbidden!;
  if (status === 404) return known.not_found!;
  if (status === 405) return known.method_not_allowed!;
  if (status === 429) return known.too_many_attempts!;
  if (status >= 500) return 'The local daemon did not answer.';
  return known.request_failed!;
}

/** The daemon's answer for a route that carries the caller's own session cookie. */
async function relayedRead(upstream: string, path: string, request: Request): Promise<{ status: number; body: unknown } | null> {
  const cookie = request.headers.get('cookie');
  try {
    const answer = await fetch(`${upstream.replace(/\/+$/, '')}${path}`, {
      headers: cookie === null ? {} : { cookie },
      redirect: 'manual',
    });
    const body = answer.status === 200 ? await answer.json() : null;
    return { status: answer.status, body };
  } catch {
    return null;
  }
}

/**
 * Whether the daemon has already written the main seat's configuration — the
 * sheet's save, the fact `GET /api/setup/main-agent` reports as `configured`.
 * Read from the daemon with the caller's own cookie: the gateway holds no state
 * of its own about it. A signed-out caller keeps the daemon's own `401` (the
 * route's auth posture is not this gate's to change).
 */
async function mainSeatConfigured(request: Request, upstream: string): Promise<{ status: number; configured: boolean } | null> {
  const seen = await relayedRead(upstream, '/api/setup/main-agent', request);
  if (seen === null) return null;
  if (seen.status !== 200) return { status: seen.status, configured: false };
  return { status: 200, configured: isObject(seen.body) && seen.body.configured === true };
}

async function projectResponse(upstream: Response, route: Relayed, attemptId: string | null, method: string): Promise<Response> {
  const headers = relayedHeaders(upstream);
  if (route.loginAttempt || route.issuesAttempt) headers.set('cache-control', 'no-store');
  // Every refusal reaches the browser in ONE shape, whatever the daemon put on
  // the private hop: its raw body may carry a path, a command's output or an
  // internal detail the browser must never see.
  if (upstream.status >= 400) {
    const raw = await upstream.text().catch(() => '');
    let body: unknown = null;
    try {
      body = raw.trim() === '' ? null : JSON.parse(raw);
    } catch {
      body = null;
    }
    return new Response(JSON.stringify(normalizeError(upstream.status, body)), { status: upstream.status, headers });
  }
  const type = upstream.headers.get('content-type') ?? '';
  if (!type.startsWith('application/json')) {
    if (route.loginAttempt || route.issuesAttempt) return json(502, 'upstream_unavailable', 'upstream unavailable');
    return new Response(upstream.body, { status: upstream.status, headers });
  }
  let body: unknown = null;
  try {
    body = await upstream.json();
  } catch {
    return json(502, 'upstream_unavailable', 'upstream unavailable');
  }
  if (route.loginAttempt) {
    const value = isObject(body) ? (method === 'DELETE' ? body.cancellation : body.login) : null;
    if (!isObject(value) || value.attemptId !== attemptId) return json(502, 'upstream_unavailable', 'upstream unavailable');
    if (method === 'POST' && isObject(body) && isObject(body.login)) {
      body = { login: { ...body.login, ...(body.login.state === 'waiting' ? { state: 'starting' } : {}), prompt: null } };
    }
  }
  const projected = route.project(body);
  if ((route.loginAttempt || route.issuesAttempt) && projected === null) return json(502, 'upstream_unavailable', 'upstream unavailable');
  return new Response(JSON.stringify(projected), { status: upstream.status, headers });
}

async function relay(request: Request, url: URL, upstreamBase: string): Promise<Response> {
  // Host and Origin first, before anything says whether the route exists: a
  // cross-site page learns nothing about this surface, not even its 404s.
  const refusal = refuse(request, url);
  if (refusal !== null) return refusal;

  const match = findRoute(url.pathname, request.method);
  if (match === undefined) {
    return json(404, 'not_found', 'not found');
  }
  if ('allow' in match) {
    return json(405, 'method_not_allowed', 'method not allowed', { allow: match.allow.join(', ') });
  }
  const route = match.route;
  const badQuery = refuseQuery(url, route);
  if (badQuery !== null) return badQuery;

  const headers = new Headers();
  for (const name of FORWARDED) {
    const value = request.headers.get(name);
    if (value !== null) headers.set(name, value);
  }
  // The daemon decides cross-site mutations by comparing Origin with the host
  // the proxy was reached on; the loopback hop's own Host is not the browser's.
  headers.set('x-forwarded-host', request.headers.get('host') ?? url.host);
  headers.set('x-forwarded-proto', url.protocol.replace(':', ''));

  let raw: string | undefined;
  if (MUTATING(request.method) && route.body !== undefined) {
    raw = await request.text();
    // A body the browser sent is `application/json` or it does not cross. The
    // media type is compared exactly (`application/jsonx` is not JSON), and any
    // declared type must be JSON even when the body is empty: a `text/plain`
    // form-post is the classic bypass of an Origin check.
    const declared = (request.headers.get('content-type') ?? '').toLowerCase().split(';')[0]!.trim();
    if (declared !== 'application/json' && (declared !== '' || raw.trim() !== '')) {
      return json(415, 'unsupported_media_type', 'unsupported content type');
    }
    // Approved order and bounds: the declared media type first (above), then the
    // route's byte limit, then the common strict shape and literals. A body one
    // byte over is refused here, upstream-free, with the Surface's own code.
    if (route.maxBodyBytes !== undefined && Buffer.byteLength(raw, 'utf8') > route.maxBodyBytes) {
      return json(413, 'too_large', errorText(413, 'too_large'));
    }
    const checked = checkBody(route.body, raw);
    if (checked instanceof Response) return checked;
    const guard = await (route.guard?.(checked.body, request, { upstream: upstreamBase }) ?? null);
    if (guard !== null) return json(guard.status, guard.code, errorText(guard.status, guard.code));
  }

  const target = `${upstreamBase.replace(/\/+$/, '')}${url.pathname}${url.search}`;
  let upstream: Response;
  try {
    upstream = await fetch(target, {
      method: request.method,
      headers,
      body: raw,
      // Only these two methods carry a body in this contract, and neither is a redirect target.
      redirect: 'manual',
      signal: request.signal,
    });
  } catch {
    return json(502, 'upstream_unavailable', 'upstream unavailable');
  }
  if (upstream.status >= 300 && upstream.status < 400) {
    // No upstream redirect target crosses this boundary.
    return json(502, 'upstream_unavailable', 'upstream unavailable');
  }
  return projectResponse(upstream, route, url.searchParams.get('attemptId'), request.method);
}

function fileResponse(path: string): Response | null {
  try {
    if (!statSync(path).isFile()) return null;
  } catch {
    return null;
  }
  return new Response(readFileSync(path), {
    headers: {
      'content-type': CONTENT_TYPES[extname(path)] ?? 'application/octet-stream',
      'cache-control': path.includes(`${sep}assets${sep}`) ? 'public, max-age=31536000, immutable' : 'no-store',
    },
  });
}

/** The Vite build: the approved documents get the shell, bundled assets their file, nothing else a page. */
function serveStatic(webRoot: string, pathname: string): Response {
  if (DOCUMENT_PATHS.has(pathname)) {
    const document = fileResponse(join(webRoot, 'index.html'));
    if (document === null) return json(404, 'not_found', 'not found');
    document.headers.set('content-security-policy', DOCUMENT_CSP);
    return document;
  }
  if (pathname.startsWith('/assets/')) {
    const root = resolve(webRoot);
    const file = resolve(root, `.${pathname}`);
    if (file.startsWith(`${root}${sep}`)) {
      const served = fileResponse(file);
      if (served !== null) return served;
    }
  }
  return json(404, 'not_found', 'not found');
}

export function createGateway(options: GatewayOptions = {}) {
  const upstream = options.upstream ?? `http://${DAEMON_DEFAULT_HOST}:${DAEMON_DEFAULT_PORT}`;
  const webRoot = options.webRoot ?? null;

  return new Elysia()
    /** Infrastructure only: the health probe is never a product route. */
    .get('/api/health', () => ({ ok: true, product: PRODUCT_NAME }))
    // One handler decides the surface: the API relay inside `/api`, the built SPA outside it.
    .all('/*', ({ request }) => {
      const url = new URL(request.url);
      if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
        return relay(request, url, upstream);
      }
      // The documents are this origin's too: a rebound Host never gets the shell.
      const refusal = refuse(request, url);
      if (refusal !== null) return refusal;
      if (webRoot === null) return json(404, 'not_found', 'not found');
      return serveStatic(webRoot, url.pathname);
    });
}

export const app = createGateway({
  upstream: process.env.ROBOTYARD_DAEMON_URL ?? undefined,
  webRoot: process.env.ROBOTYARD_WEB_ROOT ?? null,
});

if (import.meta.main) {
  app.listen(Number(process.env.PORT ?? 3000));
  console.log(`${PRODUCT_NAME} gateway listening on ${app.server?.port}`);
}
