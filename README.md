# 2027 Command Center

Landing page, live demo and paid download for the 2027 Command Center dashboard.

| Path | What it is |
| --- | --- |
| `site/index.html` | Landing page for ads |
| `site/config.js` | Checkout link, price and contact email |
| `site/demo/` | Look-only demo with sample data |
| `netlify/functions/access.mjs` | `/buy` opens Zoho checkout, `/unlock` checks the payment, `/download` gives the file, `/app` opens it online |
| `private/app.html` | The paid dashboard. **Not in this repo while the repo is public** |

## Go live

1. **Make this repo private**, then add `private/app.html`. The build stops if that file is missing. Never add it while the repo is public, because old versions stay in the history.
2. **Netlify:** import this repo.
3. **Zoho Payments** (US account, one-time card payments):
   - Settings > Developer Space: create a signing key
   - api-console.zoho.com: add an Organization client, then get a refresh token with the scope `ZohoPay.payments.CREATE`
4. **Netlify > Environment variables:**

   | Name | Value |
   | --- | --- |
   | `PRICE` | Dollars before tax, for example `29` |
   | `TAX_RATE` | Optional. Sales tax percent added to every purchase; `6.35` if left out |
   | `ZOHO_ACCOUNT_ID` | Zoho Payments account ID |
   | `ZOHO_CLIENT_ID`, `ZOHO_CLIENT_SECRET`, `ZOHO_REFRESH_TOKEN` | From step 3 |
   | `ZOHO_SIGNING_KEY` | From step 3 |
   | `ACCESS_SECRET` | A random string of 32 or more characters |

5. **`site/config.js`:** set `checkoutUrl` to `/buy`, and fill in the price and contact email.
6. **Test with a real card at a $1 price:** buy, download, open the saved link, then refund yourself. Set the real price in both places, and update the total in `priceNote`.

## Limits

- Refunds don't end access by themselves. Add the Zoho payment ID to `BLOCKED_PAYMENTS` (comma separated) in Netlify and redeploy.
- A buyer keeps any file they already downloaded.
- Customer data lives in the customer's browser. There is no sync; the app has backup and restore.
- If you add an ad pixel or analytics, update `site/privacy.html` first.

Run the tests with `npm test`.
