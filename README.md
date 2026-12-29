# 2027 Command Center

Sales page, live demo and paid access for the 2027 Command Center dashboard.

| Path | What it is |
| --- | --- |
| `site/index.html` | Sales page for ads |
| `site/config.js` | Payment link, price and contact email |
| `site/demo/` | Look-only demo with sample data: 12 resolutions, 14 plans, sales, money and more. No setup or editing |
| `netlify/functions/access.mjs` | Checks the Stripe purchase, then opens `/app` |
| `private/app.html` | The paid app. **Not in this repo while the repo is public** |

## Go live

1. **Make this repo private**, then add `private/app.html`. The build stops if that file is missing. Never add it while the repo is public, because old versions stay in the history.
2. **Stripe:** create a Payment Link. Under "After the payment", redirect to `https://YOUR-SITE/unlock?session_id={CHECKOUT_SESSION_ID}`.
3. **Netlify:** import this repo and add these environment variables:
   - `STRIPE_SECRET_KEY`: a restricted key with read access to Checkout Sessions, PaymentIntents, Charges and Subscriptions
   - `STRIPE_PAYMENT_LINK_ID`: the link's ID, starting with `plink_`
   - `ACCESS_SECRET`: a random string of 32 or more characters. Changing it later signs everyone out; their access links still work
4. **`site/config.js`:** fill in the payment link, price and contact email.
5. **Test in Stripe test mode first:** buy, open the app, refund, and confirm that the access link stops working. Then switch all the Stripe values to live.

One-time prices and subscriptions both work. A full refund, a dispute or a cancelled subscription ends access within a day.

## Limits

- Customer data lives in the customer's browser. There is no sync; the app has backup and restore.
- An access link opens the app for anyone who has it.
- If you add an ad pixel or analytics, update `site/privacy.html` first.

Run the access tests with `npm test`.
