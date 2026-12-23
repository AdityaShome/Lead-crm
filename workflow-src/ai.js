// Calls the AI (OpenRouter) with a HARD deadline.
// Keeps every reply fast: if the AI is slow or busy we give up
// after DEADLINE_MS and "Decide Stage" uses the keyword fallback instead.
// (The HTTP Request node's timeout can't do this: OpenRouter keeps slow
// connections alive with padding, so an idle-timeout never fires.)
const DEADLINE_MS = 22000; // free backup models can take ~20 s
const s = $input.first().json;
const key = $env.OPENROUTER_API_KEY;

if (!key) return [{ json: { error: 'OPENROUTER_API_KEY is not set' } }];

const call = this.helpers.httpRequest({
  method: 'POST',
  url: 'https://openrouter.ai/api/v1/chat/completions',
  headers: {
    Authorization: `Bearer ${key}`,
    'Content-Type': 'application/json',
    'X-Title': 'Pehla Ghar Realty Lead CRM',
  },
  body: s.aiBody,
  json: true,
  timeout: DEADLINE_MS,
});
call.catch(() => {}); // ignore a late failure after the deadline wins

let timer;
const deadline = new Promise((_, reject) => {
  timer = setTimeout(() => reject(new Error(`AI took longer than ${DEADLINE_MS} ms`)), DEADLINE_MS);
});

try {
  const res = await Promise.race([call, deadline]);
  return [{ json: res }];
} catch (e) {
  return [{ json: { error: String(e.message || e) } }];
} finally {
  clearTimeout(timer);
}
