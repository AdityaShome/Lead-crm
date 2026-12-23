// THE STAGE RULE. AI proposes, code decides. Stages only move forward.
const s = $('Load Lead State').first().json;

// 1. Parse AI output safely (on any failure we fall back to keywords)
//    Free models sometimes wrap JSON in ```json fences or add text around it.
let ai = {};
try {
  const raw = String($input.first().json.choices[0].message.content || '');
  const body = raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1);
  ai = JSON.parse(body) || {};
  if (typeof ai !== 'object' || Array.isArray(ai)) ai = {};
} catch (e) {
  ai = {};
}
const clean = (v) => (v && v !== 'null' && v !== 'unknown' ? String(v).trim() : '');

// 2. Keyword backup (works even if the AI is down)
//    Booking needs a booking VERB and a meeting NOUN, so "nice to meet you"
//    or "call me with prices" do not book anyone.
const t = s.text.toLowerCase();
const kwBooking =
  /\b(book|schedule|arrange|set up|fix)\b[\s\S]*\b(call|zoom|meet|meeting|visit|demo|appointment|slot)\b/.test(t) ||
  // Hinglish puts the verb last: "kal 5 baje call book kar do", "site visit fix karo"
  /\b(call|meeting|visit|appointment|slot)\b[\s\S]*\b(book|fix|schedule)\s*(kar|karo|kardo|karna|karwa|karwao|kariye|kijiye)\b/.test(t);
// A bare "yes/ok/haan" right after the bot offered a call also counts as booking
const offeredCall = /(book|set up|schedule|arrange|fix)\b.*\b(call|visit|meet)|\b(call|visit|meeting)\b.*\b(book|schedule|arrange|fix)/i.test(s.lastBotReply || '');
const kwAgree = offeredCall && /^(yes|yeah|yep|yup|ok|okay|sure|haan|haanji|ha|han|hn|ji|done|please|go ahead|theek hai|thik hai|chalega|bilkul|kar do|kardo|zaroor|jarur)\b/.test(t);
// Closing the chat: only a "no" that answers our own "anything else?" question
const askedAnythingElse = /anything else/i.test(s.lastBotReply || '');
const kwNo = /^(no|nope|nah|na|nahi|nahin|nhi|nai|ji nahi|nahi ji|koi nahi|nothing|kuch nahi|kuch bhi nahi|aur kuch nahi|bas|bus|that'?s all|that'?s it|all good|no thanks?|no thank you|nothing else|thanks,? that'?s all)\b/.test(t);
// Short answers only: "no, but can you also check Noida?" keeps the chat open
const endChat = askedAnythingElse && kwNo && !kwBooking && t.length <= 40 && !t.includes("?") && !/\b(but|also|lekin|par|magar)\b|\baur\b(?! kuch nahi)/.test(t.replace(/^aur kuch nahi/, ''));
const kwNeeds =
  /\d+(\.\d+)?\s*(k|lakh|lac|l|cr|crore)\b|\b[1-5]\s*-?\s*bhk\b|budget|flat|apartment|villa|plot|builder floor|ready to move|under construction|sq\.?\s*ft/.test(t);

// 3. Merge what we know (keep old values if nothing new was found).
//    If the AI is down, keep the raw message as the need and pull a budget like "50k".
const aiOk = Object.keys(ai).length > 0;
const kwBudget = (t.match(/\b(under|below|upto|up to|around|max)?\s*₹?\s*\d+(\.\d+)?\s*(k|lakh|lac|l|cr|crore)\b/) || [''])[0].trim();
const need = clean(ai.need) || s.need || (!aiOk && kwNeeds ? s.text.slice(0, 120) : '');
const budget = clean(ai.budget) || s.budget || (!aiOk ? kwBudget : '');

// 4. Stage rule
//    New     = first message (always, even if it already mentions needs; those are still saved)
//    Engaged = a later reply that shares a need or budget (a repeated "hi" does not count)
//    Booked  = explicit booking request (allowed even on the first message)
const ORDER = ['New', 'Engaged', 'Booked'];
let proposed = 'New';
const sharedInfo = ai.intent === 'sharing_needs' || clean(ai.need) || clean(ai.budget) || kwNeeds;
if (!s.isNew && sharedInfo) proposed = 'Engaged';
if (ai.intent === 'booking' || kwBooking || kwAgree) proposed = 'Booked';
const current = ORDER.includes(s.currentStage) ? s.currentStage : 'New';
const stage = endChat ? current : ORDER[Math.max(ORDER.indexOf(current), ORDER.indexOf(proposed))];
const bookNow = stage === 'Booked' && current !== 'Booked'; // create only one event

// 5. Booking time: requested time, else tomorrow 11:00 IST; never in the past
const nowIst = $now.setZone('Asia/Kolkata');
let start = clean(ai.booking_time) ? DateTime.fromISO(clean(ai.booking_time)).setZone('Asia/Kolkata') : null;
if (!start || !start.isValid || start < nowIst) {
  start = nowIst.plus({ days: 1 }).set({ hour: 11, minute: 0, second: 0, millisecond: 0 });
}
const end = start.plus({ minutes: 30 });

// 6. Reply, with safe fallbacks for odd input or AI failure
let reply = clean(ai.reply);
if (s.hasMedia) reply = "Thanks! I can only read text messages for now. Which area are you looking in, how many BHK, and what's your budget?";
else if (s.isEmpty) reply = "Hi! Which area are you looking in, how many BHK, and what's your budget?";
else if (!reply) {
  if (current === 'Booked') reply = `You're all set! Your call is booked for ${s.bookingTime} IST. Reply here if you need anything else.`;
  else if (!need) reply = "Hi! Thanks for reaching out to Pehla Ghar Realty. Which area are you looking in, and how many BHK?";
  else if (!budget) reply = 'Got it! What budget do you have in mind?';
  else reply = 'Great, we can help with that. Would you like to book a quick call with our property advisor to shortlist options?';
}
if (endChat) {
  reply = current === 'Booked'
    ? `Thank you for choosing Pehla Ghar Realty! Your call on ${s.bookingTime} IST stays booked. Message us anytime if you need anything else.`
    : 'Thank you for reaching out to Pehla Ghar Realty! Message us anytime if you need help finding a home.';
}

return [{
  json: {
    ...s,
    aiIntent: ai.intent || '',
    aiOk,
    stage,
    bookNow,
    endChat,
    need,
    budget,
    startIso: start.toISO({ suppressMilliseconds: true }),
    endIso: end.toISO({ suppressMilliseconds: true }),
    startPretty: start.toFormat('d LLL, h:mm a'),
    reply,
  },
}];
