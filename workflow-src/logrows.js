// One row for the incoming message, one for the bot's reply
const d = $('Build Reply').first().json;
return [
  { json: { timestamp: d.now, phone: d.phone, direction: 'in', text: d.text, message_sid: d.sid } },
  { json: { timestamp: d.now, phone: d.phone, direction: 'out', text: d.reply, message_sid: '' } },
];
