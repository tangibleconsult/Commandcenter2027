import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const file = join(mkdtempSync(join(tmpdir(), 'cc-')), 'app.html'); writeFileSync(file, '<title>x</title>PAID APP');
Object.assign(process.env, { APP_HTML: file, ACCESS_SECRET: 'x'.repeat(40), PRICE: '29', ZOHO_ACCOUNT_ID: '1', ZOHO_CLIENT_ID: 'c', ZOHO_CLIENT_SECRET: 's', ZOHO_REFRESH_TOKEN: 'r', ZOHO_SIGNING_KEY: 'k' });
const { default: handler, sign, paidId } = await import('../netlify/functions/access.mjs');
const get = (path, cookie) => handler(new Request('https://x.test' + path, { headers: cookie ? { cookie: 'cc_access=' + cookie } : {} }));
const K = ['payments_session_id', 'payment_session_status', 'payment_id', 'payment_status', 'amount', 'udf1', 'udf2', 'udf3', 'udf4', 'udf5'];
const paid = { payments_session_id: '400', payment_session_status: 'succeeded', payment_id: '401', payment_status: 'succeeded', amount: '29.00', udf1: 'command-center-2027' };
const back = (v = {}, key = 'k') => { const p = { ...paid, ...v }; return '/unlock?' + new URLSearchParams({ ...p, signature: createHmac('sha256', key).update(K.map(k => p[k] || '').join('.')).digest('hex') }); };

test('a buyer gets the download and the online app', async () => {
  const r = await get(back()); assert.equal(r.status, 200);
  const c = r.headers.get('set-cookie').match(/cc_access=([^;]+)/)[1];
  const d = await get('/download', c); assert.equal(await d.text(), '<title>x</title>PAID APP'); assert.match(d.headers.get('content-disposition'), /attachment; filename="2027-Command-Center.html"/);
  const a = await get('/app', c); assert.match(await a.text(), /app\.webmanifest.*PAID APP/); assert.equal(a.headers.get('content-disposition'), null);
  const link = (await (await get(back())).text()).match(/value="([^"]+)"/)[1].replace(/&#(\d+);/g, (_, n) => String.fromCharCode(n));
  assert.equal((await get(link.replace('https://x.test', ''))).status, 200);          // the saved link works again
});
test("Zoho's documented message order is what we sign", () => {
  const msg = '4000000106013.succeeded.4000000106034.succeeded.5.000.command-center-2027....';
  const q = new URLSearchParams({ payments_session_id: '4000000106013', payment_session_status: 'succeeded', payment_id: '4000000106034', payment_status: 'succeeded', amount: '5.000', udf1: 'command-center-2027', signature: createHmac('sha256', 'k').update(msg).digest('hex') });
  assert.equal(paidId(q), '4000000106034');
});
test('no cookie, forged cookies and forged payments are refused', async () => {
  for (const p of ['/app', '/download', '/unlock']) assert.equal((await get(p)).status, 403);
  assert.equal((await get('/download', sign('401', 1, 'y'.repeat(40)))).status, 403);
  assert.equal((await get('/download', sign('401', 1, process.env.ACCESS_SECRET).replace('401', '402'))).status, 403);
  assert.equal((await get(back({}, 'wrong'))).status, 403);
  assert.equal((await get(back().replace('401', '402'))).status, 403);
});
test('failed, pending and other-product payments are refused', async () => {
  assert.equal((await get(back({ payment_status: 'failed' }))).status, 403);
  assert.equal((await get(back({ payment_session_status: 'in_progress', payment_id: '', payment_status: '' }))).status, 403);
  assert.equal((await get(back({ udf1: 'invoice-77' }))).status, 403);
});
test('a blocked (refunded) payment loses access', async () => {
  process.env.BLOCKED_PAYMENTS = '399, 401';
  assert.equal((await get(back())).status, 403); assert.equal((await get('/app', sign('401', 1, process.env.ACCESS_SECRET))).status, 403);
  delete process.env.BLOCKED_PAYMENTS;
});
test('/buy opens a Zoho checkout at the set price, and fails safely', async () => {
  const calls = [];
  globalThis.fetch = async (u, o) => { calls.push([u, o]); return Response.json(u.includes('/oauth/') ? { access_token: 't' } : { code: 0, payments_session: { access_key: 'abc' } }); };
  const r = await get('/buy'); assert.equal(r.status, 303); assert.equal(r.headers.get('location'), 'https://payments.zoho.com/hostedcheckout/abc');
  const b = JSON.parse(calls[1][1].body); assert.equal(b.amount, 30.84); assert.match(b.configurations.hosted_checkout_parameters.description, /\$29\.00 \+ \$1\.84 sales tax/); assert.equal(b.configurations.hosted_checkout_parameters.success_url, 'https://x.test/unlock');
  globalThis.fetch = async () => Response.json({ message: 'no' }); assert.equal((await get('/buy')).status, 503);
});
test('nothing opens when the settings are missing', async () => {
  const k = process.env.ZOHO_SIGNING_KEY; process.env.ZOHO_SIGNING_KEY = ''; assert.equal((await get(back({}, ''))).status, 503); process.env.ZOHO_SIGNING_KEY = k;
});
