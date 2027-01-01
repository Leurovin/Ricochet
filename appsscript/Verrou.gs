/**
 * Ricochet – verrou d'accès à l'interface (version 010127-1716)
 *
 * Principe :
 *  - identifiant + mot de passe à la première ouverture (ou après plus de N jours sans utilisation : 5 par défaut) ;
 *  - ensuite, simple PIN (4 à 12 caractères) sur le même appareil ;
 *  - chaque fonction de l'interface vérifie un jeton de session côté Google : sans jeton valide, elle est refusée ;
 *  - seules des empreintes (SHA-256 salé) sont conservées dans les propriétés du script, jamais les secrets eux-mêmes ;
 *  - 5 essais ratés = blocage de 15 minutes ; 3 PIN faux de suite = l'appareil doit refaire une connexion complète.
 *
 * Tant que le verrou n'est pas défini (menu Ricochet > Verrou d'accès), l'interface reste ouverte comme avant.
 */
const AUTH = { SESS_MS: 4 * 3600000, DAYS: 5, MAX_FAIL: 5, LOCK_MS: 15 * 60000, ITER: 1000, PIN_FAILS: 3, MAX_DEV: 20, PIN_MIN: 4, PIN_MAX: 12 };

// ───────────── Utilitaires ─────────────
function authGet_(k, def) {
  try { var v = PropertiesService.getScriptProperties().getProperty(k); return v ? JSON.parse(v) : def; } catch (e) { return def; }
}
function authSet_(k, v) { PropertiesService.getScriptProperties().setProperty(k, JSON.stringify(v)); }
function authDel_(k) { PropertiesService.getScriptProperties().deleteProperty(k); }
function authCfg_() { var c = authGet_('auth', null); return c && c.uHash && c.pHash ? c : null; }
function authDays_() { var c = authCfg_(); var d = c && parseInt(c.days, 10); return d >= 1 && d <= 60 ? d : AUTH.DAYS; }

function sha_(s) {
  var b = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s), Utilities.Charset.UTF_8), o = '';
  for (var i = 0; i < b.length; i++) { var x = (b[i] < 0 ? b[i] + 256 : b[i]).toString(16); o += (x.length < 2 ? '0' : '') + x; }
  return o;
}
function hashSecret_(salt, secret) {
  var h = salt + '|' + secret;
  for (var i = 0; i < AUTH.ITER; i++) h = sha_(h + salt);
  return h;
}
function eqConst_(a, b) {
  a = String(a); b = String(b);
  if (a.length !== b.length) return false;
  var d = 0;
  for (var i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
function newToken_() { return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''); }
function credKey_(user, pwd) { return String(user || '').trim().toLowerCase() + '\n' + String(pwd || ''); }

// Blocage global après trop d'essais ratés
function authLockedMin_() {
  var f = authGet_('authFail', { n: 0, until: 0 });
  return f.until > Date.now() ? Math.ceil((f.until - Date.now()) / 60000) : 0;
}
function authFailed_() {
  var f = authGet_('authFail', { n: 0, until: 0 });
  f.n = (f.n || 0) + 1;
  var left = AUTH.MAX_FAIL - f.n;
  if (left <= 0) { f.until = Date.now() + AUTH.LOCK_MS; f.n = 0; left = 0; }
  authSet_('authFail', f);
  return left;
}
function authSuccess_() { authSet_('authFail', { n: 0, until: 0 }); }

// Appareils de confiance (jeton long) et sessions (jeton court)
function devValid_(dev, days) { return !!dev && (Date.now() - dev.last) <= days * 86400000; }
function newSession_() {
  var st = newToken_(), map = authGet_('authSess', {}), now = Date.now();
  Object.keys(map).forEach(function (k) { if (map[k].exp < now) delete map[k]; });
  map[sha_(st)] = { exp: now + AUTH.SESS_MS, t: now };
  authSet_('authSess', map);
  return st;
}
function newDevice_() {
  var dt = newToken_(), map = authGet_('authDev', {}), now = Date.now(), days = authDays_();
  Object.keys(map).forEach(function (k) { if (!devValid_(map[k], days)) delete map[k]; });
  var keys = Object.keys(map);
  if (keys.length >= AUTH.MAX_DEV) {
    keys.sort(function (a, b) { return map[a].last - map[b].last; });
    delete map[keys[0]];
  }
  map[sha_(dt)] = { last: now, fails: 0 };
  authSet_('authDev', map);
  return dt;
}

/** Vérification appelée au début de chaque fonction de l'interface. Lève 'AUTH' si le jeton est absent ou expiré. */
function needAuth_(st) {
  if (!authCfg_()) return;
  var err = new Error('AUTH');
  if (!st) throw err;
  var map = authGet_('authSess', {}), h = sha_(st), e = map[h], now = Date.now();
  if (!e || e.exp < now) throw err;
  if (now - e.t > 600000) { e.exp = now + AUTH.SESS_MS; e.t = now; map[h] = e; authSet_('authSess', map); }
}

// ───────────── Fonctions appelées par l'écran de connexion (sans jeton de session) ─────────────
function ricochetAuthState(dt) {
  var c = authCfg_();
  if (!c) return { on: false, mode: 'open' };
  var dev = dt ? authGet_('authDev', {})[sha_(dt)] : null;
  return { on: true, mode: devValid_(dev, authDays_()) ? 'pin' : 'login', locked: authLockedMin_(), days: authDays_() };
}

function ricochetLogin(user, pwd, dt) {
  var c = authCfg_();
  if (!c) return { ok: true, open: true };
  var m = authLockedMin_();
  if (m) return { ok: false, locked: m, error: 'Trop d\u2019essais. Réessaie dans ' + m + ' min.' };
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return { ok: false, error: 'Occupé, réessaie dans un instant.' };
  try {
    if (!eqConst_(hashSecret_(c.uSalt, credKey_(user, pwd)), c.uHash)) {
      var left = authFailed_();
      return { ok: false, locked: authLockedMin_(), error: left > 0 ? 'Identifiant ou mot de passe incorrect (' + left + ' essai(s) restant(s)).' : 'Trop d\u2019essais. Accès bloqué ' + Math.round(AUTH.LOCK_MS / 60000) + ' min.' };
    }
    authSuccess_();
    var map = authGet_('authDev', {}), key = dt ? sha_(dt) : '';
    if (key && map[key]) { map[key].last = Date.now(); map[key].fails = 0; authSet_('authDev', map); }
    else dt = newDevice_();
    return { ok: true, st: newSession_(), dt: dt, days: authDays_() };
  } finally { lock.releaseLock(); }
}

function ricochetPin(dt, pin) {
  var c = authCfg_();
  if (!c) return { ok: true, open: true };
  var m = authLockedMin_();
  if (m) return { ok: false, locked: m, error: 'Trop d\u2019essais. Réessaie dans ' + m + ' min.' };
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return { ok: false, error: 'Occupé, réessaie dans un instant.' };
  try {
    var map = authGet_('authDev', {}), key = dt ? sha_(dt) : '', dev = key ? map[key] : null;
    if (!devValid_(dev, authDays_())) { if (key) { delete map[key]; authSet_('authDev', map); } return { ok: false, need: 'login', error: 'Appareil non reconnu : connecte-toi avec ton identifiant.' }; }
    if (!eqConst_(hashSecret_(c.pSalt, String(pin || '')), c.pHash)) {
      var left = authFailed_();
      dev.fails = (dev.fails || 0) + 1;
      if (dev.fails >= AUTH.PIN_FAILS) { delete map[key]; authSet_('authDev', map); return { ok: false, need: 'login', error: 'PIN faux trop de fois : connecte-toi avec ton identifiant.' }; }
      map[key] = dev; authSet_('authDev', map);
      return { ok: false, locked: authLockedMin_(), error: 'PIN incorrect (' + (AUTH.PIN_FAILS - dev.fails) + ' essai(s) avant la connexion complète).' };
    }
    authSuccess_();
    dev.last = Date.now(); dev.fails = 0; map[key] = dev; authSet_('authDev', map);
    return { ok: true, st: newSession_(), days: authDays_() };
  } finally { lock.releaseLock(); }
}

/** Se verrouiller : oublie la session ; avec « tout » = oublie aussi l'appareil (identifiant demandé ensuite). */
function ricochetLogout(dt, st, tout) {
  try {
    if (st) { var s = authGet_('authSess', {}); delete s[sha_(st)]; authSet_('authSess', s); }
    if (tout && dt) { var d = authGet_('authDev', {}); delete d[sha_(dt)]; authSet_('authDev', d); }
  } catch (e) { /* rien */ }
  return { ok: true };
}

// ───────────── Fonctions de l'interface, protégées par le jeton ─────────────
// Les fonctions d'origine, suffixées par « _ », ne sont plus appelables depuis la page : seules ces enveloppes le sont.
function ricochetData(st) { needAuth_(st); return ricochetData_(); }
function ricochetSync(st) { needAuth_(st); return ricochetSync_(); }
function ricochetEcrireInit(st) { needAuth_(st); return ricochetEcrireInit_(); }
function ricochetContacts(st) { needAuth_(st); return ricochetContacts_(); }
function ricochetEnvoyer(st, req) { needAuth_(st); return ricochetEnvoyer_(req); }
function ricochetRelance(st, id, modele) { needAuth_(st); return ricochetRelance_(id, modele); }
function ricochetRelanceMulti(st, ids, modele) { needAuth_(st); return ricochetRelanceMulti_(ids, modele); }
function ricochetSetRelanceModele(st, txt) { needAuth_(st); return ricochetSetRelanceModele_(txt); }
function ricochetSetParams(st, p) { needAuth_(st); return ricochetSetParams_(p); }
function ricochetResumeMaintenant(st) { needAuth_(st); return ricochetResumeMaintenant_(); }
function ricochetCertificat(st, id, htmlSeul) { needAuth_(st); return ricochetCertificat_(id, !!htmlSeul); }
function ricochetCampagne(st, action, quand, cid) { needAuth_(st); return ricochetCampagne_(action, quand, cid); }
function ricochetCampagnes(st, q) { needAuth_(st); return ricochetCampagnes_(q); }
function ricochetModeleSave(st, m) { needAuth_(st); return ricochetModeleSave_(m); }
function ricochetModeleDel(st, id) { needAuth_(st); return ricochetModeleDel_(id); }
function ricochetProgrammer(st, req, quand) { needAuth_(st); return ricochetProgrammer_(req, quand); }
function ricochetProgrammeAnnuler(st, id) { needAuth_(st); return ricochetProgrammeAnnuler_(id); }
function ricochetSetPrefs(st, q) { needAuth_(st); return ricochetSetPrefs_(q); }
function ricochetRapportHebdoMaintenant(st) { needAuth_(st); return ricochetRapportHebdoMaintenant_(); }
function ricochetCampagneCfg(st, q) { needAuth_(st); return ricochetCampagneCfg_(q); }
function ricochetCampagneSave(st, q) { needAuth_(st); return ricochetCampagneSave_(q); }
function ricochetCampagneDest(st, q) { needAuth_(st); return ricochetCampagneDest_(q); }
function ricochetCampagneImg(st, q) { needAuth_(st); return ricochetCampagneImg_(q); }
function ricochetCampagneVerif(st, q) { needAuth_(st); return ricochetCampagneVerif_(q); }
function ricochetIgnorer(st, id, on) { needAuth_(st); return ricochetIgnorer_(id, on); }
function ricochetCertificats(st, ids) { needAuth_(st); return ricochetCertificats_(ids); }
function ricochetVerrouInfo(st) { needAuth_(st); return ricochetVerrouInfo_(); }
function ricochetVerrouSet(st, q) { needAuth_(st); return ricochetVerrouSet_(q); }

// Gestion du verrou depuis l'application : changer le PIN ou le mot de passe, la durée, fermer les sessions.
// Chaque changement exige le mot de passe actuel. La création et la désactivation du verrou restent réservées au menu du Sheet.
function ricochetVerrouInfo_() {
  var c = authCfg_();
  return { ok: true, actif: !!c, jours: authDays_(), appareils: Object.keys(authGet_('authDev', {})).length, pinMin: AUTH.PIN_MIN, pinMax: AUTH.PIN_MAX };
}
function ricochetVerrouSet_(q) {
  q = q || {};
  var c = authCfg_();
  if (!c) return { ok: false, error: 'Le verrou n\u2019est pas défini : il se crée depuis le menu du Sheet (Ricochet > Verrou d\u2019accès).' };
  var m = authLockedMin_();
  if (m) return { ok: false, error: 'Trop d\u2019essais. Réessaie dans ' + m + ' min.' };
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return { ok: false, error: 'Occupé, réessaie dans un instant.' };
  try {
    if (!eqConst_(hashSecret_(c.uSalt, credKey_(q.user, q.pwd)), c.uHash)) {
      var left = authFailed_();
      return { ok: false, error: left > 0 ? 'Identifiant ou mot de passe actuel incorrect (' + left + ' essai(s) restant(s)).' : 'Trop d\u2019essais. Accès bloqué.' };
    }
    authSuccess_();
    var msg = '';
    if (q.op === 'pin') {
      var pin = String(q.valeur || '');
      if (pin.length < AUTH.PIN_MIN || pin.length > AUTH.PIN_MAX) return { ok: false, error: 'Le PIN doit contenir de ' + AUTH.PIN_MIN + ' à ' + AUTH.PIN_MAX + ' caractères.' };
      c.pSalt = newToken_().slice(0, 24); c.pHash = hashSecret_(c.pSalt, pin);
      authSet_('auth', c); authDel_('authSess');
      msg = 'PIN modifié. Les sessions ouvertes sont fermées : saisis le nouveau PIN.';
    } else if (q.op === 'mdp') {
      var np = String(q.valeur || '');
      if (np.length < 8) return { ok: false, error: 'Le mot de passe doit contenir au moins 8 caractères.' };
      c.uSalt = newToken_().slice(0, 24); c.uHash = hashSecret_(c.uSalt, credKey_(q.user, np));
      authSet_('auth', c); authDel_('authSess'); authDel_('authDev');
      msg = 'Mot de passe modifié. Tous les appareils doivent se reconnecter.';
    } else if (q.op === 'duree') {
      var d = parseInt(q.valeur, 10);
      if (!(d >= 1 && d <= 60)) return { ok: false, error: 'Choisis un nombre de jours entre 1 et 60.' };
      c.days = d; authSet_('auth', c);
      msg = 'Durée enregistrée : ' + d + ' jour(s).';
    } else if (q.op === 'fermer') {
      authDel_('authDev'); authDel_('authSess');
      msg = 'Toutes les sessions et tous les appareils de confiance sont oubliés.';
    } else return { ok: false, error: 'Opération inconnue.' };
    return { ok: true, message: msg, info: ricochetVerrouInfo_() };
  } finally { lock.releaseLock(); }
}

// ───────────── Menu « Ricochet > Verrou d'accès » (utilisable uniquement depuis le Sheet) ─────────────
function ask_(ui, titre, texte) {
  var r = ui.prompt(titre, texte, ui.ButtonSet.OK_CANCEL);
  return r.getSelectedButton() === ui.Button.OK ? String(r.getResponseText() || '').trim() : null;
}

function verrouDefinir() {
  var ui = SpreadsheetApp.getUi();   // lève une erreur hors du Sheet : impossible à lancer depuis la page web
  var avert = '\n\n(La saisie est visible à l\u2019écran : fais-le à l\u2019abri des regards. Rien n\u2019est enregistré en clair.)';
  var user = ask_(ui, 'Verrou : identifiant', 'Choisis un identifiant (3 caractères minimum).' + avert);
  if (user === null) return;
  if (user.length < 3) { ui.alert('Identifiant trop court.'); return; }
  var pwd = ask_(ui, 'Verrou : mot de passe', 'Choisis un mot de passe de 10 caractères minimum (idéalement une phrase).' + avert);
  if (pwd === null) return;
  if (pwd.length < 10) { ui.alert('Mot de passe trop court (10 caractères minimum).'); return; }
  var pwd2 = ask_(ui, 'Verrou : confirmation', 'Saisis le mot de passe une seconde fois.');
  if (pwd2 === null) return;
  if (pwd2 !== pwd) { ui.alert('Les deux mots de passe sont différents. Rien n\u2019a été modifié.'); return; }
  var pin = ask_(ui, 'Verrou : PIN', 'Choisis un PIN de 4 à 12 caractères (chiffres, lettres ou les deux). Il remplace le mot de passe pendant ' + authDays_() + ' jours sur un appareil déjà connecté.' + avert);
  if (pin === null) return;
  if (pin.length < AUTH.PIN_MIN || pin.length > AUTH.PIN_MAX) { ui.alert('Le PIN doit contenir de ' + AUTH.PIN_MIN + ' à ' + AUTH.PIN_MAX + ' caractères. Rien n\u2019a été modifié.'); return; }
  var old = authCfg_();
  var uSalt = newToken_().slice(0, 24), pSalt = newToken_().slice(0, 24);
  authSet_('auth', { uSalt: uSalt, uHash: hashSecret_(uSalt, credKey_(user, pwd)), pSalt: pSalt, pHash: hashSecret_(pSalt, pin), days: old ? old.days : AUTH.DAYS });
  authDel_('authDev'); authDel_('authSess'); authSuccess_();
  ui.alert('Verrou activé.\n\nTous les appareils devront se reconnecter avec l\u2019identifiant et le mot de passe. Note-les dans ton gestionnaire de mots de passe : ils ne sont pas récupérables, seulement remplaçables par cette même commande.');
}

function verrouChangerPin() {
  var ui = SpreadsheetApp.getUi(), c = authCfg_();
  if (!c) { ui.alert('Définis d\u2019abord l\u2019identifiant et le mot de passe (Verrou d\u2019accès > Définir).'); return; }
  var pin = ask_(ui, 'Nouveau PIN', 'PIN de 4 à 12 caractères (saisie visible).');
  if (pin === null) return;
  if (pin.length < AUTH.PIN_MIN || pin.length > AUTH.PIN_MAX) { ui.alert('Le PIN doit contenir de ' + AUTH.PIN_MIN + ' à ' + AUTH.PIN_MAX + ' caractères. Rien n\u2019a été modifié.'); return; }
  c.pSalt = newToken_().slice(0, 24); c.pHash = hashSecret_(c.pSalt, pin);
  authSet_('auth', c);
  authDel_('authSess');
  ui.alert('PIN modifié. Les sessions ouvertes sont fermées ; chaque appareil saisira le nouveau PIN.');
}

function verrouDuree() {
  var ui = SpreadsheetApp.getUi(), c = authCfg_();
  if (!c) { ui.alert('Définis d\u2019abord le verrou.'); return; }
  var r = ask_(ui, 'Durée du PIN', 'Nombre de jours (1 à 60) pendant lesquels un appareil connecté demande seulement le PIN. Actuellement : ' + authDays_() + '.');
  if (r === null) return;
  var d = parseInt(r, 10);
  if (!(d >= 1 && d <= 60)) { ui.alert('Choisis un nombre entre 1 et 60.'); return; }
  c.days = d; authSet_('auth', c);
  ui.alert('Enregistré : ' + d + ' jour(s).');
}

function verrouFermerSessions() {
  var ui = SpreadsheetApp.getUi();
  authDel_('authDev'); authDel_('authSess');
  ui.alert('Toutes les sessions et tous les appareils de confiance sont oubliés. Il faudra se reconnecter partout avec l\u2019identifiant et le mot de passe.');
}

function verrouDebloquer() {
  var ui = SpreadsheetApp.getUi();
  authSuccess_();
  ui.alert('Blocage levé.');
}

function verrouDesactiver() {
  var ui = SpreadsheetApp.getUi();
  if (ui.alert('Désactiver le verrou ?', 'L\u2019interface s\u2019ouvrira de nouveau sans identifiant (l\u2019adresse avec la clé reste nécessaire).', ui.ButtonSet.YES_NO) !== ui.Button.YES) return;
  ['auth', 'authDev', 'authSess', 'authFail'].forEach(authDel_);
  ui.alert('Verrou désactivé.');
}

function verrouEtat() {
  var ui = SpreadsheetApp.getUi(), c = authCfg_();
  ui.alert(c ? 'Verrou ACTIF.\nPIN valable ' + authDays_() + ' jour(s) sur un appareil connecté.\nAppareils de confiance : ' + Object.keys(authGet_('authDev', {})).length + '.' + (authLockedMin_() ? '\nAccès bloqué encore ' + authLockedMin_() + ' min.' : '') : 'Verrou NON défini : l\u2019interface est ouverte à qui connaît l\u2019adresse complète.');
}


// ───────────── API pour l'appli hors ligne (PWA hébergée ailleurs, ex. GitHub Pages) ─────────────
// Même protection que l'interface : la clé dans la requête, puis le verrou (jeton de session) pour tout sauf la connexion.
// Seules les opérations de cette liste sont appelables ; rien d'autre du script n'est exposé.
function rpc_(req) {
  var op = String(req.op || ''), args = Array.isArray(req.args) ? req.args : [];
  var table = {
    authState: ricochetAuthState, login: ricochetLogin, pin: ricochetPin, logout: ricochetLogout,
    data: ricochetData, sync: ricochetSync, ecrireInit: ricochetEcrireInit, contacts: ricochetContacts,
    envoyer: rpcEnvoyer_, relance: ricochetRelance, relanceMulti: ricochetRelanceMulti,
    setRelanceModele: ricochetSetRelanceModele, setParams: ricochetSetParams, resumeMaintenant: ricochetResumeMaintenant, campagne: ricochetCampagne, certificat: ricochetCertificat,
    certificats: ricochetCertificats, ignorer: ricochetIgnorer, modeleSave: ricochetModeleSave, modeleDel: ricochetModeleDel, programmer: ricochetProgrammer, programmeAnnuler: ricochetProgrammeAnnuler,
    setPrefs: ricochetSetPrefs, rapportHebdo: ricochetRapportHebdoMaintenant, campagneCfg: ricochetCampagneCfg, campagnes: ricochetCampagnes, campagneSave: ricochetCampagneSave,
    campagneDest: ricochetCampagneDest, campagneVerif: ricochetCampagneVerif, campagneImg: ricochetCampagneImg, verrouInfo: ricochetVerrouInfo, verrouSet: ricochetVerrouSet
  };
  if (!table.hasOwnProperty(op)) return { ok: false, error: 'opération inconnue' };
  try { return { ok: true, r: table[op].apply(null, args) }; }
  catch (e) {
    var m = String(e && e.message ? e.message : e);
    return /(^|[^A-Za-z])AUTH([^A-Za-z]|$)/.test(m) ? { ok: false, auth: true, error: 'AUTH' } : { ok: false, error: m };
  }
}

// Envoi depuis l'appli hors ligne : un identifiant de requête (cid) évite les doublons si la même demande est rejouée
// (coupure réseau au mauvais moment, nouvel essai automatique).
function rpcEnvoyer_(st, req) {
  needAuth_(st);
  req = req || {};
  var cid = String(req.cid || '').slice(0, 64);
  if (!cid) return ricochetEnvoyer_(req);
  var done = authGet_('rpcCids', {});
  if (done[cid]) return done[cid].res ? Object.assign({}, done[cid].res, { dup: true }) : { ok: false, error: 'Cet envoi est déjà en cours.' };
  done[cid] = { t: Date.now() };
  var keys = Object.keys(done);
  if (keys.length > 40) { keys.sort(function (a, b) { return done[a].t - done[b].t; }); delete done[keys[0]]; }
  authSet_('rpcCids', done);
  var res;
  try { res = ricochetEnvoyer_(req); }
  catch (e) { var d0 = authGet_('rpcCids', {}); delete d0[cid]; authSet_('rpcCids', d0); throw e; }
  var d = authGet_('rpcCids', {});
  if (res && res.ok) d[cid] = { t: Date.now(), res: { ok: true, essai: !!res.essai, sent: res.sent, failed: res.failed || [], tracked: !!res.tracked, group: res.group || '' } };
  else delete d[cid];   // échec complet : on peut réessayer avec le même identifiant
  authSet_('rpcCids', d);
  return res;
}
