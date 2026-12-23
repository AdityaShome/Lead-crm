// Final reply text. Both IF branches (new booking / no new booking) arrive here.
const d = $('Decide Stage').first().json;
const cal = $input.first().json || {};

let reply = d.reply;
let meetingLink = d.meetingLink;
let bookingTime = d.bookingTime;

if (d.bookNow) {
  bookingTime = d.startPretty;
  meetingLink = cal.hangoutLink || '';
  reply = meetingLink
    ? `Done! Your call with our property advisor is booked for ${d.startPretty} IST. Join here: ${meetingLink} . We'll shortlist homes for you and plan the site visit on the call.`
    : `Done! Your call with our property advisor is booked for ${d.startPretty} IST. Our team will send you the meeting link shortly.`;
}

// After a booking, offer more help; a "no" to this closes the chat (see Decide Stage).
if (d.stage === 'Booked' && !d.endChat && !/anything else/i.test(reply)) {
  reply += '\n\nIs there anything else I can help you with?';
}

// Remember what we said to this phone, for the next message's context
const memory = $getWorkflowStaticData('global');
memory.lastBot = memory.lastBot || {};
delete memory.lastBot[d.phone]; // re-insert so the newest is last
memory.lastBot[d.phone] = reply;
const phones = Object.keys(memory.lastBot);
if (phones.length > 1000) delete memory.lastBot[phones[0]]; // keep memory small

// Chat closed: the next message from this contact starts a new enquiry (new CRM row).
if (d.endChat) {
  memory.enquiry = memory.enquiry || {};
  memory.enquiry[d.contact] = (d.enquiryNo || 1) + 1;
  delete memory.lastBot[d.phone];
}

return [{
  json: {
    ...d,
    reply,
    meetingLink,
    bookingTime,
  },
}];
