// Passing fixture: a dedicated subscription hook opens the one stream.
export function useOwnStream(missionId: string): void {
  const source = new EventSource(`/api/missions/${missionId}/stream`);
  source.close();
}
