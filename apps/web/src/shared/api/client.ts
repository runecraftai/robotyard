import type { ApiErrorBody } from '@robotyard/contracts';

/**
 * The only HTTP client base of the browser. It holds no domain rule: a request
 * function in a slice's `api/` segment names its method, path and body, and this
 * module turns the wire into a value or a typed refusal.
 *
 * Same origin, always: the packaged gateway serves the build and relays the
 * listed API paths; in development Vite proxies `/api` to the same gateway. A
 * request never leaves the machine, and the session travels as the daemon's own
 * host-only cookie (`credentials: 'include'`).
 */
export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export type RequestOptions = {
  method?: HttpMethod;
  body?: unknown;
  signal?: AbortSignal;
  keepalive?: boolean;
};

/**
 * A refusal the browser can act on: the stable `code`, the status, the daemon's
 * `params` and the wait a throttled call must observe. `message` is the daemon's
 * human line when it sent one.
 */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly params: Record<string, string | number> | undefined;
  readonly retryAfterSeconds: number | null;

  constructor(
    status: number,
    code: string,
    message: string,
    params?: Record<string, string | number>,
    retryAfterSeconds: number | null = null,
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.params = params;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

/** A bare token as an `error` field is the daemon's legacy shape; a sentence is a message. */
function normalizeError(status: number, body: unknown): { code: string; message: string; params?: Record<string, string | number> } {
  const record = typeof body === 'object' && body !== null ? (body as ApiErrorBody & Record<string, unknown>) : null;
  const error = typeof record?.error === 'string' ? record.error : null;
  const code = typeof record?.code === 'string'
    ? record.code
    : error !== null && !/\s/.test(error)
      ? error
      : `http_${status}`;
  return {
    code,
    message: record?.code === undefined && error !== null && /\s/.test(error) ? error : (error ?? code),
    ...(record?.params === undefined ? {} : { params: record.params }),
  };
}

function retryAfter(response: Response): number | null {
  const header = response.headers.get('retry-after');
  if (header === null) return null;
  const seconds = Number.parseInt(header, 10);
  return Number.isFinite(seconds) ? seconds : null;
}

/**
 * One request. Non-2xx answers become an `ApiError` with the daemon's code and
 * the original status — a 401, a 403 and a scoped 404 stay distinguishable, and
 * `Retry-After` is kept for the throttle copy.
 */
export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers = new Headers({ accept: 'application/json' });
  if (options.body !== undefined) headers.set('content-type', 'application/json');
  const response = await fetch(path, {
    method: options.method ?? 'GET',
    credentials: 'include',
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    signal: options.signal,
    keepalive: options.keepalive,
  });
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);
    const normalized = normalizeError(response.status, body);
    throw new ApiError(response.status, normalized.code, normalized.message, normalized.params, retryAfter(response));
  }
  if (response.status === 204) return undefined as T;
  const text = await response.text();
  return (text === '' ? undefined : (JSON.parse(text) as T)) as T;
}
