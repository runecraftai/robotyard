/**
 * Module `@timon/backends` — catalogue of the LLM backends.
 * Tier `core`: without a backend, no mission can be launched.
 *
 * Routes extracted verbatim from `index.ts` (step 1.4). The Ollama Cloud proxy that used to sit here
 * had no caller and belonged to no provider: it went with the volet 5e migration.
 */
import type { Router } from 'express';
import { apiError } from '../../api-error.js';
import { launchLaneRecorded } from '../../backends/launch-lane.js';
import { catalogFor } from './account-routes.js';

export function registerRoutes(app: Router): void {
  // Account instances are filtered by the caller's access list (TODO #52).
  app.get('/api/backends/catalog', (req, res) => {
    try {
      res.json(catalogFor(req));
    } catch (error) {
      // The browser lane reads a runtime that may be gone: a fixed unavailable
      // code, never a stack, a path or a provider's output.
      if (launchLaneRecorded() && req.auth?.kind === 'session') {
        res.status(503).json(apiError('provider_unavailable', (error as Error).message));
        return;
      }
      throw error;
    }
  });
}
