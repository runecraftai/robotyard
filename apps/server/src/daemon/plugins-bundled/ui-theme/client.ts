/**
 * Marker for the bundled `ui-theme` browser half.
 *
 * Its implementation lives in `apps/web/src/plugins-client/ui-theme.tsx`: the
 * Next image has `apps/web/` as its Docker context and can't import a sibling
 * file. The catalog declares it `clientOnly`, so this file is never loaded
 * as a Cordis module on the daemon side.
 */
export const clientOnly = true;
