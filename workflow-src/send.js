// Send the reply through the same provider the message came from.
// Keys come from the environment, never from the workflow file.
const d = $('Build Reply').first().json;

const request = (() => {
  if (d.provider === 'vonage') {
    const key = $env.VONAGE_API_KEY;
    const secret = $env.VONAGE_API_SECRET;
    if (!key || !secret) return { error: 'VONAGE_API_KEY or VONAGE_API_SECRET is not set' };
    return {
      method: 'POST',
      // Sandbox endpoint; for a real Vonage WhatsApp number use https://api.nexmo.com/v1/messages
      url: $env.VONAGE_MESSAGES_URL || 'https://messages-sandbox.nexmo.com/v1/messages',
      headers: { Authorization: 'Basic ' + (typeof Buffer !== 'undefined' ? Buffer.from(`${key}:${secret}`).toString('base64') : btoa(`${key}:${secret}`)) },
      body: {
        channel: 'whatsapp',
        message_type: 'text',
        from: d.botNumber || $env.VONAGE_SANDBOX_NUMBER || '14157386102',
        to: d.waId,
        text: d.reply,
      },
    };
  }
  if (d.provider === 'meta') {
    const token = $env.META_WA_TOKEN;
    const phoneNumberId = $env.META_PHONE_NUMBER_ID;
    if (!token || !phoneNumberId) return { error: 'META_WA_TOKEN or META_PHONE_NUMBER_ID is not set' };
    return {
      method: 'POST',
      url: `https://graph.facebook.com/${$env.META_GRAPH_VERSION || 'v23.0'}/${phoneNumberId}/messages`,
      headers: { Authorization: `Bearer ${token}` },
      body: { messaging_product: 'whatsapp', to: d.waId, type: 'text', text: { body: d.reply, preview_url: true } },
    };
  }
  if (d.provider === 'telegram') {
    const token = $env.TELEGRAM_BOT_TOKEN;
    if (!token) return { error: 'TELEGRAM_BOT_TOKEN is not set' };
    return {
      method: 'POST',
      url: `https://api.telegram.org/bot${token}/sendMessage`,
      body: { chat_id: d.waId, text: d.reply },
    };
  }
  return { error: `Unknown provider "${d.provider}"` };
})();

if (request.error) return [{ json: { sent: false, provider: d.provider, error: request.error } }];

// Up to 3 tries: home internet / tunnels drop connections now and then (ECONNRESET).
// Only network errors and 5xx/429 are retried; a 4xx (bad token, bad chat) fails at once.
let lastErr;
for (let attempt = 1; attempt <= 3; attempt++) {
  try {
    const res = await this.helpers.httpRequest({ ...request, json: true, timeout: 10000 });
    return [{ json: { sent: true, provider: d.provider, attempt, messageId: res.message_uuid || res.messages?.[0]?.id || String(res.result?.message_id || '') } }];
  } catch (e) {
    lastErr = e;
    const status = e.httpCode || e.response?.status || e.cause?.response?.status || 0;
    const retryable = !status || Number(status) >= 500 || Number(status) === 429;
    if (!retryable || attempt === 3) break;
    await new Promise((r) => setTimeout(r, 1000 * attempt));
  }
}
// Keep going so the CRM is still updated; the error is visible in this node's output.
const detail = lastErr.response?.body || lastErr.cause?.response?.data || lastErr.description || '';
return [{ json: { sent: false, provider: d.provider, error: String(lastErr.message || lastErr), detail: JSON.stringify(detail).slice(0, 500) } }];
