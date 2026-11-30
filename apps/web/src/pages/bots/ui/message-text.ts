import type { MissionEvent } from '@robotyard/contracts';

/** One bubble of the welcome: the owner's own words, or the agent's. */
export type ChatMessage = { id: number; author: 'you' | 'agent'; text: string };

type Blocks = { text?: unknown }[];

function fromContent(content: unknown): string | null {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    const parts = (content as Blocks)
      .map((block) => (typeof block?.text === 'string' ? block.text : null))
      .filter((text): text is string => text !== null);
    return parts.length === 0 ? null : parts.join('\n');
  }
  return null;
}

/**
 * The text a persisted payload carries, across the dialects the daemon
 * normalises: a bare string, `{text}`, `{message:{content}}`, `{content}` or
 * `{result}`. Anything unreadable stays out of the thread instead of being
 * rendered as a JSON blob.
 */
export function textOfPayload(payload: unknown): string | null {
  if (typeof payload === 'string') return payload === '' ? null : payload;
  if (payload === null || typeof payload !== 'object') return null;
  const record = payload as Record<string, unknown>;
  if (typeof record.text === 'string') return record.text === '' ? null : record.text;
  if (typeof record.result === 'string') return record.result === '' ? null : record.result;
  const message = record.message;
  if (typeof message === 'object' && message !== null) {
    const text = fromContent((message as { content?: unknown }).content);
    if (text !== null) return text;
  }
  return fromContent(record.content);
}

/**
 * An event the daemon marked as NOT typed by the human (`payload.origin`, cf.
 * `user-origin.ts`): another mission's wake, a routine, the welcome's own setup
 * skill. The chat never draws one as the owner's bubble.
 */
function markedByDaemon(payload: unknown): boolean {
  if (payload === null || typeof payload !== 'object') return false;
  const origin = (payload as Record<string, unknown>).origin;
  return typeof origin === 'object' && origin !== null && typeof (origin as { kind?: unknown }).kind === 'string';
}

/**
 * The conversation, in order, from the persisted events: only the owner's and
 * the agent's own messages become bubbles. Tool traffic, results and
 * permission cards are not part of this slice's welcome surface, and a `user`
 * event the daemon authored (the setup skill's brief behind the welcome) stays
 * out: the owner meets an agent that speaks first.
 */
export function messagesOf(events: MissionEvent[]): ChatMessage[] {
  const messages: ChatMessage[] = [];
  for (const event of events) {
    const text = textOfPayload(event.payload);
    if (text === null) continue;
    if (event.type === 'user') {
      if (markedByDaemon(event.payload)) continue;
      messages.push({ id: event.id, author: 'you', text });
    } else if (event.type === 'assistant') messages.push({ id: event.id, author: 'agent', text });
  }
  return messages;
}

/** The newest message with this id wins: a replay and a live event describe the same row. */
export function mergeEvents(current: MissionEvent[], incoming: MissionEvent[]): MissionEvent[] {
  const byId = new Map(current.map((event) => [event.id, event]));
  for (const event of incoming) byId.set(event.id, event);
  return [...byId.values()].sort((a, b) => a.id - b.id);
}
