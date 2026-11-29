// Failing fixture: the request renamed before it is called.
export function LoadBotsThroughAGlobal(): string {
  const send = globalThis['fetch'];
  void send('/api/missions?agent=_main');
  return 'bots';
}

export function LoadBotsThroughAnAlias(): string {
  const request = fetch;
  void request('/api/missions?agent=_main');
  return 'bots';
}
