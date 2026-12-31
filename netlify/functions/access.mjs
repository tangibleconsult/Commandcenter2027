// Paid access through Zoho Payments.
//   /buy       creates a checkout and sends the buyer to Zoho's payment page
//   /unlock    Zoho sends paid buyers here; the signature proves the payment, then they get their files
//   /download  the dashboard as one HTML file       /app  the same dashboard, online
import { createHmac, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const PRODUCT = 'command-center-2027';
const FILE = '2027-Command-Center.html';
const INSTALL = '<link rel="manifest" href="/app.webmanifest"><link rel="apple-touch-icon" href="/img/icon-180.png"><link rel="icon" href="/img/icon-192.png"><meta name="theme-color" content="#070a08">';   // lets people install it like an app
const COOKIE = 'cc_access';
const COOKIE_SECONDS = 400 * 24 * 3600;
const FIELDS = ['payments_session_id', 'payment_session_status', 'payment_id', 'payment_status', 'amount', 'udf1', 'udf2', 'udf3', 'udf4', 'udf5'];
const NEEDED = ['ACCESS_SECRET', 'PRICE', 'ZOHO_ACCOUNT_ID', 'ZOHO_CLIENT_ID', 'ZOHO_CLIENT_SECRET', 'ZOHO_REFRESH_TOKEN', 'ZOHO_SIGNING_KEY'];
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const env = k => process.env[k] || '';
// Sales tax is added to every purchase. TAX_RATE is a percent; 6.35 unless set otherwise.
export const totals = () => { const price = Math.round(Number(env('PRICE')) * 100), rate = env('TAX_RATE') === '' ? 6.35 : Number(env('TAX_RATE')), tax = Math.round(price * rate / 100); return { price: price / 100, tax: tax / 100, total: (price + tax) / 100 }; };
const base = () => env('ZOHO_PAYMENTS_BASE') || 'https://payments.zoho.com';
const same = (a, b) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };

const mac = (v, secret) => createHmac('sha256', secret).update(v).digest('base64url');
export const sign = (id, at, secret) => `${id}.${at}.${mac(`${id}.${at}`, secret)}`;
export const verify = (value, secret) => {
  const [id, at, sig, extra] = String(value || '').split('.');
  if (!id || !at || !sig || extra !== undefined) return null;
  return same(mac(`${id}.${at}`, secret), sig) ? id : null;
};
const blocked = id => env('BLOCKED_PAYMENTS').split(/[\s,]+/).includes(id);   // refunded or disputed payment IDs

// Zoho signs the values it adds to the return address. Returns the payment ID when they are genuine, paid and for this product.
export const paidId = q => {
  const v = FIELDS.map(k => q.get(k) || ''), want = createHmac('sha256', env('ZOHO_SIGNING_KEY')).update(v.join('.')).digest();
  const got = q.get('signature') || '';
  if (!same(want.toString('hex'), got.toLowerCase()) && !same(want.toString('base64'), got)) return null;
  const id = q.get('payment_id') || '';
  return q.get('payment_session_status') === 'succeeded' && q.get('payment_status') === 'succeeded' && q.get('udf1') === PRODUCT && /^\w+$/.test(id) && !blocked(id) ? id : null;
};

let token = { v: '', until: 0 };
const accessToken = async () => {
  if (Date.now() < token.until) return token.v;
  const r = await fetch(`${env('ZOHO_ACCOUNTS_BASE') || 'https://accounts.zoho.com'}/oauth/v2/token`, { method: 'POST', body: new URLSearchParams({
    grant_type: 'refresh_token', refresh_token: env('ZOHO_REFRESH_TOKEN'), client_id: env('ZOHO_CLIENT_ID'), client_secret: env('ZOHO_CLIENT_SECRET') }) });
  const j = await r.json();
  if (!j.access_token) throw new Error('Zoho sign-in failed: ' + (j.error || r.status));
  token = { v: j.access_token, until: Date.now() + 50 * 60e3 };
  return token.v;
};
const checkoutUrl = async origin => {
  const t = totals();
  const r = await fetch(`${base()}/api/v1/paymentsessions?account_id=${encodeURIComponent(env('ZOHO_ACCOUNT_ID'))}`, {
    method: 'POST', headers: { Authorization: 'Zoho-oauthtoken ' + await accessToken(), 'content-type': 'application/json' },
    body: JSON.stringify({ amount: t.total, currency: 'USD', configurations: { allowed_payment_methods: ['card'], hosted_checkout_parameters: {
      description: `2027 Command Center $${t.price.toFixed(2)} + $${t.tax.toFixed(2)} sales tax`, success_url: `${origin}/unlock`, failure_url: `${origin}/?payment=failed#buy`, udf1: PRODUCT } } }) });
  const j = await r.json(), key = j.payments_session?.access_key;
  if (!key) throw new Error('Zoho checkout failed: ' + (j.message || r.status));
  return `${base()}/hostedcheckout/${encodeURIComponent(key)}`;
};

const cookieHeader = v => `${COOKIE}=${v}; Path=/; Max-Age=${COOKIE_SECONDS}; HttpOnly; Secure; SameSite=Lax`;
const readCookie = req => (req.headers.get('cookie') || '').split(/;\s*/).find(c => c.startsWith(COOKIE + '='))?.slice(COOKIE.length + 1);
const html = (body, status = 200, extra = {}) => new Response(body, { status, headers: {
  'content-type': 'text/html; charset=utf-8', 'cache-control': 'private, no-store', 'referrer-policy': 'no-referrer', 'x-robots-tag': 'noindex', ...extra } });

const page = (title, inner) => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0d0d0d;color:#f1f1f1;font:17px/1.55 system-ui,sans-serif;padding:20px;box-sizing:border-box}main{max-width:480px;width:100%;box-sizing:border-box;background:#1b1b1b;border:1px solid #3c3c3c;border-radius:18px;padding:26px}h1{margin:0 0 10px;font-size:28px;line-height:1.15}h2{font-size:19px;margin:22px 0 0}p{color:#cacaca}a.b,button{display:inline-block;font:inherit;font-weight:700;padding:12px 20px;border-radius:999px;border:0;background:#23b729;color:#041505;text-decoration:none;cursor:pointer;margin:4px 6px 4px 0}button{background:#333;color:#fff}input{width:100%;box-sizing:border-box;font:inherit;font-size:16px;color:inherit;padding:11px;border-radius:10px;border:1px solid #5b5b5b;background:#141414;margin:6px 0 10px}a{color:#c0c0c0}</style></head><body><main>${inner}</main></body></html>`;

const locked = () => page('Get access', `<h1>This page is for customers</h1><p>Bought it already? Open the access link you saved when you paid. It works on any device.</p><p><a class="b" href="/#buy">Get access</a> <a href="/demo/">See the demo</a></p>`);
const busy = () => page('Try again', `<h1>Checkout isn't answering</h1><p>You haven't been charged. Wait a minute, then try again.</p><p><a class="b" href="/buy">Try again</a></p>`);
const welcome = link => page('Your dashboard is ready', `<h1>Thank you. Here's your dashboard.</h1>
<p><a class="b" href="/app">Open my dashboard</a> <a href="/download">Download the file</a></p>
<p><b>Phone:</b> open it, then choose "Add to Home Screen" in your browser's menu. It gets its own icon, like an app.</p>
<p><b>Computer:</b> open it in Chrome or Edge and choose "Install" in the browser's menu, or just bookmark it.</p>
<p><b>Prefer a file?</b> Download it and double-click it. It also works in Claude: attach it to a chat and write "Publish this file as an artifact, exactly as it is."</p>
<p>Pick one place to use it. What you type stays there and doesn't sync to your other devices.</p>
<h2>Save this link</h2><p>It's how you get back in or download again. Anyone with the link can open the app, so keep it private.</p>
<input id="l" readonly aria-label="Your access link" value="${esc(link)}"><button id="c">Copy link</button>
<script>document.getElementById('c').onclick=async e=>{const i=document.getElementById('l');i.select();try{await navigator.clipboard.writeText(i.value)}catch(x){document.execCommand('copy')}e.target.textContent='Copied'}</script>`);

export default async req => {
  const url = new URL(req.url), secret = env('ACCESS_SECRET');
  if (secret.length < 32 || NEEDED.some(k => !env(k)) || !(totals().total > 0)) return html(page('Not set up', '<h1>Checkout isn\'t set up yet</h1>'), 503);

  if (url.pathname === '/buy') {
    try { return new Response(null, { status: 303, headers: { location: await checkoutUrl(url.origin), 'cache-control': 'no-store' } }); }
    catch (e) { console.error(e.message); return html(busy(), 503); }
  }
  if (url.pathname === '/unlock') {
    const id = paidId(url.searchParams);
    if (!id) return html(locked(), 403);
    const q = new URLSearchParams([...FIELDS, 'signature'].filter(k => url.searchParams.get(k)).map(k => [k, url.searchParams.get(k)]));
    return html(welcome(`${url.origin}/unlock?${q}`), 200, { 'set-cookie': cookieHeader(sign(id, Date.now(), secret)) });
  }
  const id = verify(readCookie(req), secret);
  if (!id || blocked(id)) return html(locked(), 403);
  const file = await readFile(process.env.APP_HTML || 'private/app.html', 'utf8');
  if (url.pathname === '/download') return html(file, 200, { 'content-disposition': `attachment; filename="${FILE}"` });
  return html(file.replace('</title>', '</title>' + INSTALL), 200);
};

export const config = { path: ['/buy', '/unlock', '/download', '/app'] };
