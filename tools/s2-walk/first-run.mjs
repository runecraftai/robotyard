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
  for (const [width, height, tag] of [[390, 844, '390x844'], [1366, 768, '1366x768']]) {
    const size = { viewport: { width, height }, deviceScaleFactor: 1, locale: 'en-US', colorScheme: 'dark' };
    const ctx = await browser.newContext(size);
    const shotPage = await ctx.newPage();
    await shotPage.goto(`${base}/onboarding`, { waitUntil: 'load' });
    await shotPage.locator('[data-onboarding-step="splash"]').waitFor({ state: 'visible', timeout: 20_000 });
    await shotPage.waitForTimeout(600);
    await shotPage.screenshot({ path: join(out, 'shots', `${unit}-splash-3d--${tag}.png`), animations: 'disabled' });
    writeFileSync(join(out, `${unit}-splash-3d--${tag}.aria.yml`), await shotPage.locator('body').ariaSnapshot(), 'utf8');
    await shotPage.locator('[data-mascot-style="2d"]').click();
    await shotPage.waitForTimeout(350);
    await shotPage.screenshot({ path: join(out, 'shots', `${unit}-splash-2d--${tag}.png`), animations: 'disabled' });
    writeFileSync(join(out, `${unit}-splash-2d--${tag}.aria.yml`), await shotPage.locator('body').ariaSnapshot(), 'utf8');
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
  const answer = await context.request.post(`${base}/api/onboarding`, { data: { action: 'service-status' } }).catch(() => null);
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
    // Provider first when the walk arrives there: the plan branch, then the
    // explicit exploration path when no account is usable.
    if ((await page.locator('[data-provider-view="fork"]').count()) > 0) {
      await page.locator('[data-choice="plan"]').click();
      await page.waitForTimeout(1200);
      const anyway = page.locator('[data-provider-anyway]');
      if ((await anyway.count()) > 0) await anyway.click();
      else await page.locator('[data-continue]').click();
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
    await shot('profile');
    await aria('profile');
    await captureStep(390, 844, '390x844', 'profile');
    await page.reload({ waitUntil: 'load' });
    await page.waitForTimeout(1500);
    // The reload always answers something: the provider (the earliest step still
    // open, under D1), the profile with the saved highlight, or the sheet with the
    // profile's own recommendation. Every landing is asserted, and the saved
    // answer is read from the daemon rather than inferred from the pixels.
    const onProvider = (await page.locator('[data-provider-view]').count()) > 0;
    const onProfile = (await page.locator('[data-onboarding-step="profile"]').count()) > 0;
    const sheet = page.locator('[data-onboarding-step="agent"]');
    const onSheet = (await sheet.count()) > 0;
    ok('u3.profile.reload.landed', onProvider || onProfile || onSheet, 'a reload lands on an unfinished step, never a blank screen');
    if (onProfile) {
      ok('u3.profile.recovered', (await page.locator('[data-profile="developer"][aria-pressed="true"]').count()) === 1);
    }
    if (onSheet) {
      ok('u3.sheet.recommendation', (await sheet.getAttribute('data-recommended-view')) === 'sheet');
    }
    const saved = await context.request.get(`${base}/api/onboarding/profile`).catch(() => null);
    const answer = saved !== null && saved.ok() ? await saved.json().catch(() => null) : null;
    ok('u3.profile.persisted', answer?.profile === 'developer', JSON.stringify(answer));
  }

  if (unit === 'u4') {
    await waitStep('provider');
    ok('u4.provider.shell', (await page.locator('[data-onboarding-shell="provider"]').count()) === 1, 'the step sits in the shared frame');
    ok('u4.provider.dots', (await page.locator('[data-onboarding-shell="provider"] [data-dot]').count()) === 4);
    ok('u4.provider.back', (await page.locator('[data-onboarding-shell="provider"] button.ry-back').count()) === 1, 'an eligible Back is offered');
    ok('u4.provider.fork', (await page.locator('[data-provider-view="fork"]').count()) === 1);
    ok('u4.provider.two-branches', (await page.locator('[data-choice="plan"], [data-choice="local"]').count()) === 2);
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
    ok('u4.local.no-download', (await page.locator('[data-provider-view="local"] a').count()) === 0, 'no download or external link');
    await shot('provider-local');
    await aria('provider-local');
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
    await shot('provider-plan');
    await aria('provider-plan');

    // A Check that fails is said, not swallowed.
    await page.route('**/api/host/provider-clis/check', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ code: 'internal', message: 'the local check did not finish' }) }));
    await page.locator('[data-provider-check]').click();
    await page.waitForTimeout(800);
    ok('u4.plan.check-error-shown', (await page.locator('[data-provider-check-error]').count()) === 1, 'a failed Check reports itself');
    await page.unroute('**/api/host/provider-clis/check');
    await page.locator('[data-provider-check]').click();
    await page.waitForTimeout(1200);
    ok('u4.plan.check-local', statuses.some((line) => line.startsWith('POST /api/host/provider-clis/check ')), JSON.stringify(statuses));
    ok('u4.plan.check-reread', statuses.some((line) => line.startsWith('GET /api/host/provider-clis ')), 'the inventory is read again, not just written');
    ok('u4.plan.check-error-cleared', (await page.locator('[data-provider-check-error]').count()) === 0);

    // Connect, then Cancel: the attempt's hints go with it, and the daemon says
    // there is no attempt left.
    await page.locator('[data-provider-connect]').click();
    await page.waitForTimeout(1500);
    const banner = await page.locator('[data-provider-login]').count();
    if (banner > 0) {
      ok('u4.connect.pending', (await page.locator('[data-provider-login]').count()) === 1);
      await page.getByRole('button', { name: /^Cancel$/ }).click();
      await page.waitForTimeout(1200);
      ok('u4.cancel.cleared', (await page.locator('[data-provider-login], [data-provider-code]').count()) === 0, 'no hint outlives the cancellation');
    } else {
      // No attempt reached a prompt (no usable lane account on this machine): the
      // card still refuses to claim readiness.
      ok('u4.connect.no-prompt', (await page.locator('[data-plan-state="ready"]').count()) === 0, 'pending is never painted as ready');
    }
    await page.locator('[data-provider-view="plan"]').getByRole('button', { name: /^Back$/ }).click();
    await page.waitForTimeout(400);
    ok('u4.plan.back-to-fork', (await page.locator('[data-provider-view="fork"]').count()) === 1);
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
