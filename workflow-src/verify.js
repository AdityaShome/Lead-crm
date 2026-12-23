// Meta checks the webhook once with a GET: echo hub.challenge if the verify token matches.
const q = $input.first().json.query || {};
const ok = q['hub.mode'] === 'subscribe'
  && !!$env.META_VERIFY_TOKEN
  && q['hub.verify_token'] === $env.META_VERIFY_TOKEN;

return [{ json: { ok, body: ok ? String(q['hub.challenge'] || '') : 'Forbidden' } }];
