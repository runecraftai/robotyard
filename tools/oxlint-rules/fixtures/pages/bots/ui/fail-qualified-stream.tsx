// Failing fixture: a stream opened under a qualified spelling (`window.EventSource`)
// in a view. Whatever it is called, it is a second stream.
export function LiveBadge({ missionId }: { missionId: string }): null {
  const source = new window.EventSource(`/api/missions/${missionId}/stream`);
  source.close();
  return null;
}
