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
