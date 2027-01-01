/**
 * Ricochet – appli hors ligne (PWA).
 * Remplace google.script.run : les appels de l'interface partent en HTTPS vers l'application web Apps Script de l'utilisateur
 * (action « rpc », clé secrète dans la requête, verrou d'accès comme dans l'interface d'origine).
 *
 *  - Hors ligne : la dernière copie des données, des adresses d'envoi et des contacts est servie depuis IndexedDB.
 *  - Écrire hors ligne : le message part dans une file d'attente et s'envoie au retour du réseau (identifiant de requête
 *    unique : le serveur ignore un rejeu, pas de doublon).
 *  - PIN hors ligne : vérifié localement (empreinte PBKDF2) une fois le PIN confirmé par le serveur sur cet appareil.
 *  - Mode démo : données fictives, aucun envoi, aucun accès au compte.
 *
 * Rien de secret dans ce fichier : l'adresse du serveur (qui contient la clé) est saisie par l'utilisateur et gardée
 * dans le stockage local de son navigateur.
 */
(function () {
  'use strict';
  var LS = {
    get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) { /* stockage plein ou interdit */ } },
    del: function (k) { try { localStorage.removeItem(k); } catch (e) { /* rien */ } }
  };
  var CFG = null;
  try { CFG = JSON.parse(LS.get('rc.cfg') || 'null'); } catch (e) { CFG = null; }
  var DEMO = !!(CFG && CFG.demo);
  var URLRE = /^https:\/\/script\.google\.com\/(a\/macros\/[A-Za-z0-9._-]+\/)?macros\/s\/[A-Za-z0-9_-]+\/exec$/;
  var OFF = false, OUTBOX = [], cur = { st: '', dt: '' }, realSt = '', memPin = '';

  function ev(name) { try { window.dispatchEvent(new Event(name)); } catch (e) { /* ancien navigateur */ } }
  function isOff() { return OFF || navigator.onLine === false; }
  function setOff(v) { if (OFF !== v) { OFF = v; ev('rc-state'); } }
  function netErr(msg) { var e = new Error(msg || 'Hors ligne'); e.net = true; return e; }
  function toast(msg, ms) {
    var d = document.createElement('div');
    d.setAttribute('role', 'status');
    d.style.cssText = 'position:fixed;left:50%;bottom:22px;transform:translateX(-50%);max-width:92vw;background:#1f2430;color:#fff;padding:11px 16px;border-radius:10px;font:14px/1.4 -apple-system,Segoe UI,Roboto,Arial,sans-serif;z-index:3000;box-shadow:0 6px 24px rgba(0,0,0,.25)';
    d.textContent = msg; document.body.appendChild(d);
    setTimeout(function () { if (d.parentNode) d.parentNode.removeChild(d); }, ms || 6000);
  }

  // ───────── Stockage local (IndexedDB) ─────────
  var dbp = null;
  function db() {
    if (!dbp) dbp = new Promise(function (res, rej) {
      try {
        var r = indexedDB.open('ricochet', 1);
        r.onupgradeneeded = function () { r.result.createObjectStore('kv'); };
        r.onsuccess = function () { res(r.result); };
        r.onerror = function () { rej(r.error); };
      } catch (e) { rej(e); }
    });
    return dbp;
  }
  function kvGet(k) { return db().then(function (d) { return new Promise(function (res) { var q = d.transaction('kv').objectStore('kv').get(k); q.onsuccess = function () { res(q.result); }; q.onerror = function () { res(undefined); }; }); }, function () { return undefined; }); }
  function kvSet(k, v) { return db().then(function (d) { return new Promise(function (res) { var t = d.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = function () { res(true); }; t.onerror = function () { res(false); }; }); }, function () { return false; }); }
  function kvDel(k) { return db().then(function (d) { return new Promise(function (res) { var t = d.transaction('kv', 'readwrite'); t.objectStore('kv').delete(k); t.oncomplete = function () { res(true); }; t.onerror = function () { res(false); }; }); }, function () { return false; }); }

  // ───────── Empreinte locale du PIN (pour le déverrouillage hors ligne) ─────────
  function hex(buf) { return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''); }
  function derive(pin, saltHex) {
    var salt = new Uint8Array(saltHex.match(/../g).map(function (h) { return parseInt(h, 16); }));
    return crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits'])
      .then(function (k) { return crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: salt, iterations: 150000 }, k, 256); }).then(hex);
  }
  function setPinv(pin) {
    if (!window.crypto || !crypto.subtle) return Promise.resolve();
    var salt = hex(crypto.getRandomValues(new Uint8Array(16)));
    return derive(pin, salt).then(function (h) { return kvSet('pinv', { salt: salt, hash: h }); }).catch(function () { });
  }
  function hasPinv() { return kvGet('pinv').then(function (v) { return !!v; }); }
  function checkPinv(pin) {
    return kvGet('pinv').then(function (v) {
      if (!v) return null;
      return derive(pin, v.salt).then(function (h) { return h === v.hash; });
    });
  }

  // ───────── Transport ─────────
  function probe() {
    return fetch(CFG.url, { mode: 'no-cors', cache: 'no-store', credentials: 'omit' }).then(function () { return true; }, function () { return false; });
  }
  function rpc(op, args, ms) {
    if (!CFG || !CFG.url) return Promise.reject(new Error('Adresse du serveur non configurée.'));
    if (navigator.onLine === false) { setOff(true); return Promise.reject(netErr()); }
    var ctl = new AbortController(), timer = setTimeout(function () { ctl.abort(); }, ms || 60000);
    return fetch(CFG.url, {
      method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, redirect: 'follow', credentials: 'omit', signal: ctl.signal,
      body: JSON.stringify({ k: CFG.k, action: 'rpc', op: op, args: args || [] })
    }).then(function (r) { return r.text(); }, function (err) {
      clearTimeout(timer);
      if (err && err.name === 'AbortError') throw netErr('Délai dépassé');
      // Un envoi porte un identifiant (cid) : le serveur ignore un doublon, on peut donc toujours le remettre en file d'attente
      if (op === 'envoyer') throw netErr();
      return probe().then(function (reach) {
        if (reach) throw new Error('Le serveur refuse la requête : vérifie l\u2019adresse et le déploiement (accès « Tout le monde »).');
        setOff(true); throw netErr();
      });
    }).then(function (txt) {
      clearTimeout(timer);
      var j; try { j = JSON.parse(txt); } catch (e) { throw new Error('Réponse illisible du serveur : vérifie l\u2019adresse et le déploiement (accès « Tout le monde »).'); }
      setOff(false);
      if (j.ok) return j.r;
      if (j.auth) throw new Error('AUTH');
      throw new Error(j.error || 'Erreur du serveur');
    });
  }

  // Appel protégé par la session ; gère la session « hors ligne » (PIN vérifié localement) en rétablissant la vraie session au retour du réseau
  function silentPin() {
    if (!memPin || !cur.dt) return Promise.reject(new Error('AUTH'));
    return rpc('pin', [cur.dt, memPin], 20000).then(function (r) { if (r && r.ok) { realSt = r.st; return; } throw new Error('AUTH'); });
  }
  function protectedCall(op, args, ms) {
    var st = args[0], a = args.slice();
    var go = function () { a[0] = st === 'offline' ? realSt : st; return rpc(op, a, ms).then(function (r) { cur.st = a[0]; setTimeout(flush, 200); return r; }); };
    if (st === 'offline' && !realSt) return silentPin().then(go);
    return go().then(null, function (e) { if (e && e.message === 'AUTH' && st === 'offline') return silentPin().then(go); throw e; });
  }
  function viaCache(key, op, args, decorate) {
    return protectedCall(op, args).then(function (r) { kvSet(key, { v: r, t: Date.now() }); return r; }, function (e) {
      if (!e || !e.net) throw e;
      return kvGet(key).then(function (c) {
        if (!c) throw new Error('Hors ligne : aucune copie disponible. Ouvre l\u2019appli une fois avec le réseau.');
        return decorate ? decorate(c) : c.v;
      });
    });
  }
  var offlineData = function (c) { return Object.assign({}, c.v, { offline: true, cachedAt: c.t }); };
  function needNet() { throw new Error('Hors ligne : cette action nécessite le réseau.'); }
  function guard(fn) { return function () { var a = arguments; return protectedCall.apply(null, fn.apply(null, a)).then(null, function (e) { if (e && e.net) needNet(); throw e; }); }; }

  // ───────── File d'attente d'envoi ─────────
  function saveOutbox() { return kvSet('outbox', OUTBOX); }
  function newCid() { return 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function enqueue(req) {
    OUTBOX.push({ id: req.cid, req: req, subject: req.subject || '', to: String(req.to || '').slice(0, 80), queuedAt: Date.now(), attempts: 0, error: '' });
    saveOutbox(); ev('rc-state');
  }
  var flushing = false;
  function flush(force) {
    if (flushing || DEMO || !OUTBOX.length || isOff() || !cur.st) return Promise.resolve();
    flushing = true;
    var list = OUTBOX.slice(), i = 0, sent = 0;
    function next() {
      if (i >= list.length) return Promise.resolve();
      var m = list[i++];
      if (!force && m.attempts >= 3) return next();
      return rpc('envoyer', [cur.st, m.req], 120000).then(function (r) {
        if (r && r.ok) {
          OUTBOX = OUTBOX.filter(function (x) { return x.id !== m.id; }); sent++;
          if (r.failed && r.failed.length) toast('Envoi partiel de « ' + (m.subject || '(sans objet)') + ' » : ' + r.failed.map(function (f) { return f.to; }).join(', ') + ' en échec.', 9000);
        } else { m.attempts++; m.error = (r && r.error) || 'échec'; }
        return saveOutbox().then(next);
      }, function (e) {
        if (e && (e.net || e.message === 'AUTH')) { list.length = 0; return; }   // réseau coupé ou session à rétablir : on réessaiera
        m.attempts++; m.error = String(e && e.message || e); return saveOutbox().then(next);
      });
    }
    return next().then(function () {
      flushing = false; ev('rc-state');
      if (sent) { toast(sent + ' message' + (sent > 1 ? 's' : '') + ' en attente ' + (sent > 1 ? 'envoyés' : 'envoyé') + '.'); ev('rc-sent'); }
    }, function () { flushing = false; });
  }

  // ───────── Opérations de l'interface ─────────
  var H = {
    ricochetAuthState: function (dt) {
      cur.dt = dt || cur.dt;
      return rpc('authState', [dt || ''], 15000).then(function (r) { LS.set('rc.authOn', r && r.on ? '1' : '0'); return r; }, function (e) {
        if (!e || !e.net) throw e;
        if (LS.get('rc.authOn') !== '1') return { on: false, mode: 'open', offline: true };
        return hasPinv().then(function (h) { return { on: true, mode: dt && h ? 'pin' : 'login', locked: 0, offline: true }; });
      });
    },
    ricochetLogin: function (user, pwd, dt) {
      return rpc('login', [user, pwd, dt || ''], 30000).then(function (r) { if (r && r.ok && r.st) { cur.st = r.st; cur.dt = r.dt || dt || ''; realSt = ''; } return r; }, function (e) {
        if (e && e.net) throw new Error('Hors ligne : la connexion complète nécessite le réseau. Si ce PIN a déjà été confirmé ici, saisis-le.');
        throw e;
      });
    },
    ricochetPin: function (dt, pin) {
      cur.dt = dt || cur.dt;
      return rpc('pin', [dt, pin], 20000).then(function (r) {
        if (r && r.ok) { memPin = pin; realSt = r.st; cur.st = r.st; setPinv(pin); }
        return r;
      }, function (e) {
        if (!e || !e.net) throw e;
        return checkPinv(pin).then(function (ok) {
          if (ok === null) return { ok: false, need: 'login', error: 'Hors ligne : ce PIN n\u2019a pas encore été confirmé en ligne sur cet appareil.' };
          if (!ok) return { ok: false, error: 'PIN incorrect.' };
          memPin = pin; realSt = ''; return { ok: true, st: 'offline', offline: true };
        });
      });
    },
    ricochetLogout: function (dt, st, tout) {
      var real = st === 'offline' ? realSt : st;
      memPin = ''; realSt = ''; cur.st = '';
      var done = function () { return { ok: true }; };
      var p = real || tout ? rpc('logout', [dt, real, !!tout], 10000).then(done, done) : Promise.resolve(done());
      return p.then(function (r) { if (tout) { kvDel('pinv'); kvDel('data'); kvDel('init'); kvDel('contacts'); } return r; });
    },
    ricochetData: function (st) { return viaCache('data', 'data', [st], offlineData); },
    ricochetSync: function (st) { return viaCache('data', 'sync', [st], offlineData); },
    ricochetEcrireInit: function (st) { return viaCache('init', 'ecrireInit', [st]); },
    ricochetContacts: function (st) { return viaCache('contacts', 'contacts', [st]); },
    ricochetEnvoyer: function (st, req) {
      req = Object.assign({}, req); if (!req.cid) req.cid = newCid();
      if (req.essai) return protectedCall('envoyer', [st, req], 120000).then(null, function (e) { if (e && e.net) needNet(); throw e; });
      var queue = function () { enqueue(req); return { ok: true, queued: true }; };
      if (isOff()) return Promise.resolve(queue());
      return protectedCall('envoyer', [st, req], 120000).then(null, function (e) { if (e && e.net) return queue(); throw e; });
    },
    ricochetRelance: guard(function (st, id, m) { return ['relance', [st, id, m]]; }),
    ricochetRelanceMulti: guard(function (st, ids, m) { return ['relanceMulti', [st, ids, m]]; }),
    ricochetSetRelanceModele: guard(function (st, t) { return ['setRelanceModele', [st, t]]; }),
    ricochetSetParams: guard(function (st, p) { return ['setParams', [st, p]]; }),
    ricochetResumeMaintenant: guard(function (st) { return ['resumeMaintenant', [st]]; }),
    ricochetCampagne: guard(function (st, a, q, c) { return ['campagne', [st, a, q, c]]; }),
    ricochetCampagnes: guard(function (st, q) { return ['campagnes', [st, q]]; }),
    ricochetCertificat: guard(function (st, id, h) { return ['certificat', [st, id, !!h]]; }),
    ricochetCertificats: guard(function (st, ids) { return ['certificats', [st, ids]]; }),
    ricochetIgnorer: guard(function (st, id, on) { return ['ignorer', [st, id, !!on]]; }),
    ricochetModeleSave: guard(function (st, m) { return ['modeleSave', [st, m]]; }),
    ricochetModeleDel: guard(function (st, id) { return ['modeleDel', [st, id]]; }),
    ricochetProgrammer: guard(function (st, req, t) { return ['programmer', [st, req, t]]; }),
    ricochetProgrammeAnnuler: guard(function (st, id) { return ['programmeAnnuler', [st, id]]; }),
    ricochetSetPrefs: guard(function (st, q) { return ['setPrefs', [st, q]]; }),
    ricochetRapportHebdoMaintenant: guard(function (st) { return ['rapportHebdo', [st]]; }),
    ricochetCampagneCfg: guard(function (st, q) { return ['campagneCfg', [st, q]]; }),
    ricochetCampagneSave: guard(function (st, q) { return ['campagneSave', [st, q]]; }),
    ricochetCampagneDest: guard(function (st, q) { return ['campagneDest', [st, q]]; }),
    ricochetCampagneVerif: guard(function (st, q) { return ['campagneVerif', [st, q]]; }),
    ricochetCampagneImg: guard(function (st, q) { return ['campagneImg', [st, q]]; }),
    ricochetVerrouInfo: guard(function (st) { return ['verrouInfo', [st]]; }),
    ricochetVerrouSet: guard(function (st, q) { return ['verrouSet', [st, q]]; })
  };
  // ───────── Mode démo ─────────
  function demoData() {
    var now = Date.now(), H1 = 3600000, D = 86400000;
    var rcp = [['anne.martin@exemple.test', 'Anne MARTIN'], ['bruno.leroy@exemple.test', 'Bruno LEROY'], ['claire.dupont@exemple.test', 'Claire DUPONT'], ['eloise.bernard@exemple.test', 'Éloïse BERNARD'], ['marc.petit@exemple.test', 'Marc PETIT']];
    var subj = ['Convocation à l\u2019assemblée générale', 'Planning des formations de janvier', 'Devis du 12 décembre', 'Compte rendu de la réunion', 'Invitation à la cérémonie', 'Relevé des présences', 'Programme de la saison', 'Questions sur le règlement', 'Photos de l\u2019événement', 'Rappel : inscriptions'];
    var mails = [], opens = [], clicks = [], i;
    for (i = 0; i < 14; i++) {
      var r = rcp[i % rcp.length], sent = now - (i * 1.4 + 0.3) * D - (i % 5) * H1, op = (i % 4 === 3) ? 0 : 1 + (i % 3), cl = (i % 5 === 0) ? 1 : 0, id = 'demo' + ('0000' + i).slice(-4) + 'abcd';
      mails.push({ id: id, sent: sent, from: 'demo@exemple.test', to: [r[0]], subject: subj[i % subj.length], thread: 't' + i, opens: op, first: op ? sent + (2 + i % 6) * H1 : 0, ignored: 1, ms: '?', verdict: '', group: '', clicks: cl, relance: 0 });
      for (var k = 0; k < op; k++) opens.push([sent + (2 + i % 6 + k * 7) * H1, id]);
      if (cl) clicks.push([sent + (3 + i % 6) * H1, id, 'https://exemple.test/doc' + i]);
    }
    mails.push({ id: 'demoGroup1abcd', sent: now - 2 * D, from: 'demo@exemple.test', to: [rcp[0][0], rcp[1][0], rcp[2][0]], subject: 'Convocation (envoi groupé)', thread: 'tg', opens: 2, first: now - 2 * D + 5 * H1, ignored: 0, ms: '?', verdict: '', group: 'g-demo', clicks: 0, relance: 0 });
    return { version: 'démo', now: now, mails: mails, opens: opens, clicks: clicks, campagne: null, relanceModele: 'Je me permets de revenir vers vous au sujet de mon précédent message. Avez-vous pu en prendre connaissance ?', params: { actif: true, heure: 8 } };
  }
  var DEMOH = {
    ricochetAuthState: function () { return { on: false, mode: 'open' }; },
    ricochetLogin: function () { return { ok: true, open: true }; },
    ricochetPin: function () { return { ok: true, open: true }; },
    ricochetLogout: function () { return { ok: true }; },
    ricochetData: function () { return demoData(); },
    ricochetSync: function () { return demoData(); },
    ricochetEcrireInit: function () { return { ok: true, me: 'demo@exemple.test', def: 'demo@exemple.test', from: [{ email: 'demo@exemple.test', name: 'Prénom NOM', sig: '<div>Prénom NOM<br>Responsable de projets</div>', def: true }, { email: 'contact@exemple.test', name: 'Association exemple', sig: '', def: false }], sigOk: true, quota: 100 }; },
    ricochetContacts: function () { return { ok: true, src: 'demo', list: [{ n: 'Anne MARTIN', e: 'anne.martin@exemple.test' }, { n: 'Bruno LEROY', e: 'bruno.leroy@exemple.test' }, { n: 'Claire DUPONT', e: 'claire.dupont@exemple.test' }, { n: 'Éloïse BERNARD', e: 'eloise.bernard@exemple.test' }, { n: 'Marc PETIT', e: 'marc.petit@exemple.test' }] }; },
    ricochetEnvoyer: function (st, req) { var n = String(req.to || '').split(/[,;]/).filter(function (x) { return x.trim(); }).length || 1; return { ok: true, essai: !!req.essai, sent: req.individual ? n : 1, failed: [], tracked: !!(req.opens || req.clicks), warn: 'Mode démo : rien n\u2019a été envoyé.' }; },
    ricochetRelance: function () { return { ok: true, url: '#' }; },
    ricochetRelanceMulti: function (st, ids) { return { ok: true, done: (ids || []).length, errors: [] }; },
    ricochetSetRelanceModele: function (st, t) { return t; },
    ricochetSetParams: function (st, p) { return { ok: true, params: p }; },
    ricochetResumeMaintenant: function () { return { ok: true, message: 'Démo : aucun rapport envoyé.' }; },
    ricochetCampagne: function () { return { ok: true, message: 'Démo : aucun message envoyé.' }; },
    ricochetCertificat: function () { return { ok: false, error: 'Le certificat PDF n\u2019est pas disponible en mode démo.' }; },
    ricochetCertificats: function () { return { ok: false, error: 'Les certificats PDF ne sont pas disponibles en mode démo.' }; },
    ricochetIgnorer: function (st, id, on) { return { ok: true, id: id, moi: !!on }; },
    ricochetModeleSave: function (st, m) { return { ok: true, id: 'demo-m', modeles: [{ id: 'demo-m', nom: m.nom, objet: m.objet || '', corps: m.corps, maj: Date.now() }] }; },
    ricochetModeleDel: function () { return { ok: true, modeles: [] }; },
    ricochetProgrammer: function () { return { ok: false, error: 'Démo : aucun envoi n\u2019est programmé.' }; },
    ricochetProgrammeAnnuler: function () { return { ok: true, programmes: [] }; },
    ricochetSetPrefs: function (st, q) { return { ok: true, prefs: Object.assign({ opens: true, clicks: true, indiv: false, signature: true, footer: false, relanceJours: 3, compareMs: false, hebdo: false, hebdoJour: 1, hebdoJours: 3 }, q) }; },
    ricochetRapportHebdoMaintenant: function () { return { ok: true, message: 'Démo : aucun rapport envoyé.' }; },
    ricochetCampagnes: function () { return { ok: false, error: 'Démo : la campagne n\u2019est pas disponible.' }; },
    ricochetCampagneCfg: function () { return { ok: true, prepared: true, aliases: ['demo@exemple.test'], fixes: [], campagnes: [], listes: [], cfg: null }; },
    ricochetCampagneSave: function () { return { ok: false, error: 'Démo : la campagne n\u2019est pas disponible.' }; },
    ricochetCampagneDest: function () { return { ok: false, error: 'Démo : la campagne n\u2019est pas disponible.' }; },
    ricochetCampagneVerif: function () { return { ok: false, error: 'Démo : la campagne n\u2019est pas disponible.' }; },
    ricochetCampagneImg: function () { return { ok: false, error: 'Démo : aucune image enregistrée.' }; },
    ricochetVerrouInfo: function () { return { ok: true, actif: false, jours: 5, appareils: 0 }; },
    ricochetVerrouSet: function () { return { ok: false, error: 'Démo : le verrou n\u2019est pas disponible.' }; }
  };

  // ───────── google.script.run de remplacement ─────────
  function mkRun(ok, ko) {
    var o = { withSuccessHandler: function (f) { return mkRun(f, ko); }, withFailureHandler: function (f) { return mkRun(ok, f); } };
    Object.keys(H).forEach(function (name) {
      o[name] = function () {
        var args = [].slice.call(arguments);
        setTimeout(function () {
          new Promise(function (res) { res((DEMO ? DEMOH : H)[name].apply(null, args)); }).then(function (r) { if (ok) ok(r); }, function (e) { if (ko) ko(e); else if (window.console) console.error(e); });
        }, 0);
      };
    });
    return o;
  }
  window.google = { script: { run: mkRun(null, null) } };

  // ───────── API pour l'interface ─────────
  window.RicochetPWA = {
    offline: function () { return !DEMO && isOff(); },
    demo: DEMO,
    outbox: function () { return OUTBOX.slice(); },
    removeOutbox: function (id) { OUTBOX = OUTBOX.filter(function (m) { return m.id !== id; }); saveOutbox(); ev('rc-state'); },
    flush: function () { return flush(true); },
    reset: function () { LS.del('rc.cfg'); location.reload(); },
    clearCache: function () { return Promise.all([kvDel('data'), kvDel('init'), kvDel('contacts'), kvDel('pinv')]).then(function () { toast('Copie hors ligne effacée.'); }); },
    address: function () { return CFG && CFG.url ? CFG.url : ''; }
  };
  // Retour du réseau : on rétablit la vraie session (PIN gardé en mémoire seulement), puis on vide la file d'attente
  window.addEventListener('online', function () {
    OFF = false; ev('rc-state');
    var back = function () { setTimeout(flush, 300); ev('rc-sent'); };
    if (!cur.st && memPin && cur.dt) silentPin().then(function () { cur.st = realSt; back(); }, function () { /* session à ressaisir */ });
    else setTimeout(flush, 500);
  });
  window.addEventListener('offline', function () { OFF = true; ev('rc-state'); });
  setInterval(flush, 30000);
  kvGet('outbox').then(function (v) { if (Array.isArray(v)) { OUTBOX = v; ev('rc-state'); } });

  // ───────── Écran de configuration (première ouverture) et barre de démo ─────────
  function parseAddress(txt) {
    try {
      var u = new URL(String(txt || '').trim()), base = u.origin + u.pathname, k = u.searchParams.get('k') || '';
      if (!URLRE.test(base)) return null;
      if (!/^[0-9a-f]{32,}$/i.test(k)) return null;
      return { url: base, k: k };
    } catch (e) { return null; }
  }
  function repoLink() {
    var h = location.hostname, p = location.pathname.split('/').filter(Boolean)[0];
    return /\.github\.io$/.test(h) && p ? 'https://github.com/' + h.split('.')[0] + '/' + p : '';
  }
  function showSetup() {
    var box = document.createElement('div');
    box.style.cssText = 'position:fixed;inset:0;z-index:2000;background:#f6f4f0;display:flex;align-items:center;justify-content:center;padding:20px;font:15px/1.5 -apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#1f2430;overflow:auto';
    var link = repoLink();
    box.innerHTML = '<div style="background:#fff;border:1px solid #e7e5e0;border-radius:16px;padding:26px;width:100%;max-width:460px;box-shadow:0 10px 40px rgba(143,90,23,.12)">' +
      '<div style="display:flex;align-items:center;gap:10px;font-weight:700;font-size:20px;justify-content:center;margin-bottom:8px"><svg viewBox="0 0 32 32" width="30" height="30"><circle cx="16" cy="16" r="15" fill="#cf8933"/><path d="M9 16.5l4.8 4.8L23.5 11" fill="none" stroke="#fff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>Ricochet</div>' +
      '<p style="text-align:center;color:#6b7280;margin:0 0 16px">Suivi des ouvertures et des clics pour Gmail, hébergé chez toi. Cette appli se connecte à <b>ton</b> serveur et fonctionne aussi hors ligne.</p>' +
      '<label style="display:block;font-size:13px;color:#6b7280;margin-bottom:4px" for="rc-addr">Adresse de l\u2019interface (ligne INTERFACE du menu Ricochet &gt; Adresses)</label>' +
      '<input id="rc-addr" type="url" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="https://script.google.com/macros/s/…/exec?k=…" style="width:100%;font:inherit;padding:10px 12px;border:1px solid #e7e5e0;border-radius:9px">' +
      '<div id="rc-err" style="color:#8a1c13;font-size:13.5px;margin-top:8px"></div>' +
      '<button id="rc-save" style="width:100%;margin-top:12px;border:1px solid #cf8933;background:#cf8933;color:#fff;border-radius:9px;padding:11px;font:inherit;font-weight:600;cursor:pointer">Enregistrer et ouvrir</button>' +
      '<button id="rc-demo" style="width:100%;margin-top:8px;border:1px solid #cf8933;background:#fff;color:#8f5a17;border-radius:9px;padding:11px;font:inherit;font-weight:600;cursor:pointer">Essayer la démo (données fictives)</button>' +
      '<p style="font-size:12.5px;color:#6b7280;margin:14px 0 0">L\u2019adresse reste dans le stockage de ce navigateur : elle n\u2019est envoyée qu\u2019à Google (ton Apps Script). Elle contient ta clé secrète : ne la partage pas.' + (link ? ' <a href="' + link + '" target="_blank" rel="noopener">Projet sur GitHub</a>' : '') + '</p></div>';
    document.body.appendChild(box);
    var inp = box.querySelector('#rc-addr'), err = box.querySelector('#rc-err'), go = box.querySelector('#rc-save');
    go.onclick = function () {
      var c = parseAddress(inp.value);
      if (!c) { err.textContent = 'Adresse incorrecte : elle doit ressembler à https://script.google.com/macros/s/…/exec?k=… (ligne INTERFACE).'; return; }
      go.disabled = true; err.textContent = 'Vérification…';
      CFG = { url: c.url, k: c.k };
      rpc('authState', [''], 20000).then(function () { LS.set('rc.cfg', JSON.stringify(CFG)); location.reload(); }, function (e) {
        CFG = null; go.disabled = false;
        err.textContent = e && e.net ? 'Pas de réseau : la première connexion doit se faire en ligne.' : String(e && e.message || e);
      });
    };
    box.querySelector('#rc-demo').onclick = function () { LS.set('rc.cfg', JSON.stringify({ demo: true })); location.reload(); };
  }
  function demoBar() {
    var b = document.createElement('div');
    b.style.cssText = 'position:sticky;top:0;z-index:50;background:#1f2430;color:#fff;padding:8px 14px;font:14px -apple-system,Segoe UI,Roboto,Arial,sans-serif;display:flex;gap:12px;align-items:center;justify-content:center;flex-wrap:wrap';
    b.innerHTML = '<span>Mode démo : données fictives, rien n\u2019est envoyé.</span><button style="border:1px solid #fff;background:none;color:#fff;border-radius:8px;padding:4px 10px;font:inherit;cursor:pointer">Quitter la démo</button>';
    b.querySelector('button').onclick = function () { LS.del('rc.cfg'); location.reload(); };
    document.body.insertBefore(b, document.body.firstChild);
  }
  function boot() {
    if (!CFG) showSetup();
    else if (DEMO) demoBar();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
