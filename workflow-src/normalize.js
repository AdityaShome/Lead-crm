// Turns an incoming chat webhook into one clean message.
// Supports three providers on the same URL:
//   - Telegram Bot API: body.update_id + body.message (checked against TELEGRAM_SECRET)
//   - Vonage Messages API (sandbox): flat JSON with message_uuid / channel / message_type
//   - Meta WhatsApp Cloud API:        body.entry[0].changes[0].value.messages[0]
// Delivery/read status events have no message and are skipped.
const input = $input.first().json;
const body = input.body || {};
const now = $now.setZone('Asia/Kolkata').toISO({ suppressMilliseconds: true });
const MEDIA = ['image', 'audio', 'video', 'file', 'document', 'sticker', 'location', 'contacts', 'vcard', 'reaction'];
const empty = { provider: '', phone: '', waId: '', botNumber: '', name: '', text: '', hasMedia: false, isEmpty: true, sid: '', now };

let m = null;

if (body.update_id !== undefined) {
  // ---- Telegram ----
  // Telegram sends our secret back in a header, so fake requests to this URL are ignored.
  const secret = (input.headers || {})['x-telegram-bot-api-secret-token'];
  const msg = body.message || body.edited_message;
  if (msg && msg.chat && (!$env.TELEGRAM_SECRET || secret === $env.TELEGRAM_SECRET)) {
    let text = msg.text || msg.caption || '';
    // /start (the START button, shown again after "Clear history") or /new = start a fresh enquiry
    const restart = /^\/(start|new|restart)\b/i.test(text);
    if (restart) text = 'Hi';
    const MEDIA_TG = ['photo', 'video', 'audio', 'voice', 'document', 'sticker', 'location', 'contact', 'animation', 'video_note'];
    m = {
      provider: 'telegram',
      waId: String(msg.chat.id),
      botNumber: '',
      name: [msg.from?.first_name, msg.from?.last_name].filter(Boolean).join(' '),
      text,
      hasMedia: MEDIA_TG.some((k) => msg[k] !== undefined),
      sid: 'tg-' + body.update_id,
      restart,
    };
  }
} else if (body.message_uuid && body.channel === 'whatsapp' && body.message_type) {
  // ---- Vonage ----
  let text = '';
  if (body.message_type === 'text') text = body.text || '';
  else if (body.message_type === 'reply') text = body.reply?.title || '';
  m = {
    provider: 'vonage',
    waId: String(body.from || ''),
    botNumber: String(body.to || ''),
    name: body.profile?.name || '',
    text,
    hasMedia: MEDIA.includes(body.message_type),
    sid: body.message_uuid,
  };
} else if (body.entry) {
  // ---- Meta ----
  const value = body.entry?.[0]?.changes?.[0]?.value || {};
  const msg = value.messages?.[0];
  if (msg) {
    let text = '';
    if (msg.type === 'text') text = msg.text?.body || '';
    else if (msg.type === 'button') text = msg.button?.text || '';
    else if (msg.type === 'interactive') text = msg.interactive?.button_reply?.title || msg.interactive?.list_reply?.title || '';
    m = {
      provider: 'meta',
      waId: String(msg.from || ''),
      botNumber: value.metadata?.phone_number_id || '',
      name: value.contacts?.[0]?.profile?.name || '',
      text,
      hasMedia: MEDIA.includes(msg.type),
      sid: msg.id || '',
    };
  }
}

if (!m) return [{ json: empty }];

const text = String(m.text || '').trim();
return [{
  json: {
    ...m,
    // CRM key: Telegram has no phone number, so tg:<chat id>; WhatsApp uses the phone, +9193...
    phone: m.provider === 'telegram' ? 'tg:' + m.waId : '+' + m.waId.replace(/\D/g, ''),
    text,
    isEmpty: text.length === 0,
    now,
  },
}];
