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
