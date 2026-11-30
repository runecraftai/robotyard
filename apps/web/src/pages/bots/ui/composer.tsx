import { useState } from 'react';

/**
 * The composer (Timon's welcome composer): Enter sends, Shift+Enter writes a
 * new line, and the draft is not lost by a refusal — the parent keeps it while
 * the mutation reports its reason, so a throttled or busy turn is retried with
 * the same words and never rerouted to another provider.
 */
export function Composer({
  disabled,
  onSend,
  busy,
}: {
  disabled: boolean;
  busy: boolean;
  onSend: (text: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState('');
  const ready = draft.trim() !== '';

  const send = async () => {
    if (!ready || busy || disabled) return;
    await onSend(draft.trim());
    setDraft('');
  };

  return (
    <form
      className="ry-composer-row"
      onSubmit={(event) => {
        event.preventDefault();
        void send();
      }}
    >
      <label className="ry-label" htmlFor="composer-input" hidden>
        Message
      </label>
      <textarea
        id="composer-input"
        aria-label="Message"
        rows={1}
        value={draft}
        disabled={disabled}
        placeholder={disabled ? 'The conversation is not open yet' : 'Write to your main agent…'}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault();
            void send();
          }
        }}
      />
      <button type="submit" className="ry-button" disabled={disabled || busy || !ready}>
        {busy ? 'Sending…' : 'Send'}
      </button>
    </form>
  );
}
