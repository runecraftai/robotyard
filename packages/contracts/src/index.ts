export const PRODUCT_NAME = 'RobotYard';
export const DAEMON_DEFAULT_HOST = '127.0.0.1';
export const DAEMON_DEFAULT_PORT = 4310;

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

/** One subscription account the daemon holds for the selected provider. */
export type ProviderAccount = {
  id: string;
  instance: string;
  backend: string;
  name: string;
  state: string;
  /** Signed in through RobotYard, not by hand outside it. */
  connected: boolean;
};

/** The daemon catalogue, projected to the fields this browser consumes. */
export type CatalogBackend = {
  id: string;
  label: string;
  models: { id: string; label: string }[];
  defaultModel: string | null;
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

/** The service answer: what the machine says, not what a button was clicked. */
export type ServiceStatus = {
  ok: boolean;
  installed: boolean;
  offSession: boolean | null;
  lingering: boolean | null;
  sessionMode: 'session' | 'always' | null;
  sessionModeSupported: boolean;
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
