export const PRODUCT_NAME = 'RobotYard';
export const DAEMON_DEFAULT_HOST = '127.0.0.1';
export const DAEMON_DEFAULT_PORT = 4310;

/** The one provider lane of this product: Codex, under a RobotYard-owned
 *  account. Other providers stay visible with their real state, but the daemon
 *  starts none of their programs on its own and the browser offers no second
 *  lane (`## Surface` of the approved family plan, doors 4 and 5).
 */
export const SELECTED_PROVIDER = 'codex';

/** The browser session cookie's name: the only credential that crosses the gateway. */
export const SESSION_COOKIE = 'timon_session';

/** Whether `backend` — a registry id or a CLI name — belongs to that lane. Exact:
 *  the backend itself, or one of its account instances (`codex@<id>`). A prefix
 *  test would let `codex-evil` pass for the one approved provider. */
export function isSelectedProvider(backend: string | null | undefined): boolean {
  if (typeof backend !== 'string') return false;
  const value = backend.toLowerCase();
  return value === SELECTED_PROVIDER || value.startsWith(`${SELECTED_PROVIDER}@`);
}

/** Account ids are minted by the daemon (`backends/accounts.ts`). */
const ACCOUNT_ID = /^[a-z0-9]{6,32}$/;

/** Whether `backend` is an account instance of the lane (`codex@<id>`) and not
 *  the bare backend whose launch would fall back on the host's own CLI login
 *  (door 4, criterion 18). The browser's one backend choice is this shape. */
export function isSelectedProviderAccount(backend: string | null | undefined): boolean {
  if (typeof backend !== 'string') return false;
  const value = backend.toLowerCase();
  const prefix = `${SELECTED_PROVIDER}@`;
  return value.startsWith(prefix) && ACCOUNT_ID.test(value.slice(prefix.length));
}

/** A callsign is the bot's name; the slug is what paths and labels may carry. */
export type Callsign = string;

export function agentSlug(callsign: Callsign): string {
  return callsign
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** The browser-facing auth/onboarding contract of slice S1. */
export type ColorScheme = 'light' | 'dark';

/** The person signed in to this installation, as the browser is allowed to see it. */
export type SessionUser = {
  id: string;
  email: string;
  name: string;
  status: string;
  is_superadmin: boolean;
  created_at: string;
  last_login_at: string | null;
  avatar_url: string | null;
};

/** `GET /api/auth/me` — answered signed in or signed out; `needsSetup` is the first-run fact. */
export type MeResponse = {
  user: SessionUser | null;
  needsSetup: boolean;
  setupRequiresToken: boolean;
  setupRequiresLicense: boolean;
  setupRequiresEmailCode: boolean;
  prefs: { scheme: ColorScheme };
  emailUnverified: boolean;
};

/** The error body at the browser boundary: the browser may read `code`, never an internal path. */
export type ApiErrorBody = {
  error: string;
  code?: string;
  params?: Record<string, string | number>;
};

/** One subscription account the daemon holds for the selected provider (`Account` of the Surface). */
export type ProviderAccount = {
  id: string;
  /** The backend instance the seat runs on (`codex@<id>`): the sheet saves THIS. */
  instanceId: string;
  backend: string;
  name: string;
  /** The daemon's account state (`active`, `reauth`, …). */
  status: string;
  /** Signed in through RobotYard, not by hand outside it. */
  ready: boolean;
};

/** The browser's view of one provider CLI on this machine (installed, signed in through RobotYard). */
export type ProviderCliCard = {
  provider: string;
  name: string;
  label: string;
  installed: boolean;
  ready: boolean;
  reason: string | null;
};

export type ProviderCliInventory = {
  backends: ProviderCliCard[];
  jobs: Record<string, unknown>;
  updateCheck: false;
};

/**
 * The interactive sign-in, as the browser may read it: the state, the provider's
 * page and one-time code while the daemon is really waiting for a device-code
 * prompt, and the expiry. Never a credential, a CLI line or a private field.
 */
export type ProviderLoginView = {
  attemptId: string;
  state: 'starting' | 'waiting' | 'stopping' | 'unknown' | 'connected' | 'cancelled' | 'failed';
  verificationUrl?: string;
  userCode?: string;
  expiresAt?: number;
  /** A stable failure class (`expired`, `cancelled`, `code_rejected`, …), never prose. */
  reason?: string;
};

/** The daemon catalogue, projected to the fields this browser consumes. */
export type CatalogBackend = {
  id: string;
  label: string;
  models: { id: string; label: string; efforts: string[] }[];
  defaultModel: string | null;
  /** The permission modes this backend honours; the sheet offers only these. */
  permissionModes: string[];
  /** Whether the machine can launch this backend; the account endpoints carry the real readiness. */
  ready: boolean;
};

/** The existing main seat, as the onboarding and `/setup/agent` read it. */
export type MainAgentStatus = {
  status: 'pending' | 'complete';
  available: boolean;
  named: boolean;
  /** The config write landed: the welcome may start. */
  configured: boolean;
  name: string | null;
  avatarUrl: string | null;
};

/** The profile answers of the onboarding: one saved id, never a progress flag. */
export const ONBOARDING_PROFILES = ['developer', 'automation', 'beginner'] as const;
export type OnboardingProfile = (typeof ONBOARDING_PROFILES)[number];

/** Who the account uses the product for; optional, saved separately. */
export const USAGE_KINDS = ['solo', 'team', 'agency'] as const;
export type UsageKind = (typeof USAGE_KINDS)[number];

export type OnboardingProfileAnswer = { profile: OnboardingProfile | null; at: number | null };
export type UsageKindAnswer = { usageKind: UsageKind | null; at: number | null };

/** The service answer: what the machine says, not what a button was clicked. */
export type ServiceStatus = {
  ok: boolean;
  installed: boolean;
  offSession: boolean | null;
  lingering: boolean | null;
  sessionMode: 'session' | 'always' | null;
  sessionModeSupported: boolean;
  /** A registered unit that belongs to another installation (it was not touched). */
  foreign: boolean;
  reason: string | null;
};

/** One mission row of the owner's main-seat thread. */
export type MissionSummary = {
  id: string;
  agent_name: string;
  status: string;
  source_channel: string | null;
  started_at: number;
  last_event_at: number | null;
};

/** One persisted event of a mission's chat view. */
export type MissionEvent = { id: number; type: string; timestamp: number; payload: unknown };
