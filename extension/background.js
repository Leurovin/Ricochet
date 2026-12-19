// Ricochet – service worker (version 181226-1530)
importScripts('config.js', 'secret.js');

const POST_PATHS = { register: '/api/register', selfview: '/api/selfview' };

async function post(type, payload) {
  const r = await fetch(RICOCHET.server + POST_PATHS[type], {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Ricochet-Key': RICOCHET_KEY },
    body: JSON.stringify(payload),
    keepalive: true
  });
  if (!r.ok) throw new Error('HTTP ' + r.status);
}

async function queue(type, payload) {
  const { pending = [] } = await chrome.storage.local.get('pending');
  pending.push({ type, payload });
  await chrome.storage.local.set({ pending: pending.slice(-200) });
}

async function retryPending() {
  const { pending = [] } = await chrome.storage.local.get('pending');
  if (!pending.length) return;
  const rest = [];
  for (const p of pending) {
    try { await post(p.type, p.payload); } catch (e) { rest.push(p); }
  }
  await chrome.storage.local.set({ pending: rest });
}

// Envoi en copies individuelles : appel de l'application web Apps Script (clé dans le corps, jamais dans l'adresse)
async function callScript(payload) {
  if (!RICOCHET_SCRIPT_URL) return { ok: false, config: true, error: 'adresse de l\u2019application web absente (secret.js)' };
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 150000);
  try {
    const r = await fetch(RICOCHET_SCRIPT_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(Object.assign({ k: RICOCHET_KEY }, payload)),
      redirect: 'follow',
      signal: ctl.signal
    });
    const txt = await r.text();
    try { return JSON.parse(txt); } catch (e) { return { ok: false, error: 'réponse illisible (HTTP ' + r.status + ')' }; }
  } catch (e) {
    return { ok: false, network: true, error: String((e && e.message) || e) };
  } finally { clearTimeout(t); }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && msg.type === 'multi-config') { sendResponse({ configured: !!RICOCHET_SCRIPT_URL }); return false; }
  if (msg && msg.type === 'multi') { callScript(msg.payload).then(sendResponse); return true; }
  if (!msg || !POST_PATHS[msg.type]) return false;
  post(msg.type, msg.payload)
    .then(() => sendResponse({ ok: true }))
    .catch(async () => { await queue(msg.type, msg.payload); sendResponse({ ok: false, queued: true }); });
  return true;
});

chrome.alarms.create('retry', { periodInMinutes: 1 });
chrome.alarms.onAlarm.addListener((a) => { if (a.name === 'retry') retryPending(); });

async function refreshBadge() {
  const { enabled = true } = await chrome.storage.local.get('enabled');
  await chrome.action.setBadgeText({ text: enabled ? '' : 'OFF' });
  await chrome.action.setBadgeBackgroundColor({ color: '#cf8933' });
}

chrome.action.onClicked.addListener(async () => {
  const { enabled = true } = await chrome.storage.local.get('enabled');
  await chrome.storage.local.set({ enabled: !enabled });
  refreshBadge();
});

chrome.runtime.onStartup.addListener(refreshBadge);
chrome.runtime.onInstalled.addListener(refreshBadge);
