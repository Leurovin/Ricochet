/**
 * Ricochet – campagnes (version 010127-1716)
 * Plusieurs campagnes, des listes de diffusion nommées et réutilisables, et une file d'envoi par priorité.
 *
 * Feuilles :
 *   « Campagnes »        une ligne par campagne (objet, message, état, priorité, listes choisies…)
 *   « Liste - <nom> »    une feuille par liste de diffusion (Email, Prénom, Nom, puis colonnes de fusion libres)
 *   « Envois campagnes » le journal : une ligne par adresse traitée (campagne, statut, date, identifiant, erreur)
 *
 * Règle d'envoi : les campagnes « En cours » passent une par une, dans l'ordre de priorité (1 d'abord). Une campagne ne
 * reçoit du quota que lorsque celles qui la précèdent sont terminées. Le quota du jour (toutes campagnes) est plafonné
 * par la limite globale, puis par celle de chaque campagne et par le quota réel de Google.
 */
const CAMPS = { SHEET: 'Campagnes', PROG: 'Envois campagnes', PREFIXE: 'Liste - ', BUDGET_MS: 270000, RESERVE: 5, MAX: 30, MAX_DECL: 8, LIM_DEF: 90 };
const CAMP = CAMPS;   // ancien nom, gardé pour les autres fichiers
const CAMP_HEAD = ['ID', 'Nom', 'Objet', 'Nom affiché', 'Adresse d’expédition', 'Message', 'Limite par jour', 'État', 'Mention de pied', 'Signature Gmail', 'Priorité', 'Début', 'Listes', 'Créée le'];
const CAMP_COL = { titre: 1, objet: 2, nom: 3, de: 4, msg: 5, limite: 6, etat: 7, pied: 8, sig: 9, prio: 10, debut: 11, listes: 12 };
const PROG_HEAD = ['Campagne', 'Email', 'Statut', 'Envoyé le', 'ID', 'Erreur'];
const PIED_DEFAUT = 'Vous recevez ce message parce que vous figurez dans mes contacts.';
var CAMP_ETATS = ['Brouillon', 'Programmée', 'En cours', 'Arrêtée', 'Terminée'];

// ───────────────────────── Feuilles ─────────────────────────
function campagnesFeuille_() {
  var ss = getSS_(), c = ss.getSheetByName(CAMPS.SHEET);
  if (c) return c;
  var lock = LockService.getScriptLock();
  lock.tryLock(8000);
  try {
    c = ss.getSheetByName(CAMPS.SHEET);
    if (c) return c;
    c = ss.insertSheet(CAMPS.SHEET);
    c.getRange(1, 1, 1, CAMP_HEAD.length).setValues([CAMP_HEAD]).setFontWeight('bold').setBackground('#cf8933').setFontColor('#ffffff');
    c.setFrozenRows(1);
    c.getRange('A:F').setNumberFormat('@');          // texte : un message qui commence par « = » n'est pas pris pour une formule
    c.getRange('H:J').setNumberFormat('@');
    c.getRange('M:M').setNumberFormat('@');
    c.getRange('L:L').setNumberFormat('dd/MM/yyyy HH:mm');
    c.getRange('N:N').setNumberFormat('dd/MM/yyyy HH:mm');
    c.setColumnWidth(1, 110); c.setColumnWidth(2, 220); c.setColumnWidth(3, 260); c.setColumnWidth(6, 420); c.setColumnWidth(13, 220);
    progFeuille_();
    try { campagnesMigrer_(ss, c); } catch (e) { Logger.log('Migration de la campagne : ' + e); }
  } finally { try { lock.releaseLock(); } catch (e2) { /* rien */ } }
  return c;
}

function progFeuille_() {
  var ss = getSS_(), p = ss.getSheetByName(CAMPS.PROG);
  if (p) return p;
  p = ss.insertSheet(CAMPS.PROG);
  p.getRange(1, 1, 1, PROG_HEAD.length).setValues([PROG_HEAD]).setFontWeight('bold').setBackground('#cf8933').setFontColor('#ffffff');
  p.setFrozenRows(1);
  p.getRange('D:D').setNumberFormat('dd/MM/yyyy HH:mm');
  p.setColumnWidth(2, 240); p.setColumnWidth(6, 260);
  return p;
}

// Ancienne version : une seule campagne (feuilles « Campagne » et « Destinataires »). Reprise sans perte, anciennes feuilles conservées.
function campagnesMigrer_(ss, c) {
  var old = ss.getSheetByName('Campagne'), od = ss.getSheetByName('Destinataires');
  if (!old || !od) return;
  var g = function (a) { return old.getRange(a).getValue(); };
  var objet = String(g('B2') || ''), msg = String(g('B5') || '');
  var vals = od.getLastRow() >= 1 ? od.getDataRange().getValues() : [];
  var reel = vals.slice(1).filter(function (r) { var e = String(r[0] || '').toLowerCase().trim(); return e && e !== 'exemple@exemple.test'; });
  if (!objet && !msg && !reel.length) return;
  var id = String(g('B8') || '') || ('camp-' + newId_().slice(0, 6));
  var etat = String(g('B7') || 'Brouillon');
  var debut = Number(PropertiesService.getScriptProperties().getProperty('campDebut')) || 0;
  // liste « Destinataires »
  var head = vals.length ? vals[0].map(String) : ['Email', 'Prénom', 'Nom'];
  var extras = []; head.forEach(function (h, i) { if (i >= 7 && String(h).trim()) extras.push(i); });
  var sh = listeCreer_('Destinataires', true);
  if (sh) {
    var nh = ['Email', 'Prénom', 'Nom'].concat(extras.map(function (i) { return head[i]; }));
    sh.getRange(1, 1, 1, nh.length).setValues([nh]).setFontWeight('bold').setBackground('#cf8933').setFontColor('#ffffff');
    var rows = reel.map(function (r) { return [r[0], r[1], r[2]].concat(extras.map(function (i) { return r[i] === undefined ? '' : r[i]; })); });
    if (rows.length) sh.getRange(2, 1, rows.length, nh.length).setValues(rows);
  }
  // journal des envois déjà faits
  var p = progFeuille_(), prog = [];
  vals.slice(1).forEach(function (r) { if (String(r[3] || '')) prog.push([id, String(r[0] || '').toLowerCase().trim(), r[3], r[4] instanceof Date ? r[4] : '', r[5] || '', r[6] || '']); });
  if (prog.length) p.getRange(p.getLastRow() + 1, 1, prog.length, PROG_HEAD.length).setValues(prog);
  // la campagne
  var ligne = [id, objet || 'Campagne', objet, String(g('B3') || ''), String(g('B4') || ''), msg, Number(g('B6')) || CAMPS.LIM_DEF, CAMP_ETATS.indexOf(etat) >= 0 ? etat : 'Brouillon',
               String(g('B9') || ''), String(g('B10') || 'oui'), 1, debut ? new Date(debut) : '', sh ? 'Destinataires' : '', new Date()];
  c.getRange(2, 1, 1, ligne.length).setValues([ligne]);
  // anciennes feuilles : renommées, pas supprimées
  var rn = function (s, nom) { var n = nom, k = 2; while (ss.getSheetByName(n)) n = nom + ' ' + (k++); s.setName(n); };
  rn(old, 'Campagne (ancienne)'); rn(od, 'Destinataires (ancienne)');
}

// ───────────────────────── Lecture et écriture des campagnes ─────────────────────────
function campFromRow_(r, row) {
  return { row: row, id: String(r[0] || ''), titre: String(r[1] || ''), objet: String(r[2] || ''), nom: String(r[3] || ''), de: String(r[4] || '').trim().toLowerCase(),
           msg: String(r[5] || ''), limite: Number(r[6]) || CAMPS.LIM_DEF, etat: CAMP_ETATS.indexOf(String(r[7])) >= 0 ? String(r[7]) : 'Brouillon', pied: String(r[8] || ''),
           sig: String(r[9] || '').trim().toLowerCase() === 'oui', prio: Number(r[10]) || 9999, debut: r[11] instanceof Date ? r[11].getTime() : (Number(r[11]) || 0),
           listes: String(r[12] || '').split('|').map(function (x) { return x.trim(); }).filter(Boolean) };
}

function campagnesLire_() {
  var c = campagnesFeuille_(), n = c.getLastRow();
  if (n < 2) return [];
  var out = [];
  c.getRange(2, 1, n - 1, CAMP_HEAD.length).getValues().forEach(function (r, i) { var x = campFromRow_(r, i + 2); if (x.id) out.push(x); });
  return out.sort(function (a, b) { return a.prio - b.prio || a.row - b.row; });
}

function campagneTrouver_(cid) {
  var l = campagnesLire_(), i;
  if (cid) for (i = 0; i < l.length; i++) if (l[i].id === cid) return l[i];
  return null;
}

function campagneMaj_(cfg, patch) {
  var c = campagnesFeuille_();
  Object.keys(patch).forEach(function (k) {
    if (CAMP_COL[k] === undefined) return;
    var v = patch[k];
    if (k === 'sig') v = v ? 'oui' : 'non';
    else if (k === 'listes') v = (v || []).join('|');
    else if (k === 'debut') v = v ? new Date(v) : '';
    c.getRange(cfg.row, CAMP_COL[k] + 1).setValue(v);
    cfg[k] = patch[k];
  });
}

function limiteGlobale_() {
  var v = Number(PropertiesService.getScriptProperties().getProperty('campLimiteJour'));
  return v >= 1 && v <= 500 ? v : CAMPS.LIM_DEF;
}

function campagneCreer_(titre, copieDe) {
  var l = campagnesLire_();
  if (l.length >= CAMPS.MAX) return { ok: false, error: 'Trente campagnes au maximum : supprime-en une.' };
  var src = copieDe ? campagneTrouver_(copieDe) : null;
  if (copieDe && !src) return { ok: false, error: 'Campagne introuvable.' };
  var id = 'camp-' + newId_().slice(0, 6), prio = l.reduce(function (m, x) { return Math.max(m, x.prio === 9999 ? 0 : x.prio); }, 0) + 1;
  var t = String(titre || '').trim().slice(0, 100) || (src ? src.titre + ' (copie)' : 'Nouvelle campagne');
  var ligne = src
    ? [id, t, src.objet, src.nom, src.de, src.msg, src.limite, 'Brouillon', src.pied, src.sig ? 'oui' : 'non', prio, '', src.listes.join('|'), new Date()]
    : [id, t, '', '', '', '', CAMPS.LIM_DEF, 'Brouillon', PIED_DEFAUT, 'oui', prio, '', '', new Date()];
  var c = campagnesFeuille_();
  c.getRange(c.getLastRow() + 1, 1, 1, ligne.length).setValues([ligne]);
  return { ok: true, cid: id };
}

function campagneSupprimer_(cid) {
  var cfg = campagneTrouver_(cid);
  if (!cfg) return { ok: false, error: 'Campagne introuvable.' };
  if (cfg.etat === 'En cours' || cfg.etat === 'Programmée') return { ok: false, error: 'Arrête la campagne (ou annule sa programmation) avant de la supprimer.' };
  campagnesFeuille_().deleteRow(cfg.row);
  campagnesDeclencheurs_();
  return { ok: true };
}

// Déplace une campagne dans la file : sens -1 = plus prioritaire, +1 = moins prioritaire. Renumérote 1, 2, 3…
// Une campagne lancée ou programmée échange sa place avec la campagne lancée ou programmée la plus proche (les brouillons sont sautés).
function campagneDeplacer_(cid, sens) {
  var l = campagnesLire_(), i = -1;
  l.forEach(function (x, k) { if (x.id === cid) i = k; });
  if (i < 0) return { ok: false, error: 'Campagne introuvable.' };
  var actif = function (x) { return x.etat === 'En cours' || x.etat === 'Programmée'; };
  var j = i + (sens < 0 ? -1 : 1);
  if (actif(l[i])) while (j >= 0 && j < l.length && !actif(l[j])) j += (sens < 0 ? -1 : 1);
  if (j < 0 || j >= l.length) return { ok: true };
  var t = l[i]; l[i] = l[j]; l[j] = t;
  var c = campagnesFeuille_();
  l.forEach(function (x, k) { c.getRange(x.row, CAMP_COL.prio + 1).setValue(k + 1); });
  return { ok: true };
}

// ───────────────────────── Listes de diffusion ─────────────────────────
function listeNomOk_(nom) {
  nom = String(nom || '').trim();
  if (!nom) return 'Donne un nom à la liste.';
  if (nom.length > 40) return 'Nom trop long (40 caractères au maximum).';
  if (/[\[\]*?:\/\\|'"]/.test(nom)) return 'Le nom ne peut pas contenir de caractères comme [ ] * ? : / \\ | ou les guillemets.';
  return '';
}

function listesNoms_() {
  var out = [];
  getSS_().getSheets().forEach(function (s) { var n = s.getName(); if (n.indexOf(CAMPS.PREFIXE) === 0) out.push(n.slice(CAMPS.PREFIXE.length)); });
  return out.sort(function (a, b) { return a.localeCompare(b, 'fr'); });
}

function listeFeuille_(nom) { return getSS_().getSheetByName(CAMPS.PREFIXE + nom); }

function listeCreer_(nom, silencieux) {
  var ss = getSS_(), bad = listeNomOk_(nom);
  if (bad) { if (silencieux) return null; throw new Error(bad); }
  nom = String(nom).trim();
  if (listeFeuille_(nom)) { if (silencieux) return listeFeuille_(nom); throw new Error('Une liste porte déjà ce nom.'); }
  var s = ss.insertSheet(CAMPS.PREFIXE + nom);
  s.getRange(1, 1, 1, 3).setValues([['Email', 'Prénom', 'Nom']]).setFontWeight('bold').setBackground('#cf8933').setFontColor('#ffffff');
  s.setFrozenRows(1);
  s.setColumnWidth(1, 240);
  return s;
}

function listeLire_(nom, memo) {
  if (memo && memo[nom]) return memo[nom];
  var sh = listeFeuille_(nom), r = { nom: nom, head: ['Email', 'Prénom', 'Nom'], rows: [], manque: !sh };
  if (sh && sh.getLastRow() >= 1) {
    var vals = sh.getDataRange().getValues();
    r.head = vals[0].map(String);
    r.rows = vals.slice(1);
  }
  if (memo) memo[nom] = r;
  return r;
}

function extrasDe_(head) {
  return head.slice(3).map(function (h) { return String(h).trim(); }).filter(Boolean);
}

// Destinataires d'une campagne : union de ses listes, doublons retirés (la première liste l'emporte)
function campDestinataires_(cfg, memo) {
  var seen = {}, rows = [], extras = [], ex = {}, manquantes = [], doublons = 0;
  (cfg.listes || []).forEach(function (nom) {
    var l = listeLire_(nom, memo);
    if (l.manque) { manquantes.push(nom); return; }
    extrasDe_(l.head).forEach(function (h) { if (!ex[normKey_(h)]) { ex[normKey_(h)] = 1; extras.push(h); } });
    l.rows.forEach(function (r) {
      var e = String(r[0] || '').trim().toLowerCase();
      if (!e) return;
      if (seen[e]) { doublons++; return; }
      seen[e] = 1;
      rows.push({ email: e, prenom: String(r[1] || ''), nom: String(r[2] || ''), f: champsDe_(l.head, r), liste: nom });
    });
  });
  return { rows: rows, extras: extras, manquantes: manquantes, doublons: doublons };
}

// ───────────────────────── Journal des envois ─────────────────────────
function envoisLire_() {
  var p = progFeuille_(), out = { parCamp: {}, auj: {}, total: 0 }, n = p.getLastRow();
  if (n < 2) return out;
  var tz = 'Europe/Paris', today = Utilities.formatDate(new Date(), tz, 'yyyyMMdd');
  p.getRange(2, 1, n - 1, PROG_HEAD.length).getValues().forEach(function (r) {
    var cid = String(r[0] || ''), e = String(r[1] || '').trim().toLowerCase();
    if (!cid || !e) return;
    (out.parCamp[cid] = out.parCamp[cid] || {})[e] = String(r[2] || '');
    if (r[2] === 'Envoyé' && r[3] instanceof Date && Utilities.formatDate(r[3], tz, 'yyyyMMdd') === today) { out.auj[cid] = (out.auj[cid] || 0) + 1; out.total++; }
  });
  return out;
}

function campagneReessayer_(cid) {
  var p = progFeuille_(), n = p.getLastRow(), k = 0;
  if (n < 2) return 0;
  var v = p.getRange(2, 1, n - 1, 3).getValues();
  for (var i = v.length - 1; i >= 0; i--) if (String(v[i][0]) === cid && v[i][2] === 'Erreur') { p.deleteRow(i + 2); k++; }
  return k;
}

// ───────────────────────── Publipostage (inchangé) ─────────────────────────
function normKey_(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, ''); }

// Champs du publipostage : {{prénom}}, {{prénom|cher collègue}} (valeur par défaut si vide),
// {{si colonne}}…{{sinon}}…{{fin}} (bloc affiché seulement si la colonne est renseignée).
function merge_(tpl, fields) {
  var vrai = function (k) { var v = fields[normKey_(k)]; if (v === undefined || v === null) return false; v = String(v).trim().toLowerCase(); return v !== '' && v !== '0' && v !== 'non' && v !== 'false' && v !== 'faux'; };
  var t = String(tpl).replace(/\{\{\s*si\s+([^}]+?)\s*\}\}([\s\S]*?)(?:\{\{\s*sinon\s*\}\}([\s\S]*?))?\{\{\s*fin\s*\}\}/gi, function (m, k, a, b) { return vrai(k) ? a : (b || ''); });
  return t.replace(/\{\{\s*([^}|]+?)\s*(?:\|\s*([^}]*?)\s*)?\}\}/g, function (m, k, def) {
    var v = fields[normKey_(k)];
    v = v === undefined || v === null ? '' : String(v);
    return v.trim() ? v : (def || '');
  });
}

function texteEnHtml_(t) {
  var h = escHtml_(t).replace(/(https?:\/\/[^\s<]+[^\s<.,;:!?)\]])/g, '<a href="$1">$1</a>').replace(/\r?\n/g, '<br>');
  return '<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5">' + h + '</div>';
}

function piedHtml_(pied, unsubUrl) {
  return '<div style="margin-top:22px;padding-top:10px;border-top:1px solid #dddddd;font-family:Arial,Helvetica,sans-serif;font-size:12px;color:#777777">' +
         (pied ? escHtml_(pied) + ' ' : '') + '<a href="' + unsubUrl + '" style="color:#777777">Se désinscrire</a></div>';
}

// Envoie un message de campagne à une adresse ; renvoie l'identifiant de suivi
function campagneEnvoyer_(cfg, champs, email, options) {
  var id = options.id || newId_();
  var subject = merge_(cfg.objet, champs), texte = merge_(cfg.msg, champs);
  var unsubUrl = CFG.SERVER + '/u/' + id;
  var im = campImagesPrep_(texte);
  var t = trackLinks_(texteEnHtml_(texte), id);
  t.html = im.html(t.html);
  var pixel = '<img src="' + CFG.SERVER + '/i/' + id + '.gif" alt="" width="0" height="0" style="display:flex;width:0;height:0;border:0">';
  var sig = cfg.sig ? campSignature_(options.from) : '';
  var corpsHtml = t.html + (sig ? '<div class="gmail_signature" style="margin-top:14px">' + sig + '</div>' : '') + piedHtml_(cfg.pied, unsubUrl) + (options.essai ? '' : pixel);
  if (!options.essai) {
    var rr = UrlFetchApp.fetch(CFG.SERVER + '/api/register', {
      method: 'post', contentType: 'application/json', muteHttpExceptions: true, headers: { 'X-Ricochet-Key': CFG.KEY },
      payload: JSON.stringify({ id: id, from: options.from, to: [email], subject: subject, sentAt: Date.now(), dev: 'camp', links: t.links })
    });
    if (rr.getResponseCode() !== 200) throw new Error('enregistrement refusé (HTTP ' + rr.getResponseCode() + ')');
  }
  var o = { htmlBody: corpsHtml };
  if (Object.keys(im.inline).length) o.inlineImages = im.inline;
  if (cfg.nom) o.name = cfg.nom;
  if (options.alias) o.from = options.alias;
  GmailApp.sendEmail(email, (options.essai ? '[ESSAI] ' : '') + subject, im.texte + (sig ? '\n\n' + sig.replace(/<br\s*\/?>|<\/(div|p)>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/\n{3,}/g, '\n\n').trim() : '') + '\n\nSe désinscrire : ' + unsubUrl, o);
  return id;
}

// Signature Gmail de l'adresse d'expédition (lue une fois par lot)
var CAMP_SIG_ = {};
function campSignature_(from) {
  var k = String(from || '').toLowerCase();
  if (CAMP_SIG_[k] !== undefined) return CAMP_SIG_[k];
  var s = '';
  try { var m = sendAsMap_(); if (m && m[k]) s = String(m[k].signature || ''); } catch (e) { s = ''; }
  CAMP_SIG_[k] = s;
  return s;
}

function campagneExpediteur_(cfg) {
  var me = String(Session.getEffectiveUser().getEmail() || '').toLowerCase();
  if (cfg.de && cfg.de !== me) {
    if (GmailApp.getAliases().map(function (a) { return a.toLowerCase(); }).indexOf(cfg.de) < 0) throw new Error('« ' + cfg.de + ' » n’est pas un alias de ce compte');
    return { from: cfg.de, alias: cfg.de };
  }
  return { from: me, alias: '' };
}

function champsDe_(head, row) {
  var f = {};
  head.forEach(function (h, i) { if (h) f[normKey_(h)] = row[i]; });
  f.prenom = f.prenom !== undefined ? f.prenom : '';
  return f;
}

function aliasesEnvoi_() {
  var out = [], me = String(Session.getEffectiveUser().getEmail() || '').toLowerCase();
  out.push(me);
  try { GmailApp.getAliases().forEach(function (a) { a = String(a).toLowerCase(); if (out.indexOf(a) < 0) out.push(a); }); } catch (e) { /* alias illisibles */ }
  return out;
}

// ───────────────────────── Déclencheurs ─────────────────────────
// Recalcule les déclencheurs : un départ programmé par campagne « Programmée », et un passage quotidien tant qu'une campagne est « En cours ».
function campagnesDeclencheurs_(heure) {
  var camps = campagnesLire_(), now = Date.now();
  var trg = ScriptApp.getProjectTriggers();
  trg.forEach(function (t) { if (t.getHandlerFunction() === 'campagneDemarrer') ScriptApp.deleteTrigger(t); });
  camps.filter(function (x) { return x.etat === 'Programmée' && x.debut; }).sort(function (a, b) { return a.debut - b.debut; }).slice(0, CAMPS.MAX_DECL).forEach(function (x) {
    ScriptApp.newTrigger('campagneDemarrer').timeBased().at(new Date(Math.max(x.debut, now + 60000))).create();
  });
  var actives = camps.some(function (x) { return x.etat === 'En cours'; });
  var ticks = trg.filter(function (t) { return t.getHandlerFunction() === 'campagneTick'; });
  if (!actives) ticks.forEach(function (t) { ScriptApp.deleteTrigger(t); });
  else if (!ticks.length || heure !== undefined) {
    ticks.forEach(function (t) { ScriptApp.deleteTrigger(t); });
    ScriptApp.newTrigger('campagneTick').timeBased().everyDays(1).atHour(heure === undefined ? 8 : heure).create();
  }
}

// ───────────────────────── Actions sur une campagne ─────────────────────────
function campagnePret_(cfg) {
  if (!cfg.objet.trim() || !cfg.msg.trim()) return 'objet ou message vide';
  if (!cfg.listes.length) return 'choisis au moins une liste de diffusion';
  try { campagneExpediteur_(cfg); } catch (e) { return String(e.message || e); }
  var d = campDestinataires_(cfg);
  if (d.manquantes.length) return 'liste introuvable : ' + d.manquantes.join(', ');
  if (!d.rows.length) return 'les listes choisies sont vides';
  return '';
}

function rangTexte_(cid) {
  var q = campagnesLire_().filter(function (x) { return x.etat === 'En cours'; }), i;
  for (i = 0; i < q.length; i++) if (q[i].id === cid) return i + 1;
  return 0;
}

function campagneLancer_(cid) {
  var cfg = campagneTrouver_(cid);
  if (!cfg) return { ok: false, error: 'campagne introuvable' };
  var bad = campagnePret_(cfg);
  if (bad) return { ok: false, error: bad };
  campagneMaj_(cfg, { etat: 'En cours', debut: 0 });
  campagnesDeclencheurs_(8);
  var r = campagneTick();
  var rang = rangTexte_(cid);
  var suite = rang > 1 ? 'Elle est en file d\u2019attente (n°' + rang + ') : elle démarre quand les campagnes prioritaires sont terminées.' : 'La suite part chaque matin vers 8 h.';
  return { ok: true, message: r.sent + ' message(s) envoyé(s) maintenant. ' + suite + ' (Limite du jour : ' + Math.min(cfg.limite, limiteGlobale_()) + ' au maximum.)' };
}

function campagneProgrammer_(cid, quand) {
  var t = Number(quand);
  if (!(t > Date.now() + 60000)) return { ok: false, error: 'Choisis une date et une heure dans le futur (au moins une minute).' };
  if (t > Date.now() + 366 * 86400000) return { ok: false, error: 'Date trop lointaine (un an maximum).' };
  var cfg = campagneTrouver_(cid);
  if (!cfg) return { ok: false, error: 'campagne introuvable' };
  if (cfg.etat === 'En cours') return { ok: false, error: 'La campagne est déjà en cours.' };
  var bad = campagnePret_(cfg);
  if (bad) return { ok: false, error: bad };
  var nb = campagnesLire_().filter(function (x) { return x.etat === 'Programmée' && x.id !== cid; }).length;
  if (nb >= CAMPS.MAX_DECL) return { ok: false, error: 'Huit campagnes programmées au maximum.' };
  campagneMaj_(cfg, { etat: 'Programmée', debut: t });
  campagnesDeclencheurs_();
  var q = Utilities.formatDate(new Date(t), 'Europe/Paris', "dd/MM/yyyy 'à' HH:mm");
  return { ok: true, message: 'Campagne programmée le ' + q + '. Les premiers messages partent à ce moment-là, selon sa priorité dans la file, puis la suite chaque jour à la même heure. Tu peux l\u2019annuler tant qu\u2019elle n\u2019est pas partie.' };
}

// Déclenché à l'heure choisie : toutes les campagnes programmées dont l'heure est venue passent « En cours »
function campagneDemarrer() {
  var camps = campagnesLire_(), now = Date.now(), demarre = 0;
  camps.forEach(function (cfg) {
    if (cfg.etat !== 'Programmée' || cfg.debut > now + 90000) return;
    try {
      campagneExpediteur_(cfg);
      campagneMaj_(cfg, { etat: 'En cours', debut: 0 });
      demarre++;
    } catch (e) {
      campagneMaj_(cfg, { etat: 'Brouillon', debut: 0 });
      try { MailApp.sendEmail(Session.getEffectiveUser().getEmail(), 'Ricochet : la campagne programmée n\u2019a pas démarré', 'Campagne : ' + (cfg.titre || cfg.objet) + '\nRaison : ' + String(e && e.message ? e.message : e) + '\nElle repasse en brouillon : ouvre Ricochet > Écrire > Campagne pour la relancer.'); } catch (e2) { /* rien */ }
    }
  });
  campagnesDeclencheurs_(demarre ? Number(Utilities.formatDate(new Date(), 'Europe/Paris', 'H')) : undefined);
  if (demarre) campagneTick();
}

function campagneArreter_(cid) {
  var cfg = campagneTrouver_(cid);
  if (!cfg) return { ok: false, error: 'campagne introuvable' };
  campagneMaj_(cfg, { etat: 'Arrêtée', debut: 0 });
  campagnesDeclencheurs_();
  return { ok: true };
}
function campagneArreterMenu() {
  var n = 0;
  campagnesLire_().forEach(function (x) { if (x.etat === 'En cours' || x.etat === 'Programmée') { campagneMaj_(x, { etat: 'Arrêtée', debut: 0 }); n++; } });
  campagnesDeclencheurs_();
  SpreadsheetApp.getUi().alert(n + ' campagne(s) arrêtée(s). Les messages déjà envoyés restent suivis.');
}
function campagneTickMenu() { var r = campagneTick(); SpreadsheetApp.getUi().alert(r.sent + ' message(s) envoyé(s), ' + r.left + ' restant(s).'); }
function campagnePreparer() {
  campagnesFeuille_();
  if (!listesNoms_().length) listeCreer_('Exemple', true);
  try { appliquerDesign(true); } catch (e) { /* design facultatif */ }
  try { SpreadsheetApp.getUi().alert('Feuilles « Campagnes » et « Envois campagnes » prêtes.\n\nCrée tes campagnes et tes listes de diffusion dans Ricochet > Écrire > Campagne. Chaque liste est une feuille « Liste - nom » que tu peux aussi remplir ici (Email, Prénom, Nom, puis tes colonnes de fusion).'); } catch (e) { /* hors menu */ }
}

function campagneEssai_(cid) {
  var cfg = campagneTrouver_(cid);
  if (!cfg) return { ok: false, error: 'Campagne introuvable.' };
  if (!cfg.objet || !cfg.msg) return { ok: false, error: 'Renseigne l\u2019objet et le message.' };
  var exp;
  try { exp = campagneExpediteur_(cfg); } catch (e) { return { ok: false, error: String(e.message || e) }; }
  var d = campDestinataires_(cfg), champs = d.rows.length ? d.rows[0].f : { prenom: 'Prénom' };
  var moi = String(Session.getEffectiveUser().getEmail());
  try { campagneEnvoyer_(cfg, champs, moi, { essai: true, from: exp.from, alias: exp.alias, id: 'essai000000' }); }
  catch (e2) { return { ok: false, error: String(e2 && e2.message ? e2.message : e2) }; }
  return { ok: true, message: 'Essai envoyé à ' + moi + (d.rows.length ? ' (avec les données de la 1re personne des listes choisies)' : '') + '. Le lien de désinscription de l\u2019essai est inactif.' };
}

// ───────────────────────── Envoi par lots, campagnes en file par priorité ─────────────────────────
function campagneTick() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return { sent: 0, left: -1 };
  var sent = 0, left = 0;
  try {
    var ss = getSS_(), cmp = ss.getSheetByName(CFG.SHEET), pg = progFeuille_();
    var file = campagnesLire_().filter(function (x) { return x.etat === 'En cours'; });
    if (!file.length) { campagnesDeclencheurs_(); return { sent: 0, left: 0 }; }
    var prog = envoisLire_(), memo = {};
    var allowedGlobal = Math.max(0, Math.min(limiteGlobale_() - prog.total, MailApp.getRemainingDailyQuota() - CAMPS.RESERVE));
    var unsub = {}, un = ss.getSheetByName(CFG.UNSUB);
    if (un && un.getLastRow() > 1) un.getRange(2, 1, un.getLastRow() - 1, 1).getValues().forEach(function (x) { unsub[String(x[0]).toLowerCase()] = 1; });
    var t0 = Date.now(), tz = 'Europe/Paris';
    for (var q = 0; q < file.length; q++) {
      var cfg = file[q], hors = false;
      var exp;
      try { exp = campagneExpediteur_(cfg); } catch (ex) { continue; }
      var d = campDestinataires_(cfg, memo), traites = prog.parCamp[cfg.id] || {};
      var allowed = Math.max(0, Math.min(cfg.limite - (prog.auj[cfg.id] || 0), allowedGlobal)), sentC = 0, leftC = 0, out = [];
      for (var j = 0; j < d.rows.length; j++) {
        var r = d.rows[j], email = r.email;
        if (traites[email]) continue;
        var st = '', err = '', id = '', when = '';
        if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(email)) st = 'Invalide';
        else if (unsub[email]) st = 'Désinscrit';
        else if (sentC >= allowed || Date.now() - t0 > CAMPS.BUDGET_MS) { leftC++; continue; }
        else {
          try {
            id = campagneEnvoyer_(cfg, r.f, email, { from: exp.from, alias: exp.alias });
            st = 'Envoyé'; when = new Date(); sentC++; sent++;
            cmp.appendRow(newRow_(id, when, exp.from, email, merge_(cfg.objet, r.f), cfg.id));
            Utilities.sleep(300);
          } catch (e) { st = 'Erreur'; err = String(e && e.message ? e.message : e).slice(0, 200); }
        }
        pg.appendRow([cfg.id, email, st, when, id, err]);
        traites[email] = st;
      }
      prog.parCamp[cfg.id] = traites;
      allowedGlobal -= sentC;
      left += leftC;
      if (leftC === 0) campagneMaj_(cfg, { etat: 'Terminée' });
      if (Date.now() - t0 > CAMPS.BUDGET_MS) break;
    }
    campagnesDeclencheurs_();
  } finally { lock.releaseLock(); }
  return { sent: sent, left: left };
}

// ───────────────────────── Chiffres pour l'interface ─────────────────────────
function campagnesStats_(ss, rows) {
  var camps = campagnesLire_(), prog = envoisLire_(), memo = {};
  var un = ss.getSheetByName(CFG.UNSUB), nun = un ? Math.max(0, un.getLastRow() - 1) : 0;
  var rang = 0;
  var liste = camps.map(function (cfg) {
    var d = campDestinataires_(cfg, memo), tr = prog.parCamp[cfg.id] || {};
    var st = { envoyes: 0, erreurs: 0, ignores: 0 };
    d.rows.forEach(function (r) { var s = tr[r.email]; if (s === 'Envoyé') st.envoyes++; else if (s === 'Erreur') st.erreurs++; else if (s) st.ignores++; });
    var lus = 0, clics = 0;
    rows.forEach(function (r) { if (String(r[C.GROUP]) === cfg.id) { if (Number(r[C.OPENS]) > 0 || Number(r[C.CLICKS]) > 0) lus++; if (Number(r[C.CLICKS]) > 0) clics++; } });
    var total = d.rows.length;
    return { id: cfg.id, titre: cfg.titre, objet: cfg.objet, etat: cfg.etat, debut: cfg.debut, prio: cfg.prio, rang: cfg.etat === 'En cours' ? ++rang : 0, limite: cfg.limite, listes: cfg.listes,
             total: total, envoyes: st.envoyes, erreurs: st.erreurs, ignores: st.ignores, restants: Math.max(0, total - st.envoyes - st.erreurs - st.ignores), lus: lus, clics: clics,
             aujourdhui: prog.auj[cfg.id] || 0, manquantes: d.manquantes };
  });
  return { liste: liste, desinscrits: nun, limiteGlobale: limiteGlobale_(), aujourdhui: prog.total, listes: listesResume_(memo) };
}

function listesResume_(memo) {
  return listesNoms_().map(function (nom) {
    var l = listeLire_(nom, memo), n = 0;
    l.rows.forEach(function (r) { if (String(r[0] || '').trim()) n++; });
    return { nom: nom, total: n, extras: extrasDe_(l.head) };
  });
}

// ───────────────────────── Interface : campagnes, listes, destinataires ─────────────────────────
var CAMP_FIXES = ['Email', 'Prénom', 'Nom'];

function campagnesEtat_(extra) {
  var ss = getSS_(), res = extra || { ok: true };
  var rows = [];
  try { var sh = ss.getSheetByName(CFG.SHEET); if (sh && sh.getLastRow() > 1) rows = sh.getRange(2, 1, sh.getLastRow() - 1, COLS).getValues(); } catch (e) { rows = []; }
  var s = campagnesStats_(ss, rows);
  res.campagnes = s.liste; res.listes = s.listes; res.limiteGlobale = s.limiteGlobale; res.aujourdhui = s.aujourdhui; res.desinscrits = s.desinscrits;
  return res;
}

// Opérations sur l'ensemble : créer, dupliquer, supprimer, déplacer, limite globale, listes
function ricochetCampagnes_(q) {
  q = q || {};
  try {
    var r;
    if (q.op === 'creer') { r = campagneCreer_(q.titre, null); if (!r.ok) return r; }
    else if (q.op === 'dupliquer') { r = campagneCreer_('', q.cid); if (!r.ok) return r; }
    else if (q.op === 'supprimer') { r = campagneSupprimer_(q.cid); if (!r.ok) return r; }
    else if (q.op === 'monter') campagneDeplacer_(q.cid, -1);
    else if (q.op === 'descendre') campagneDeplacer_(q.cid, 1);
    else if (q.op === 'limiteGlobale') {
      var n = parseInt(q.valeur, 10);
      if (!(n >= 1 && n <= 500)) return { ok: false, error: 'Limite par jour : de 1 à 500.' };
      PropertiesService.getScriptProperties().setProperty('campLimiteJour', String(n));
    }
    else if (q.op === 'reessayer') { r = { ok: true, relances: campagneReessayer_(q.cid) }; }
    else if (q.op === 'listeCreer') { listeCreer_(q.nom); r = { ok: true, liste: String(q.nom).trim() }; }
    else if (q.op === 'listeSupprimer') {
      var nom = String(q.nom || ''), camps = campagnesLire_();
      var bloque = camps.filter(function (x) { return x.listes.indexOf(nom) >= 0 && (x.etat === 'En cours' || x.etat === 'Programmée'); });
      if (bloque.length) return { ok: false, error: 'Cette liste est utilisée par une campagne en cours ou programmée : « ' + (bloque[0].titre || bloque[0].objet) + ' ».' };
      var sh = listeFeuille_(nom);
      if (!sh) return { ok: false, error: 'Liste introuvable.' };
      camps.forEach(function (x) { if (x.listes.indexOf(nom) >= 0) campagneMaj_(x, { listes: x.listes.filter(function (l) { return l !== nom; }) }); });
      getSS_().deleteSheet(sh);
    }
    else if (q.op === 'listeRenommer') {
      var ancien = String(q.nom || ''), nv = String(q.nouveau || '').trim(), bad = listeNomOk_(nv);
      if (bad) return { ok: false, error: bad };
      var sh2 = listeFeuille_(ancien);
      if (!sh2) return { ok: false, error: 'Liste introuvable.' };
      if (nv !== ancien && listeFeuille_(nv)) return { ok: false, error: 'Une liste porte déjà ce nom.' };
      sh2.setName(CAMPS.PREFIXE + nv);
      campagnesLire_().forEach(function (x) { if (x.listes.indexOf(ancien) >= 0) campagneMaj_(x, { listes: x.listes.map(function (l) { return l === ancien ? nv : l; }) }); });
      r = { ok: true, liste: nv };
    }
    else if (q.op !== 'liste') return { ok: false, error: 'Opération inconnue.' };
    return campagnesEtat_(r && r.ok ? r : { ok: true });
  } catch (e) { return { ok: false, error: String(e && e.message ? e.message : e) }; }
}

// Réglages d'une campagne (q.cid) + vue d'ensemble
function ricochetCampagneCfg_(q) {
  q = q || {};
  var res = campagnesEtat_({ ok: true, prepared: true, aliases: aliasesEnvoi_(), fixes: CAMP_FIXES });
  var cfg = campagneTrouver_(q.cid) || campagnesLire_()[0] || null;
  res.images = campImagesListe_();
  if (!cfg) { res.cfg = null; return res; }
  res.cfg = { id: cfg.id, titre: cfg.titre, objet: cfg.objet, nom: cfg.nom, de: cfg.de, msg: cfg.msg, limite: cfg.limite, etat: cfg.etat, pied: cfg.pied, sig: cfg.sig, debut: cfg.debut, prio: cfg.prio, listes: cfg.listes };
  var d = campDestinataires_(cfg);
  res.extras = d.extras; res.total = d.rows.length; res.doublons = d.doublons; res.manquantes = d.manquantes;
  return res;
}

function ricochetCampagneSave_(q) {
  q = q || {};
  var cfg = campagneTrouver_(q.cid);
  if (!cfg) return { ok: false, error: 'Campagne introuvable.' };
  var de = String(q.de || '').trim().toLowerCase();
  if (de && aliasesEnvoi_().indexOf(de) < 0) return { ok: false, error: '« ' + de + ' » n\u2019est pas une adresse de ce compte.' };
  var lim = parseInt(q.limite, 10);
  if (!(lim >= 1 && lim <= 500)) return { ok: false, error: 'Limite par jour : de 1 à 500.' };
  var listes = q.listes === undefined ? cfg.listes : (q.listes || []).map(String).filter(function (x) { return listeFeuille_(x); });
  var contenu = ['objet', 'nom', 'msg', 'pied'].some(function (k) { return q[k] !== undefined && String(q[k]) !== String(cfg[k]); }) || (q.sig !== undefined && !!q.sig !== cfg.sig) || (q.de !== undefined && de !== cfg.de) ||
                (q.listes !== undefined && listes.join('|') !== cfg.listes.join('|'));
  if (cfg.etat === 'En cours' && contenu) return { ok: false, error: 'La campagne est en cours : arrête-la avant de modifier le message ou les listes.' };
  var p = { limite: lim };
  if (q.titre !== undefined) p.titre = String(q.titre).trim().slice(0, 100) || cfg.titre;
  if (q.objet !== undefined) p.objet = String(q.objet).slice(0, 300);
  if (q.nom !== undefined) p.nom = String(q.nom).slice(0, 100);
  if (q.de !== undefined) p.de = de;
  if (q.msg !== undefined) p.msg = String(q.msg).slice(0, 40000);
  if (q.pied !== undefined) p.pied = String(q.pied).slice(0, 500);
  if (q.sig !== undefined) p.sig = !!q.sig;
  if (q.listes !== undefined) p.listes = listes;
  campagneMaj_(cfg, p);
  return ricochetCampagneCfg_({ cid: cfg.id });
}

// Contenu d'une liste de diffusion (q.liste) : ajouter, supprimer, modifier, colonnes
function ricochetCampagneDest_(q) {
  q = q || {};
  var nom = String(q.liste || ''), d = listeFeuille_(nom);
  if (!d) return { ok: false, error: 'Liste introuvable : crée-la ou choisis-en une.' };
  var vals = d.getDataRange().getValues(), head = vals[0].map(String);
  var idx = {}; vals.forEach(function (r, i) { var e = String(r[0] || '').trim().toLowerCase(); if (e && i > 0) idx[e] = i + 1; });
  var colOf = function (n) {
    var k = normKey_(n);
    for (var i = 3; i < head.length; i++) if (normKey_(head[i]) === k) return i + 1;
    return 0;
  };
  var ligne = function (x) {
    var r = new Array(Math.max(head.length, 3)).fill('');
    r[0] = String(x.email || '').trim().toLowerCase(); r[1] = String(x.prenom || '').trim(); r[2] = String(x.nom || '').trim();
    Object.keys(x.extra || {}).forEach(function (k) { var c = colOf(k); if (c) r[c - 1] = String(x.extra[k]); });
    return r;
  };
  var okMail = function (e) { return /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(e); };
  var res = { ok: true };
  if (q.op === 'colonne') {
    var nm = String(q.nom || '').trim().slice(0, 40);
    if (!nm) return { ok: false, error: 'Nom de colonne vide.' };
    if (CAMP_FIXES.some(function (f) { return normKey_(f) === normKey_(nm); }) || colOf(nm)) return { ok: false, error: 'Cette colonne existe déjà.' };
    d.getRange(1, head.length + 1).setValue(nm).setFontWeight('bold').setBackground('#cf8933').setFontColor('#ffffff');
  } else if (q.op === 'ajouter') {
    var add = [], bad = [], dup = 0, seen = {};
    (q.rows || []).slice(0, 2000).forEach(function (x) {
      var e = String(x.email || '').trim().toLowerCase();
      if (!okMail(e)) { bad.push(e || '(vide)'); return; }
      if (idx[e] || seen[e]) { dup++; return; }
      seen[e] = 1; add.push(ligne(x));
    });
    if (add.length) {
      var w = Math.max.apply(null, add.map(function (r) { return r.length; }));
      add = add.map(function (r) { while (r.length < w) r.push(''); return r; });
      d.getRange(d.getLastRow() + 1, 1, add.length, w).setValues(add);
    }
    res.ajoutes = add.length; res.invalides = bad.slice(0, 30); res.doublons = dup;
  } else if (q.op === 'supprimer') {
    var del = (q.emails || []).map(function (e) { return String(e).trim().toLowerCase(); }), n = 0;
    for (var i = vals.length - 1; i >= 1; i--) {
      if (del.indexOf(String(vals[i][0] || '').trim().toLowerCase()) >= 0) { d.deleteRow(i + 1); n++; }
    }
    res.supprimes = n;
  } else if (q.op === 'modifier') {
    var row = idx[String(q.email || '').trim().toLowerCase()];
    if (!row) return { ok: false, error: 'Destinataire introuvable.' };
    var nl = ligne({ email: q.email, prenom: q.prenom, nom: q.nom, extra: q.extra });
    d.getRange(row, 1, 1, 3).setValues([nl.slice(0, 3)]);
    for (var k = 3; k < head.length; k++) if (String(head[k]).trim()) d.getRange(row, k + 1).setValue(nl[k] === undefined ? '' : nl[k]);
  } else if (q.op !== 'lire') return { ok: false, error: 'Opération inconnue.' };
  var l = listeLire_(nom);
  res.liste = nom; res.extras = extrasDe_(l.head);
  var ex = l.head.slice(3);
  res.total = l.rows.filter(function (r) { return String(r[0] || '').trim(); }).length;
  res.dest = l.rows.slice(0, 1000).map(function (r, i) {
    var o = {};
    ex.forEach(function (h, kk) { if (String(h).trim()) o[h] = r[3 + kk] === undefined ? '' : String(r[3 + kk]); });
    return { n: i + 2, email: String(r[0] || ''), prenom: String(r[1] || ''), nom: String(r[2] || ''), ex: o };
  }).filter(function (x) { return x.email; });
  return res;
}

// Contrôles avant lancement : adresses, doublons, désinscrits, rebonds connus, champs inconnus, liens, aperçu
function ricochetCampagneVerif_(q) {
  q = q || {};
  var ss = getSS_(), cfg = campagneTrouver_(q.cid);
  if (!cfg) return { ok: false, error: 'Campagne introuvable.' };
  var d = campDestinataires_(cfg), prog = envoisLire_(), tr = prog.parCamp[cfg.id] || {};
  var okMail = function (e) { return /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(e); };
  var unsub = {}, un = ss.getSheetByName(CFG.UNSUB);
  if (un && un.getLastRow() > 1) un.getRange(2, 1, un.getLastRow() - 1, 1).getValues().forEach(function (x) { unsub[String(x[0]).toLowerCase()] = 1; });
  var bnc = {}, sh = ss.getSheetByName(CFG.SHEET);
  if (sh && sh.getLastRow() > 1) sh.getRange(2, C.BNCA + 1, sh.getLastRow() - 1, 1).getValues().forEach(function (x) { String(x[0] || '').split(',').forEach(function (a) { a = a.trim().toLowerCase(); if (a) bnc[a] = 1; }); });
  var out = { ok: true, objet: cfg.objet, invalides: [], doublons: [], desinscrits: [], rebonds: [], aEnvoyer: 0, dejaTraites: 0, inconnus: [], liens: [], apercu: [], avertissements: [] };
  var apercuRows = [];
  out.doublons = d.doublons ? ['(' + d.doublons + ' entre les listes)'] : [];
  d.rows.forEach(function (r) {
    var e = r.email;
    if (tr[e]) { out.dejaTraites++; return; }
    if (!okMail(e)) { out.invalides.push(e); return; }
    if (unsub[e]) { out.desinscrits.push(e); return; }
    if (bnc[e]) out.rebonds.push(e);
    out.aEnvoyer++;
    if (apercuRows.length < 3) apercuRows.push(r);
  });
  var nDoub = d.doublons;
  ['invalides', 'desinscrits', 'rebonds'].forEach(function (k) { out[k + 'N'] = out[k].length; out[k] = out[k].slice(0, 20); });
  out.doublonsN = nDoub; if (!nDoub) out.doublons = [];
  if (!cfg.listes.length) out.avertissements.push('Aucune liste de diffusion choisie : coche au moins une liste.');
  d.manquantes.forEach(function (m) { out.avertissements.push('La liste « ' + m + ' » n\u2019existe plus.'); });
  if (!cfg.objet.trim()) out.avertissements.push('L\u2019objet est vide.');
  if (!cfg.msg.trim()) out.avertissements.push('Le message est vide.');
  if (!cfg.pied.trim()) out.avertissements.push('Pas de mention de pied : seul le lien « Se désinscrire » sera ajouté en bas.');
  var citees = campImagesCitees_(cfg.msg), connues = campImages_();
  citees.forEach(function (k) { if (!connues[k]) out.avertissements.push('Le message cite [image:' + k + '] mais cette image n\u2019existe pas : elle sera ignorée.'); });
  // Champs {{…}} sans colonne correspondante
  var known = { email: 1, prenom: 1, nom: 1 }; d.extras.forEach(function (h) { known[normKey_(h)] = 1; });
  var mots = {}; (cfg.objet + ' ' + cfg.msg).replace(/\{\{\s*([^}|]+?)\s*(?:\|[^}]*)?\}\}/g, function (m, k) {
    var t = k.trim().replace(/^si\s+/i, '');
    if (/^(sinon|fin)$/i.test(t)) return m;
    if (!known[normKey_(t)]) mots[t] = 1; return m;
  });
  out.inconnus = Object.keys(mots);
  // Liens du message (réponse HTTP)
  var urls = []; (cfg.msg.match(/https?:\/\/[^\s<>"')]+[^\s<>"').,;:!?]/g) || []).forEach(function (u) { if (urls.indexOf(u) < 0 && u.indexOf('{{') < 0) urls.push(u); });
  urls.slice(0, 8).forEach(function (u) {
    var code = 0;
    try { code = UrlFetchApp.fetch(u, { muteHttpExceptions: true, followRedirects: true, validateHttpsCertificates: true }).getResponseCode(); } catch (e) { code = 0; }
    out.liens.push({ url: u, code: code, ok: code >= 200 && code < 400 });
  });
  if (urls.length > 8) out.avertissements.push('Seuls les 8 premiers liens ont été testés.');
  apercuRows.forEach(function (r) { out.apercu.push({ to: r.email, objet: merge_(cfg.objet, r.f), texte: merge_(cfg.msg, r.f) }); });
  var lim = Math.min(cfg.limite, limiteGlobale_());
  if (out.aEnvoyer > lim) out.avertissements.push('Avec ' + lim + ' envois par jour, la campagne durera ' + Math.ceil(out.aEnvoyer / lim) + ' jours (plus si d\u2019autres campagnes passent avant elle).');
  out.pret = !out.avertissements.some(function (a) { return /vide|Aucune liste/.test(a); }) && out.aEnvoyer > 0;
  return out;
}

// Actions de l'interface : lancer, programmer, arrêter, essai, lot
function ricochetCampagne_(action, quand, cid) {
  try {
    if (action === 'lancer') return campagneLancer_(cid);
    if (action === 'programmer') return campagneProgrammer_(cid, quand);
    if (action === 'arreter') return campagneArreter_(cid);
    if (action === 'essai') return campagneEssai_(cid);
    if (action === 'reessayer') { var n = campagneReessayer_(cid); return { ok: true, message: n + ' destinataire(s) remis en file. Clique sur « Reprendre » pour relancer l\u2019envoi.' }; }
    if (action === 'lot') { var r = campagneTick(); return { ok: true, message: r.sent + ' envoyé(s), ' + r.left + ' restant(s)' }; }
    return { ok: false, error: 'action inconnue' };
  } catch (e) { return { ok: false, error: String(e && e.message ? e.message : e) }; }
}
