import { createRootRoute, createRoute, createRouter, type RouterHistory } from '@tanstack/react-router';

import { BotsPage } from './pages/bots/index.ts';
import { LoginPage } from './pages/login/index.ts';
import { OnboardingPage, SetupAgentPage } from './pages/onboarding/index.ts';
import { EntryPage } from './pages/session/index.ts';
import { RootLayout } from './routes/root.tsx';

/**
 * The SPA's document paths, and nothing else. `/` is an entry that resolves to
 * the onboarding, the local sign-in or the welcome; every protected page also
 * answers a signed-out browser with the sign-in, so a stale tab never renders
 * another account's data.
 */
const rootRoute = createRootRoute({ component: RootLayout });

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: EntryPage,
});

const onboardingRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/onboarding',
  // `step` is a suggestion for the views; permission and progress are read from
  // the daemon, never from the URL.
  validateSearch: (search: Record<string, unknown>): { step?: string } =>
    typeof search.step === 'string' ? { step: search.step } : {},
  component: OnboardingPage,
});

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/login',
  component: LoginPage,
});

const botsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/bots',
  validateSearch: (search: Record<string, unknown>): { agent?: string } =>
    typeof search.agent === 'string' ? { agent: search.agent } : {},
  component: BotsPage,
});

const setupAgentRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/setup/agent',
  component: SetupAgentPage,
});

const routeTree = rootRoute.addChildren([
  indexRoute,
  onboardingRoute,
  loginRoute,
  botsRoute,
  setupAgentRoute,
]);

export function createAppRouter(history?: RouterHistory) {
  return createRouter({
    routeTree,
    defaultPreloadStaleTime: 0,
    ...(history === undefined ? {} : { history }),
  });
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
