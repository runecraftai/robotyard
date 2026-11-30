import type { ChatMessage } from './message-text.ts';

/**
 * The welcome's transcript (Timon's welcome conversation, reduced to this
 * slice's surface): the owner's messages, the agent's answers, and the live
 * turn streaming in as it arrives. The owner's own rows come from the daemon, so
 * a reload shows exactly what was sent.
 */
export function MessageList({ messages, live, streaming }: { messages: ChatMessage[]; live: string; streaming: boolean }) {
  if (messages.length === 0 && live === '') {
    return (
      <p className="ry-empty" role="status" aria-live="polite">
        Waking your assistant up…
      </p>
    );
  }
  return (
    <>
      {messages.map((message) => (
        <article key={message.id} className="ry-message" data-author={message.author}>
          <span className="ry-message-author">{message.author === 'you' ? 'You' : 'Agent'}</span>
          <div className="ry-message-body">{message.text}</div>
        </article>
      ))}
      {live !== '' && (
        <article className="ry-message" data-author="agent" data-streaming="true">
          <span className="ry-message-author">Agent</span>
          <div className="ry-message-body">{live}</div>
        </article>
      )}
      {streaming && live === '' && (
        <p role="status" aria-live="polite" className="ry-note">
          Thinking…
        </p>
      )}
    </>
  );
}
