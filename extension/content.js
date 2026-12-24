// Ricochet – script de page Gmail (version 241226-1104)
// 1) Au clic sur Envoyer (ou Ctrl+Entrée, ou menu d'envoi programmé) : ajoute un pixel invisible au message et l'enregistre.
// 1bis) Au clic sur Envoyer : une fenêtre Ricochet demande le suivi voulu (ouvertures, clics, copies individuelles dès 2 destinataires).
// 2) Quand TU consultes un de tes messages suivis : le signale au serveur pour ne pas compter cette ouverture.
(() => {
  'use strict';
  const SERVER = RICOCHET.server;
  const MARK = 'data-ricochet-id';
  const HOST = (() => { try { return new URL(SERVER).host; } catch (e) { return ''; } })();
  const PIXEL_RE = new RegExp(HOST.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '/i/([A-Za-z0-9_-]{8,32})\\.gif');
  const TRIGGER_RE = /^[\u200e\u200f\u202a-\u202e\s]*(Envoyer|Send|Autres options d.envoi|More send options|Planifier l.envoi|Programmer l.envoi|Schedule send)/i;
  const BODY_SEL = 'div[role="textbox"][g_editable="true"]';

  let enabled = true;
  try {
    chrome.storage.local.get({ enabled: true }).then((v) => { enabled = v.enabled; });
    chrome.storage.onChanged.addListener((ch) => { if (ch.enabled) enabled = ch.enabled.newValue; });
  } catch (e) { /* extension rechargée : la page Gmail doit être actualisée */ }

  function send(type, payload) {
    try { chrome.runtime.sendMessage({ type, payload }).catch(() => {}); } catch (e) { /* contexte invalidé */ }
  }

  function newId() {
    const a = new Uint8Array(9);
    crypto.getRandomValues(a);
    let s = '';
    a.forEach((v) => { s += String.fromCharCode(v); });
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_');
  }

  const log = (...a) => { try { console.info('[Ricochet]', ...a); } catch (e) { /* rien */ } };

  function composeOf(el) {
    for (let c = el, i = 0; c && c !== document.body && i < 25; c = c.parentElement, i++) {
      if (c.querySelector && c.querySelector('input[name="subjectbox"]')) return c;
    }
    // Réponse ou transfert en ligne : pas de champ « objet » dans la fenêtre. On prend le plus petit conteneur
    // qui contient à la fois la zone de texte et un bouton Envoyer.
    for (let c = el, i = 0; c && c !== document.body && i < 40; c = c.parentElement, i++) {
      if (!c.querySelector || !c.querySelector(BODY_SEL)) continue;
      const btns = c.querySelectorAll('[role="button"],[data-tooltip]');
      for (let k = 0; k < btns.length; k++) {
        const t = (btns[k].getAttribute('aria-label') || btns[k].getAttribute('data-tooltip') || '').replace(/[\u200e\u200f\u202a-\u202e]/g, '').trim();
        if (/^(Envoyer|Send)(?![\wé])/i.test(t) && !/(options|planifi|programm|schedule)/i.test(t)) return c;
      }
    }
    return null;
  }

  // Objet d'un message sans champ « objet » (réponse en ligne) : titre du fil
  function subjectOf(c) {
    const i = c.querySelector('input[name="subjectbox"]');
    if (i && i.value) return i.value;
    const h = document.querySelector('h2.hP');
    return h ? (h.textContent || '').trim() : '';
  }

  function labelOf(el) {
    const b = el.closest('[role="button"],[role="menuitem"],button,[data-tooltip]');
    if (!b) return '';
    return b.getAttribute('aria-label') || b.getAttribute('data-tooltip') || (b.textContent || '').trim();
  }

  function ensurePixel(body) {
    let img = body.querySelector('img[' + MARK + ']');
    if (img) return img.getAttribute(MARK);
    const id = newId();
    img = document.createElement('img');
    img.setAttribute(MARK, id);
    img.alt = '';
    img.width = 0;
    img.height = 0;
    img.style.cssText = 'display:flex;width:0;height:0;border:0';
    img.src = SERVER + '/i/' + id + '.gif';
    body.appendChild(img);
    return id;
  }

  // Suivi des clics : chaque lien web du corps (hors signature) passe par SERVER/l/<id>/<n> ; les destinations
  // d'origine sont enregistrées sur le serveur avec la clé (le serveur n'accepte que celles-là : pas de redirection ouverte).
  const linkMemo = new Map();                       // id -> liste des destinations d'origine (mémoire de la page)
  function trackLinks(body, id) {
    const done = new RegExp('^' + SERVER.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '/l/' + id + '/(\\d+)$');
    const list = linkMemo.get(id) ? linkMemo.get(id).slice() : [];
    let fresh = false;
    body.querySelectorAll('a[href]').forEach((a) => {
      if (a.closest('.gmail_signature, [data-smartmail="gmail_signature"], .gmail_quote')) return;
      const href = (a.getAttribute('href') || '').trim();
      if (!/^https?:\/\//i.test(href) || href.length > 2000) return;
      if (done.test(href) || href.indexOf(SERVER + '/') === 0) return;
      if (list.length >= 60) return;
      list.push(href);
      a.setAttribute('href', SERVER + '/l/' + id + '/' + (list.length - 1));
      fresh = true;
    });
    if (fresh || linkMemo.has(id)) linkMemo.set(id, list);
    return linkMemo.has(id) ? list : null;          // null : rien à (ré)enregistrer
  }

  // Destinataires réellement affichés dans la fenêtre : seuls les éléments VISIBLES comptent (Gmail garde en
  // mémoire des adresses masquées : suggestions, anciens destinataires, champs Cc et Cci repliés).
  function recipientsOf(c) {
    const pick = (sel, attr) => {
      const set = new Set();
      c.querySelectorAll(sel).forEach((x) => {
        if (x.closest(BODY_SEL)) return;                         // citation dans le corps : pas un destinataire
        if (!x.getClientRects().length) return;                  // masqué
        const v = (x.getAttribute(attr) || '').trim().toLowerCase();
        if (v.includes('@')) set.add(v);
      });
      return [...set];
    };
    let r = pick('[data-hovercard-id]', 'data-hovercard-id');
    if (!r.length) r = pick('[email]', 'email');
    log('destinataires reconnus : ' + r.join(', '));
    return r;
  }

  // Options choisies dans la fenêtre d'envoi (valables pendant la durée d'autorisation du clic)
  let pendingOpts = null;
  const noPixelIds = new WeakMap();
  function track(source) {
    if (!enabled) { log('suivi ignoré : extension désactivée'); return; }
    const o = (pendingOpts && Date.now() < bypassUntil) ? pendingOpts : { opens: true, clicks: true };
    if (!o.opens && !o.clicks) return;           // « sans suivi » : rien n'est ajouté ni enregistré
    const c = composeOf(source);
    if (!c) { log('suivi ignoré : fenêtre de rédaction non reconnue'); return; }
    const bodies = c.querySelectorAll(BODY_SEL);
    if (bodies.length !== 1) { log('suivi ignoré : ' + bodies.length + ' zones de texte dans ce conteneur'); return; }   // sécurité
    const body = bodies[0];
    let id = null;
    if (o.opens) id = ensurePixel(body);
    else { id = noPixelIds.get(body); if (!id) { id = newId(); noPixelIds.set(body, id); } }
    let links = null;
    if (o.clicks) { try { links = trackLinks(body, id); } catch (e) { links = null; } }
    
    const from = c.querySelector('input[name="from"]');
    send('register', {
      id,
      links: links && links.length ? links : undefined,
      from: from ? from.value : '',
      to: recipientsOf(c),
      subject: subjectOf(c),
      sentAt: Date.now(),
      dev: 'web'
    });
    log('pixel posé (' + id + ')' + (links && links.length ? ', ' + links.length + ' lien(s) suivi(s)' : ''));
  }


  // ───────────── Envoi en copies individuelles ─────────────
  const MAIN_SEND_RE = /^[\u200e\u200f\u202a-\u202e\s]*(Envoyer|Send)(?![\wé])(?!.*(archiv|options|planifi|programm|schedule))/i;
  let bypassUntil = 0;
  let busy = false;
  const STYLE = '<style>' +
    '.back{position:fixed;inset:0;background:rgba(20,20,30,.45);display:flex;align-items:center;justify-content:center;font-family:-apple-system,"Segoe UI",Roboto,Arial,sans-serif}' +
    '.box{background:#fff;color:#1f2430;border-radius:14px;width:min(480px,92vw);padding:22px 24px;box-shadow:0 12px 40px rgba(0,0,0,.35);font-size:14px;line-height:1.45}' +
    'h2{margin:0 0 6px;font-size:18px}.sub{color:#6b7280;margin:0 0 12px}' +
    '.chips{margin:0 0 14px;max-height:86px;overflow:auto}.chip{display:inline-block;background:#f1efe9;border-radius:12px;padding:2px 10px;margin:0 4px 4px 0;font-size:12.5px}' +
    'label.opt{display:flex;gap:10px;align-items:flex-start;padding:10px 12px;border:1px solid #e7e5e0;border-radius:10px;margin-bottom:8px;cursor:pointer}' +
    'label.opt.on{border-color:#cf8933;background:#fff4e5}label.opt b{display:block}label.opt span{color:#6b7280;font-size:12.5px}' +
    '.chk{display:flex;gap:8px;align-items:center;margin:10px 2px 4px;font-size:13px;color:#444}' +
    '.row{display:flex;gap:10px;justify-content:flex-end;margin-top:16px}' +
    'button{font:inherit;font-weight:600;border-radius:8px;padding:9px 16px;cursor:pointer;border:1px solid #cf8933}' +
    '.go{background:#cf8933;color:#fff}.go:hover{background:#8f5a17}.no{background:#fff;color:#8f5a17}.no:hover{background:#fff4e5}' +
    '.err{color:#8a1c13}.ok{color:#1d7a50}ul{margin:6px 0 0;padding-left:18px}' +
    '</style>';

  function host() {
    let h = document.getElementById('ricochet-ui');
    if (!h) {
      h = document.createElement('div');
      h.id = 'ricochet-ui';
      h.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;display:none';
      const root = h.attachShadow({ mode: 'open' });
      root.innerHTML = STYLE + '<div class="back"><div class="box" role="dialog" aria-modal="true"></div></div>';
      document.body.appendChild(h);
    }
    return h;
  }
  function box() { return host().shadowRoot.querySelector('.box'); }
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function openUi() { host().style.display = 'block'; }
  function closeUi() { host().style.display = 'none'; box().textContent = ''; }
  function buttons(list) {
    const row = el('div', 'row');
    list.forEach((b) => { const x = el('button', b.cls, b.text); x.addEventListener('click', b.fn); row.appendChild(x); });
    return row;
  }

  // Fenêtre de choix avant l'envoi : renvoie { opens, clicks, mode: 'multi'|'single', footer, prefMode } ou null (annulé)
  function choose(list, prefs) {
    return new Promise((resolve) => {
      const b = box();
      b.textContent = '';
      const n = list.length;
      b.appendChild(el('h2', '', n > 1 ? 'Envoyer à ' + n + ' destinataires' : 'Envoyer ce courriel'));
      b.appendChild(el('p', 'sub', 'Choisis le suivi de ce courriel.'));
      const chips = el('div', 'chips');
      list.slice(0, 12).forEach((a) => chips.appendChild(el('span', 'chip', a)));
      if (n > 12) chips.appendChild(el('span', 'chip', '+' + (n - 12)));
      b.appendChild(chips);
      const mkOpt = (title, sub, checked) => {
        const lab = el('label', 'opt'), cb = el('input'), t = el('div');
        cb.type = 'checkbox'; cb.checked = checked;
        t.appendChild(el('b', '', title)); t.appendChild(el('span', '', sub));
        lab.append(cb, t); b.appendChild(lab);
        return { lab, cb };
      };
      const oOpen = mkOpt('Suivre les ouvertures', 'Un pixel invisible indique si le courriel a été lu.', prefs.opens !== false);
      const oClick = mkOpt('Suivre les clics', 'Les liens du message passent par Ricochet ; un clic compte comme une lecture.', prefs.clicks !== false);
      const oIndiv = n > 1 ? mkOpt('Une copie par destinataire', 'Chacun reçoit son propre message : on sait précisément qui a lu, et plus de « Répondre à tous » entre eux.', prefs.mode !== 'single') : null;
      const foot = el('label', 'chk'), fcb = el('input');
      fcb.type = 'checkbox'; fcb.checked = !!prefs.footer;
      foot.append(fcb, document.createTextNode('Indiquer en bas du message à qui il est adressé'));
      b.appendChild(foot);
      const paint = () => {
        const track = oOpen.cb.checked || oClick.cb.checked;
        if (oIndiv) { oIndiv.cb.disabled = !track; oIndiv.lab.style.opacity = track ? '1' : '.55'; }
        foot.style.display = (oIndiv && track && oIndiv.cb.checked) ? 'flex' : 'none';
        [oOpen, oClick, oIndiv].forEach((o) => { if (o) o.lab.classList.toggle('on', o.cb.checked && !o.cb.disabled); });
      };
      [oOpen, oClick, oIndiv].forEach((o) => { if (o) o.cb.addEventListener('change', paint); });
      paint();
      const row = buttons([
        { cls: 'no', text: 'Annuler', fn: () => { closeUi(); resolve(null); } },
        { cls: 'go', text: 'Envoyer', fn: () => {
          const track = oOpen.cb.checked || oClick.cb.checked;
          const indiv = !!oIndiv && track && oIndiv.cb.checked;
          resolve({ opens: oOpen.cb.checked, clicks: oClick.cb.checked, mode: indiv ? 'multi' : 'single', footer: indiv && fcb.checked,
                    prefMode: (oIndiv && oIndiv.cb.checked) ? 'multi' : (oIndiv ? 'single' : prefs.mode), prefFooter: fcb.checked });
        } }
      ]);
      b.appendChild(row);
      openUi();
      try { row.querySelector('.go').focus(); } catch (e) { /* sans importance */ }
    });
  }

  function info(title, lines, kind, withClose) {
    const b = box();
    b.textContent = '';
    b.appendChild(el('h2', kind || '', title));
    if (lines && lines.length) { const ul = el('ul'); lines.forEach((l) => ul.appendChild(el('li', '', l))); b.appendChild(ul); }
    if (withClose) b.appendChild(buttons([{ cls: 'go', text: 'Fermer', fn: closeUi }]));
    openUi();
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  function ask(msg) {
    return new Promise((resolve) => {
      try { chrome.runtime.sendMessage(msg).then(resolve, () => resolve({ ok: false, error: 'extension indisponible : actualise Gmail' })); }
      catch (e) { resolve({ ok: false, error: 'extension indisponible : actualise Gmail' }); }
    });
  }

  function press(btn) {
    ['mousedown', 'mouseup', 'click'].forEach((t) => btn.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, view: window })));
  }
  function stillOpen(c) { return document.contains(c) && !!c.querySelector('input[name="subjectbox"]'); }
  function discardButtonOf(c) {
    for (const b of c.querySelectorAll('[aria-label],[data-tooltip]')) {
      if (/^[\u200e\u200f\u202a-\u202e\s]*(Supprimer le brouillon|Discard draft)/i.test(b.getAttribute('aria-label') || b.getAttribute('data-tooltip') || '')) return b;
    }
    return null;
  }

  function sendButtonOf(c) {
    const cand = c.querySelectorAll('[role="button"],[data-tooltip],[aria-label]');
    for (const b of cand) {
      const l = b.getAttribute('aria-label') || b.getAttribute('data-tooltip') || '';
      if (MAIN_SEND_RE.test(l)) return b;
    }
    return null;
  }

  // Envoi Gmail habituel (choix « un seul courriel ») : suite d'événements souris, puis repli manuel
  async function normalSend(c, choice) {
    const btn = sendButtonOf(c);
    bypassUntil = Date.now() + 25000;
    pendingOpts = { opens: !choice || choice.opens, clicks: !choice || choice.clicks };
    closeUi();
    if (!btn) { info('Clique sur « Envoyer »', ['L\u2019envoi habituel est autorisé pendant 25 secondes.'], '', true); return; }
    press(btn);
    await sleep(1800);
    if (stillOpen(c)) {
      info('Message parti ? Sinon, clique de nouveau sur « Envoyer »', ['Si ton message n\u2019est pas parti, clique de nouveau sur Envoyer : ton clic est autorisé pendant 25 secondes.'], '', true);
    }
  }

  function closeButtonOf(c) {
    for (const b of c.querySelectorAll('[aria-label]')) {
      if (/^[\u200e\u200f\u202a-\u202e\s]*(Enregistrer et fermer|Save & close|Save and close)/i.test(b.getAttribute('aria-label') || '')) return b;
    }
    return null;
  }

  async function multiSend(c, opts) {
    const draftEl = c.querySelector('input[name="draft"]');
    const subjEl = c.querySelector('input[name="subjectbox"]');
    const body = c.querySelector(BODY_SEL);
    const draftId = draftEl ? draftEl.value : '';
    if (!draftId || !body) { info('Envoi individuel impossible', ['Brouillon introuvable dans cette fenêtre. Utilise l\u2019envoi habituel.'], 'err', true); return; }
    const payload = {
      action: 'multi', draftId,
      subject: subjectOf(c),
      expect: recipientsOf(c),
      bodyLen: (body.innerText || '').replace(/\s+/g, ' ').trim().length,
      footer: !!opts.footer,
      opens: opts.opens,
      clicks: opts.clicks
    };
    info('Enregistrement du brouillon…', ['Ne ferme pas cet onglet.'], '');
    const cl = closeButtonOf(c);
    if (cl) { press(cl); await sleep(2500); }
    if (stillOpen(c)) await sleep(7000);        // fenêtre toujours ouverte (réponse en ligne) : on laisse l\u2019enregistrement automatique de Gmail se faire

    let res = null;
    for (let i = 0; i < 4; i++) {
      info('Envoi des copies individuelles…', ['Essai ' + (i + 1) + ' sur 4. Ne ferme pas cet onglet.'], '');
      res = await ask({ type: 'multi', payload });
      if (res && (res.ok || !res.retry)) break;
      await sleep(3500);
    }
    if (res && res.ok) {
      if (stillOpen(c)) { const dz = discardButtonOf(c); if (dz) press(dz); }   // le brouillon est déjà supprimé : on ferme la fenêtre sans le recréer
      info('✔ ' + res.sent.length + ' copie' + (res.sent.length > 1 ? 's' : '') + ' envoyée' + (res.sent.length > 1 ? 's' : ''), res.sent, 'ok', true);
      return;
    }
    const lines = [];
    if (res && res.sent && res.sent.length) lines.push('Déjà envoyées : ' + res.sent.join(', '));
    if (res && res.failed && res.failed.length) res.failed.forEach((f) => lines.push('Échec pour ' + f.to + ' : ' + f.error));
    if (res && res.error) lines.push(res.error);
    if (res && res.network) lines.push('La réponse n\u2019est pas arrivée : vérifie ton dossier Envoyés avant de renvoyer.');
    lines.push((res && res.sent && res.sent.length) ? 'Le brouillon est conservé : ne le renvoie pas aux personnes déjà servies.' : 'Rien n\u2019a été envoyé. Ton brouillon est conservé dans « Brouillons ».');
    info('L\u2019envoi individuel n\u2019a pas abouti', lines, 'err', true);
  }

  async function intercept(source) {
    const c = composeOf(source);
    const list = c ? recipientsOf(c) : [];
    if (busy) return;
    busy = true;
    try {
      const st = await chrome.storage.local.get({ lastChoice: 'multi', optOpens: true, optClicks: true, optFooter: false });
      const conf = await ask({ type: 'multi-config' });
      const choice = await choose(list, { mode: st.lastChoice, opens: st.optOpens, clicks: st.optClicks, footer: st.optFooter });
      if (!choice) return;
      chrome.storage.local.set({ lastChoice: choice.prefMode, optOpens: choice.opens, optClicks: choice.clicks, optFooter: choice.prefFooter });
      if (choice.mode === 'single') { await normalSend(c, choice); return; }
      if (!conf || !conf.configured) {
        info('Envoi individuel non configuré', ['L\u2019adresse de l\u2019application web manque dans secret.js (menu Ricochet > Adresses, ligne EXTENSION).', 'Rien n\u2019a été envoyé.'], 'err', true);
        return;
      }
      await multiSend(c, choice);
    } catch (e) {
      info('Erreur Ricochet', [String(e && e.message ? e.message : e), 'Rien n\u2019a été envoyé.'], 'err', true);
    } finally { busy = false; }
  }

  // 'pass' : Gmail envoie normalement ; 'block' : une fenêtre Ricochet est déjà ouverte ; sinon le conteneur de rédaction
  function decide(source) {
    if (!enabled || Date.now() < bypassUntil) return 'pass';
    const c = composeOf(source);
    if (!c || c.querySelectorAll(BODY_SEL).length !== 1) return 'pass';
    if (recipientsOf(c).length < 1) return 'pass';   // aucun destinataire reconnu : Gmail gère lui-même
    return busy ? 'block' : c;
  }

  // Doit être déclaré AVANT l'écouteur de suivi simple ci-dessous (même cible : l'ordre compte)
  ['mousedown', 'mouseup', 'click'].forEach((type) => {
    window.addEventListener(type, (e) => {
      try {
        if (!(e.target instanceof Element) || !MAIN_SEND_RE.test(labelOf(e.target))) return;
        const d = decide(e.target);
        if (d === 'pass') return;
        e.preventDefault(); e.stopImmediatePropagation();
        if (type === 'click' && d !== 'block') intercept(e.target);
      } catch (err) { /* en cas de doute, on laisse Gmail envoyer normalement */ }
    }, true);
  });
  window.addEventListener('keydown', (e) => {
    try {
      if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey) || !(e.target instanceof Element) || !e.target.closest(BODY_SEL)) return;
      const d = decide(e.target);
      if (d === 'pass') return;
      e.preventDefault(); e.stopImmediatePropagation();
      if (d !== 'block') intercept(e.target);
    } catch (err) { /* idem */ }
  }, true);

  // Clic sur Envoyer / options d'envoi (souris)
  window.addEventListener('mousedown', (e) => {
    if (!(e.target instanceof Element)) return;
    if (TRIGGER_RE.test(labelOf(e.target))) track(e.target);
  }, true);

  // Ctrl+Entrée ou Cmd+Entrée dans la fenêtre de rédaction
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && e.target instanceof Element && e.target.closest(BODY_SEL)) {
      track(e.target);
    }
  }, true);

  // Consultation par l'expéditeur de ses propres messages suivis
  const seen = new Map();
  let timer = null;
  function scan() {
    timer = null;
    document.querySelectorAll('img[src*="' + HOST + '"]').forEach((img) => {
      if (img.closest(BODY_SEL)) return;          // pixel en cours de rédaction : ignoré
      const m = PIXEL_RE.exec(img.getAttribute('src') || '');
      if (!m) return;
      const last = seen.get(m[1]) || 0;
      if (Date.now() - last < 20000) return;
      seen.set(m[1], Date.now());
      send('selfview', { id: m[1] });
    });
  }
  new MutationObserver(() => { if (!timer) timer = setTimeout(scan, 250); })
    .observe(document.body, { childList: true, subtree: true });
})();
