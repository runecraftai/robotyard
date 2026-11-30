// Failing fixture: a component that reaches for fetch instead of its slice's api/.
export function LoadBots(): string {
  void fetch('/api/missions?agent=_main');
  return 'bots';
}
