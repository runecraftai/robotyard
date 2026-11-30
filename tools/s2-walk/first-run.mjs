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
  const title0 = await page.locator('h1').first().innerText();
  await shot('splash');
  await aria('splash');

  // Light/dark changes the stage without advancing; the Timon 3D/2D switch went
  // with the mascot family (decision of 2026-11-30) and the library heads do
  // not bring one back.
  ok('u1.style.held', (await page.locator('[data-mascot-style]').count()) === 0, 'the library cast has no 3D/2D switch');
  const scheme = page.locator('[data-scheme]');
  await scheme.nth(0).click();
  ok('u1.scheme.light', (await page.evaluate(() => document.documentElement.dataset.theme)) === 'light');
  await page.reload({ waitUntil: 'load' });
  await waitStep('splash');
  ok('u1.scheme.persisted', (await page.evaluate(() => document.documentElement.dataset.theme)) === 'light', 'the first-run pick survives a reload');
  await page.locator('[data-scheme]').nth(1).click();

  // 22: arrows/Enter/wheel/pointer turn the roller; the text follows on the dwell.
  await roller.focus();
  await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(400);
  ok('u1.language.keyboard', (await page.evaluate(() => document.documentElement.lang)) !== 'en');
  ok('u1.language.text', (await page.locator('h1').first().innerText()) !== title0);
  const langAfterArrow = await page.evaluate(() => document.documentElement.lang);
  await page.keyboard.press('ArrowUp');
  await page.waitForTimeout(400);
  ok('u1.language.back', (await page.evaluate(() => document.documentElement.lang)) !== langAfterArrow);
  const box = await roller.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, 120);
  await page.waitForTimeout(400);
  ok('u1.language.wheel', (await page.locator('[role="option"][aria-selected="true"]').count()) === 1);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 90, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  ok('u1.language.drag', (await page.locator('[role="option"][aria-selected="true"]').count()) === 1);

  // A locale chunk that fails keeps the readable language and may be retried.
  // A reload starts from the stored language, so the aborted chunk is the only
  // one that could change the text fast enough for this assertion.
  await page.route(/\/assets\/(fr|de|es|it|ja|ko|nl|pl|pt-br|zh-cn)-[^/]+\.js/, (route) => route.abort());
  await page.reload({ waitUntil: 'load' });
  await waitStep('splash');
  const before = await page.locator('h1').first().innerText();
  await page.locator('[role="listbox"]').focus();
  await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(500);
  ok('u1.language.failure.keeps', (await page.locator('h1').first().innerText()) === before, 'a failed chunk never replaces the text');
  await page.unroute(/\/assets\/(fr|de|es|it|ja|ko|nl|pl|pt-br|zh-cn)-[^/]+\.js/);
  await page.reload({ waitUntil: 'load' });
  await waitStep('splash');

  // 24: Continue scatters for 650 ms and lands on the local account.
  const t0 = Date.now();
  await continueButton().click();
  await waitStep('account');
  const elapsed = Date.now() - t0;
  ok('u1.continue.650', elapsed >= 550 && elapsed < 3000, `account after ${elapsed} ms`);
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
  ok('u2.install.refused-card', (await page.locator('[data-preparation="not_registered"]').count()) === 1);
  await page.unroute('**/api/onboarding');
  // The real install on this machine, or the honest blocked card when it cannot.
  await page.locator('[data-session-mode="session"]').click();
  await page.waitForTimeout(4000);
  const advanced = (await step()) !== 'background' || (await page.locator('[data-preparation]').count()) > 0;
  ok('u2.install.verified-or-blocked', advanced, 'a registered unit advances; anything else shows the blocked card');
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
    await page.reload({ waitUntil: 'load' });
    await page.waitForTimeout(1500);
    // Back/reload recovers the confirmed choice; the recommendation reaches the sheet.
    if ((await page.locator('[data-onboarding-step="profile"]').count()) > 0) {
      ok('u3.profile.recovered', (await page.locator('[data-profile="developer"][aria-pressed="true"]').count()) === 1);
    }
    const sheet = page.locator('[data-onboarding-step="agent"]');
    if ((await sheet.count()) > 0) ok('u3.sheet.recommendation', (await sheet.getAttribute('data-recommended-view')) === 'sheet');
  }

  if (unit === 'u4') {
    await waitStep('provider');
    ok('u4.provider.fork', (await page.locator('[data-provider-view="fork"]').count()) === 1);
    ok('u4.provider.two-branches', (await page.locator('[data-choice="plan"], [data-choice="local"]').count()) === 2);
    await page.locator('[data-choice="local"]').click();
    ok('u4.local.branch', (await page.locator('[data-provider-view="local"]').count()) === 1);
    ok('u4.local.no-download', (await page.locator('[data-provider-view="local"] a').count()) === 0, 'no download or external link');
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
    await page.locator('[data-provider-check]').click();
    await page.waitForTimeout(1000);
    ok('u4.plan.check-local', statuses.some((line) => line.startsWith('POST /api/host/provider-clis/check ')), JSON.stringify(statuses));
    await page.getByRole('button', { name: /Back$/ }).first().click();
    ok('u4.plan.back-to-fork', (await page.locator('[data-provider-view="fork"]').count()) === 1);
    await shot('provider-fork');
    await aria('provider-fork');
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
