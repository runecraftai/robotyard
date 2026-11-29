import { describe, expect, it } from 'vitest';

import { messagesOf, mergeEvents, textOfPayload } from './message-text.ts';

describe('the welcome transcript', () => {
  it('reads the owner and agent text out of the dialects the daemon normalises', () => {
    expect(textOfPayload({ type: 'user', message: { role: 'user', content: 'Hello there' } })).toBe('Hello there');
    expect(textOfPayload({ message: { content: [{ type: 'text', text: 'Hi' }, { type: 'tool_use' }] } })).toBe('Hi');
    expect(textOfPayload({ text: 'streamed' })).toBe('streamed');
    expect(textOfPayload({ nothing: true })).toBeNull();
  });

  it('keeps only the owner and the agent in the thread', () => {
    const messages = messagesOf([
      { id: 1, type: 'user', timestamp: 1, payload: { message: { content: 'Hello' } } },
      { id: 2, type: 'tool_use', timestamp: 2, payload: { name: 'Read' } },
      { id: 3, type: 'assistant', timestamp: 3, payload: { message: { content: [{ type: 'text', text: 'Hi' }] } } },
      { id: 4, type: 'result', timestamp: 4, payload: { result: 'done' } },
    ]);

    expect(messages).toEqual([
      { id: 1, author: 'you', text: 'Hello' },
      { id: 3, author: 'agent', text: 'Hi' },
    ]);
  });

  it('keeps a user turn the daemon authored out of the transcript, however long', () => {
    // The welcome's first turn is the internal setup skill prompt, marked by
    // origin (`user-origin.ts`): the owner meets an agent that speaks first (R2).
    const internal = `You are the main agent. ${'skill instructions '.repeat(200)}`;
    const messages = messagesOf([
      { id: 1, type: 'user', timestamp: 1, payload: { type: 'user', message: { role: 'user', content: internal }, origin: { kind: 'system', from: 'orchestrator' } } },
      { id: 2, type: 'user', timestamp: 2, payload: { type: 'user', message: { role: 'user', content: 'Hello there' } } },
      { id: 3, type: 'assistant', timestamp: 3, payload: { message: { content: [{ type: 'text', text: 'Hi' }] } } },
    ]);

    expect(messages).toEqual([
      { id: 2, author: 'you', text: 'Hello there' },
      { id: 3, author: 'agent', text: 'Hi' },
    ]);
  });

  it('merges a replayed event and its live copy into one, in order', () => {
    const merged = mergeEvents(
      [{ id: 2, type: 'assistant', timestamp: 2, payload: { text: 'second' } }],
      [
        { id: 2, type: 'assistant', timestamp: 2, payload: { text: 'second' } },
        { id: 1, type: 'user', timestamp: 1, payload: { text: 'first' } },
      ],
    );

    expect(merged.map((event) => event.id)).toEqual([1, 2]);
  });
});
