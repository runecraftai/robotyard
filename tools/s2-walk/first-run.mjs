#!/usr/bin/env node
/**
 * tools/s2-walk/first-run.mjs <u1|u2|u3|u4> <base-url> <artifact-dir>
 *
 * The S2 first-run walk, driven through the packaged gateway with a real
 * Chromium: the splash and its roller, the account form, the background choice
 * and its recovery, the provider fork and its scoped sign-in, the profile rows
 * and the handoff to the existing S1 sheet.
 *
 * One check id per assertion; the script exits 1 on the first failed assertion
 * and prints the ids, HTTP statuses and artifact paths on success. It never
 * reads a secret, and it writes nothing outside <artifact-dir>.
 *
 * Playwright is the Squad installation, not a product dependency:
 *   PW_MODULE=/home/rehem/.agents/skills/playwright-skill/node_modules/playwright \
 *     node tools/s2-walk/first-run.mjs u1 http://127.0.0.1:3000 /tmp/s2-walk
 */
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [unit = 'u1', base = 'http://127.0.0.1:3000', out = '/tmp/s2-walk'] = process.argv.slice(2);
if (!['u1', 'u2', 'u3', 'u4'].includes(unit)) {
  console.error('unit must be one of u1, u2, u3, u4');
  process.exit(2);
}

const requirePlaywright = createRequire(import.meta.url);
const pw = requirePlaywright(process.env.PW_MODULE ?? '/home/rehem/.agents/skills/playwright-skill/node_modules/playwright');
const chromium = pw.chromium ?? pw.default?.chromium;
mkdirSync(join(out, 'shots'), { recursive: true });

const loginPattern = /\/api\/backends\/accounts\/[^/]+\/login\?attemptId=/;

/**
 * The attempt's identity is the daemon's (R1): the browser asks for one before
 * every start. For the walk's synthetic account `a-1` the walk is that daemon,
 * once per page; a real account still reaches the real one.
 */
const issuePattern = /\/api\/backends\/accounts\/a-1\/login\/attempt$/;
const issuing = new WeakSet();
async function routeIssue(target) {
  if (issuing.has(target)) return;
  issuing.add(target);
  await target.route(issuePattern, (route) => route.fulfill({
    status: 201,
    contentType: 'application/json',
    json: { attempt: { attemptId: `${Date.now()}.${crypto.randomUUID()}` } },
  }));
}

/** Each synthetic acknowledgment belongs to the attempt the browser asked for. */
async function routeLogin(target, handle) {
  await routeIssue(target);
  return target.route(loginPattern, (route) => {
    const request = route.request();
    const attemptId = new URL(request.url()).searchParams.get('attemptId');
    return handle({
      request: () => request,
      abort: (code) => route.abort(code),
      continue: () => route.continue(),
      fulfill: (options) => {
        if ((options.status ?? 200) >= 400) return route.fulfill(options);
        const body = JSON.parse(options.body);
        if (request.method() === 'DELETE') {
          const outcome = body.cancellation?.outcome
            ?? (body.login?.state === 'cancelled' ? 'stopped' : body.login?.state === 'connected' ? 'connected' : 'unknown');
          return route.fulfill({ ...options, json: { cancellation: { attemptId, outcome } }, body: undefined });
        }
        const login = { ...body.login, attemptId };
        if (request.method() === 'POST') { delete login.verificationUrl; delete login.userCode; }
        return route.fulfill({ ...options, json: { login }, body: undefined });
      },
    });
  });
}

const checks = [];
const statuses = [];
function ok(id, condition, detail = '') {
  if (!condition) {
    console.error(`FAIL ${id}${detail ? ' — ' + detail : ''}`);
    process.exitCode = 1;
    throw new Error(`${id} failed`);
  }
  checks.push(id);
  console.log(`ok ${id}`);
}

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM ?? undefined,
  args: ['--no-sandbox', '--disable-gpu'],
});
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 1,
  locale: 'en-US',
  colorScheme: 'dark',
  reducedMotion: 'no-preference',
});
const page = await context.newPage();
page.on('response', (response) => {
  const url = new URL(response.url());
  if (url.pathname.startsWith('/api/')) statuses.push(`${response.request().method()} ${url.pathname} ${response.status()}`);
});

const shot = async (name) => {
  await page.screenshot({ path: join(out, 'shots', `${unit}-${name}.png`), animations: 'disabled' });
};

// `S2_STUB_SERVICE=1` answers ONLY the service-status read, for a host that
// already carries another installation's unit: u2 proves the gate itself, and
// u3/u4 are about the screens behind it. The walk prints the mode it ran in.
const SERVICE_STUBBED = process.env.S2_STUB_SERVICE === '1';
async function stubService(target) {
  if (!SERVICE_STUBBED) return;
  const answered = { ok: true, installed: true, offSession: false, lingering: false, sessionMode: 'session', sessionModeSupported: true, foreign: false, reason: null };
  await target.route('**/api/onboarding', async (route) => {
    const body = route.request().postDataJSON();
    if (body?.action === 'service-status') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(answered) });
      return;
    }
    await route.continue();
  });
}
await stubService(page);
if (SERVICE_STUBBED) console.log('note: service-status satisfied locally (S2_STUB_SERVICE=1); u2 is the gate proof');
const aria = async (name) => {
  writeFileSync(join(out, `${unit}-${name}.aria.yml`), await page.locator('body').ariaSnapshot(), 'utf8');
};
const step = () => page.locator('[data-onboarding-step]').first().getAttribute('data-onboarding-step', { timeout: 10_000 });
const waitStep = async (name) => {
  await page.locator(`[data-onboarding-step="${name}"]`).first().waitFor({ state: 'visible', timeout: 20_000 });
};
const continueButton = () => page.getByRole('button', { name: /^Continue$/ }).first();

/** The owning session, when this browser has none: each unit runs in its own context. */
async function ensureSignedIn() {
  // The context's request shares the browser's cookie jar: no `fetch` in this
  // tool (the repository's lint rule reserves it for a slice's api/ segment).
  const answer = await context.request.get(`${base}/api/auth/me`).catch(() => null);
  const me = answer !== null && answer.ok() ? await answer.json().catch(() => null) : null;
  if (me?.user) return;
  await page.goto(`${base}/login`, { waitUntil: 'load' });
  await page.waitForTimeout(600);
  if ((await page.locator('#login-email').count()) === 0) return;
  await page.locator('#login-email').fill(process.env.S2_EMAIL ?? 'ada@example.com');
  await page.locator('#login-password').fill(process.env.S2_PASSWORD ?? '12345678');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForTimeout(1400);
  await page.goto(`${base}/onboarding`, { waitUntil: 'load' });
  await page.waitForTimeout(600);
}

/** The local account, when this home still shows the entry (a fresh run). */
async function ensureAccount() {
  if ((await page.locator('[data-onboarding-step="splash"]').count()) > 0) {
    await continueButton().click();
    await waitStep('account');
  }
  if ((await page.locator('[data-onboarding-step="account"]').count()) === 0) return;
  await page.locator('#account-name').fill('Ada');
  await page.locator('#account-email').fill(process.env.S2_EMAIL ?? 'ada@example.com');
  await page.locator('#account-password').fill(process.env.S2_PASSWORD ?? '12345678');
  await page.locator('#account-confirm').fill(process.env.S2_PASSWORD ?? '12345678');
  await page.getByRole('button', { name: 'Create my account' }).click();
  await page.waitForTimeout(1500);
}

/** The background step, on a machine with the supervisor stand-ins. */
async function ensureBackground() {
  for (let i = 0; i < 30; i += 1) {
    if ((await page.locator('[data-onboarding-step="background"]').count()) > 0) break;
    // Already past it (a signed-in home with a registered unit): nothing to do.
    if ((await page.locator('[data-onboarding-step="provider"], [data-provider-view]').count()) > 0) return;
    await page.waitForTimeout(300);
  }
  if ((await page.locator('[data-onboarding-step="background"]').count()) === 0) return;
  await page.locator('[data-session-mode="session"]').click();
  await page.waitForTimeout(3500);
}

async function ensureProvider() {
  await ensureSignedIn();
  await ensureAccount();
  await ensureBackground();
  await waitStep('provider');
}

/**
 * The V6 subscription panel's geometry: a bounded panel is one nothing scrolls,
 * and the action must sit where the reference puts it — near the bottom of the
 * stage, above the fold, at both widths (criterion 29).
 */
const panelMetrics = (target) => target.evaluate(() => {
  const box = (selector) => {
    const node = document.querySelector(selector);
    if (!node) return null;
    const rect = node.getBoundingClientRect();
    return { y: Math.round(rect.y), bottom: Math.round(rect.bottom), height: Math.round(rect.height) };
  };
  const stage = document.querySelector('.ry-stage');
  // Every inventory row against the pane that shows it: a row is either whole
  // or out of sight, never cut (criterion 29). Fractions are kept so a half
  // pixel of clipping is not rounded away.
  const pane = document.querySelector('[data-provider-cli-rows]');
  const paneRect = pane ? pane.getBoundingClientRect() : null;
  const rowList = paneRect === null ? [] : [...pane.querySelectorAll('.ry-cli-row')].map((row) => {
    const rect = row.getBoundingClientRect();
    const visible = Math.max(0, Math.min(rect.bottom, paneRect.bottom) - Math.max(rect.top, paneRect.top));
    return { cli: row.getAttribute('data-cli'), height: Math.round(rect.height * 10) / 10, visible: Math.round(visible * 10) / 10 };
  });
  const check = document.querySelector('[data-provider-check]');
  const card = document.querySelector('[data-provider-clis]');
  const checkRect = check ? check.getBoundingClientRect() : null;
  const cardRect = card ? card.getBoundingClientRect() : null;
  return {
    card: box('[data-provider-clis]'),
    rows: box('[data-provider-cli-rows]'),
    rowList,
    wholeRows: rowList.filter((row) => row.visible >= row.height - 0.5).length,
    clippedRows: rowList.filter((row) => row.visible > 0.5 && row.visible < row.height - 0.5).length,
    // The card's own head (title + Check) inside the card's painted box.
    checkInCard: checkRect !== null && cardRect !== null && checkRect.top >= cardRect.top && checkRect.bottom <= cardRect.bottom,
    anyway: box('[data-provider-anyway]'),
    viewport: window.innerHeight,
    stageScroll: stage ? stage.scrollHeight : 0,
    stageClient: stage ? stage.clientHeight : 0,
    documentScroll: document.documentElement.scrollHeight,
  };
});

/**
 * 30a: the provider's sign-in material still held by the browser's own
 * QueryClient, reached through React's root fiber: query entries whose data,
 * and mutation entries whose data or variables, carry the hint. A settled
 * attempt must leave zero of both.
 */
const loginMaterial = (target) => target.evaluate(() => {
  const root = document.getElementById('root');
  const key = root === null ? undefined : Object.keys(root).find((name) => name.startsWith('__reactContainer$'));
  const stack = key === undefined ? [] : [root[key]];
  let client = null;
  while (stack.length > 0 && client === null) {
    const fiber = stack.pop();
    if (!fiber) continue;
    const props = fiber.memoizedProps;
    if (props && props.client && typeof props.client.getMutationCache === 'function') client = props.client;
    if (fiber.sibling) stack.push(fiber.sibling);
    if (fiber.child) stack.push(fiber.child);
  }
  if (client === null) return { found: false, queries: -1, mutations: -1 };
  const holds = (value) => {
    try {
      return /ABCD-1234|example\.invalid|verificationUrl|userCode/.test(JSON.stringify(value) ?? '');
    } catch {
      return true;
    }
  };
  return {
    found: true,
    queries: client.getQueryCache().getAll().filter((query) => holds(query.state.data)).length,
    mutations: client.getMutationCache().getAll().filter((mutation) => holds(mutation.state.data) || holds(mutation.state.variables)).length,
  };
});
const noMaterial = (material) => material.found && material.queries === 0 && material.mutations === 0;

/** An in-app navigation (no reload): the router the page mounted, through the same fiber. */
const spaNavigate = (target, to) => target.evaluate((path) => {
  const root = document.getElementById('root');
  const key = root === null ? undefined : Object.keys(root).find((name) => name.startsWith('__reactContainer$'));
  const stack = key === undefined ? [] : [root[key]];
  while (stack.length > 0) {
    const fiber = stack.pop();
    if (!fiber) continue;
    const router = fiber.memoizedProps?.router;
    if (router && typeof router.navigate === 'function') {
      void router.navigate({ to: path });
      return true;
    }
    if (fiber.sibling) stack.push(fiber.sibling);
    if (fiber.child) stack.push(fiber.child);
  }
  return false;
}, to);

/** The painted-pixel probe: where the heap really is, for the grab check. */
const heapProbe = () => page.evaluate(() => {
  const canvas = document.querySelector('.ry-avalanche');
  if (!canvas || !(canvas instanceof HTMLCanvasElement) || canvas.width === 0) return { drawn: false, colours: 0, points: [] };
  const ctx = canvas.getContext('2d');
  if (!ctx) return { drawn: false, colours: 0, points: [] };
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  const colours = new Set();
  const points = [];
  let drawn = false;
  const scale = canvas.clientWidth / canvas.width;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    drawn = true;
    colours.add(`${(data[i] >> 4) << 4},${(data[i + 1] >> 4) << 4},${(data[i + 2] >> 4) << 4}`);
    // One candidate every few hundred opaque pixels: enough to find a settled body.
    const at = i / 4;
    if (at % 1499 === 0) points.push({ x: (at % canvas.width) * scale, y: Math.floor(at / canvas.width) * scale });
  }
  return { drawn, colours: colours.size, points };
});

/**
 * One posterior capture at a given width: a browser of that viewport carries the
 * same session, walks to the step and writes the PNG with its ARIA next to it.
 */
async function captureStep(width, height, tag, name, reach) {
  const state = await context.storageState().catch(() => undefined);
  const ctx = await browser.newContext({
    viewport: { width, height }, deviceScaleFactor: 1, locale: 'en-US', colorScheme: 'dark',
    ...(state === undefined ? {} : { storageState: state }),
  });
  const shotPage = await ctx.newPage();
  await stubService(shotPage);
  await shotPage.goto(`${base}/onboarding`, { waitUntil: 'load' });
  await shotPage.waitForTimeout(1200);
  if (reach !== undefined) await reach(shotPage);
  await shotPage.locator('[data-onboarding-step]').first().waitFor({ state: 'visible', timeout: 20_000 });
  const file = `${unit}-${name}--${tag}`;
  await shotPage.screenshot({ path: join(out, 'shots', `${file}.png`), animations: 'disabled' });
  writeFileSync(join(out, `${file}.aria.yml`), await shotPage.locator('body').ariaSnapshot(), 'utf8');
  await ctx.close();
}

await page.goto(`${base}/onboarding`, { waitUntil: 'load' });
await page.waitForTimeout(800);

if (unit === 'u1') {
  await waitStep('splash');
  // V1: the splash, the heaps and the roller are the source's, not a fixed screen.
  const roller = page.locator('[role="listbox"]');
  ok('u1.splash.step', (await step()) === 'splash');
  ok('u1.splash.canvas', (await page.locator('canvas').count()) >= 1, 'the mascot heap is a canvas');
  ok('u1.splash.roller', (await roller.count()) === 1);
  ok('u1.splash.locales', (await page.locator('[role="option"]').count()) === 11);
  // The heaps are drawn from a rasterised cast of robot-heads: assert the
  // scene's canvas has pixels and more than one shell colour, not just that a
  // canvas element exists.
  await page.waitForTimeout(1500);
  const painted = await page.evaluate(() => {
    const canvas = document.querySelector('.ry-avalanche');
    if (!canvas || !(canvas instanceof HTMLCanvasElement) || canvas.width === 0) return { drawn: false, colours: 0 };
    const ctx = canvas.getContext('2d');
    if (!ctx) return { drawn: false, colours: 0 };
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const colours = new Set();
    let drawn = false;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] === 0) continue;
      drawn = true;
      colours.add(`${(data[i] >> 4) << 4},${(data[i + 1] >> 4) << 4},${(data[i + 2] >> 4) << 4}`);
    }
    return { drawn, colours: colours.size };
  });
  ok('u1.splash.cast', painted.drawn, 'the mascot heap has drawn pixels');
  ok('u1.splash.cast-colours', painted.colours >= 4, `the cast wears ${painted.colours} distinct colours`);
  ok('u1.splash.grab-hint', (await page.locator('[data-grab-hint]').count()) === 1, "the source's own hint line is shown");
  const title0 = await page.locator('h1').first().innerText();
  await page.waitForTimeout(2400);
  // V1's heading is two lines at both widths and the roller/Continue stand below
  // it: the source's vertical layout, not one wide line with everything higher
  // (criteria 21/23).
  ok('u1.splash.title-two-lines', title0.split('\n').length === 2, JSON.stringify(title0));
  const titleBox = await page.locator('h1').first().boundingBox();
  const rollerBox = await roller.boundingBox();
  const ctaBox = await continueButton().boundingBox();
  ok('u1.splash.title-tall', titleBox.height >= 100, `the two-line heading is ${Math.round(titleBox.height)} px tall`);
  ok('u1.splash.roller-below', rollerBox.y >= titleBox.y + titleBox.height, 'the roller stands below the heading');
  ok('u1.splash.cta-below', ctaBox.y >= rollerBox.y + rollerBox.height, 'Continue stands below the roller');
  // The entrance focus lands on the roller at 2 s; the ring is a focus artefact
  // of the driver, not the recorded layout, so it is not in the pair.
  await page.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : undefined));
  await shot('splash-3d');
  await aria('splash-3d');

  // 23: the 3D/2D switch repaints the heap and never advances.
  const style3d = page.locator('[data-mascot-style="3d"]');
  const style2d = page.locator('[data-mascot-style="2d"]');
  ok('u1.style.present', (await style3d.count()) === 1 && (await style2d.count()) === 1, 'the splash carries both style choices');
  ok('u1.style.initial', (await style3d.getAttribute('aria-checked')) === 'true');
  await style2d.click();
  await page.waitForTimeout(350);
  ok('u1.style.changed', (await style2d.getAttribute('aria-checked')) === 'true', 'the heap shows the choice at once');
  ok('u1.style.no-advance', (await step()) === 'splash');
  const flat = await heapProbe();
  ok('u1.style.still-drawn', flat.drawn && flat.colours >= 4, `the flat heap is still drawn (${flat.colours} colours)`);
  await shot('splash-2d');
  await aria('splash-2d');
  await style3d.click();
  await page.waitForTimeout(250);

  // Light/dark changes the stage without advancing; the browser keeps the pick.
  const scheme = page.locator('[data-scheme]');
  await scheme.nth(0).click();
  ok('u1.scheme.light', (await page.evaluate(() => document.documentElement.dataset.theme)) === 'light');
  ok('u1.scheme.no-advance', (await step()) === 'splash');
  await page.reload({ waitUntil: 'load' });
  await waitStep('splash');
  ok('u1.scheme.persisted', (await page.evaluate(() => document.documentElement.dataset.theme)) === 'light', 'the first-run pick survives a reload');
  // 23: the entrance timer never steals a control the owner already reached.
  await page.locator('[data-scheme="light"]').focus();
  await page.waitForTimeout(2200);
  ok(
    'u1.focus.kept',
    (await page.evaluate(() => document.activeElement?.getAttribute('data-scheme'))) === 'light',
    'the delayed focus does not overwrite the Light control',
  );
  await page.locator('[data-scheme]').nth(1).click();

  // 22: arrows/Enter/wheel/pointer turn the roller; the text follows on the dwell.
  await roller.focus();
  await page.keyboard.press('ArrowDown');
  // The dwell is 120 ms (`language.test.ts`); the chunk then loads, so the
  // browser assertion waits for the applied language rather than a fixed 400 ms.
  await page.waitForTimeout(1500);
  ok('u1.language.keyboard', (await page.evaluate(() => document.documentElement.lang)) !== 'en');
  ok('u1.language.text', (await page.locator('h1').first().innerText()) !== title0);
  const langAfterArrow = await page.evaluate(() => document.documentElement.lang);
  await page.keyboard.press('ArrowUp');
  await page.waitForTimeout(1500);
  ok('u1.language.back', (await page.evaluate(() => document.documentElement.lang)) !== langAfterArrow);
  // The wheel and the drag must change the LOCALE, not merely leave one option
  // selected: the count of selected rows is true whatever the wheel does.
  const box = await roller.boundingBox();
  const langBeforeWheel = await page.evaluate(() => document.documentElement.lang);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, 120);
  await page.waitForTimeout(1500);
  const langAfterWheel = await page.evaluate(() => document.documentElement.lang);
  ok('u1.language.wheel', langAfterWheel !== langBeforeWheel, `wheel: ${langBeforeWheel} -> ${langAfterWheel}`);
  ok('u1.language.wheel.text', (await page.locator('h1').first().innerText()) !== title0);
  const langBeforeDrag = langAfterWheel;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 90, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(1500);
  const langAfterDrag = await page.evaluate(() => document.documentElement.lang);
  ok('u1.language.drag', langAfterDrag !== langBeforeDrag, `drag: ${langBeforeDrag} -> ${langAfterDrag}`);

  // A locale chunk that fails keeps the readable language and may be retried.
  // The aborted chunk must really fail: the assertion below is worthless if the
  // route never intercepted anything.
  const failedChunks = [];
  page.on('requestfailed', (request) => failedChunks.push(request.url()));
  const chunk = /\/assets\/(fr|de|es|it|ja|ko|nl|pl|pt-br|zh-cn)-[^/]+\.js/;
  await page.route(chunk, (route) => route.abort());
  await page.reload({ waitUntil: 'load' });
  await waitStep('splash');
  const before = await page.locator('h1').first().innerText();
  const langBeforeFailure = await page.evaluate(() => document.documentElement.lang);
  await page.locator('[role="listbox"]').focus();
  await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(1500);
  ok('u1.language.failure.request-failed', failedChunks.some((url) => chunk.test(url)), `a locale chunk was aborted: ${failedChunks.join(', ')}`);
  ok('u1.language.failure.keeps', (await page.locator('h1').first().innerText()) === before, 'a failed chunk never replaces the text');
  ok('u1.language.failure.locale', (await page.evaluate(() => document.documentElement.lang)) === langBeforeFailure, 'nor the language attribute');
  await page.unroute(chunk);
  await page.reload({ waitUntil: 'load' });
  await waitStep('splash');

  // 24: the heap can be grabbed and thrown. The physics only takes a body on
  // the settled floor, so the walk waits for it and tries the painted pixels.
  await page.waitForTimeout(3500);
  const grabbable = await heapProbe();
  const canvasBox = await page.locator('.ry-avalanche').boundingBox();
  let held = '';
  for (const point of grabbable.points.slice(0, 80)) {
    await page.mouse.move(canvasBox.x + point.x, canvasBox.y + point.y);
    await page.mouse.down();
    await page.waitForTimeout(60);
    held = await page.evaluate(() => document.querySelector('.ry-avalanche')?.style.cursor ?? '');
    if (held === 'grabbing') break;
    await page.mouse.up();
  }
  ok('u1.grab.held', held === 'grabbing', `the head is in hand (${held})`);
  await page.mouse.move(canvasBox.x + 200, canvasBox.y + 300, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(200);
  ok('u1.grab.released', (await page.evaluate(() => document.querySelector('.ry-avalanche')?.style.cursor ?? '')) === '');

  // 24: Continue scatters for 650 ms and lands on the local account. Reduced
  // motion skips the scatter entirely, so it is proven in its own browser.
  const calm = await browser.newContext({
    viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, locale: 'en-US', colorScheme: 'dark', reducedMotion: 'reduce',
  });
  const calmPage = await calm.newPage();
  await calmPage.goto(`${base}/onboarding`, { waitUntil: 'load' });
  await calmPage.locator('[data-onboarding-step="splash"]').waitFor({ state: 'visible', timeout: 20_000 });
  ok('u1.reduced.splash', (await calmPage.locator('[data-onboarding-step="splash"]').count()) === 1);
  const calm0 = Date.now();
  await calmPage.getByRole('button', { name: /^Continue$/ }).first().click();
  await calmPage.locator('[data-onboarding-step="account"]').waitFor({ state: 'visible', timeout: 5_000 });
  const calmElapsed = Date.now() - calm0;
  ok('u1.reduced.no-scatter', calmElapsed < 500, `reduced motion advances in ${calmElapsed} ms, without the 650 ms scatter`);
  await calm.close();

  // The roller's keyboard confirm is the source's own Continue gesture. The
  // delay is measured in the page: the harness's own polling is not the clock.
  await roller.focus();
  await page.evaluate(() => {
    window.__scatter = { enter: 0, account: 0 };
    new MutationObserver(() => {
      if (document.querySelector('[data-onboarding-step="account"]') && window.__scatter.account === 0) {
        window.__scatter.account = performance.now();
      }
    }).observe(document.body, { childList: true, subtree: true });
    window.__scatter.enter = performance.now();
  });
  await page.keyboard.press('Enter');
  await waitStep('account');
  const scatter = await page.evaluate(() => window.__scatter);
  const elapsed = scatter.account - scatter.enter;
  ok('u1.continue.650', elapsed >= 600 && elapsed <= 1000, `account after ${Math.round(elapsed)} ms (the source's 650 ms scatter)`);
  ok('u1.continue.one-step', (await step()) === 'account');
  await shot('account');
  await aria('account');

  // 26/27: fields, two reveals sharing one state, Back keeping the in-tab draft.
  ok('u1.account.fields', (await page.locator('#account-name').count()) === 1 && (await page.locator('#account-email').count()) === 1 && (await page.locator('#account-password').count()) === 1 && (await page.locator('#account-confirm').count()) === 1);
  const reveals = page.locator('.ry-reveal');
  ok('u1.account.reveals', (await reveals.count()) === 2);
  ok('u1.account.mascot', (await page.locator('[data-account-mascot] canvas, [data-account-mascot] svg').count()) >= 1, "V4's mascot slot holds the approved cast");
  ok('u1.account.reveal-inline', (await page.locator('.ry-input-row .ry-reveal').count()) === 2, 'both reveal controls sit inside their own field');
  await page.locator('#account-password').fill('12345678');
  await page.locator('#account-confirm').fill('12345678');
  await reveals.nth(0).click();
  ok('u1.account.reveal-state', (await reveals.nth(1).getAttribute('aria-pressed')) === 'true');
  ok('u1.account.reveal-types', (await page.locator('#account-password').getAttribute('type')) === 'text' && (await page.locator('#account-confirm').getAttribute('type')) === 'text');
  await page.locator('#account-name').fill('Ada');
  await page.locator('#account-email').fill('ada@example.com');
  await page.getByRole('button', { name: /Back/ }).first().click();
  await waitStep('splash');
  await continueButton().click();
  await waitStep('account');
  ok('u1.account.draft-in-tab', (await page.locator('#account-name').inputValue()) === 'Ada');
  await page.reload({ waitUntil: 'load' });
  await page.goto(`${base}/onboarding?step=account`, { waitUntil: 'load' });
  await waitStep('account');
  ok('u1.account.reload-empty', (await page.locator('#account-name').inputValue()) === '', 'a reload reopens the form empty');

  // The posteriors of a home that still has no account: V1 and V2 at both
  // widths, and V4's empty form at the plan's 1366×768 geometry anchor. They are
  // taken before the account exists because that is the only moment the splash
  // and the first form are reachable.
  for (const [width, height, tag] of [[1440, 900, '1440x900'], [390, 844, '390x844'], [1366, 768, '1366x768']]) {
    const size = { viewport: { width, height }, deviceScaleFactor: 1, locale: 'en-US', colorScheme: 'dark' };
    const ctx = await browser.newContext(size);
    const shotPage = await ctx.newPage();
    await shotPage.goto(`${base}/onboarding`, { waitUntil: 'load' });
    await shotPage.locator('[data-onboarding-step="splash"]').waitFor({ state: 'visible', timeout: 20_000 });
    await shotPage.waitForTimeout(3000);
    await shotPage.screenshot({ path: join(out, 'shots', `${unit}-splash-3d--${tag}.png`), animations: 'disabled' });
    writeFileSync(join(out, `${unit}-splash-3d--${tag}.aria.yml`), await shotPage.locator('body').ariaSnapshot(), 'utf8');
    await shotPage.locator('[data-mascot-style="2d"]').click();
    await shotPage.waitForTimeout(350);
    await shotPage.screenshot({ path: join(out, 'shots', `${unit}-splash-2d--${tag}.png`), animations: 'disabled' });
    writeFileSync(join(out, `${unit}-splash-2d--${tag}.aria.yml`), await shotPage.locator('body').ariaSnapshot(), 'utf8');
    // V2 is the reduced-motion, explicitly 2D pair: its own browser, not the
    // same normal-motion page clicked twice (criterion 23).
    const calm = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, locale: 'en-US', colorScheme: 'dark', reducedMotion: 'reduce' });
    const calmPage = await calm.newPage();
    await calmPage.goto(`${base}/onboarding`, { waitUntil: 'load' });
    await calmPage.locator('[data-onboarding-step="splash"]').waitFor({ state: 'visible', timeout: 20_000 });
    await calmPage.locator('[data-mascot-style="2d"]').click();
    await calmPage.waitForTimeout(400);
    await calmPage.screenshot({ path: join(out, 'shots', `${unit}-splash-2d-reduced--${tag}.png`), animations: 'disabled' });
    writeFileSync(join(out, `${unit}-splash-2d-reduced--${tag}.aria.yml`), await calmPage.locator('body').ariaSnapshot(), 'utf8');
    await calm.close();
    await shotPage.getByRole('button', { name: /^Continue$/ }).first().click();
    await shotPage.locator('[data-onboarding-step="account"]').waitFor({ state: 'visible', timeout: 10_000 });
    await shotPage.screenshot({ path: join(out, 'shots', `${unit}-account-empty--${tag}.png`), animations: 'disabled' });
    writeFileSync(join(out, `${unit}-account-empty--${tag}.aria.yml`), await shotPage.locator('body').ariaSnapshot(), 'utf8');
    await ctx.close();
  }

  // 28: the local submit lands 201 and goes on; V5 is an absence.
  await page.locator('#account-name').fill('Ada');
  await page.locator('#account-email').fill('ada@example.com');
  await page.locator('#account-password').fill('12345678');
  await page.locator('#account-confirm').fill('12345678');
  await page.getByRole('button', { name: 'Create my account' }).click();
  await page.waitForTimeout(1500);
  ok('u1.account.created', statuses.some((line) => line.startsWith('POST /api/auth/setup 201')), JSON.stringify(statuses));
  ok('u1.no-inbox', (await page.getByText(/Check your inbox/i).count()) === 0);

  // 23 (signed in): the preference is the account's, a refusal reconciles the
  // session query instead of claiming the change, and a signed-in attempt writes
  // no first-run stash.
  await page.locator('[data-scheme]').first().waitFor({ state: 'visible', timeout: 20_000 });
  await page.evaluate(() => window.localStorage.removeItem('robotyard.first-run-scheme'));
  const confirmedScheme = await page.evaluate(() => document.querySelector('[data-scheme][aria-pressed="true"]')?.getAttribute('data-scheme'));
  await page.route('**/api/prefs', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ code: 'internal', message: 'refused' }) }));
  await page.locator('[data-scheme]:not([aria-pressed="true"])').first().click();
  await page.waitForTimeout(1200);
  ok(
    'u1.scheme.signed-in-refused',
    (await page.evaluate(() => document.querySelector('[data-scheme][aria-pressed="true"]')?.getAttribute('data-scheme'))) === confirmedScheme,
    'a refused preference returns to the account’s confirmed theme',
  );
  ok(
    'u1.scheme.signed-in-no-stash',
    (await page.evaluate(() => window.localStorage.getItem('robotyard.first-run-scheme'))) === null,
    'a signed-in attempt writes no first-run stash',
  );
  await page.unroute('**/api/prefs');
  await page.locator('[data-scheme]:not([aria-pressed="true"])').first().click();
  await page.waitForTimeout(1200);
  ok(
    'u1.scheme.signed-in-saved',
    (await page.evaluate(() => document.querySelector('[data-scheme][aria-pressed="true"]')?.getAttribute('data-scheme'))) !== confirmedScheme,
    'a confirmed preference is drawn from the session query',
  );

  // 35: V8 — a fresh browser with no cookie, so the sign-in screen is the one shown.
  const anonymous = await browser.newContext({
    viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, locale: 'en-US', colorScheme: 'dark',
  });
  const login = await anonymous.newPage();
  await login.goto(`${base}/login`, { waitUntil: 'load' });
  await login.waitForTimeout(800);
  ok('u1.login.wordmark', (await login.getByRole('img', { name: 'RobotYard' }).count()) === 1);
  // V8's empty signed-out form, at both widths, before any attempt.
  await login.screenshot({ path: join(out, 'shots', `${unit}-login-empty.png`), animations: 'disabled' });
  writeFileSync(join(out, `${unit}-login-empty.aria.yml`), await login.locator('body').ariaSnapshot(), 'utf8');
  for (const [width, height, tag] of [[390, 844, '390x844'], [1366, 768, '1366x768']]) {
    const narrow = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, locale: 'en-US', colorScheme: 'dark' });
    const narrowPage = await narrow.newPage();
    await narrowPage.goto(`${base}/login`, { waitUntil: 'load' });
    await narrowPage.locator('#login-email').waitFor({ state: 'visible', timeout: 10_000 });
    await narrowPage.screenshot({ path: join(out, 'shots', `${unit}-login-empty--${tag}.png`), animations: 'disabled' });
    writeFileSync(join(out, `${unit}-login-empty--${tag}.aria.yml`), await narrowPage.locator('body').ariaSnapshot(), 'utf8');
    await narrow.close();
  }
  await login.locator('#login-email').fill('ada@example.com');
  await login.locator('#login-password').fill('wrong-password');
  await login.getByRole('button', { name: 'Sign in' }).click();
  await login.waitForTimeout(900);
  ok('u1.login.refused', (await login.getByText(/do not match|did not match/i).count()) > 0, await login.locator('[data-login-status]').innerText());
  ok('u1.login.local-recovery', (await login.getByText(/reset-password/).count()) > 0);
  ok('u1.login.no-forgot', (await login.getByRole('button', { name: /forgot/i }).count()) === 0);
  await login.screenshot({ path: join(out, 'shots', `${unit}-login.png`), animations: 'disabled' });
  writeFileSync(join(out, `${unit}-login.aria.yml`), await login.locator('body').ariaSnapshot(), 'utf8');
  await anonymous.close();
}

if (unit === 'u2') {
  await ensureSignedIn();
  await ensureAccount();
  await waitStep('background');
  // 25: the unregistered, lingering state owes the source's warning BEFORE the
  // choice. This is the exact fixture the second review answered with.
  const unregisteredLinger = { ok: true, installed: false, offSession: null, lingering: true, sessionMode: null, sessionModeSupported: true, foreign: false, reason: null };
  await page.route('**/api/onboarding', async (route) => {
    const body = route.request().postDataJSON();
    if (body?.action === 'service-status') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(unregisteredLinger) });
      return;
    }
    await route.continue();
  });
  await page.reload({ waitUntil: 'load' });
  await waitStep('background');
  ok('u2.background.linger-note', (await page.locator('[data-linger-note]').count()) === 1, 'the linger warning stands on the unregistered lingering state');
  ok('u2.background.linger-note-copy', /Lingering is already on/.test(await page.locator('[data-linger-note]').innerText()));
  ok(
    'u2.background.linger-before-choice',
    (await page.locator('[data-session-mode]').count()) === 2 && (await page.locator('[data-session-mode][aria-current]').count()) === 0,
    'two unselected rows and the warning, before any click',
  );
  await page.unroute('**/api/onboarding');
  await page.reload({ waitUntil: 'load' });
  await waitStep('background');
  ok('u2.background.rows', (await page.locator('[data-session-mode]').count()) === 2);
  ok('u2.background.no-selection', (await page.locator('[data-session-mode][aria-current="true"]').count()) === 0, 'nothing is preselected');
  ok('u2.background.logged-out-disabled', await page.locator('[data-session-mode="always"]').isDisabled());
  await shot('background');
  await aria('background');
  await captureStep(390, 844, '390x844', 'background');
  // A refused install stays, reports honestly and offers retry.
  await page.route('**/api/onboarding', async (route) => {
    const body = route.request().postDataJSON();
    if (body?.action === 'install-service') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: false, installed: false, offSession: null, lingering: false, sessionMode: null, sessionModeSupported: true, reason: 'service_not_ready' }) });
      return;
    }
    await route.continue();
  });
  await page.locator('[data-session-mode="session"]').click();
  await page.waitForTimeout(1200);
  ok('u2.install.refused-stays', (await step()) === 'background');
  // The card names the machine's own failure (this home is a temporary one, and
  // this host already carries another installation's unit): what matters is that
  // it is a failure with its fixed guidance, never a recorded success.
  const refusedKind = await page.locator('[data-preparation]').first().getAttribute('data-preparation', { timeout: 5_000 }).catch(() => null);
  ok('u2.install.refused-card', refusedKind !== null && refusedKind !== 'prepared', `card: ${refusedKind}`);
  ok('u2.install.refused-copy', (await page.locator('[data-preparation]').first().innerText()).length > 60);
  await page.unroute('**/api/onboarding');

  // A registered unit the machine still keeps after logout is a failed
  // `disable-linger`: the step must NOT advance, and it says why.
  const lingerStub = async (route) => {
    const body = route.request().postDataJSON();
    if (body?.action === 'install-service') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, installed: true, offSession: true }) });
      return;
    }
    if (body?.action === 'service-status') {
      await route.fulfill({
        status: 200, contentType: 'application/json',
        body: JSON.stringify({ ok: true, installed: true, offSession: true, lingering: true, sessionMode: 'session', sessionModeSupported: true, foreign: false, reason: null }),
      });
      return;
    }
    await route.continue();
  };
  await page.route('**/api/onboarding', lingerStub);
  await page.locator('[data-session-mode="session"]').click();
  await page.waitForTimeout(1200);
  ok('u2.install.linger-stays', (await step()) === 'background', 'a failed disable-linger never advances');
  ok('u2.install.linger-card', (await page.locator('[data-preparation="linger_on"]').count()) === 1);
  ok('u2.install.linger-copy', /keeps it running after you log out/.test(await page.locator('[data-preparation="linger_on"]').innerText()));
  await page.unroute('**/api/onboarding');

  // Another installation's unit is named as such, never as "not installed".
  await page.route('**/api/onboarding', async (route) => {
    const body = route.request().postDataJSON();
    if (body?.action === 'service-status') {
      await route.fulfill({
        status: 200, contentType: 'application/json',
        body: JSON.stringify({ ok: false, installed: false, offSession: null, lingering: null, sessionMode: null, sessionModeSupported: true, foreign: true, reason: 'service_foreign' }),
      });
      return;
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: false, installed: false, offSession: null, reason: 'foreign' }) });
  });
  await page.locator('[data-session-mode="session"]').click();
  await page.waitForTimeout(1200);
  ok('u2.install.foreign-card', (await page.locator('[data-preparation="foreign"]').count()) === 1);
  ok('u2.install.foreign-stays', (await step()) === 'background');
  await page.unroute('**/api/onboarding');

  // The real install on this machine: the machine's own status decides, and the
  // assertion names which answer was read instead of accepting two outcomes.
  await page.locator('[data-session-mode="session"]').click();
  await page.waitForTimeout(4000);
  const answer = await context.request.post(`${base}/api/onboarding`, { data: { action: 'service-status' }, headers: { origin: base } }).catch(() => null);
  const service = answer !== null && answer.ok() ? await answer.json().catch(() => null) : null;
  const confirmed = service?.installed === true && service?.offSession === false;
  if (confirmed) {
    ok('u2.install.advanced', (await step()) !== 'background', 'a registered, session-scoped unit advances');
    ok('u2.install.no-blocked-card', (await page.locator('[data-preparation]').count()) === 0);
  } else {
    ok('u2.install.blocked', (await step()) === 'background', 'anything else stays on Background');
    ok('u2.install.blocked-card', (await page.locator('[data-preparation]').count()) === 1, JSON.stringify(service));
    ok('u2.install.blocked-copy', (await page.locator('[data-preparation]').innerText()).length > 40);
  }
}

if (unit === 'u3' || unit === 'u4') {
  await ensureProvider();
  if (unit === 'u3') {
    // 32's normal path starts from a usable provider. A controlled read of the
    // selected lane — installed CLI, one signed-in RobotYard account, one listed
    // model — is what makes Continue (not Anyway) open the profile, so the
    // configuration write this unit proves is the real one's.
    const readyInventory = {
      backends: [{ provider: 'codex', name: 'codex', label: 'Codex', installed: true, ready: true, reason: null }],
      jobs: {},
      updateCheck: false,
    };
    const readyAccounts = { accounts: [{ id: 'a-1', instanceId: 'codex@a-1', backend: 'codex', name: 'RobotYard', ready: true }], backends: ['codex'] };
    const readyCatalog = {
      backends: [{ id: 'codex@a-1', label: 'Codex', models: [{ id: 'gpt-5.5', label: 'GPT-5.5', efforts: [] }], defaultModel: 'gpt-5.5', permissionModes: [], ready: true }],
    };
    await page.route('**/api/host/provider-clis', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(readyInventory) }));
    await page.route('**/api/backends/accounts', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(readyAccounts) }));
    await page.route('**/api/backends/catalog', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(readyCatalog) }));
    await page.goto(`${base}/onboarding`, { waitUntil: 'load' });
    await waitStep('provider');
    if ((await page.locator('[data-provider-view="fork"]').count()) > 0) {
      await page.locator('[data-choice="plan"]').click();
      await page.locator('[data-continue]').waitFor({ state: 'visible', timeout: 15_000 });
      await page.locator('[data-continue]').click();
    }
    await waitStep('profile');
    ok('u3.profile.rows', (await page.locator('[data-profile]').count()) === 3);
    // The highlight is the endpoint's saved value, not the click: on a re-entry it
    // may already hold an answer from an earlier unit, and that is the point.
    const savedAnswer = await context.request.get(`${base}/api/onboarding/profile`).catch(() => null);
    const savedProfile = savedAnswer !== null && savedAnswer.ok()
      ? (await savedAnswer.json().catch(() => null))?.profile ?? null
      : null;
    const pressedProfile = await page.locator('[data-profile][aria-pressed="true"]').first().getAttribute('data-profile').catch(() => null);
    ok('u3.profile.restored', savedProfile === null ? pressedProfile === null : pressedProfile === savedProfile, `saved=${savedProfile} pressed=${pressedProfile}`);
    await page.locator('[data-profile="developer"]').click();
    await page.waitForTimeout(600);
    ok('u3.profile.saved', (await page.locator('[data-profile="developer"][aria-pressed="true"]').count()) === 1);
    await page.locator('[data-usage-kind="agency"]').click();
    await page.waitForTimeout(600);
    ok('u3.usage.saved', (await page.locator('[data-usage-kind="agency"][aria-pressed="true"]').count()) === 1);
    ok('u3.usage.no-lead', (await page.locator('[data-agency-offer] input').count()) === 0, 'no checkbox or address field');
    // 34: a save sent while the browser is offline is a failed save, not a
    // paused one. It used to leave every choice and Continue disabled with an
    // empty alert; it is said now, the earlier answer stays, and Retry saves it.
    await context.setOffline(true);
    await page.locator('[data-profile="automation"]').click();
    await page.waitForTimeout(3000);
    await shot('profile-save-offline');
    ok('u3.offline-save.alert', /could not be saved/.test(await page.locator('[data-profile-status]').innerText()), 'the failed save is said');
    ok('u3.offline-save.kept', (await page.locator('[data-profile="developer"][aria-pressed="true"]').count()) === 1, 'the saved answer stays');
    ok('u3.offline-save.enabled', (await page.locator('[data-profile]:disabled, [data-usage-kind]:disabled').count()) === 0, 'no choice is left disabled');
    ok('u3.offline-save.retry', (await page.getByRole('button', { name: /^Retry$/ }).count()) === 1);
    await context.setOffline(false);
    await page.getByRole('button', { name: /^Retry$/ }).click();
    await page.locator('[data-profile="automation"][aria-pressed="true"]').waitFor({ state: 'visible', timeout: 10_000 });
    ok('u3.offline-save.retried', (await page.locator('[data-profile-status]').innerText()).trim() === '');
    await page.locator('[data-profile="developer"]').click();
    await page.locator('[data-profile="developer"][aria-pressed="true"]').waitFor({ state: 'visible', timeout: 10_000 });
    await shot('profile');
    await aria('profile');
    // The step's own reach: a capture must not accept "any step". This is the
    // re-entry (provider → profile) with the saved answer, not the untouched V7
    // pair — posteriors.mjs owns that one.
    await captureStep(390, 844, '390x844', 'profile-reentry', async (p) => {
      await p.locator('[data-choice="plan"]').click();
      const anyway = p.locator('[data-provider-anyway]');
      if ((await anyway.count()) > 0) await anyway.click();
      else await p.locator('[data-continue]').click();
      await p.locator('[data-onboarding-step="profile"]').waitFor({ state: 'visible', timeout: 10_000 });
    });

    // 32: installation written is not the seat saved. Replay exactly the normal
    // transition the second review produced: the config write answers 200 and
    // the capabilities read flips `firstRun` to false while the seat stays
    // unconfigured. The next surface is the existing Sheet — never `/bots`.
    const settled = { firstSetup: true, restartRequired: false, teamOnboarding: false };
    await page.route('**/api/setup', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(settled) }));
    await page.route('**/api/capabilities', async (route) => {
      // The real read, with the one durable fact flipped to the state the
      // configuration write leaves behind; the seat read stays untouched.
      const response = await context.request.get(`${base}/api/capabilities`);
      const body = await response.json();
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ...body, firstRun: false }) });
    });
    await page.locator('[data-profile-continue]').click();
    await page.locator('[data-onboarding-step="agent"]').waitFor({ state: 'visible', timeout: 20_000 }).catch(async (error) => {
      // Evidence on a failed handoff: the screen that replaced the Sheet.
      await shot('handoff-failed');
      await aria('handoff-failed');
      throw error;
    });
    ok('u3.handoff.sheet', (await page.locator('[data-onboarding-step="agent"]').count()) === 1, 'the completed write opens the existing Sheet');
    ok('u3.handoff.not-bots', new URL(page.url()).pathname === '/onboarding', `the browser stays on ${new URL(page.url()).pathname}, not /bots`);
    ok('u3.handoff.recommendation', (await page.locator('[data-onboarding-step="agent"]').getAttribute('data-recommended-view')) === 'sheet');

    // The same entry after a reload still opens the Sheet, with the saved
    // profile's own recommendation.
    await page.reload({ waitUntil: 'load' });
    await page.locator('[data-onboarding-step="agent"]').waitFor({ state: 'visible', timeout: 20_000 });
    ok('u3.handoff.sheet-reload', (await page.locator('[data-onboarding-step="agent"]').count()) === 1);
    ok('u3.handoff.recommendation-reload', (await page.locator('[data-onboarding-step="agent"]').getAttribute('data-recommended-view')) === 'sheet');

    // All three recommendations, each saved through the real profile write and
    // read again on the next entry of the same seat (the recovery door proves
    // the mapping without claiming a mocked config wrote to disk).
    for (const [savedProfile, view] of [['developer', 'sheet'], ['automation', 'interview'], ['beginner', 'templates']]) {
      const put = await context.request.put(`${base}/api/onboarding/profile`, { data: { profile: savedProfile }, headers: { origin: base } });
      ok(`u3.recommendation.${savedProfile}.saved`, put.ok(), `${put.status()}`);
      await page.goto(`${base}/setup/agent`, { waitUntil: 'load' });
      const sheet = page.locator('[data-onboarding-step="agent"]');
      await sheet.waitFor({ state: 'visible', timeout: 20_000 });
      ok(`u3.recommendation.${savedProfile}`, (await sheet.getAttribute('data-recommended-view')) === view);
      // 32: the NORMAL root entry, not the recovery door. The installation is
      // written and the seat is unsaved, so `/` must reach the same Sheet with
      // the saved profile's recommendation instead of the not-configured board.
      await page.goto(`${base}/`, { waitUntil: 'load' });
      await sheet.waitFor({ state: 'visible', timeout: 20_000 });
      ok(
        `u3.recommendation.${savedProfile}.root`,
        new URL(page.url()).pathname === '/onboarding' && (await sheet.getAttribute('data-recommended-view')) === view,
        `landed on ${new URL(page.url()).pathname} with ${await sheet.getAttribute('data-recommended-view')}`,
      );
    }
    const saved = await context.request.get(`${base}/api/onboarding/profile`);
    const answer = saved.ok() ? await saved.json().catch(() => null) : null;
    ok('u3.profile.persisted', answer?.profile === 'beginner', JSON.stringify(answer));

    // 32: a FAILED seat read. The entry used to read `data === undefined` as
    // "still loading" and spin on "Opening RobotYard…" with no control at all;
    // the failure is said now, and its retry resolves to the saved profile's own
    // recommendation (criterion 32).
    let seatReadFails = true;
    await page.route('**/api/setup/main-agent', (route) => route.fulfill({
      status: seatReadFails ? 500 : 200,
      contentType: 'application/json',
      body: JSON.stringify(seatReadFails
        ? { code: 'internal', message: 'refused' }
        : { status: 'pending', available: true, named: false, configured: false, name: '_main', avatarUrl: null, tour: true, team: [] }),
    }));
    await page.goto(`${base}/`, { waitUntil: 'load' });
    await page.locator('[data-entry-error]').waitFor({ state: 'visible', timeout: 20_000 });
    ok('u3.seat-read.error', (await page.locator('[data-entry-error]').count()) === 1, 'a failed seat read is said');
    ok('u3.seat-read.no-spinner', (await page.locator('[aria-busy="true"]').count()) === 0, 'and it is not an endless "Opening RobotYard…"');
    ok('u3.seat-read.retry', (await page.locator('[data-entry-retry]').count()) === 1);
    seatReadFails = false;
    await page.locator('[data-entry-retry]').click();
    await page.locator('[data-onboarding-step="agent"]').waitFor({ state: 'visible', timeout: 20_000 });
    ok(
      'u3.seat-read.recommendation',
      (await page.locator('[data-onboarding-step="agent"]').getAttribute('data-recommended-view')) === 'templates',
      'the retried read reopens the Sheet with the saved beginner answer’s Templates recommendation',
    );
    await page.unroute('**/api/setup/main-agent');

    // 32, the fifth review's counterexample: the root entry succeeds and hands
    // over to /onboarding, and the ONE profile read that follows fails. That
    // screen used to read the missing answer as loading for good ("Opening the
    // main agent…", aria-busy, no control). It says the failure now, and its
    // retry opens the Sheet with the saved answer's own recommendation.
    let profileReadFails = true;
    let profileReads = 0;
    await page.route('**/api/onboarding/profile', async (route) => {
      if (route.request().method() !== 'GET') {
        await route.continue();
        return;
      }
      profileReads += 1;
      if (profileReadFails) {
        await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ code: 'internal', message: 'refused' }) });
        return;
      }
      await route.continue();
    });
    await page.goto(`${base}/`, { waitUntil: 'load' });
    await page.locator('[data-onboarding-read-error="profile"]').waitFor({ state: 'visible', timeout: 20_000 }).catch(async (error) => {
      await shot('profile-read-failed');
      await aria('profile-read-failed');
      throw error;
    });
    await shot('profile-read-error');
    ok('u3.profile-read.after-root', new URL(page.url()).pathname === '/onboarding', `landed on ${new URL(page.url()).pathname}`);
    ok('u3.profile-read.one-request', profileReads === 1, `${profileReads} profile GET`);
    ok('u3.profile-read.error', (await page.locator('[data-onboarding-read-error="profile"] [role="alert"]').count()) === 1, 'the failed read is said');
    ok('u3.profile-read.no-spinner', (await page.locator('[aria-busy="true"]').count()) === 0, 'and it is not an endless "Opening the main agent…"');
    ok('u3.profile-read.retry', (await page.locator('[data-onboarding-retry]').count()) === 1);
    profileReadFails = false;
    await page.locator('[data-onboarding-retry]').click();
    await page.locator('[data-onboarding-step="agent"]').waitFor({ state: 'visible', timeout: 20_000 });
    ok(
      'u3.profile-read.recommendation',
      (await page.locator('[data-onboarding-step="agent"]').getAttribute('data-recommended-view')) === 'templates' && profileReads === 2,
      `the retried read (${profileReads} GET) reopens the Sheet with the saved beginner answer’s Templates recommendation`,
    );
    await page.unroute('**/api/onboarding/profile');

    // 32, the recovery door's sibling: `/setup/agent` waits on the same saved
    // profile for its recommendation. One failed GET there left "Loading your
    // profile…" busy for good, with no control; it is said now, with its retry.
    let doorProfileFails = true;
    let doorProfileReads = 0;
    await page.route('**/api/onboarding/profile', async (route) => {
      if (route.request().method() !== 'GET') {
        await route.continue();
        return;
      }
      doorProfileReads += 1;
      if (doorProfileFails) {
        await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ code: 'internal', message: 'refused' }) });
        return;
      }
      await route.continue();
    });
    await page.goto(`${base}/setup/agent`, { waitUntil: 'load' });
    await page.locator('[data-onboarding-read-error="profile"]').waitFor({ state: 'visible', timeout: 20_000 }).catch(async (error) => {
      await shot('setup-agent-profile-read-failed');
      await aria('setup-agent-profile-read-failed');
      throw error;
    });
    await shot('setup-agent-profile-read-error');
    await aria('setup-agent-profile-read-error');
    ok('u3.setup-agent.profile-read.door', new URL(page.url()).pathname === '/setup/agent', `on ${new URL(page.url()).pathname}`);
    ok('u3.setup-agent.profile-read.one-request', doorProfileReads === 1, `${doorProfileReads} profile GET`);
    ok('u3.setup-agent.profile-read.error', (await page.locator('[data-onboarding-read-error="profile"] [role="alert"]').count()) === 1, 'the failed read is said');
    ok('u3.setup-agent.profile-read.no-spinner', (await page.locator('[aria-busy="true"]').count()) === 0, 'and it is not an endless "Loading your profile…"');
    ok('u3.setup-agent.profile-read.retry', (await page.locator('[data-onboarding-retry]').count()) === 1);
    // 32, the ninth review's named example: a Retry while the browser is
    // offline fails again and stays the alert with its Retry, never an endless
    // "Loading your profile…".
    await context.setOffline(true);
    await page.locator('[data-onboarding-retry]').click();
    await page.waitForTimeout(3000);
    await shot('setup-agent-profile-read-offline');
    ok('u3.setup-agent.offline-retry.alert', (await page.locator('[data-onboarding-read-error="profile"] [role="alert"]').count()) === 1);
    ok('u3.setup-agent.offline-retry.no-spinner', (await page.locator('[aria-busy="true"]').count()) === 0);
    ok('u3.setup-agent.offline-retry.retry', await page.locator('[data-onboarding-retry]').isEnabled());
    await context.setOffline(false);
    doorProfileReads = 1;
    doorProfileFails = false;
    await page.locator('[data-onboarding-retry]').click();
    await page.locator('[data-onboarding-step="agent"]').waitFor({ state: 'visible', timeout: 20_000 });
    ok(
      'u3.setup-agent.profile-read.recommendation',
      (await page.locator('[data-onboarding-step="agent"]').getAttribute('data-recommended-view')) === 'templates'
        && doorProfileReads === 2
        && new URL(page.url()).pathname === '/setup/agent',
      `the retried read (${doorProfileReads} GET) opens the Sheet on the door with the saved beginner answer’s Templates recommendation`,
    );
    await page.unroute('**/api/onboarding/profile');

    // The sibling on the onboarding's own entry: a failed SEAT read there is not
    // "not configured" (which reopened the Sheet over a seat that may be saved),
    // and it is not a spinner either. It is the same explicit failure and retry.
    let onboardingSeatFails = true;
    await page.route('**/api/setup/main-agent', async (route) => {
      if (onboardingSeatFails) {
        await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ code: 'internal', message: 'refused' }) });
        return;
      }
      await route.continue();
    });
    await page.goto(`${base}/onboarding`, { waitUntil: 'load' });
    await page.locator('[data-onboarding-read-error="state"]').waitFor({ state: 'visible', timeout: 20_000 });
    ok('u3.onboarding-seat-read.error', (await page.locator('[data-onboarding-step="agent"]').count()) === 0 && (await page.locator('[aria-busy="true"]').count()) === 0, 'neither the Sheet nor a spinner over an unread seat');
    onboardingSeatFails = false;
    await page.locator('[data-onboarding-retry]').click();
    await page.locator('[data-onboarding-step="agent"]').waitFor({ state: 'visible', timeout: 20_000 });
    ok('u3.onboarding-seat-read.recovered', (await page.locator('[data-onboarding-step="agent"]').getAttribute('data-recommended-view')) === 'templates');
    await page.unroute('**/api/setup/main-agent');

    // 32's sibling on the onboarding's own entry: a failed SESSION read, then a
    // Retry while the browser is offline. It used to become a bare "Loading…";
    // it stays the alert with its Retry, and the online Retry recovers.
    let sessionReadFails = true;
    await page.route('**/api/auth/me', async (route) => {
      if (sessionReadFails && route.request().method() === 'GET') {
        await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ code: 'internal', message: 'refused' }) });
        return;
      }
      await route.continue();
    });
    await page.goto(`${base}/onboarding`, { waitUntil: 'load' });
    await page.locator('[data-onboarding-read-error="session"]').waitFor({ state: 'visible', timeout: 20_000 });
    await context.setOffline(true);
    await page.locator('[data-onboarding-retry]').click();
    await page.waitForTimeout(3000);
    await shot('onboarding-session-read-offline');
    ok('u3.session-read.offline-retry.alert', (await page.locator('[data-onboarding-read-error="session"] [role="alert"]').count()) === 1);
    ok('u3.session-read.offline-retry.no-spinner', (await page.locator('[aria-busy="true"]').count()) === 0);
    ok('u3.session-read.offline-retry.retry', await page.locator('[data-onboarding-retry]').isEnabled());
    await context.setOffline(false);
    sessionReadFails = false;
    await page.locator('[data-onboarding-retry]').click();
    await page.locator('[data-onboarding-step="agent"]').waitFor({ state: 'visible', timeout: 20_000 });
    ok('u3.session-read.recovered', (await page.locator('[data-onboarding-read-error]').count()) === 0);
    await page.unroute('**/api/auth/me');

    // The completed seat, on the next entry after a re-login: the welcome is the
    // destination only once the seat itself is saved, and a saved seat is not a
    // detour through the provider or a not-configured board.
    await page.route('**/api/setup/main-agent', (route) => route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ status: 'complete', available: true, named: true, configured: true, name: 'Nova', avatarUrl: null }),
    }));
    await page.goto(`${base}/login`, { waitUntil: 'load' });
    await page.locator('body').waitFor({ state: 'visible' });
    await page.waitForFunction(() => window.location.pathname === '/bots', undefined, { timeout: 20_000 }).catch(async (error) => {
      await shot('completed-seat-failed');
      throw error;
    });
    ok('u3.completed-seat.welcome', new URL(page.url()).pathname === '/bots', `landed on ${new URL(page.url()).pathname}`);
  }

  if (unit === 'u4') {
    await waitStep('provider');
    ok('u4.provider.shell', (await page.locator('[data-onboarding-shell="provider"]').count()) === 1, 'the step sits in the shared frame');
    ok('u4.provider.dots', (await page.locator('[data-onboarding-shell="provider"] [data-dot]').count()) === 4);
    // V6: one persistent masthead — the approved cast and the two-line title —
    // above every branch, not a bare heading.
    ok('u4.provider.masthead', (await page.locator('[data-provider-masthead]').count()) === 1);
    ok('u4.provider.title-two-lines', (await page.locator('h1').first().innerText()).split('\n').length === 2, JSON.stringify(await page.locator('h1').first().innerText()));
    ok('u4.provider.fork', (await page.locator('[data-provider-view="fork"]').count()) === 1);
    ok('u4.provider.two-branches', (await page.locator('[data-choice="plan"], [data-choice="local"]').count()) === 2);
    // A Background the machine already satisfied is not an eligible preceding
    // step: the fork offers no Back at all (criterion 29).
    ok('u4.provider.fork-no-back', (await page.locator('[data-onboarding-shell="provider"] button.ry-back').count()) === 0, 'a skipped Background is not offered as the preceding step');
    ok('u4.provider.legal', (await page.locator('[data-legal-labels]').count()) >= 1, "the source's terms/privacy labels are present");
    ok('u4.provider.legal-order', /Terms of use[\s\S]*Privacy policy/.test(await page.locator('[data-legal-labels]').first().innerText()));
    await shot('provider-fork');
    await aria('provider-fork');
    await captureStep(390, 844, '390x844', 'provider-fork');
    await captureStep(390, 844, '390x844', 'provider-plan', async (p) => {
      await p.locator('[data-choice="plan"]').click();
      await p.locator('[data-provider-view="plan"]').waitFor({ state: 'visible', timeout: 10_000 });
    });
    await page.locator('[data-choice="local"]').click();
    ok('u4.local.branch', (await page.locator('[data-provider-view="local"]').count()) === 1);
    ok('u4.local.masthead', (await page.locator('[data-provider-view="local"] [data-provider-masthead]').count()) === 1, 'the masthead stays in the local branch');
    ok('u4.local.no-download', (await page.locator('[data-provider-view="local"] a').count()) === 0, 'no download or external link');
    await shot('provider-local');
    await aria('provider-local');
    // The branch Back is the shell's one control, and it returns to the fork.
    ok('u4.branch.one-back', (await page.getByRole('button', { name: /^Back$/ }).count()) === 1, 'one Back per state, never two');
    await page.locator('[data-onboarding-shell="provider"] button.ry-back').click();
    await page.waitForTimeout(400);
    ok('u4.local.back-to-fork', (await page.locator('[data-provider-view="fork"]').count()) === 1);
    await page.locator('[data-choice="local"]').click();
    await page.getByRole('button', { name: /Continue anyway/ }).click();
    await waitStep('profile');
    ok('u4.anyway.to-profile', (await step()) === 'profile');
    ok('u4.anyway.saves-profile', (await page.locator('[data-profile]').count()) === 3);
    await page.locator('[data-profile="beginner"]').click();
    await page.waitForTimeout(600);
    await page.locator('[data-profile-continue]').click();
    await page.waitForTimeout(600);
    ok('u4.blocked.card', (await page.locator('[data-onboarding-step="profile-blocked"]').count()) === 1, 'no configuration, no welcome without a provider');
    ok('u4.blocked.no-setup-call', !statuses.some((line) => line.startsWith('POST /api/setup ')), JSON.stringify(statuses));
    await page.getByRole('button', { name: /Back to the provider/ }).click();
    await waitStep('provider');
    await page.locator('[data-choice="plan"]').click();
    ok('u4.plan.branch', (await page.locator('[data-provider-view="plan"]').count()) === 1);
    ok('u4.plan.check', (await page.locator('[data-provider-check]').count()) === 1);

    // 29: the subscription branch is the reference's compact bounded panel — the
    // stage does not scroll, the tool rows are the one scrollable pane, and the
    // action lands where the source puts it (~839 in a 900 px view). The numbers
    // are printed so the report can quote them instead of describing them.
    const panel = await panelMetrics(page);
    console.log(`note: V6 panel 1440x900 ${JSON.stringify(panel)}`);
    ok('u4.panel.bounded', panel.stageScroll <= panel.stageClient && panel.documentScroll <= panel.viewport, `stage ${panel.stageScroll}/${panel.stageClient}, document ${panel.documentScroll}`);
    ok('u4.panel.card', panel.card !== null && panel.card.height >= 150, `the card is ${panel.card?.height} px tall`);
    ok('u4.panel.rows', panel.rows !== null && panel.rows.height >= 100, `the rows pane shows ${panel.rows?.height} px`);
    ok('u4.panel.action-above-fold', panel.anyway !== null && panel.anyway.bottom <= panel.viewport, `anyway ${JSON.stringify(panel.anyway)} in ${panel.viewport}`);
    ok('u4.panel.action-position', panel.anyway !== null && panel.anyway.y >= 700 && panel.anyway.y <= 880, `Continue anyway at y=${panel.anyway?.y} (reference ~839)`);
    ok('u4.panel.no-clipped-row', panel.clippedRows === 0 && panel.wholeRows >= 1, JSON.stringify(panel.rowList));
    const narrowState = await context.storageState().catch(() => undefined);
    const narrow = await browser.newContext({
      viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, locale: 'en-US', colorScheme: 'dark',
      ...(narrowState === undefined ? {} : { storageState: narrowState }),
    });
    const narrowPage = await narrow.newPage();
    await stubService(narrowPage);
    await narrowPage.goto(`${base}/onboarding`, { waitUntil: 'load' });
    await narrowPage.locator('[data-onboarding-step="provider"], [data-provider-view]').first().waitFor({ state: 'visible', timeout: 20_000 });
    if ((await narrowPage.locator('[data-provider-view="fork"]').count()) > 0) await narrowPage.locator('[data-choice="plan"]').click();
    await narrowPage.locator('[data-provider-view="plan"]').waitFor({ state: 'visible', timeout: 10_000 });
    await narrowPage.waitForTimeout(1200);
    const narrowPanel = await panelMetrics(narrowPage);
    console.log(`note: V6 panel 390x844 ${JSON.stringify(narrowPanel)}`);
    ok('u4.panel.narrow-bounded', narrowPanel.stageScroll <= narrowPanel.stageClient && narrowPanel.documentScroll <= narrowPanel.viewport, `stage ${narrowPanel.stageScroll}/${narrowPanel.stageClient}`);
    ok('u4.panel.narrow-action-above-fold', narrowPanel.anyway !== null && narrowPanel.anyway.bottom <= narrowPanel.viewport, `anyway ${JSON.stringify(narrowPanel.anyway)} in ${narrowPanel.viewport}`);
    ok('u4.panel.narrow-rows', narrowPanel.rows !== null && narrowPanel.rows.height >= 40, `the rows pane shows ${narrowPanel.rows?.height} px`);
    ok('u4.panel.narrow-no-clipped-row', narrowPanel.clippedRows === 0 && narrowPanel.wholeRows >= 1, JSON.stringify(narrowPanel.rowList));

    // 29, the fifth review's counterexamples, on a fixed inventory instead of
    // whatever this host has installed: the nine declared tools with the selected
    // lane MISSING (the longest status copy, where the first row was cut to 36 of
    // 59 px), and then a pending sign-in (where the card collapsed to its 2 px
    // border and the stage overflowed). Both widths; nothing here is real.
    const declaredTools = (laneInstalled) => ({
      jobs: {},
      updateCheck: false,
      backends: [
        ['claude', 'Claude Code', true], ['codex', 'Codex', laneInstalled], ['grok', 'Grok', false],
        ['copilot', 'GitHub Copilot', false], ['opencode', 'OpenCode', false], ['hermes', 'Hermes', false],
        ['qwen', 'Qwen Code', false], ['pi', 'Pi', false], ['antigravity', 'Antigravity', false],
      ].map(([provider, label, installed]) => ({ provider, name: provider, label, installed, ready: false, reason: null })),
    });
    const geometryAccounts = { accounts: [{ id: 'a-1', instanceId: 'codex@a-1', backend: 'codex', name: 'RobotYard', ready: false }], backends: ['codex'] };
    const geometryCatalog = { backends: [{ id: 'codex@a-1', label: 'Codex', models: [], defaultModel: null, permissionModes: [], ready: false }] };
    const geometryWaiting = { login: { state: 'waiting', verificationUrl: 'https://example.invalid/device', userCode: 'ABCD-1234', expiresAt: Date.now() + 600_000 } };
    let laneInstalled = false;
    const fixGeometry = async (target) => {
      await target.route('**/api/host/provider-clis', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(declaredTools(laneInstalled)) }));
      await target.route('**/api/host/provider-clis/check', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(declaredTools(laneInstalled)) }));
      await target.route('**/api/backends/accounts', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(geometryAccounts) }));
      await target.route('**/api/backends/catalog', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(geometryCatalog) }));
      await routeLogin(target, (route) => route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(route.request().method() === 'DELETE' ? { login: { state: 'cancelled' } } : geometryWaiting),
      }));
    };
    const geometryCheck = (tag, metrics) => {
      console.log(`note: V6 panel ${tag} ${JSON.stringify(metrics)}`);
      ok(`u4.geometry.${tag}.bounded`, metrics.stageScroll <= metrics.stageClient && metrics.documentScroll <= metrics.viewport, `stage ${metrics.stageScroll}/${metrics.stageClient}, document ${metrics.documentScroll}`);
      ok(`u4.geometry.${tag}.card-present`, metrics.checkInCard && metrics.wholeRows >= 1, `check in card: ${metrics.checkInCard}, whole rows ${metrics.wholeRows}`);
      ok(`u4.geometry.${tag}.no-clipped-row`, metrics.clippedRows === 0, JSON.stringify(metrics.rowList));
      ok(`u4.geometry.${tag}.action-above-fold`, metrics.anyway !== null && metrics.anyway.bottom <= metrics.viewport, JSON.stringify(metrics.anyway));
    };
    for (const [width, height] of [[390, 844], [1440, 900]]) {
      const geometry = await browser.newContext({
        viewport: { width, height }, deviceScaleFactor: 1, locale: 'en-US', colorScheme: 'dark',
        ...(narrowState === undefined ? {} : { storageState: narrowState }),
      });
      const geometryPage = await geometry.newPage();
      await stubService(geometryPage);
      laneInstalled = false;
      await fixGeometry(geometryPage);
      await geometryPage.goto(`${base}/onboarding`, { waitUntil: 'load' });
      await geometryPage.locator('[data-provider-view]').first().waitFor({ state: 'visible', timeout: 20_000 });
      if ((await geometryPage.locator('[data-provider-view="fork"]').count()) > 0) await geometryPage.locator('[data-choice="plan"]').click();
      await geometryPage.locator('[data-provider-anyway]').waitFor({ state: 'visible', timeout: 10_000 });
      await geometryPage.waitForTimeout(600);
      geometryCheck(`${width}x${height}.lane-missing`, await panelMetrics(geometryPage));
      await geometryPage.screenshot({ path: join(out, 'shots', `${unit}-provider-lane-missing--${width}x${height}.png`), animations: 'disabled' });
      // The same card with the lane installed and a sign-in WAITING: the banner
      // with its hint and Cancel joins the panel, and the inventory must stay.
      laneInstalled = true;
      await geometryPage.locator('[data-provider-check]').click();
      await geometryPage.locator('[data-provider-connect]:not([disabled])').waitFor({ state: 'visible', timeout: 10_000 });
      await geometryPage.locator('[data-provider-connect]').click();
      await geometryPage.locator('[data-provider-code]').waitFor({ state: 'visible', timeout: 10_000 });
      await geometryPage.waitForTimeout(600);
      geometryCheck(`${width}x${height}.pending`, await panelMetrics(geometryPage));
      await geometryPage.screenshot({ path: join(out, 'shots', `${unit}-provider-pending--${width}x${height}.png`), animations: 'disabled' });
      await geometry.close();
    }
    await narrow.close();
    await shot('provider-plan');
    await aria('provider-plan');

    // A Check in flight holds the card at pending: "Checking…", no Ready, no
    // Continue (criterion 30).
    let releaseCheck = () => {};
    const heldCheck = new Promise((resolve) => { releaseCheck = resolve; });
    await page.route('**/api/host/provider-clis/check', async (route) => {
      await heldCheck;
      await route.continue();
    });
    await page.locator('[data-provider-check]').click();
    await page.waitForTimeout(500);
    ok('u4.check.in-flight-copy', (await page.locator('[data-provider-check]').innerText()).includes('Checking'));
    ok('u4.check.not-ready', (await page.locator('[data-plan-state="ready"]').count()) === 0, 'a held Check never paints Ready');
    ok('u4.check.no-continue', (await page.locator('[data-continue]').count()) === 0, 'and never offers Continue');
    releaseCheck();
    await page.waitForTimeout(2000);
    await page.unroute('**/api/host/provider-clis/check');

    // A Check that fails is said, not swallowed.
    await page.route('**/api/host/provider-clis/check', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ code: 'internal', message: 'the local check did not finish' }) }));
    await page.locator('[data-provider-check]').click();
    await page.waitForTimeout(800);
    ok('u4.plan.check-error-shown', (await page.locator('[data-provider-check-error]').count()) === 1, 'a failed Check reports itself');
    await page.unroute('**/api/host/provider-clis/check');
    const beforeCheck = statuses.length;
    // Wait for the answer itself: a fixed pause raced the daemon on a loaded
    // host and read an empty status list (the check had not been sent yet).
    const checkAnswered = page.waitForResponse(
      (response) => response.url().includes('/api/host/provider-clis/check') && response.request().method() === 'POST',
      { timeout: 20_000 },
    );
    await page.locator('[data-provider-check]').click();
    await checkAnswered;
    await page.waitForTimeout(1600);
    const afterCheck = statuses.slice(beforeCheck);
    ok('u4.plan.check-local', afterCheck.some((line) => line.startsWith('POST /api/host/provider-clis/check 200')), JSON.stringify(afterCheck));
    // The Check's answer is not the readiness claim: the account and the
    // catalogue are read again before Ready can appear.
    ok('u4.plan.check-fresh-accounts', afterCheck.some((line) => line.startsWith('GET /api/backends/accounts 200')), JSON.stringify(afterCheck));
    ok('u4.plan.check-fresh-catalog', afterCheck.some((line) => line.startsWith('GET /api/backends/catalog 200')), JSON.stringify(afterCheck));
    ok('u4.plan.check-error-cleared', (await page.locator('[data-provider-check-error]').count()) === 0);

    // 30: the counterexample the third review produced — a genuinely READY
    // fixture (installed lane, signed-in scoped account, its own listed model),
    // a Check that comes back 500. The old readings are older than the failure,
    // so Ready and Continue must go with it until a fresh Check answers.
    const readyInventory = {
      backends: [{ provider: 'codex', name: 'codex', label: 'Codex', installed: true, ready: true, reason: null }],
      jobs: {},
      updateCheck: false,
    };
    const readyAccounts = { accounts: [{ id: 'a-1', instanceId: 'codex@a-1', backend: 'codex', name: 'RobotYard', ready: true }], backends: ['codex'] };
    const readyCatalog = {
      backends: [{ id: 'codex@a-1', label: 'Codex', models: [{ id: 'gpt-5.5', label: 'GPT-5.5', efforts: [] }], defaultModel: 'gpt-5.5', permissionModes: [], ready: true }],
    };
    await page.unroute('**/api/host/provider-clis/check');
    await page.route('**/api/host/provider-clis/check', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(readyInventory) }));
    await page.route('**/api/host/provider-clis', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(readyInventory) }));
    await page.route('**/api/backends/accounts', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(readyAccounts) }));
    await page.route('**/api/backends/catalog', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(readyCatalog) }));
    await page.locator('[data-provider-check]').click();
    await page.locator('[data-continue]').waitFor({ state: 'visible', timeout: 15_000 });
    ok('u4.ready.before-failure', (await page.locator('[data-plan-state="ready"]').count()) === 1 && (await page.locator('[data-continue]').count()) === 1);
    await page.unroute('**/api/host/provider-clis/check');
    await page.route('**/api/host/provider-clis/check', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ code: 'internal', message: 'the local check did not finish' }) }));
    await page.locator('[data-provider-check]').click();
    await page.waitForTimeout(1200);
    ok('u4.failed-check.error', (await page.locator('[data-provider-check-error]').count()) === 1);
    ok('u4.failed-check.no-ready', (await page.locator('[data-plan-state="ready"]').count()) === 0, 'a failed Check leaves no Ready from the older readings');
    ok('u4.failed-check.no-continue', (await page.locator('[data-continue]').count()) === 0, 'and no Continue that would imply readiness');
    ok('u4.failed-check.anyway', (await page.locator('[data-provider-anyway]').count()) === 1, 'exploring without readiness stays available');
    await page.unroute('**/api/host/provider-clis/check');
    await page.route('**/api/host/provider-clis/check', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(readyInventory) }));
    await page.locator('[data-provider-check]').click();
    await page.locator('[data-continue]').waitFor({ state: 'visible', timeout: 15_000 });
    ok('u4.failed-check.recovered', (await page.locator('[data-plan-state="ready"]').count()) === 1, 'only a fresh Check restores readiness');

    // 30: a Check sent while the browser is offline is a failed Check, not a
    // paused one. It used to sit at "Checking…" for good with Continue anyway
    // withdrawn; it fails at once now, says so, and the same Check retries.
    // The walk's own fixture would answer even offline: the Check goes to the
    // network for this one press.
    await page.unroute('**/api/host/provider-clis/check');
    await context.setOffline(true);
    await page.locator('[data-provider-check]').click();
    await page.waitForTimeout(3000);
    const offlineCheck = await page.locator('[data-provider-check]').innerText();
    await shot('check-offline');
    ok('u4.offline-check.settles', !/Checking/.test(offlineCheck), `the Check reads "${offlineCheck}"`);
    ok('u4.offline-check.error', (await page.locator('[data-provider-check-error]').count()) === 1, 'the failed Check reports itself');
    ok('u4.offline-check.anyway', (await page.locator('[data-provider-anyway]').count()) === 1, 'exploring without readiness stays available');
    await context.setOffline(false);
    await page.route('**/api/host/provider-clis/check', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(readyInventory) }));
    await page.locator('[data-provider-check]').click();
    await page.locator('[data-continue]').waitFor({ state: 'visible', timeout: 15_000 });
    ok('u4.offline-check.retried', (await page.locator('[data-provider-check-error]').count()) === 0 && (await page.locator('[data-plan-state="ready"]').count()) === 1);

    // The controlled sign-in replay (the second review's own counterexample):
    // an installed Codex, one scoped unready account, start answered 202, the
    // poll answered with a waiting hint, and DELETE first refused.
    const syntheticInventory = {
      backends: [{ provider: 'codex', name: 'codex', label: 'Codex', installed: true, ready: false, reason: null }],
      jobs: {},
      updateCheck: false,
    };
    const syntheticAccounts = { accounts: [{ id: 'a-1', instanceId: 'codex@a-1', backend: 'codex', name: 'RobotYard', ready: false }], backends: ['codex'] };
    const syntheticCatalog = { backends: [{ id: 'codex@a-1', label: 'Codex', models: [], defaultModel: null, permissionModes: [], ready: false }] };
    const waiting = { login: { state: 'waiting', verificationUrl: 'https://example.invalid/device', userCode: 'ABCD-1234', expiresAt: Date.now() + 600_000 } };
    await page.route('**/api/host/provider-clis/check', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(syntheticInventory) }));
    await page.route('**/api/host/provider-clis', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(syntheticInventory) }));
    await page.route('**/api/backends/accounts', async (route) => {
      if (route.request().method() === 'POST') {
        await route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ account: syntheticAccounts.accounts[0] }) });
        return;
      }
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(syntheticAccounts) });
    });
    await page.route('**/api/backends/catalog', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(syntheticCatalog) }));
    let activeAttempt = true;
    let deleteRefused = true;
    let deletes = 0;
    // A held retry: the DELETE the owner just sent is not answered yet, and the
    // ephemeral hint must not come back while it is out (criterion 30).
    let holdDelete = null;
    const loginRoute = async (route) => {
      const method = route.request().method();
      if (method === 'POST') {
        activeAttempt = true;
        await route.fulfill({ status: 202, contentType: 'application/json', body: JSON.stringify(waiting) });
        return;
      }
      if (method === 'DELETE') {
        deletes += 1;
        if (deleteRefused) {
          await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ code: 'internal', message: 'refused' }) });
          return;
        }
        if (holdDelete !== null) await holdDelete;
        activeAttempt = false;
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ login: { state: 'cancelled' } }) });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(activeAttempt ? waiting : { login: { state: 'cancelled' } }),
      });
    };
    await routeLogin(page, loginRoute);
    await page.locator('[data-provider-check]').click();
    await page.waitForTimeout(1200);
    ok('u4.control.connect-enabled', await page.locator('[data-provider-connect]').isEnabled(), 'the controlled fixture reaches a Connect control');

    await page.locator('[data-provider-connect]').click();
    await page.locator('[data-provider-code]').waitFor({ state: 'visible', timeout: 15_000 });
    ok('u4.connect.hint', (await page.locator('[data-provider-code]').count()) === 1);
    // A refused cancellation keeps the owner on the card, says so, and hides the
    // ephemeral hint instead of leaving it as a claim (criterion 30).
    await page.getByRole('button', { name: /^Cancel$/ }).click();
    await page.waitForTimeout(900);
    ok('u4.cancel.refused-stays', (await page.locator('[data-provider-login="cancel-refused"]').count()) === 1, 'the refusal is visible on the card');
    ok('u4.cancel.refused-hides-hint', (await page.locator('[data-provider-code]').count()) === 0, 'the ephemeral hint does not survive the refusal');
    ok('u4.cancel.refused-delete-once', deletes === 1, `${deletes} DELETE`);
    await page.locator('[data-onboarding-shell="provider"] button.ry-back').click();
    await page.waitForTimeout(900);
    ok(
      'u4.exit.refused-cancel-blocks',
      (await page.locator('[data-provider-view="plan"]').count()) === 1 && deletes > 1,
      `view=${await page.locator('[data-provider-view]').first().getAttribute('data-provider-view')} deletes=${deletes} login=${await page.locator('[data-provider-login]').count()}`,
    );
    ok('u4.exit.refused-cancel-visible', (await page.locator('[data-provider-login="cancel-refused"]').count()) === 1);
    // The retry is the way out, and only a confirmed cancellation leaves. The
    // retry is HELD first: while the second DELETE is out, the refusal stays and
    // the hint stays gone — the transition the third review caught redisclosing.
    deleteRefused = false;
    let releaseRetry = null;
    holdDelete = new Promise((resolve) => { releaseRetry = resolve; });
    await page.getByRole('button', { name: /Cancel again/ }).click();
    await page.waitForTimeout(700);
    ok('u4.cancel.retry-held-refusal', (await page.locator('[data-provider-login="cancel-refused"]').count()) === 1, 'the refusal stays while the retry is out');
    ok('u4.cancel.retry-held-no-hint', (await page.locator('[data-provider-code]').count()) === 0, 'and the ephemeral hint is not redisplayed during the retry');
    releaseRetry();
    holdDelete = null;
    await page.waitForTimeout(900);
    ok('u4.cancel.retry-clears', (await page.locator('[data-provider-login], [data-provider-code]').count()) === 0);
    const afterConfirmedCancel = await loginMaterial(page);
    ok('u4.material.confirmed-cancel', noMaterial(afterConfirmedCancel), `a confirmed Cancel leaves no hint in any query or mutation: ${JSON.stringify(afterConfirmedCancel)}`);
    await page.locator('[data-onboarding-shell="provider"] button.ry-back').click();
    await page.waitForTimeout(400);
    ok('u4.plan.back-to-fork', (await page.locator('[data-provider-view="fork"]').count()) === 1);

    // A live attempt never survives the one Back control: it is cancelled first.
    await page.locator('[data-choice="plan"]').click();
    await page.locator('[data-provider-connect]').click();
    await page.locator('[data-provider-code]').waitFor({ state: 'visible', timeout: 15_000 });
    const deletesBefore = deletes;
    await page.locator('[data-onboarding-shell="provider"] button.ry-back').click();
    await page.waitForTimeout(900);
    ok('u4.exit.live-cancelled', deletes === deletesBefore + 1, 'Back cancels the live attempt');
    ok('u4.exit.live-gone', (await page.locator('[data-provider-view="fork"]').count()) === 1 && (await page.locator('[data-provider-code]').count()) === 0);
    const afterBack = await loginMaterial(page);
    ok('u4.material.back', noMaterial(afterBack), `Back over a live attempt leaves no hint behind: ${JSON.stringify(afterBack)}`);

    // An attempt whose create/start is still in flight blocks the exit before the
    // card has ever observed it live.
    await page.unroute(loginPattern);
    let releaseStart = () => {};
    const heldStart = new Promise((resolve) => { releaseStart = resolve; });
    await routeLogin(page, async (route) => {
      if (route.request().method() === 'POST') {
        await heldStart;
        await route.fulfill({ status: 202, contentType: 'application/json', body: JSON.stringify(waiting) });
        return;
      }
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ login: { state: 'cancelled' } }) });
    });
    await page.locator('[data-choice="plan"]').click();
    await page.locator('[data-provider-connect]').click();
    await page.waitForTimeout(400);
    await page.locator('[data-onboarding-shell="provider"] button.ry-back').click();
    await page.waitForTimeout(400);
    ok('u4.exit.starting-blocks', (await page.locator('[data-provider-view="plan"]').count()) === 1, 'Back is blocked while the sign-in is being created/started');
    ok('u4.exit.starting-status', /starting/i.test(await page.locator('[data-provider-status]').innerText()), await page.locator('[data-provider-status]').innerText());
    // 30b: that sentence names a Cancel, and the held start shows it.
    ok(
      'u4.held-start.cancel-shown',
      /cancel/i.test(await page.locator('[data-provider-status]').innerText())
        && (await page.locator('[data-provider-login="start-sent"] [data-provider-cancel]').count()) === 1
        && (await page.locator('[data-provider-login="start-sent"] [data-provider-cancel]').isEnabled()),
      'the copy names only a control that is on screen',
    );
    releaseStart();
    await page.waitForTimeout(1200);
    await page.locator('[data-onboarding-shell="provider"] button.ry-back').click();
    await page.waitForTimeout(400);
    ok('u4.exit.starting-settled', (await page.locator('[data-provider-view="fork"]').count()) === 1);
    await page.unroute(loginPattern);

    // 30b: a start that NEVER answers (a stalled relay). The band's Cancel is the
    // way out: it abandons the request, cancels on the daemon whatever the start
    // may have begun there, and leaves nothing of the attempt in the client.
    let heldPosts = 0;
    let heldDeletes = 0;
    let neverAnswered = true;
    await routeLogin(page, async (route) => {
      const method = route.request().method();
      if (method === 'POST') {
        heldPosts += 1;
        // Held for good: no answer, ever, while `neverAnswered` holds.
        if (neverAnswered) return;
        await route.fulfill({ status: 202, contentType: 'application/json', body: JSON.stringify(waiting) });
        return;
      }
      if (method === 'DELETE') {
        heldDeletes += 1;
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ login: { state: 'cancelled' } }) });
        return;
      }
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ login: { state: 'cancelled' } }) });
    });
    await page.locator('[data-choice="plan"]').click();
    await page.locator('[data-provider-connect]').click();
    await page.locator('[data-provider-login="start-sent"]').waitFor({ state: 'visible', timeout: 10_000 });
    await page.waitForTimeout(3000);
    await shot('provider-start-held');
    await aria('provider-start-held');
    ok(
      'u4.held-start.still-cancellable',
      (await page.locator('[data-provider-login="start-sent"] [data-provider-cancel]').count()) === 1
        && (await page.locator('[data-provider-login="start-sent"] [data-provider-cancel]').isEnabled())
        && (await page.locator('[data-provider-code]').count()) === 0,
      'three seconds into a held start the owner still has a working Cancel, and no hint',
    );
    // The card's own line speaks of this start, never of an earlier attempt's
    // "cancelled" beside the band that is starting a new one.
    const heldPlanLine = await page.locator('[data-plan-card] [role="status"]').innerText();
    ok('u4.held-start.plan-line', /starting/i.test(heldPlanLine) && !/cancelled/i.test(heldPlanLine), heldPlanLine);
    // Back waits and says to cancel; the Cancel it names is the one that works.
    await page.locator('[data-onboarding-shell="provider"] button.ry-back').click();
    await page.waitForTimeout(400);
    ok('u4.held-start.back-names-cancel', /cancel/i.test(await page.locator('[data-provider-status]').innerText()) && (await page.locator('[data-provider-view="plan"]').count()) === 1);
    await page.locator('[data-provider-login] [data-provider-cancel]').click();
    await page.locator('[data-provider-login]').waitFor({ state: 'detached', timeout: 10_000 });
    ok('u4.held-start.cancelled', heldPosts === 1 && heldDeletes === 1, `POST=${heldPosts} DELETE=${heldDeletes}: the daemon is told too`);
    ok('u4.held-start.copy-settled', (await page.locator('[data-provider-status]').innerText()).trim() === '', `status: ${await page.locator('[data-provider-status]').innerText()}`);
    ok('u4.held-start.connect-back', await page.locator('[data-provider-connect]').isEnabled());
    const afterHeldCancel = await loginMaterial(page);
    ok('u4.material.held-cancel', noMaterial(afterHeldCancel), JSON.stringify(afterHeldCancel));
    await page.locator('[data-onboarding-shell="provider"] button.ry-back').click();
    await page.locator('[data-provider-view="fork"]').waitFor({ state: 'visible', timeout: 10_000 });
    ok('u4.held-start.leaves', (await page.locator('[data-provider-view="fork"]').count()) === 1);

    // 30b, the create that comes first: no account yet, and the create itself is
    // held. The same band and Cancel are there; nothing was started, so nothing
    // is cancelled on the daemon.
    let heldCreates = 0;
    await page.route('**/api/backends/accounts', async (route) => {
      if (route.request().method() === 'POST') {
        heldCreates += 1;
        return;
      }
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ accounts: [], backends: ['codex'] }) });
    });
    await page.locator('[data-choice="plan"]').click();
    await page.locator('[data-provider-check]').click();
    await page.waitForTimeout(900);
    const deletesBeforeCreate = heldDeletes;
    await page.locator('[data-provider-connect]').click();
    await page.locator('[data-provider-login="start-sent"] [data-provider-cancel]').waitFor({ state: 'visible', timeout: 10_000 });
    ok('u4.held-create.cancel-shown', heldCreates === 1, `${heldCreates} create POST held`);
    await page.locator('[data-provider-login] [data-provider-cancel]').click();
    await page.locator('[data-provider-login]').waitFor({ state: 'detached', timeout: 10_000 });
    ok('u4.held-create.cancelled', heldDeletes === deletesBeforeCreate && heldPosts === 1, `no sign-in was asked for, so none is cancelled (DELETE=${heldDeletes - deletesBeforeCreate})`);
    ok('u4.held-create.connect-back', await page.locator('[data-provider-connect]').isEnabled());
    await page.unroute('**/api/backends/accounts');
    await page.route('**/api/backends/accounts', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(syntheticAccounts) }));
    await page.locator('[data-provider-check]').click();
    await page.waitForTimeout(900);

    // 30a: the two other ways an attempt settles — the daemon refuses the start,
    // or answers a Cancel with "none in progress" — leave nothing either.
    neverAnswered = false;
    let refuseStart = true;
    let refuseCancel = true;
    await page.unroute(loginPattern);
    await routeLogin(page, async (route) => {
      const method = route.request().method();
      if (method === 'POST') {
        if (refuseStart) {
          await route.fulfill({ status: 202, body: JSON.stringify({ login: { state: 'failed', reason: 'unsupported' } }) });
          return;
        }
        await route.fulfill({ status: 202, contentType: 'application/json', body: JSON.stringify(waiting) });
        return;
      }
      if (method === 'DELETE') {
        if (refuseCancel) {
          await route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ code: 'signin_not_in_progress', message: 'none' }) });
        } else {
          await route.fulfill({ status: 200, body: JSON.stringify({ cancellation: { outcome: 'stopped' } }) });
        }
        return;
      }
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(waiting) });
    });
    await page.locator('[data-provider-connect]').click();
    await page.waitForTimeout(900);
    const afterRefusedStart = await loginMaterial(page);
    ok('u4.material.refused-start', noMaterial(afterRefusedStart) && (await page.locator('[data-provider-login]').count()) === 0, JSON.stringify(afterRefusedStart));
    refuseStart = false;
    await page.locator('[data-provider-connect]').click();
    await page.locator('[data-provider-code]').waitFor({ state: 'visible', timeout: 15_000 });
    await page.locator('[data-provider-login] [data-provider-cancel]').click();
    await page.locator('[data-provider-login="cancel-refused"]').waitFor({ state: 'visible', timeout: 10_000 });
    ok('u4.cancel.absence-unconfirmed', await page.getByRole('button', { name: /Cancel again/ }).isEnabled());
    const afterNotInProgress = await loginMaterial(page);
    ok('u4.material.not-in-progress', noMaterial(afterNotInProgress), JSON.stringify(afterNotInProgress));
    refuseCancel = false;
    await page.getByRole('button', { name: /Cancel again/ }).click();
    await page.locator('[data-provider-login]').waitFor({ state: 'detached', timeout: 10_000 });
    await page.unroute(loginPattern);

    // 30b, the cancellation itself held: a DELETE that never answers kept the
    // Cancel disabled and every exit waiting for good. Past its bound the card
    // says the cancellation was not confirmed, hides the hint, and its "Cancel
    // again" is the working way out.
    let heldCancels = 0;
    let cancelAnswers = false;
    await routeLogin(page, async (route) => {
      const method = route.request().method();
      if (method === 'DELETE') {
        heldCancels += 1;
        if (!cancelAnswers) return;
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ login: { state: 'cancelled' } }) });
        return;
      }
      if (method === 'POST') {
        await route.fulfill({ status: 202, contentType: 'application/json', body: JSON.stringify(waiting) });
        return;
      }
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(cancelAnswers && heldCancels > 1 ? { login: { state: 'cancelled' } } : waiting) });
    });
    await page.locator('[data-provider-connect]').click();
    await page.locator('[data-provider-code]').waitFor({ state: 'visible', timeout: 15_000 });
    await page.locator('[data-provider-login] [data-provider-cancel]').click();
    await page.locator('[data-provider-login="cancel-refused"]').waitFor({ state: 'visible', timeout: 15_000 });
    await shot('provider-cancel-held');
    ok(
      'u4.held-cancel.bounded',
      heldCancels === 1
        && (await page.getByRole('button', { name: /Cancel again/ }).isEnabled())
        && (await page.locator('[data-provider-code]').count()) === 0,
      `a DELETE held past its bound leaves a working "Cancel again" and no hint (DELETE=${heldCancels})`,
    );
    cancelAnswers = true;
    await page.getByRole('button', { name: /Cancel again/ }).click();
    await page.locator('[data-provider-login]').waitFor({ state: 'detached', timeout: 10_000 });
    const afterHeldDelete = await loginMaterial(page);
    ok('u4.held-cancel.cleared', heldCancels === 2 && noMaterial(afterHeldDelete), `DELETE=${heldCancels} ${JSON.stringify(afterHeldDelete)}`);
    await page.unroute(loginPattern);

    // Expiry clears the mounted hint even when the next poll never answers.
    let expiryReads = 0;
    await routeLogin(page, async (route) => {
      if (route.request().method() === 'DELETE') {
        await route.fulfill({ status: 200, body: JSON.stringify({ cancellation: { outcome: 'stopped' } }) });
      } else if (route.request().method() !== 'GET' || ++expiryReads === 1) {
        await route.fulfill({ status: 200, body: JSON.stringify({ login: { ...waiting.login, expiresAt: Date.now() + 3_000 } }) });
      }
    });
    await page.locator('[data-provider-connect]').click();
    await page.locator('[data-provider-code]').waitFor({ state: 'visible', timeout: 15_000 });
    await page.locator('[data-provider-code]').waitFor({ state: 'detached', timeout: 5_000 });
    ok('u4.expiry.withdraws-held-hint', expiryReads > 1 && noMaterial(await loginMaterial(page)));
    await page.locator('[data-provider-login] [data-provider-cancel]').click();
    await page.locator('[data-provider-login]').waitFor({ state: 'detached', timeout: 10_000 });
    await page.unroute(loginPattern);

    // A router transition after a waiting answer uses the same guarded cancel.
    let navigationDeletes = 0;
    let finishNavigation;
    const heldNavigation = new Promise((resolve) => { finishNavigation = resolve; });
    await routeLogin(page, async (route) => {
      if (route.request().method() === 'DELETE') {
        navigationDeletes += 1;
        await heldNavigation;
        await route.fulfill({ status: 200, body: JSON.stringify({ cancellation: { outcome: 'stopped' } }) });
        return;
      }
      await route.fulfill({ status: 200, body: JSON.stringify(waiting) });
    });
    await page.locator('[data-provider-connect]').click();
    await page.locator('[data-provider-code]').waitFor({ state: 'visible', timeout: 15_000 });
    const navigating = spaNavigate(page, '/setup/agent');
    await page.locator('[data-provider-code]').waitFor({ state: 'detached', timeout: 10_000 });
    ok('u4.route.withdraws-hint', navigationDeletes === 1 && (await step()) === 'provider');
    finishNavigation();
    ok('u4.route.navigated', await navigating, 'the router was reached');
    await page.waitForFunction(() => document.querySelector('[data-provider-login]') === null, undefined, { timeout: 10_000 });
    ok('u4.material.unmount', noMaterial(await loginMaterial(page)));
    await page.unroute(loginPattern);

    // 30: a start whose answer was LOST. The daemon starts the provider's program
    // before it replies, so a dropped POST may still be running: the card keeps
    // the account, the poll finds the live attempt, and Back cancels it instead of
    // walking away from it (the fourth review's own counterexample).
    let lostLive = false;
    let lostDeletes = 0;
    await page.route('**/api/host/provider-clis', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(syntheticInventory) }));
    await page.route('**/api/backends/accounts', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(syntheticAccounts) }));
    await page.route('**/api/backends/catalog', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(syntheticCatalog) }));
    await routeLogin(page, async (route) => {
      const method = route.request().method();
      if (method === 'POST') {
        lostLive = true;
        await route.abort('connectionreset');
        return;
      }
      if (method === 'DELETE') {
        lostDeletes += 1;
        lostLive = false;
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ login: { state: 'cancelled' } }) });
        return;
      }
      await route.fulfill({
        status: 200, contentType: 'application/json',
        body: JSON.stringify(lostLive ? waiting : { login: { state: 'cancelled' } }),
      });
    });
    await page.goto(`${base}/onboarding`, { waitUntil: 'load' });
    await waitStep('provider');
    if ((await page.locator('[data-provider-view="fork"]').count()) > 0) await page.locator('[data-choice="plan"]').click();
    await page.locator('[data-provider-view="plan"]').waitFor({ state: 'visible', timeout: 10_000 });
    await page.locator('[data-provider-connect]').click();
    await page.locator('[data-provider-login]:not([data-provider-login="start-sent"])').waitFor({ state: 'visible', timeout: 15_000 });
    ok('u4.lost-start.kept', (await page.locator('[data-provider-login]').count()) === 1, 'the attempt the lost answer may have started is still owned');
    await page.locator('[data-onboarding-shell="provider"] button.ry-back').click();
    await page.waitForTimeout(1200);
    ok('u4.lost-start.cancelled', lostDeletes === 1 && !lostLive, `DELETE=${lostDeletes} live=${lostLive}`);
    ok('u4.lost-start.left', (await page.locator('[data-provider-view="fork"]').count()) === 1);
    const afterLostStart = await loginMaterial(page);
    ok('u4.material.lost-start', noMaterial(afterLostStart), JSON.stringify(afterLostStart));
    await page.unroute(loginPattern);

    // 30, the fifth review's counterexample: the start's answer is LOST and the
    // first status read FAILS. Nothing on screen proves the attempt exists or
    // not, so the card must say exactly that and offer its own Cancel — never a
    // definitive "could not be started" beside a disabled Try again — and a
    // re-read that finds the attempt waiting must not keep any refusal beside it.
    let unreadLive = false;
    let unreadDeletes = 0;
    let statusReadFails = true;
    await routeLogin(page, async (route) => {
      const method = route.request().method();
      if (method === 'POST') {
        unreadLive = true;
        await route.abort('connectionreset');
        return;
      }
      if (method === 'DELETE') {
        unreadDeletes += 1;
        unreadLive = false;
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ login: { state: 'cancelled' } }) });
        return;
      }
      if (statusReadFails) {
        await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ code: 'internal', message: 'refused' }) });
        return;
      }
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(unreadLive ? waiting : { login: { state: 'cancelled' } }) });
    });
    await page.locator('[data-choice="plan"]').click();
    await page.locator('[data-provider-connect]').click();
    await page.locator('[data-provider-login="unconfirmed"]').waitFor({ state: 'visible', timeout: 15_000 });
    await shot('provider-unconfirmed');
    ok('u4.unconfirmed.said', /could not be confirmed/i.test(await page.locator('[data-provider-login]').innerText()), await page.locator('[data-provider-login]').innerText());
    ok('u4.unconfirmed.cancel', (await page.locator('[data-provider-login] [data-provider-cancel]').count()) === 1, 'the live claim has its own explicit Cancel');
    ok('u4.unconfirmed.recheck', (await page.locator('[data-provider-login] [data-provider-recheck]').count()) === 1, 'and a way to read its status again');
    ok('u4.unconfirmed.no-false-refusal', !/could not be started/i.test(await page.locator('[data-provider-view="plan"]').innerText()), 'no definitive "could not be started" for an answer that never arrived');
    ok('u4.unconfirmed.connect-held', (await page.locator('[data-provider-connect]').isDisabled()), 'a second attempt is not started over an unsettled one');
    // The explicit Cancel settles it: one DELETE, the claim is gone, Connect is back.
    await page.locator('[data-provider-login] [data-provider-cancel]').click();
    await page.locator('[data-provider-login]').waitFor({ state: 'detached', timeout: 10_000 });
    ok('u4.unconfirmed.cancelled', unreadDeletes === 1 && !unreadLive, `DELETE=${unreadDeletes} live=${unreadLive}`);
    const afterUnconfirmed = await loginMaterial(page);
    ok('u4.material.unconfirmed-cancel', noMaterial(afterUnconfirmed), JSON.stringify(afterUnconfirmed));
    ok('u4.unconfirmed.connect-back', await page.locator('[data-provider-connect]').isEnabled());
    // The other way out: the same lost start and failed read, then a re-read
    // that finds the attempt WAITING — the hint is shown, nothing contradicts it,
    // and the one Back still cancels it.
    await page.locator('[data-provider-connect]').click();
    await page.locator('[data-provider-login="unconfirmed"]').waitFor({ state: 'visible', timeout: 15_000 });
    statusReadFails = false;
    await page.locator('[data-provider-login] [data-provider-recheck]').click();
    await page.locator('[data-provider-code]').waitFor({ state: 'visible', timeout: 15_000 });
    ok('u4.unconfirmed.recheck-waiting', (await page.locator('[data-provider-login="waiting"]').count()) === 1);
    ok('u4.unconfirmed.recheck-no-refusal', (await page.locator('[data-provider-status]').innerText()).trim() === '', `status: ${await page.locator('[data-provider-status]').innerText()}`);
    const recheckDeletes = unreadDeletes;
    await page.locator('[data-onboarding-shell="provider"] button.ry-back').click();
    await page.locator('[data-provider-view="fork"]').waitFor({ state: 'visible', timeout: 10_000 });
    ok('u4.unconfirmed.back-cancels', unreadDeletes === recheckDeletes + 1 && !unreadLive, `DELETE=${unreadDeletes} live=${unreadLive}`);
    // And a poll that FAILS after the attempt was seen waiting is the same
    // unconfirmed state, not a stale hint with the poll stopped behind it.
    statusReadFails = false;
    await page.locator('[data-choice="plan"]').click();
    await page.locator('[data-provider-connect]').click();
    await page.locator('[data-provider-login="unconfirmed"], [data-provider-code]').first().waitFor({ state: 'visible', timeout: 15_000 });
    statusReadFails = true;
    await page.locator('[data-provider-login="unconfirmed"]').waitFor({ state: 'visible', timeout: 15_000 });
    ok('u4.unconfirmed.poll-failure', (await page.locator('[data-provider-code]').count()) === 0 && (await page.locator('[data-provider-login] [data-provider-cancel]').count()) === 1, 'a failed poll withdraws the hint and keeps Cancel');
    await page.locator('[data-provider-login] [data-provider-cancel]').click();
    await page.locator('[data-provider-login]').waitFor({ state: 'detached', timeout: 10_000 });
    await page.locator('[data-onboarding-shell="provider"] button.ry-back').click();
    await page.locator('[data-provider-view="fork"]').waitFor({ state: 'visible', timeout: 10_000 });
    await page.unroute(loginPattern);

    // 30: a successful Connect AFTER a failed Check. The three answers the
    // Connect re-reads are exactly the evidence a Check reads, so the card is
    // ready from them and the failed-Check state goes with them — the fourth
    // review's other counterexample.
    const signedInAccounts = { accounts: [{ id: 'a-1', instanceId: 'codex@a-1', backend: 'codex', name: 'RobotYard', ready: true }], backends: ['codex'] };
    const signedInCatalog = { backends: [{ id: 'codex@a-1', label: 'Codex', models: [{ id: 'gpt-5.5', label: 'GPT-5.5', efforts: [] }], defaultModel: 'gpt-5.5', permissionModes: [], ready: true }] };
    await page.route('**/api/backends/accounts', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(syntheticAccounts) }));
    await page.route('**/api/backends/catalog', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(syntheticCatalog) }));
    await page.route('**/api/host/provider-clis/check', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ code: 'internal', message: 'the local check did not finish' }) }));
    await page.locator('[data-choice="plan"]').click();
    await page.locator('[data-provider-check]').click();
    await page.waitForTimeout(900);
    ok('u4.connect.failed-check', (await page.locator('[data-provider-check-error]').count()) === 1 && (await page.locator('[data-continue]').count()) === 0);
    await page.unroute('**/api/backends/accounts');
    await page.unroute('**/api/backends/catalog');
    await page.route('**/api/backends/accounts', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(signedInAccounts) }));
    await page.route('**/api/backends/catalog', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(signedInCatalog) }));
    await routeLogin(page, async (route) => {
      if (route.request().method() === 'POST') {
        await route.fulfill({ status: 202, contentType: 'application/json', body: JSON.stringify(waiting) });
        return;
      }
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ login: { state: 'connected', identity: 'someone@example.com' } }) });
    });
    await page.locator('[data-provider-connect]').click();
    await page.locator('[data-continue]').waitFor({ state: 'visible', timeout: 15_000 });
    ok(
      'u4.connect.ready-after-failed-check',
      (await page.locator('[data-plan-state="ready"]').count()) === 1 && (await page.locator('[data-provider-check-error]').count()) === 0,
      'the fresh account and catalogue answers are the readiness, and the failed Check is cleared',
    );
    await page.unroute(loginPattern);

    // 30: Continue is a departure too. A live attempt beside a card that became
    // ready (a Check read the account as signed in while the flow still runs) must
    // not be abandoned by the one control that leaves for the profile.
    let continueDeletes = 0;
    await page.route('**/api/host/provider-clis/check', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(syntheticInventory) }));
    await page.unroute('**/api/backends/accounts');
    await page.unroute('**/api/backends/catalog');
    await page.route('**/api/backends/accounts', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(syntheticAccounts) }));
    await page.route('**/api/backends/catalog', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(syntheticCatalog) }));
    await routeLogin(page, async (route) => {
      const method = route.request().method();
      if (method === 'POST') {
        await route.fulfill({ status: 202, contentType: 'application/json', body: JSON.stringify(waiting) });
        return;
      }
      if (method === 'DELETE') {
        continueDeletes += 1;
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ login: { state: 'cancelled' } }) });
        return;
      }
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(waiting) });
    });
    await page.goto(`${base}/onboarding`, { waitUntil: 'load' });
    await waitStep('provider');
    if ((await page.locator('[data-provider-view="fork"]').count()) > 0) await page.locator('[data-choice="plan"]').click();
    await page.locator('[data-provider-view="plan"]').waitFor({ state: 'visible', timeout: 10_000 });
    await page.locator('[data-provider-connect]').click();
    await page.locator('[data-provider-login]:not([data-provider-login="start-sent"])').waitFor({ state: 'visible', timeout: 15_000 });
    // The account and its own catalogue entry now answer as signed in, so the
    // card is ready while the flow is still live.
    await page.unroute('**/api/backends/accounts');
    await page.unroute('**/api/backends/catalog');
    await page.route('**/api/backends/accounts', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(signedInAccounts) }));
    await page.route('**/api/backends/catalog', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(signedInCatalog) }));
    await page.locator('[data-provider-check]').click();
    await page.locator('[data-continue]').waitFor({ state: 'visible', timeout: 15_000 });
    ok('u4.continue.live-attempt', (await page.locator('[data-provider-login]').count()) === 1, 'a ready card still shows the live attempt beside Continue');
    await page.locator('[data-continue]').click();
    await waitStep('profile');
    ok('u4.continue.cancelled-first', continueDeletes === 1, `Continue cancelled the attempt before leaving (DELETE=${continueDeletes})`);
    await page.unroute(loginPattern);
  }
}

const report = {
  unit,
  checks,
  statuses: [...new Set(statuses)],
  artifacts: join(out, 'shots'),
};
writeFileSync(join(out, `${unit}-report.json`), JSON.stringify(report, null, 2) + '\n', 'utf8');
console.log(`${unit} pass — checks: ${checks.join(', ')}`);
console.log(`http: ${report.statuses.join(' | ')}`);
console.log(`artifacts: ${join(out, 'shots')}`);
await browser.close();
