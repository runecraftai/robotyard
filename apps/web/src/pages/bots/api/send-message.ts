import { request } from '../../../shared/api/index.ts';

/**
 * Send one message into the open conversation. `:id` is the mission, not a
 * callsign. A refusal (`409 turn_in_progress`, `503`, `429 backend_exhausted`)
 * throws an `ApiError`; the composer keeps the draft and sends nothing to any
 * other provider.
 */
export function sendMessage(input: { missionId: string; text: string }): Promise<{ ok: true; resumed?: boolean }> {
  return request<{ ok: true; resumed?: boolean }>(
    `/api/agents/${encodeURIComponent(input.missionId)}/send`,
    { method: 'POST', body: { input: input.text } },
  );
}
