import { schedule } from '@netlify/functions';

/**
 * Once a day (09:15 UTC): ask the Next.js API to re-price Vault cards whose value is a week old.
 * Requires Netlify env: CRON_SECRET, and SITE_URL or URL. Daily, not per-minute, so it costs almost no credits.
 */
export const handler = schedule('15 9 * * *', async () => {
  const secret = process.env.CRON_SECRET?.trim();
  const site =
    process.env.URL?.trim().replace(/\/+$/, '') ||
    process.env.SITE_URL?.trim().replace(/\/+$/, '') ||
    process.env.DEPLOY_PRIME_URL?.trim().replace(/\/+$/, '') ||
    '';

  if (!secret) {
    console.error('[vault-value-refresh-cron] CRON_SECRET missing');
    return { statusCode: 503, body: 'CRON_SECRET missing' };
  }
  if (!site) {
    console.error('[vault-value-refresh-cron] SITE_URL/URL missing');
    return { statusCode: 503, body: 'SITE_URL missing' };
  }

  try {
    const res = await fetch(`${site}/api/cron/vault-value-refresh`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${secret}`, Accept: 'application/json' },
    });
    const text = await res.text();
    if (!res.ok) {
      console.error('[vault-value-refresh-cron] upstream failed', res.status, text.slice(0, 300));
      return { statusCode: res.status, body: text.slice(0, 500) };
    }
    console.info('[vault-value-refresh-cron] ok', text.slice(0, 300));
    return { statusCode: 200, body: text };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error('[vault-value-refresh-cron] fetch failed', msg);
    return { statusCode: 500, body: msg };
  }
});
