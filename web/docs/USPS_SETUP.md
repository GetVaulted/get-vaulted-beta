# USPS direct labels — setup

Get Vaulted can buy USPS labels directly instead of through Shippo. The USPS connection code lives in
`src/lib/usps/`. Nothing buys labels from USPS until the cutover switch (a later change) is turned on;
this document covers getting the account and settings ready.

## 1. USPS side (once)

1. Create or sign in to a **USPS Business Account** at the USPS Customer Onboarding Portal (COP).
2. Enroll in **USPS Ship** (outbound labels) and set up an **Enterprise Payment Account (EPS)** that postage is charged to.
3. In COP → **My Apps**, create an app. Copy its **Consumer Key** and **Consumer Secret**.
4. Ask USPS (via the "Email Us" API support form) to enable the **Labels API** for the app. USPS says it
   "requires additional approval and configuration". Ask for access to the testing environment too.
5. Note your **CRID** (customer registration ID) and your **MID** (mailer ID) for labels.

## 2. Netlify settings

Add these under Site configuration → Environment variables (never paste them into chat or commit them):

| Name | Value |
| --- | --- |
| `USPS_CLIENT_ID` | Consumer Key |
| `USPS_CLIENT_SECRET` | Consumer Secret |
| `USPS_CRID` | Customer Registration ID |
| `USPS_MID` | Mailer ID |
| `USPS_EPS_ACCOUNT_NUMBER` | Enterprise Payment account number |
| `USPS_MANIFEST_MID` | optional, defaults to `USPS_MID` |
| `USPS_API_BASE` | optional: `https://apis.usps.com` (default, live) or `https://apis-tem.usps.com` (test) |
| `USPS_PRICE_TYPE` | optional: `COMMERCIAL` (default), `CONTRACT` or `RETAIL` |

Start with `USPS_API_BASE=https://apis-tem.usps.com` so nothing real is bought while testing.

## 3. Check it

Admin → Settings → **Check USPS connection**. It confirms the settings are present, that USPS accepts the
client ID/secret, and that the payment account is authorized for labels. It buys nothing and shows no secrets.

## Turning USPS labels on (Admin → Settings → "Buy shipping labels from USPS")

The switch is **off** by default, so labels keep coming from Shippo. When it is on, a seller's "Create label"
buys a USPS Ground Advantage label directly. Get Vaulted pays the postage and nothing is charged back to the
seller. The label PDF is stored in the `UspsLabelFile` table and printed from
`/api/labels/usps/<long random token>`.

Before turning it on: the "Check USPS connection" button must pass, and the rest of the USPS cutover (live-show
labels, USPS tracking updates, Get Vaulted keeping the buyer shipping charge) must be in place.

## Tracking updates

Labels bought from USPS are checked by `netlify/functions/usps-tracking-cron.ts` every 15 minutes
(`POST /api/cron/usps-tracking`, protected by `CRON_SECRET`). Each run looks up a small batch, oldest-checked
first, and moves the order along (shipped, in transit, out for delivery, delivered) exactly like the Shippo
webhook does. New USPS apps only get a small number of tracking lookups per hour, so the batch defaults to
12 per run; ask USPS (the "Email Us" request) to raise the quota, then set `USPS_TRACKING_MAX_PER_RUN`.

## Live-show labels

With the USPS switch on, live-show bundle labels (every package) and the extra Surprise Set labels are bought from
USPS too. Get Vaulted pays the postage, nothing is charged back to the seller, and no label-finance ledger row is
written. Orders in one bundle share one tracking number, so the tracking sync updates all of them together.
Extra packages have no order of their own, so they are not polled.


## Address checks

Once "Buy shipping labels from USPS" is on, addresses are checked with USPS when they are saved
(shipping and ship-from addresses, seller setup). People type the full address; USPS fixes the ZIP,
street suffix and similar, and rejects an address it cannot find or one that is missing an
apartment/unit number. This uses the same USPS keys and is free. If USPS is slow or rate-limited the
address is saved as "not verified" instead of blocking the person. There is no type-ahead: the
Shippo autocomplete turns off at the same moment (older app versions just show a plain form).
