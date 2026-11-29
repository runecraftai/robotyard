/**
 * The shared API segment's public API: the client base and nothing else. A
 * domain request lives in the slice that owns it; it is promoted here only when
 * a second slice genuinely consumes the same call, as a reviewed change.
 */
export { ApiError, request, type HttpMethod, type RequestOptions } from './client.ts';
