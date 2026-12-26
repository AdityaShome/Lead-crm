// Merge the incoming message with the lead's existing CRM row (if any)
const m = $('Check Duplicate').first().json;
const r = $input.first().json || {};
const isNew = !r.phone;

const state = {
  phone: m.phone,
  contact: m.contact || m.phone,
  enquiryNo: m.enquiryNo || 1,
  waId: m.waId,
  provider: m.provider,
  botNumber: m.botNumber,
  name: m.name || r.name || '',
  text: m.text,
  hasMedia: m.hasMedia,
  isEmpty: m.isEmpty,
  sid: m.sid,
  now: m.now,
  isNew,
  currentStage: isNew ? 'New' : (r.stage || 'New'),
  firstMessage: isNew ? m.text : (r.first_message || ''),
  createdAt: isNew ? m.now : (r.created_at || m.now),
  count: isNew ? 1 : Number(r.message_count || 0) + 1,
  need: r.need || '',
  budget: r.budget || '',
  bookingTime: r.booking_time || '',
  meetingLink: r.meeting_link || '',
};

// Short memory: the bot's previous message to this phone (saved by "Build Reply"),
// so a bare "yes" / "haan" after "Want to book a call?" is understood.
const memory = $getWorkflowStaticData('global');
// A brand-new lead (no CRM row, e.g. row deleted for a fresh demo) starts with no memory.
state.lastBotReply = isNew ? '' : ((memory.lastBot && memory.lastBot[m.phone]) || '');
// Recent turns of this enquiry (saved by "Build Reply"), so the AI keeps the context.
const turns = isNew ? [] : ((memory.history && memory.history[m.phone]) || []);
state.eventId = isNew ? '' : ((memory.events && memory.events[m.phone]) || '');
const historyText = turns.length
  ? turns.map((h) => `User: ${JSON.stringify(h.u)}\nYou: ${JSON.stringify(h.b)}`).join('\n')
  : '(none)';

const prompt = `You are a friendly property assistant on Telegram / WhatsApp for "Pehla Ghar Realty",
a real-estate brokerage that helps people buy flats and homes in Gurugram, Noida and Delhi NCR.
Current IST time: ${m.now}
Lead stage: ${state.currentStage}
Known need: ${state.need || 'unknown'}
Known budget: ${state.budget || 'unknown'}
Booked call: ${state.bookingTime ? state.bookingTime + ' IST' : 'none'}
Conversation so far (oldest first):
${historyText}
Your previous message to them: ${JSON.stringify(state.lastBotReply || '(none)')}
New user message: ${JSON.stringify(m.text)}

Return ONLY JSON with this shape:
{
  "intent": "greeting" | "sharing_needs" | "booking" | "reschedule" | "question" | "other",
  "need": string or null,
  "budget": string or null,
  "booking_time": string or null,
  "reply": string
}

Field rules:
- intent "sharing_needs": they mention locality/city, BHK or property type, ready-to-move vs
  under-construction, or budget.
- intent "booking": ONLY if they explicitly ask to book/schedule a call or a site visit,
  or clearly agree to one ("yes book it", "sure, Saturday works").
  If your previous message offered a call or site visit and they simply agree
  ("yes", "ok", "sure", "haan"), that IS booking.
  "nice to meet you", "call me with prices", "can I visit your website" are NOT booking.
- intent "reschedule": the lead stage is already Booked and they want a different day/time
  ("can we do 6pm instead", "kal ki jagah parso", "change it to Monday 11am").
  Use the conversation so far: if you asked them for a new time and they now give one, that is reschedule.
- need: short summary, e.g. "3BHK in Gurugram, ready to move", or null if not mentioned.
- budget: e.g. "around 1.2 Cr" or "under 80 lakh", or null if not mentioned.
- booking_time: ISO 8601 with +05:30 if they asked for a specific day/time (for booking or
  reschedule), worked out from the current IST time above, else null.
- The user may write in Hinglish; understand it, and reply in the same style they used
  (Hinglish in Roman script if they wrote Hinglish, otherwise simple English).

Reply rules (max 2 short sentences):
- If locality/BHK or budget is unknown, ask for the most important missing one.
- If both are known, briefly confirm and offer to book a quick call with a property advisor
  (on Google Meet) to shortlist options and plan a site visit.
- Use the conversation so far: never ask again for something they already told you.
- If intent is booking, say you are booking it (the system adds the time and link).
- If intent is reschedule with a booking_time, say you are moving the call (the system adds the
  new time). If they want to reschedule but gave no time, ask which day and time works.
- Cancelling: say the team will confirm the cancellation in this chat.
- Amenity questions (parking, gym, pool, security, power backup, schools nearby): say most
  societies in their range offer these and the advisor will confirm for each shortlisted project;
  never claim a specific project has them. Then continue with the missing info or the call offer.
- Never invent prices, project names, addresses or availability. Be warm and short.`;

// OpenRouter (OpenAI-compatible). `models` = fallback order if one is busy.
state.aiBody = {
  // Free models (OpenRouter allows max 3). GLM is fastest (~4 s) when not busy; Nemotron
  // (~15-20 s) and openrouter/free (picks any free model that's up) are the backups.
  // Free models share capacity with everyone, so at busy times all can return 429.
  models: ['z-ai/glm-5.3:free', 'nvidia/nemotron-3.5-super-vl:free', 'openrouter/free'],
  messages: [{ role: 'user', content: prompt }],
  response_format: { type: 'json_object' },
  temperature: 0.3,
  // Room for "thinking" fallback models; keep their reasoning short and out of the answer
  max_tokens: 1500,
  reasoning: { effort: 'low', exclude: true },
};

return [{ json: state }];
