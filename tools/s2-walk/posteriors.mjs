#!/usr/bin/env node
/**
 * tools/s2-walk/posteriors.mjs <base-url> <artifact-dir>
 *
 * The visual posteriors V3, V6 and V7 at both widths. It is NOT a functional
 * walk: the four unit walks (`first-run.mjs u1..u4`) own the behaviour.
 *
 * One gate stands between the signed-in onboarding and those screens — the
 * machine's own service answer — and this host cannot host a second unit (one is
 * already registered for another installation, and writing another into the
 * user's `systemd` is outside this workspace). So this script satisfies ONLY that
 * read: `POST /api/onboarding {action:'service-status'}` is answered locally with
 * the state each capture is about (V3's linger note, and the registered,
 * session-scoped unit that lets the flow continue). Everything rendered after it
 * is the real build against the real daemon: real copy, real cards, real queries.
 *
 * The PNGs and ARIA files it writes are geometry and label evidence, and are
 * labelled as such in the walk report. They prove nothing about readiness.
 *
 *   PW_MODULE=... CHROMIUM=/usr/bin/chromium \
 *     node tools/s2-walk/posteriors.mjs http://127.0.0.1:3307 /tmp/s2-walk
 */
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [base = 'http://127.0.0.1:3000', out = '/tmp/s2-walk'] = process.argv.slice(2);
const requirePlaywright = createRequire(import.meta.url);
const pw = requirePlaywright(process.env.PW_MODULE ?? '/home/rehem/.agents/skills/playwright-skill/node_modules/playwright');
const chromium = pw.chromium ?? pw.default?.chromium;
mkdirSync(join(out, 'shots'), { recursive: true });

const WIDTHS = [[1440, 900, '1440x900'], [390, 844, '390x844']];
const LINGER = { ok: false, installed: false, offSession: null, lingering: true, sessionMode: null, sessionModeSupported: true, foreign: false, reason: null };
const REGISTERED = { ok: true, installed: true, offSession: false, lingering: false, sessionMode: 'session', sessionModeSupported: true, foreign: false, reason: null };

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? undefined, args: ['--no-sandbox', '--disable-gpu'] });
const written = [];

for (const [width, height, tag] of WIDTHS) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, locale: 'en-US', colorScheme: 'dark' });
  const page = await context.newPage();
  let status = LINGER;
  await page.route('**/api/onboarding', async (route) => {
    const body = route.request().postDataJSON();
    if (body?.action === 'service-status') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(status) });
      return;
    }
    await route.continue();
  });

  const shot = async (name) => {
    const file = `${name}--${tag}`;
    await page.screenshot({ path: join(out, 'shots', `${file}.png`), animations: 'disabled' });
    writeFileSync(join(out, `${file}.aria.yml`), await page.locator('body').ariaSnapshot(), 'utf8');
    written.push(file);
  };

  // The local sign-in, then the recorded dark scheme on the account itself: the
  // reference posteriors are dark, and the account's preference decides it.
  await page.goto(`${base}/login`, { waitUntil: 'load' });
  await page.waitForTimeout(500);
  if ((await page.locator('#login-email').count()) > 0) {
    await page.locator('#login-email').fill(process.env.S2_EMAIL ?? 'ada@example.com');
    await page.locator('#login-password').fill(process.env.S2_PASSWORD ?? '12345678');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForTimeout(1500);
  }
  // The capture state, not an app change: the account's own scheme preference
  // through the same PUT the switch uses.
  await context.request.put(`${base}/api/prefs`, { data: { scheme: 'dark' }, headers: { origin: base } });

  // V3: the background question with the linger note.
  await page.goto(`${base}/onboarding`, { waitUntil: 'load' });
  await page.locator('[data-onboarding-step="background"]').first().waitFor({ state: 'visible', timeout: 20_000 });
  await page.waitForTimeout(400);
  await shot('v3-background-linger');

  // V6: the provider fork, its subscription branch and its local branch.
  status = REGISTERED;
  await page.goto(`${base}/onboarding`, { waitUntil: 'load' });
  await page.locator('[data-provider-view="fork"]').waitFor({ state: 'visible', timeout: 20_000 });
  await page.waitForTimeout(400);
  await shot('v6-provider-choice');
  await page.locator('[data-choice="plan"]').click();
  await page.locator('[data-provider-view="plan"]').waitFor({ state: 'visible', timeout: 10_000 });
  await page.waitForTimeout(600);
  await shot('v6-provider-plan');
  await page.locator('[data-onboarding-shell="provider"] button.ry-back').click();
  await page.locator('[data-provider-view="fork"]').waitFor({ state: 'visible', timeout: 10_000 });
  await page.locator('[data-choice="local"]').click();
  await page.locator('[data-provider-view="local"]').waitFor({ state: 'visible', timeout: 10_000 });
  await page.waitForTimeout(400);
  await shot('v6-provider-local');

  // V7: the profile, untouched — no row selected.
  await page.getByRole('button', { name: /Continue anyway/ }).click();
  await page.locator('[data-onboarding-step="profile"]').first().waitFor({ state: 'visible', timeout: 10_000 });
  await page.waitForTimeout(600);
  const pressed = await page.locator('[data-profile][aria-pressed="true"]').count();
  await shot('v7-profile');
  console.log(`${tag}: profile rows pressed = ${pressed}`);

  await context.close();
}

await browser.close();
console.log(`posteriors: ${written.join(', ')}`);
console.log('NOTE: service-status was satisfied locally for these captures; the unit walks own the behaviour.');
