import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const file = join(mkdtempSync(join(tmpdir(), 'cc-')), 'app.html'); writeFileSync(file, 'PAID APP');
Object.assign(process.env, { APP_HTML: file, ACCESS_SECRET: 'x'.repeat(40), STRIPE_SECRET_KEY: 'test', STRIPE_PAYMENT_LINK_ID: 'plink_1' });
const { default: handler, sign } = await import('../netlify/functions/access.mjs');
const good = { payment_link: 'plink_1', status: 'complete', payment_status: 'paid', mode: 'payment', payment_intent: { latest_charge: { refunded: false, disputed: false } } };
const stripe = (body, status = 200) => { globalThis.fetch = async () => { if (body === null) throw new Error('down'); return new Response(JSON.stringify(body), { status }); }; };
const get = (path, cookie) => handler(new Request('https://x.test' + path, { headers: cookie ? { cookie: 'cc_access=' + cookie } : {} }));
const SID = 'cs_test_abc', S = process.env.ACCESS_SECRET, day = 864e5;
const unlock = async b => (stripe(b), (await get('/unlock?session_id=' + SID)).status);

test('a buyer unlocks and opens the app', async () => {
  stripe(good); const r = await get('/unlock?session_id=' + SID); assert.equal(r.status, 200);
  const c = r.headers.get('set-cookie').match(/cc_access=([^;]+)/)[1];
  const a = await get('/app', c); assert.equal(a.status, 200); assert.equal(await a.text(), 'PAID APP');
});
test('no cookie, a forged cookie and a changed cookie are refused', async () => {
  assert.equal((await get('/app')).status, 403);
  assert.equal((await get('/app', sign(SID, Date.now(), 'y'.repeat(40)))).status, 403);
  assert.equal((await get('/app', sign(SID, Date.now(), S).replace('abc', 'abd'))).status, 403);
});
test('unpaid, refunded, disputed, other-product and unknown sessions are refused', async () => {
  assert.equal(await unlock({ ...good, payment_status: 'unpaid' }), 403);
  assert.equal(await unlock({ ...good, payment_intent: { latest_charge: { refunded: true } } }), 403);
  assert.equal(await unlock({ ...good, payment_intent: { latest_charge: { disputed: true } } }), 403);
  assert.equal(await unlock({ ...good, payment_link: 'plink_other' }), 403);
  assert.equal(await unlock({ ...good, payment_link: null }), 403);
  stripe({}, 404); assert.equal((await get('/unlock?session_id=' + SID)).status, 403);
  assert.equal((await get('/unlock?session_id=../customers')).status, 403);
});
test('subscriptions follow their status', async () => {
  const sub = s => ({ ...good, mode: 'subscription', payment_intent: null, subscription: { status: s } });
  assert.equal(await unlock(sub('active')), 200); assert.equal(await unlock(sub('canceled')), 403);
});
test('a refund ends access at the daily recheck', async () => {
  const old = sign(SID, Date.now() - 2 * day, S);
  stripe({ ...good, payment_intent: { latest_charge: { refunded: true } } }); assert.equal((await get('/app', old)).status, 403);
  stripe(null); assert.equal((await get('/app', old)).status, 200);           // Stripe down: customer keeps access
  assert.equal((await get('/unlock?session_id=' + SID)).status, 503);         // but nobody new gets in
});
test('nothing opens when the settings are missing', async () => {
  const k = process.env.ACCESS_SECRET; process.env.ACCESS_SECRET = ''; assert.equal((await get('/app', 'a.1.b')).status, 503); process.env.ACCESS_SECRET = k;
});
