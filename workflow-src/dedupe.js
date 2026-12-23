// Providers can retry a webhook; skip a MessageSid we have already processed.
// Static data persists only in production (active workflow) runs.
const m = $input.first().json;
const store = $getWorkflowStaticData('global');
store.sids = store.sids || [];

const isDuplicate = !!m.sid && store.sids.includes(m.sid);
if (!isDuplicate && m.sid) {
  store.sids.push(m.sid);
  store.sids = store.sids.slice(-500); // keep memory small
}

// No sender (status event, fake request): nothing to save
const isInvalid = !m.phone;

// Enquiry number: when a chat is closed (user said "no" to "anything else?"),
// the next message starts a new enquiry with its own CRM row: "tg:123 #2".
// The CRM key stays unique per enquiry, so one enquiry never gets two rows.
store.enquiry = store.enquiry || {};
store.lastBot = store.lastBot || {};
let n = store.enquiry[m.phone] || 1;
// /start or /new from someone already mid-conversation: close it and open the next enquiry
const curKey = n > 1 ? `${m.phone} #${n}` : m.phone;
if (m.restart && !isDuplicate && store.lastBot[curKey]) {
  delete store.lastBot[curKey];
  n += 1;
  store.enquiry[m.phone] = n;
}
const leadKey = n > 1 ? `${m.phone} #${n}` : m.phone;

return [{ json: { ...m, contact: m.phone, enquiryNo: n, phone: leadKey, isDuplicate, skip: isDuplicate || isInvalid } }];
