// Passing fixture: the request belongs to the slice that owns it.
export async function startWelcome(agentName: string): Promise<Response> {
  return fetch(`/api/setup/main-agent/chat?agent=${encodeURIComponent(agentName)}`, {
    method: 'POST',
    credentials: 'include',
  });
}
