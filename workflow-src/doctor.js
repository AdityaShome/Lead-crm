#!/usr/bin/env node
// WhatsApp CRM doctor: checks every link in the chain and explains failures in plain English.
//   node workflow-src/doctor.js         -> check only
//   node workflow-src/doctor.js --fix   -> also restart a dead tunnel, update .env + n8n,
//                                          and re-point the Meta webhook (needs META_APP_ID + META_APP_SECRET)
// Never prints secret values.
const fs = require('fs');
const path = require('path');
const { execSync, spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const ENV_FILE = path.join(ROOT, '.env');
const FIX = process.argv.includes('--fix');
const ok = (m) => console.log('  \x1b[32m✔\x1b[0m ' + m);
const bad = (m) => console.log('  \x1b[31m✘\x1b[0m ' + m);
const info = (m) => console.log('    ' + m);
const head = (m) => console.log('\n\x1b[1m' + m + '\x1b[0m');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let problems = 0;

function readEnv() {
  const env = {};
  if (!fs.existsSync(ENV_FILE)) return env;
  for (const line of fs.readFileSync(ENV_FILE, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
  return env;
}
function setEnv(key, value) {
  let text = fs.existsSync(ENV_FILE) ? fs.readFileSync(ENV_FILE, 'utf8') : '';
  const re = new RegExp('^' + key + '=.*$', 'm');
  if (re.test(text)) text = text.replace(re, key + '=' + value);
  else text = text.replace(/\n?$/, '\n') + key + '=' + value + '\n';
  fs.writeFileSync(ENV_FILE, text.endsWith('\n') ? text : text + '\n');
}
async function get(url, opts = {}) {
  try {
    const r = await fetch(url, { ...opts, signal: AbortSignal.timeout(10000) });
    const t = await r.text();
    let j; try { j = JSON.parse(t); } catch { j = null; }
    return { status: r.status, json: j, text: t };
  } catch (e) { return { status: 0, error: e.message }; }
}
async function tunnelHost() {
  const r = await get('http://localhost:20241/quicktunnel');
  return r.json && r.json.hostname ? r.json.hostname : null;
}

// Plain-English meanings of the Meta errors we have actually hit.
const META_HELP = {
  131031: 'Business account locked by Meta. Complete the business profile and wait for the integrity check.',
  131000: 'Business profile incomplete. Fill Legal Name, Country and Website in business.facebook.com/settings/info.',
  141010: 'Business not verified. Fine for the free test number once the profile is complete; full verification is only needed for real numbers.',
  141006: 'No payment method on the WhatsApp account. Only blocks business-started chats; replies inside 24h of a user message are free.',
  190: 'Access token expired or invalid. Generate a new one in the app (WhatsApp → API Setup) and put it in META_WA_TOKEN.',
  131030: 'Recipient is not in the allowed list. Add your phone under API Setup → "To" numbers.',
  131047: 'More than 24h since the user last messaged. Send "Hi" from the phone again to reopen the window.',
};
const explain = (code) => META_HELP[code] || 'See developers.facebook.com/docs/whatsapp/cloud-api/support/error-codes';

(async () => {
  let env = readEnv();

  head('1. Docker / n8n');
  try {
    const st = execSync("docker inspect -f '{{.State.Status}}' n8n", { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    st === 'running' ? ok('n8n container running') : (bad('n8n container is ' + st), problems++);
  } catch { bad('n8n container not found. Run: docker compose up -d'); problems++; }
  const hz = await get('http://localhost:5678/healthz');
  hz.status === 200 ? ok('n8n answers on localhost:5678') : (bad('n8n not answering on localhost:5678'), problems++);

  head('2. Tunnel');
  let host = await tunnelHost();
  if (!host && FIX) {
    info('Tunnel is down, starting a new one...');
    const log = fs.openSync(path.join(ROOT, 'cloudflared.log'), 'a');
    spawn('cloudflared', ['tunnel', '--url', 'http://localhost:5678'], { detached: true, stdio: ['ignore', log, log] }).unref();
    for (let i = 0; i < 20 && !host; i++) { await sleep(1500); host = await tunnelHost(); }
  }
  if (!host) { bad('No tunnel running. Run with --fix, or start cloudflared yourself.'); problems++; }
  else {
    ok('Tunnel: https://' + host);
    // Use a public DNS-over-HTTPS-friendly check: just hit n8n through the tunnel.
    const pub = await get('https://' + host + '/healthz');
    pub.status === 200 ? ok('Tunnel reaches n8n from the internet')
      : info('(Could not reach the tunnel from here. New hostnames can take ~1 min to resolve; re-run if Meta also fails.)');
  }

  head('3. .env matches the tunnel');
  const want = host ? 'https://' + host + '/' : null;
  if (want && env.WEBHOOK_URL !== want) {
    bad('WEBHOOK_URL in .env is stale (' + (env.WEBHOOK_URL || 'missing') + ')');
    if (FIX) {
      setEnv('WEBHOOK_URL', want);
      execSync('docker compose up -d', { cwd: ROOT, stdio: 'ignore' });
      ok('Updated .env and reloaded n8n'); env = readEnv();
    } else problems++;
  } else if (want) ok('WEBHOOK_URL is current');
  for (const k of ['OPENROUTER_API_KEY', 'META_WA_TOKEN', 'META_PHONE_NUMBER_ID', 'META_VERIFY_TOKEN']) {
    env[k] ? ok(k + ' is set (' + env[k].length + ' chars)') : (bad(k + ' missing in .env'), problems++);
  }

  head('4. Meta WhatsApp account');
  const V = env.META_GRAPH_VERSION || 'v25.0';
  const G = 'https://graph.facebook.com/' + V;
  if (env.META_WA_TOKEN && env.META_PHONE_NUMBER_ID) {
    const auth = { headers: { Authorization: 'Bearer ' + env.META_WA_TOKEN } };
    const r = await get(G + '/' + env.META_PHONE_NUMBER_ID + '?fields=display_phone_number,status,health_status', auth);
    if (r.json && r.json.error) { bad('Meta: ' + r.json.error.message); info('→ ' + explain(r.json.error.code)); problems++; }
    else if (r.json) {
      ok('Number ' + r.json.display_phone_number + ' (' + r.json.status + ')');
      const hs = r.json.health_status || {};
      hs.can_send_message === 'AVAILABLE' ? ok('Can send messages')
        : (bad('Can send messages: ' + hs.can_send_message), problems++);
      for (const e of hs.entities || []) {
        if (e.can_send_message === 'AVAILABLE') { ok(e.entity_type + ' OK'); continue; }
        bad(e.entity_type + ' ' + e.can_send_message);
        for (const x of e.errors || []) info('[' + x.error_code + '] ' + explain(x.error_code));
      }
    } else { bad('Could not reach Meta: ' + (r.error || r.status)); problems++; }
  } else info('Skipped (no Meta token / phone id).');

  head('5. Meta webhook points at this tunnel');
  const cb = want ? want + 'webhook/chat' : null;
  if (env.META_APP_ID && env.META_APP_SECRET && cb) {
    const appTok = env.META_APP_ID + '|' + env.META_APP_SECRET;
    const s = await get(G + '/' + env.META_APP_ID + '/subscriptions?access_token=' + encodeURIComponent(appTok));
    const sub = ((s.json && s.json.data) || []).find((d) => d.object === 'whatsapp_business_account');
    if (sub && sub.callback_url === cb && sub.active) ok('Webhook → ' + cb);
    else {
      bad('Webhook points at ' + (sub ? sub.callback_url : 'nothing'));
      if (FIX) {
        const body = new URLSearchParams({ object: 'whatsapp_business_account', callback_url: cb,
          verify_token: env.META_VERIFY_TOKEN, fields: 'messages', access_token: appTok });
        const p = await get(G + '/' + env.META_APP_ID + '/subscriptions', { method: 'POST', body });
        p.json && p.json.success ? ok('Re-pointed webhook → ' + cb) : (bad('Update failed: ' + (p.json?.error?.message || p.status)), problems++);
      } else problems++;
    }
  } else if (cb) {
    info('Cannot check automatically (add META_APP_ID and META_APP_SECRET to .env to enable).');
    info('Make sure Meta → WhatsApp → Configuration → Callback URL is:');
    info('  ' + cb);
    info('  Verify token: the META_VERIFY_TOKEN value in .env');
  }

  head(problems ? problems + ' problem(s) found' + (FIX ? '' : ' (try --fix)') : 'All good. Send "Hi" from your phone.');
  process.exit(problems ? 1 : 0);
})();
