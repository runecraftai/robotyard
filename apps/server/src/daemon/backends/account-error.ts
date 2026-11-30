/**
 * Why a launch of a backend was refused, as a code the route can answer with
 * (`account-launch.ts` throws these). Kept in a leaf module of its own: the
 * resolution knows the accounts, the HTTP error mapping (`resources.ts`) knows
 * none, and importing the resolver from there would close an import cycle that
 * the database boot pays for.
 */
export type BackendAccountErrorCode = 'missing' | 'reauth' | 'forbidden' | 'unassigned' | 'unavailable';

export class BackendAccountError extends Error {
  constructor(readonly code: BackendAccountErrorCode, message: string) {
    super(message);
    this.name = 'BackendAccountError';
  }
}
