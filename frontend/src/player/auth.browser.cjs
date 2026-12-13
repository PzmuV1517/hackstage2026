// Optional end-to-end test. Run only with Expo and the isolated development API on localhost.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { randomBytes } = require('node:crypto');

const mailDir = process.env.MAIL_DIR;
const db = new URL(process.env.DATABASE_URL);
assert(process.env.CROWDLY_ENV === 'development' && process.env.MAIL_MODE === 'directory' && mailDir);
assert(['localhost', '127.0.0.1'].includes(db.hostname) && db.pathname.startsWith('/crowdly_test_'));
const site = 'http://localhost:8081';
const username = 'web' + randomBytes(9).toString('hex');
const email = username + '@example.com';
const password = randomBytes(24).toString('base64url');
const fresh = randomBytes(24).toString('base64url');

async function link(kind, recipient = email) {
  for (let n = 0; n < 40; n++) {
    for (const file of fs.readdirSync(mailDir).filter(f => f.endsWith('.eml'))) {
      const raw = fs.readFileSync(mailDir + '/' + file, 'utf-8').replace(/=\r?\n/g, '').replace(/=3D/g, '=');
      if (!raw.includes('To: ' + recipient + '\n')) continue;
      const match = raw.match(new RegExp('http://localhost:8081/profile#' + kind + '=[a-zA-Z0-9_-]{43}'));
      if (match) return match[0];
    }
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  throw Error('Missing local ' + kind + ' message');
}

async function run() {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.name));
  const active = locator => locator.and(page.locator(':not([inert] *)')).first();
  const text = s => active(page.getByText(s, { exact: true }));
  const click = s => text(s).click();
  const buttons = name => page.getByRole('button', { name, exact: true });
  const button = name => active(buttons(name)).click();
  const fill = (name, value) => active(page.getByLabel(name, { exact: true })).fill(value);
  async function login(identifier, secret) {
    await fill('Email or username', identifier);
    await fill('Password', secret);
    await button('Sign in');
    await text('@' + username).waitFor();
  }
  try {
    await page.goto(site + '/replay');
    await text('Welcome back').waitFor();
    assert.equal(new URL(page.url()).pathname, '/profile');
    await click('Sign up');
    await fill('Email', email);
    await fill('Username', username);
    await fill('Name', 'Crowdly Web');
    await fill('Birthday', '12/03/1998');
    await fill('Password', password);
    const agreement = page.getByRole('checkbox').first();
    assert.equal(await agreement.getAttribute('aria-checked'), 'false');
    assert(await buttons('Create account').first().isDisabled());
    await agreement.click();
    await button('Create account');
    await text('@' + username).waitFor();
    const cookie = (await ctx.cookies()).find(c => c.name === 'crowdly_session');
    assert(cookie && cookie.httpOnly && cookie.path === '/api' && cookie.sameSite === 'Lax');
    assert(!await page.evaluate(() => JSON.stringify(localStorage).includes('crowdly.session')));
    await page.reload();
    await text('@' + username).waitFor();
    await button('Account settings');
    await click('Active sessions');
    await page.getByText(/This device/).first().waitFor();
    await click('Edit profile');
    await fill('Name', 'Changed Web Name');
    await fill('Current password', password);
    await button('Save changes');
    await text('Profile updated.').waitFor();
    await button('Close');
    await text('Changed Web Name').waitFor();
    for (const path of ['/map', '/missions', '/replay', '/upload', '/profile']) {
      await page.goto(site + path);
      await page.waitForLoadState('networkidle');
      const body = await page.locator('body').innerText();
      assert(body.length > 15 && !body.includes('Welcome back'), path);
    }
    await page.setViewportSize({ width: 1280, height: 840 });
    await button('Account settings');
    await button('Sign out');
    await text('Welcome back').waitFor();
    await click('Forgot password?');
    await fill('Email', email);
    await button('Send reset link');
    await text('Welcome back').waitFor();
    await page.goto('about:blank');
    await page.goto(await link('reset'));
    await fill('New password', fresh);
    await page.waitForFunction(() => location.hash.length === 0, null, { timeout: 5000 });
    await button('Reset password');
    await text('Password updated').waitFor();
    await click('Continue to Crowdly');
    await login(email, fresh);
    const newEmail = 'next' + email;
    await button('Account settings');
    await click('Change email');
    await fill('New email', newEmail);
    await fill('Current password', fresh);
    await buttons('Change email').last().click();
    await text('Welcome back').waitFor();
    await login(newEmail, fresh);
    await button('Account settings');
    await click('Delete account');
    await fill('Current password', fresh);
    await buttons('Delete account').last().click();
    await button('Confirm deletion');
    await text('Welcome back').waitFor();
    assert.deepEqual(errors, []);
    console.log('Passed mobile and desktop account flow, immediate registration, password recovery, session restore and protected routes.');
  } finally { await browser.close(); }
}

run().catch(error => {
  console.error(error.message.replace(/#[^\s]+/g, '[redacted]').replace(/fill\("[^"]*"\)/g, 'fill([redacted])'));
  process.exitCode = 1;
});
