// Paid access. /unlock checks a Stripe purchase and sets a signed cookie; /app serves the paid app to holders.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const COOKIE = 'cc_access';
const RECHECK_MS = 24 * 3600e3;            // ask Stripe again once a day, so refunds and cancellations take effect
const COOKIE_SECONDS = 400 * 24 * 3600;
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const env = k => process.env[k] || '';

const mac = (v, secret) => createHmac('sha256', secret).update(v).digest('base64url');
export const sign = (sid, at, secret) => `${sid}.${at}.${mac(`${sid}.${at}`, secret)}`;
export const verify = (value, secret) => {
  const [sid, at, sig, extra] = String(value || '').split('.');
  if (!sid || !at || !sig || extra !== undefined) return null;
  const want = Buffer.from(mac(`${sid}.${at}`, secret)), got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got) ? { sid, at: Number(at) } : null;
};

// 'ok' | 'no' | 'unknown' (Stripe could not be reached)
export const checkPurchase = async (sid, fetcher = fetch) => {
  if (!/^cs_(test|live)_[A-Za-z0-9]+$/.test(sid || '')) return 'no';
  let res;
  try {
    res = await fetcher(`https://api.stripe.com/v1/checkout/sessions/${sid}?expand[]=payment_intent.latest_charge&expand[]=subscription`,
      { headers: { Authorization: `Bearer ${env('STRIPE_SECRET_KEY')}` } });
  } catch { return 'unknown'; }
  if (res.status === 404 || res.status === 400) return 'no';
  if (!res.ok) return 'unknown';
  const s = await res.json();
  if (s.payment_link !== env('STRIPE_PAYMENT_LINK_ID')) return 'no';   // a payment for something else
  if (s.status !== 'complete' || !['paid', 'no_payment_required'].includes(s.payment_status)) return 'no';
  if (s.mode === 'subscription') return ['active', 'trialing', 'past_due'].includes(s.subscription?.status) ? 'ok' : 'no';
  const charge = s.payment_intent?.latest_charge;
  return charge && (charge.refunded || charge.disputed) ? 'no' : 'ok';
};

const cookieHeader = v => `${COOKIE}=${v}; Path=/; Max-Age=${COOKIE_SECONDS}; HttpOnly; Secure; SameSite=Lax`;
const readCookie = req => (req.headers.get('cookie') || '').split(/;\s*/).find(c => c.startsWith(COOKIE + '='))?.slice(COOKIE.length + 1);
const html = (body, status = 200, extra = {}) => new Response(body, { status, headers: {
  'content-type': 'text/html; charset=utf-8', 'cache-control': 'private, no-store', 'referrer-policy': 'no-referrer', 'x-robots-tag': 'noindex', ...extra } });

const page = (title, inner) => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0d0d0d;color:#f1f1f1;font:17px/1.55 system-ui,sans-serif;padding:20px;box-sizing:border-box}main{max-width:480px;width:100%;box-sizing:border-box;background:#1b1b1b;border:1px solid #3c3c3c;border-radius:18px;padding:26px}h1{margin:0 0 10px;font-size:28px;line-height:1.15}p{color:#cacaca}a.b,button{display:inline-block;font:inherit;font-weight:700;padding:12px 20px;border-radius:999px;border:0;background:#23b729;color:#041505;text-decoration:none;cursor:pointer;margin:4px 6px 4px 0}button{background:#333;color:#fff}input{width:100%;box-sizing:border-box;font:inherit;font-size:16px;color:inherit;padding:11px;border-radius:10px;border:1px solid #5b5b5b;background:#141414;margin:6px 0 10px}a{color:#c0c0c0}</style></head><body><main>${inner}</main></body></html>`;

const locked = () => page('Get access', `<h1>This page is for customers</h1><p>Bought it already? Open the access link you saved when you paid. It works on any device.</p><p><a class="b" href="/#buy">Get access</a> <a href="/demo/">See the demo</a></p>`);
const busy = () => page('Try again', `<h1>We couldn't check your purchase</h1><p>The payment service didn't answer. Your purchase is safe. Wait a minute, then reload this page.</p>`);
const welcome = link => page('You have access', `<h1>You're in. Save this link first.</h1><p>This is your personal access link. Bookmark it or email it to yourself: you'll need it on a new phone or computer. Anyone with the link can open the app, so keep it private.</p>
<input id="l" readonly aria-label="Your access link" value="${esc(link)}"><button id="c">Copy link</button><a class="b" href="/app">Open my dashboard</a>
<script>document.getElementById('c').onclick=async e=>{const i=document.getElementById('l');i.select();try{await navigator.clipboard.writeText(i.value)}catch(x){document.execCommand('copy')}e.target.textContent='Copied'}</script>`);

export default async req => {
  const url = new URL(req.url), secret = env('ACCESS_SECRET');
  if (secret.length < 32 || !env('STRIPE_SECRET_KEY') || !env('STRIPE_PAYMENT_LINK_ID')) return html(page('Not set up', '<h1>Access isn\'t set up yet</h1>'), 503);

  if (url.pathname === '/unlock') {
    const sid = url.searchParams.get('session_id');
    const r = await checkPurchase(sid);
    if (r === 'unknown') return html(busy(), 503);
    if (r === 'no') return html(locked(), 403);
    return html(welcome(`${url.origin}/unlock?session_id=${sid}`), 200, { 'set-cookie': cookieHeader(sign(sid, Date.now(), secret)) });
  }

  const held = verify(readCookie(req), secret);
  if (!held) return html(locked(), 403);
  const extra = {};
  if (Date.now() - held.at > RECHECK_MS) {
    const r = await checkPurchase(held.sid);
    if (r === 'no') return html(locked(), 403, { 'set-cookie': `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax` });
    if (r === 'ok') extra['set-cookie'] = cookieHeader(sign(held.sid, Date.now(), secret));
    // 'unknown': let a known customer in and check next time
  }
  return html(await readFile(process.env.APP_HTML || 'private/app.html', 'utf8'), 200, extra);
};

export const config = { path: ['/app', '/unlock'] };
