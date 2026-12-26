// Builds exports/lead-crm-workflow.json from the Code node sources in this folder.
// Usage (from the project root): node workflow-src/gen.js
// Credential ids come from the local n8n database; they are references, not secrets.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'exports', 'lead-crm-workflow.json');
const SHEET_URL = 'https://docs.google.com/spreadsheets/d/1_PN3RThNPhGVqcObYXAw-HJedD8LOQ3abE98RjDBNOo/edit';
const BRAND = 'Pehla Ghar Realty';

const credOf = (type) => {
  const db = path.join(ROOT, 'n8n_data', 'database.sqlite');
  const row = execSync(`sqlite3 "${db}" "select id||'|'||name from credentials_entity where type='${type}' order by updatedAt desc limit 1;"`)
    .toString().trim();
  if (!row) throw new Error(`No n8n credential of type ${type}. Create it in n8n first.`);
  const [id, ...name] = row.split('|');
  return { [type]: { id, name: name.join('|') } };
};
const CRED = {
  sheets: credOf('googleSheetsOAuth2Api'),
  calendar: credOf('googleCalendarOAuth2Api'),
};

const code = (f) => fs.readFileSync(path.join(__dirname, f), 'utf8');
const id = () => crypto.randomUUID();
const doc = { __rl: true, mode: 'url', value: SHEET_URL };
const tab = (name) => ({ __rl: true, mode: 'name', value: name });

const codeNode = (name, file, pos, extra = {}) => ({
  id: id(), name, type: 'n8n-nodes-base.code', typeVersion: 2, position: pos,
  parameters: { jsCode: code(file) }, ...extra,
});
const ifNode = (name, expr, pos) => ({
  id: id(), name, type: 'n8n-nodes-base.if', typeVersion: 2.2, position: pos,
  parameters: {
    conditions: {
      options: { caseSensitive: true, leftValue: '', typeValidation: 'loose', version: 2 },
      conditions: [{
        id: id(), leftValue: expr, rightValue: '',
        operator: { type: 'boolean', operation: 'true', singleValue: true },
      }],
      combinator: 'and',
    },
    looseTypeValidation: true,
    options: {},
  },
});

const LEAD_COLS = ['phone', 'name', 'first_message', 'stage', 'need', 'budget', 'last_reply',
  'booking_time', 'meeting_link', 'message_count', 'created_at', 'updated_at'];
const LEAD_MAP = {
  phone: 'phone', name: 'name', first_message: 'firstMessage', stage: 'stage', need: 'need',
  budget: 'budget', last_reply: 'text', booking_time: 'bookingTime', meeting_link: 'meetingLink',
  message_count: 'count', created_at: 'createdAt', updated_at: 'now',
};

const nodes = [
  {
    id: id(), name: 'Chat In (Telegram / WhatsApp)', type: 'n8n-nodes-base.webhook', typeVersion: 2, position: [0, 300],
    webhookId: 'a1f0c3d2-5b6e-4f70-8a91-b2c3d4e5f601', // fixed so the webhook URL never changes
    parameters: { httpMethod: 'POST', path: 'chat', responseMode: 'responseNode', options: {} },
  },
  codeNode('Normalize Message', 'normalize.js', [220, 300]),
  {
    id: id(), name: 'Meta Verify', type: 'n8n-nodes-base.webhook', typeVersion: 2, position: [0, 760],
    webhookId: 'b2e1d4c3-6c7f-4a81-9ba2-c3d4e5f60712',
    parameters: { httpMethod: 'GET', path: 'chat', responseMode: 'responseNode', options: {} },
  },
  codeNode('Check Verify Token', 'verify.js', [220, 760]),
  {
    id: id(), name: 'Verify Reply', type: 'n8n-nodes-base.respondToWebhook', typeVersion: 1.1,
    position: [440, 760],
    parameters: { respondWith: 'text', responseBody: '={{ $json.body }}', options: {} },
  },
  codeNode('Check Duplicate', 'dedupe.js', [440, 300]),
  {
    // Answer Meta immediately with 200; the reply is sent separately through the Graph API.
    id: id(), name: 'Ack Webhook', type: 'n8n-nodes-base.respondToWebhook', typeVersion: 1.1,
    position: [660, 300],
    parameters: { respondWith: 'text', responseBody: 'EVENT_RECEIVED', options: {} },
  },
  ifNode('Duplicate or Invalid?', '={{ $json.skip }}', [880, 300]),
  {
    id: id(), name: 'Find Lead', type: 'n8n-nodes-base.googleSheets', typeVersion: 4.5,
    position: [1100, 400], alwaysOutputData: true, credentials: CRED.sheets,
    parameters: {
      operation: 'read', documentId: doc, sheetName: tab('Leads'),
      filtersUI: { values: [{ lookupColumn: 'phone', lookupValue: '={{ $json.phone }}' }] },
      options: {},
    },
  },
  codeNode('Load Lead State', 'load.js', [1320, 400]),
  codeNode('AI Extract Intent', 'ai.js', [1540, 400], { onError: 'continueRegularOutput' }),
  codeNode('Decide Stage', 'decide.js', [1760, 400]),
  ifNode('Is New Booking?', '={{ $json.bookNow }}', [1980, 400]),
  {
    id: id(), name: 'Create Meet Event', type: 'n8n-nodes-base.googleCalendar', typeVersion: 1.3,
    position: [2200, 260], onError: 'continueRegularOutput', credentials: CRED.calendar,
    parameters: {
      calendar: { __rl: true, mode: 'list', value: 'primary', cachedResultName: 'Primary calendar' },
      start: '={{ $json.startIso }}',
      end: '={{ $json.endIso }}',
      additionalFields: {
        summary: `=${BRAND}: property call with {{ $json.name || $json.phone }}`,
        description: '=Need: {{ $json.need }}\nBudget: {{ $json.budget }}\nPhone: {{ $json.phone }}',
        conferenceDataUi: { conferenceDataValues: { conferenceSolution: 'hangoutsMeet' } },
      },
    },
  },
  ifNode('Is Reschedule?', '={{ $json.reschedule }}', [2200, 560]),
  {
    // Moves the existing event (same Meet link) when a Booked lead asks for another time.
    id: id(), name: 'Update Meet Event', type: 'n8n-nodes-base.googleCalendar', typeVersion: 1.3,
    position: [2420, 560], onError: 'continueRegularOutput', credentials: CRED.calendar,
    parameters: {
      operation: 'update',
      calendar: { __rl: true, mode: 'list', value: 'primary', cachedResultName: 'Primary calendar' },
      eventId: '={{ $json.eventId }}',
      useDefaultReminders: true,
      updateFields: { start: '={{ $json.startIso }}', end: '={{ $json.endIso }}' },
    },
  },
  codeNode('Build Reply', 'build.js', [2640, 400]),
  codeNode('Send Reply', 'send.js', [2860, 400], { onError: 'continueRegularOutput' }),
  {
    id: id(), name: 'Upsert Lead', type: 'n8n-nodes-base.googleSheets', typeVersion: 4.5,
    position: [3080, 400], credentials: CRED.sheets,
    retryOnFail: true, maxTries: 2, waitBetweenTries: 1000,
    parameters: {
      operation: 'appendOrUpdate', documentId: doc, sheetName: tab('Leads'),
      columns: {
        mappingMode: 'defineBelow',
        value: Object.fromEntries(LEAD_COLS.map((c) => [c, `={{ $('Build Reply').item.json.${LEAD_MAP[c]} }}`])),
        matchingColumns: ['phone'],
        schema: LEAD_COLS.map((c) => ({
          id: c, displayName: c, required: false, defaultMatch: false, display: true,
          type: 'string', canBeUsedToMatch: true, removed: false,
        })),
      },
      options: { cellFormat: 'RAW' },
    },
  },
  codeNode('Prepare Log Rows', 'logrows.js', [3300, 400]),
  {
    id: id(), name: 'Log Messages', type: 'n8n-nodes-base.googleSheets', typeVersion: 4.5,
    position: [3520, 400], credentials: CRED.sheets, onError: 'continueRegularOutput',
    parameters: {
      operation: 'append', documentId: doc, sheetName: tab('Messages'),
      columns: { mappingMode: 'autoMapInputData', value: {}, matchingColumns: [], schema: [] },
      options: { cellFormat: 'RAW' },
    },
  },
];

const sticky = (name, content, pos, w, h, color) => ({
  id: id(), name, type: 'n8n-nodes-base.stickyNote', typeVersion: 1, position: pos,
  parameters: { content, width: w, height: h, color },
});
nodes.push(
  sticky('Note: Meta verify', '## Webhook check (once)\nMeta sends a GET with hub.challenge when you save the Callback URL; we echo it back if the verify token matches.', [-60, 600], 700, 300, 6),
  sticky('Note: Input', '## 1. Input\nOne webhook for Telegram (live demo) and WhatsApp (Meta Cloud API; replies need a verified Meta business) → clean the message → skip repeats → answer at once (200). Enquiry no.: a closed chat or /start opens a new row (#2, #3).', [-60, 40], 1080, 480, 7),
  sticky('Note: Lookup + AI', '## 2. Lead lookup + AI\nFind the lead by contact + enquiry no. (empty = new lead), load its state + last bot message, ask the AI (OpenRouter, 22 s hard deadline) with the last 6 turns of the chat for intent / need / budget / time + a reply draft.', [1040, 160], 640, 420, 5),
  sticky('Note: Stage rule', '## 3. Stage rule (code decides)\nNew = first message\nEngaged = later reply sharing locality / BHK / budget\nBooked = explicit booking, or "yes" after an offer\nForward only. Booked + new time = reschedule. Keyword fallback if the AI fails.', [1700, 120], 440, 640, 3),
  sticky('Note: Booking + reply + CRM', `## 4. Booking, reply, CRM\nFirst booking → Google Calendar event with Meet link; a Booked lead asking for another time → the same event is moved (same link). Send the reply via the same channel it came from (3 tries on network errors), then upsert the lead (one row per enquiry) and log both messages. Booked leads get "anything else?"; a short no closes the chat. (${BRAND} is a made-up demo brand.)`, [2160, 40], 1480, 720, 4),
);

// ---- Readable JSON: JSON has no comments, so every node gets a "notes" field
// (a real n8n field, shown in the node's Settings → Notes) naming its section,
// and nodes are written in section order, each section's sticky note first.
const S1 = 'SECTION 1 - INPUT';
const S2 = 'SECTION 2 - LEAD LOOKUP + AI';
const S3 = 'SECTION 3 - STAGE RULE (code decides)';
const S4 = 'SECTION 4 - BOOKING, REPLY, CRM';
const S5 = 'SECTION 5 - WHATSAPP WEBHOOK CHECK (Meta, one time)';
const LAYOUT = [
  ['Note: Input', S1, 'Section header (sticky note).'],
  ['Chat In (Telegram / WhatsApp)', S1, 'Webhook: every Telegram / WhatsApp message arrives here (POST /webhook/chat).'],
  ['Normalize Message', S1, 'Turns Telegram or WhatsApp JSON into one clean message: provider, phone, name, text, media, id.'],
  ['Check Duplicate', S1, 'Skips a message id seen before (no duplicate rows); works out the enquiry number (#2, #3).'],
  ['Ack Webhook', S1, 'Answers 200 at once so Telegram / Meta do not time out and resend.'],
  ['Duplicate or Invalid?', S1, 'Duplicate or no sender -> stop. Otherwise continue.'],
  ['Note: Lookup + AI', S2, 'Section header (sticky note).'],
  ['Find Lead', S2, 'Google Sheets read: the lead row for this contact (empty = new lead).'],
  ['Load Lead State', S2, 'Merges the message with the CRM row + the last 6 chat turns; builds the AI prompt.'],
  ['AI Extract Intent', S2, 'THE ONLY AI CALL: OpenRouter free models, 22 s deadline -> intent, need, budget, time, reply.'],
  ['Note: Stage rule', S3, 'Section header (sticky note).'],
  ['Decide Stage', S3, 'Stage rule: New -> Engaged -> Booked, forward only. AI proposes, code decides; keyword fallback.'],
  ['Is New Booking?', S3, 'True only when the lead JUST became Booked -> one calendar event, no double booking.'],
  ['Note: Booking + reply + CRM', S4, 'Section header (sticky note).'],
  ['Create Meet Event', S4, 'Google Calendar event with a Meet link (first booking only).'],
  ['Is Reschedule?', S4, 'True when a Booked lead asked for a different time (and we saved its event id).'],
  ['Update Meet Event', S4, 'Moves the existing Calendar event to the new time; the Meet link stays the same.'],
  ['Build Reply', S4, 'Final reply text (booking confirmation + "anything else?"); saves the chat memory + Calendar event id.'],
  ['Send Reply', S4, 'Sends the reply back on Telegram / WhatsApp; 3 tries on network errors.'],
  ['Upsert Lead', S4, 'Google Sheets append-or-update matched on phone: one row per enquiry.'],
  ['Prepare Log Rows', S4, 'Builds 2 log rows: the message in and the reply out.'],
  ['Log Messages', S4, 'Google Sheets append to the Messages tab (full chat history).'],
  ['Note: Meta verify', S5, 'Section header (sticky note).'],
  ['Meta Verify', S5, 'WhatsApp only: Meta sends a GET with a challenge when the webhook URL is saved.'],
  ['Check Verify Token', S5, 'Checks the verify token matches.'],
  ['Verify Reply', S5, 'Echoes the challenge back to Meta.'],
];
const order = new Map(LAYOUT.map(([name], i) => [name, i]));
for (const n of nodes) {
  const row = LAYOUT.find(([name]) => name === n.name);
  if (!row) throw new Error('No section for node: ' + n.name);
  n.notes = `[${row[1]}] ${row[2]}`;
}
nodes.sort((a, b) => order.get(a.name) - order.get(b.name));

const c = (node) => ({ node, type: 'main', index: 0 });
const connections = {
  'Chat In (Telegram / WhatsApp)': { main: [[c('Normalize Message')]] },
  'Normalize Message': { main: [[c('Check Duplicate')]] },
  'Check Duplicate': { main: [[c('Ack Webhook')]] },
  'Ack Webhook': { main: [[c('Duplicate or Invalid?')]] },
  'Meta Verify': { main: [[c('Check Verify Token')]] },
  'Check Verify Token': { main: [[c('Verify Reply')]] },
  'Duplicate or Invalid?': { main: [[], [c('Find Lead')]] },
  'Find Lead': { main: [[c('Load Lead State')]] },
  'Load Lead State': { main: [[c('AI Extract Intent')]] },
  'AI Extract Intent': { main: [[c('Decide Stage')]] },
  'Decide Stage': { main: [[c('Is New Booking?')]] },
  'Is New Booking?': { main: [[c('Create Meet Event')], [c('Is Reschedule?')]] },
  'Is Reschedule?': { main: [[c('Update Meet Event')], [c('Build Reply')]] },
  'Update Meet Event': { main: [[c('Build Reply')]] },
  'Create Meet Event': { main: [[c('Build Reply')]] },
  'Build Reply': { main: [[c('Send Reply')]] },
  'Send Reply': { main: [[c('Upsert Lead')]] },
  'Upsert Lead': { main: [[c('Prepare Log Rows')]] },
  'Prepare Log Rows': { main: [[c('Log Messages')]] },
};

const wf = {
  id: 'WhatsAppLeadCRM1',
  name: 'Pehla Ghar Realty: Lead to CRM Chatbot',
  nodes,
  connections,
  active: false,
  settings: { executionOrder: 'v1', timezone: 'Asia/Kolkata', saveManualExecutions: true },
  pinData: {},
  meta: { templateCredsSetupCompleted: true },
};
fs.writeFileSync(OUT, JSON.stringify(wf, null, 2));
console.log('wrote', path.relative(ROOT, OUT), nodes.length, 'nodes');
