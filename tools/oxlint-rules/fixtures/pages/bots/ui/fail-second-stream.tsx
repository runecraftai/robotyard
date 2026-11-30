// Failing fixture: a second stream, opened in a view instead of the one
// subscription hook that hands its events to the query cache.
export function LiveBadge({ missionId }: { missionId: string }): null {
  const source = new EventSource(`/api/missions/${missionId}/stream`);
  source.close();
  return null;
}
