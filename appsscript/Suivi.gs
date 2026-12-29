/**
 * Ricochet – suivi avancé (version 211226-0549)
 * Fichier séparé du projet Apps Script, à nommer « Suivi ».
 *
 * Contenu : variables de message, détection des réponses et des rebonds, modèles, envois programmés,
 * pièces jointes en lien suivi (Drive), préférences, rapport hebdomadaire, réglages de la campagne dans l'interface.
 */

// ───────────────────────── Variables de message ({{prénom}}, {{nom}}, {{email}}, {{date}}) ─────────────────────────
// « Prénom NOM » : les mots tout en majuscules forment le nom, le reste le prénom.
function splitName_(full) {
  var t = String(full || '').replace(/\s*\[[^\]]*\]\s*$/, '').replace(/["<>]/g, '').trim().split(/\s+/).filter(String);
  if (!t.length) return { prenom: '', nom: '' };
  var up = function (w) { return w.length > 1 && w === w.toUpperCase() && w !== w.toLowerCase(); };
  var nom = t.filter(up), pre = t.filter(function (w) { return !up(w); });
  if (!nom.length) { pre = [t[0]]; nom = t.slice(1); }
  return { prenom: pre.join(' '), nom: nom.join(' ') };
}

function varsDest_(rcpt, names) {
  var e = rcpt && rcpt.length === 1 ? String(rcpt[0]).toLowerCase() : '';
  var n = e && names ? splitName_(names[e] || '') : { prenom: '', nom: '' };
  var d = new Date();
  var mois = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  var p = function (f) { return Utilities.formatDate(d, 'Europe/Paris', f); };
  return { prenom: n.prenom, nom: n.nom, email: e, date: Number(p('d')) + ' ' + mois[Number(p('M')) - 1] + ' ' + p('yyyy') };
}

// Remplace les variables connues ; les autres {{…}} restent telles quelles. {{prénom|cher collègue}} : valeur par défaut.
function fillVars_(tpl, v) {
  return String(tpl).replace(/\{\{\s*([^}|]+?)\s*(?:\|\s*([^}]*?)\s*)?\}\}/g, function (m, k, def) {
    var key = normKey_(k);
    if (!Object.prototype.hasOwnProperty.call(v, key)) return m;
    var val = v[key];
    return val ? val : (def || '');
  });
}

// ───────────────────────── Feuilles utilitaires ─────────────────────────
function feuille_(nom, entetes, largeurs) {
  var ss = getSS_(), sh = ss.getSheetByName(nom);
  if (!sh) {
    sh = ss.insertSheet(nom);
    sh.getRange(1, 1, 1, entetes.length).setValues([entetes]).setFontWeight('bold').setBackground('#cf8933').setFontColor('#ffffff');
    sh.setFrozenRows(1);
    (largeurs || []).forEach(function (w, i) { if (w) sh.setColumnWidth(i + 1, w); });
  }
  return sh;
}
var SUIVI = { MODELES: 'Modèles', PROG: 'Programmés', FICHIERS: 'Fichiers', CHUNK: 40000, MAX_CHUNKS: 12, PJ_JOURS: 90 };

function propJson_(k, def) { try { var v = PropertiesService.getScriptProperties().getProperty(k); return v ? JSON.parse(v) : def; } catch (e) { return def; } }
function propSet_(k, v) { PropertiesService.getScriptProperties().setProperty(k, JSON.stringify(v)); }

// ───────────────────────── Réponses et rebonds ─────────────────────────
var AUTO_RE = /^\s*(r[ée]ponse automatique|automatic reply|auto[- ]?reply|autoreply|out of office|absence du bureau|absente?\b|message d'absence)/i;
var BOUNCE_RE = /mailer-daemon|postmaster|mail delivery subsystem/i;

// Parcourt les messages récents de la boîte : réponses (message d'un autre dans la conversation) et rebonds (avis d'échec de remise)
function suiviReponses_(rows) {
  var props = PropertiesService.getScriptProperties();
  var now = Date.now(), last = Number(props.getProperty('repScan') || 0);
  var since = last ? last - 600000 : now - 30 * 86400000;
  var me = {};
  me[String(Session.getEffectiveUser().getEmail() || '').toLowerCase()] = 1;
  try { GmailApp.getAliases().forEach(function (a) { me[String(a).toLowerCase()] = 1; }); } catch (e) { /* alias illisibles */ }
  rows.forEach(function (r) { var f = emailOf_(r[C.FROM]); if (f) me[f] = 1; });

  var byThread = {};
  rows.forEach(function (r) {
    if (!r[C.ID] || !r[C.THREAD]) return;
    (byThread[r[C.THREAD]] = byThread[r[C.THREAD]] || []).push(r);
  });
  var threads = [];
  for (var start = 0; start < 500; start += 100) {
    var part = GmailApp.search('-in:drafts -in:spam -in:trash after:' + Math.floor(since / 1000), start, 100);
    threads = threads.concat(part);
    if (part.length < 100) break;
  }
  if (!threads.length) { props.setProperty('repScan', String(now)); return; }
  var groups = GmailApp.getMessagesForThreads(threads);
  var bounces = [];
  threads.forEach(function (th, i) {
    var msgs = groups[i] || [];
    var tid = th.getId();
    var tracked = byThread[tid] || [];
    msgs.forEach(function (m) {
      var from = String(m.getFrom() || ''), addr = emailOf_(from), t = m.getDate().getTime();
      var subj = String(m.getSubject() || '');
      if (BOUNCE_RE.test(from)) { bounces.push({ m: m, t: t, tid: tid, subj: subj }); return; }
      if (me[addr]) return;                                  // mes propres messages
      tracked.forEach(function (r) {
        if (r[C.REP]) return;
        if (t <= new Date(r[C.SENT]).getTime()) return;
        if (AUTO_RE.test(subj)) return;                      // réponse automatique d'absence : pas une vraie réponse
        r[C.REP] = new Date(t); r[C.UPD] = new Date();
      });
    });
  });
  // Rebonds : l'adresse en échec figure dans l'avis, avec l'objet d'origine ou dans la même conversation
  bounces.forEach(function (b) {
    var body = '';
    try { body = String(b.m.getPlainBody() || '').slice(0, 8000); } catch (e) { body = ''; }
    var low = (body + ' ' + b.subj).toLowerCase();
    var found = {};
    (body.match(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi) || []).forEach(function (x) { x = x.toLowerCase(); if (!me[x] && !BOUNCE_RE.test(x)) found[x] = 1; });
    rows.forEach(function (r) {
      if (!r[C.ID] || r[C.BNC]) return;
      var st = new Date(r[C.SENT]).getTime();
      if (b.t < st || b.t - st > 21 * 86400000) return;
      var hits = String(r[C.TO] || '').split(',').map(emailOf_).filter(function (a) { return a && found[a]; });
      if (!hits.length) return;
      var okSubj = norm_(r[C.SUBJ]) && low.indexOf(norm_(r[C.SUBJ])) >= 0;
      if (!okSubj && b.tid !== r[C.THREAD]) return;
      r[C.BNC] = new Date(b.t); r[C.BNCA] = hits.join(', '); r[C.UPD] = new Date();
    });
  });
  props.setProperty('repScan', String(now));
  try { suiviEntretien_(); } catch (ee) { Logger.log('Entretien : ' + ee); }
}

// ───────────────────────── Modèles de messages ─────────────────────────
function modelesListe_() {
  var sh = getSS_().getSheetByName(SUIVI.MODELES);
  if (!sh || sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, 5).getValues().filter(function (r) { return r[0]; }).map(function (r) {
    return { id: String(r[0]), nom: String(r[1]), objet: String(r[2]), corps: String(r[3]), maj: r[4] instanceof Date ? r[4].getTime() : 0 };
  }).sort(function (a, b) { return a.nom.localeCompare(b.nom, 'fr'); });
}
function ricochetModeleSave_(m) {
  m = m || {};
  var nom = String(m.nom || '').trim().slice(0, 80), corps = String(m.corps || '');
  if (!nom) return { ok: false, error: 'Donne un nom au modèle.' };
  if (!corps.trim()) return { ok: false, error: 'Le texte du modèle est vide.' };
  if (corps.length > 20000) return { ok: false, error: 'Texte trop long (20 000 caractères maximum).' };
  var sh = feuille_(SUIVI.MODELES, ['ID', 'Nom', 'Objet', 'Corps', 'Modifié'], [90, 220, 320, 600, 150]);
  var id = String(m.id || ''), row = 0;
  if (id && sh.getLastRow() > 1) {
    var ids = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues();
    for (var i = 0; i < ids.length; i++) if (String(ids[i][0]) === id) { row = i + 2; break; }
  }
  if (!row) { id = 'm' + Utilities.getUuid().replace(/-/g, '').slice(0, 10); row = sh.getLastRow() + 1; }
  sh.getRange(row, 1, 1, 5).setValues([[id, nom, String(m.objet || '').slice(0, 300), corps, new Date()]]);
  sh.getRange(row, 4).setWrap(true);
  return { ok: true, id: id, modeles: modelesListe_() };
}
function ricochetModeleDel_(id) {
  var sh = getSS_().getSheetByName(SUIVI.MODELES);
  if (!sh || sh.getLastRow() < 2) return { ok: true, modeles: [] };
  var ids = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues();
  for (var i = ids.length - 1; i >= 0; i--) if (String(ids[i][0]) === String(id)) sh.deleteRow(i + 2);
  return { ok: true, modeles: modelesListe_() };
}

// ───────────────────────── Dépôt Drive : pièces en lien suivi et pièces d'envois programmés ─────────────────────────
function dossierDrive_(nom) {
  var it = DriveApp.getFoldersByName(nom);
  return it.hasNext() ? it.next() : DriveApp.createFolder(nom);
}
function fichiersSuivis_(blobs, from, subject) {
  var folder = dossierDrive_('Ricochet – fichiers suivis');
  var sh = feuille_(SUIVI.FICHIERS, ['Date', 'Nom', 'Adresse du lien', 'Identifiant Drive', 'Expéditeur', 'Objet', 'Retiré le'], [150, 260, 420, 220, 220, 300, 150]);
  var out = [];
  blobs.forEach(function (b) {
    var f = folder.createFile(b);
    f.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    var url = f.getUrl();
    sh.appendRow([new Date(), b.getName(), url, f.getId(), from, subject, '']);
    out.push({ name: b.getName(), url: url });
  });
  return out;
}
function fichiersListe_() {
  var sh = getSS_().getSheetByName(SUIVI.FICHIERS);
  if (!sh || sh.getLastRow() < 2) return [];
  var n = Math.min(300, sh.getLastRow() - 1);
  return sh.getRange(sh.getLastRow() - n + 1, 1, n, 3).getValues().map(function (r) { return [String(r[2]), String(r[1]), r[0] instanceof Date ? r[0].getTime() : 0]; });
}
// Retire le partage (et met à la corbeille) des fichiers déposés depuis plus de PJ_JOURS jours
function suiviEntretien_() {
  var props = PropertiesService.getScriptProperties(), now = Date.now();
  if (now - Number(props.getProperty('entretien') || 0) < 20 * 3600000) return;
  props.setProperty('entretien', String(now));
  var sh = getSS_().getSheetByName(SUIVI.FICHIERS);
  if (!sh || sh.getLastRow() < 2) return;
  var vals = sh.getRange(2, 1, sh.getLastRow() - 1, 7).getValues();
  vals.forEach(function (r, i) {
    if (r[6] || !(r[0] instanceof Date) || now - r[0].getTime() < SUIVI.PJ_JOURS * 86400000) return;
    try { var f = DriveApp.getFileById(String(r[3])); f.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE); f.setTrashed(true); } catch (e) { /* déjà supprimé */ }
    sh.getRange(i + 2, 7).setValue(new Date());
  });
}

// ───────────────────────── Envois programmés ─────────────────────────
function progSheet_() {
  return feuille_(SUIVI.PROG, ['ID', 'Prévu le', 'Statut', 'À', 'Objet', 'Créé le', 'Résultat', 'Contenu (JSON en morceaux)'], [90, 150, 110, 260, 320, 150, 320, 200]);
}
function progTrigger_(on) {
  var t = ScriptApp.getProjectTriggers().filter(function (x) { return x.getHandlerFunction() === 'programmesTick'; });
  if (on && !t.length) ScriptApp.newTrigger('programmesTick').timeBased().everyMinutes(5).create();
  if (!on) t.forEach(function (x) { ScriptApp.deleteTrigger(x); });
}
function progPending_(sh) {
  if (sh.getLastRow() < 2) return 0;
  return sh.getRange(2, 3, sh.getLastRow() - 1, 1).getValues().filter(function (r) { return r[0] === 'En attente'; }).length;
}

function programmesListe_() {
  var sh = getSS_().getSheetByName(SUIVI.PROG);
  if (!sh || sh.getLastRow() < 2) return [];
  var n = Math.min(80, sh.getLastRow() - 1);
  return sh.getRange(sh.getLastRow() - n + 1, 1, n, 7).getValues().filter(function (r) { return r[0]; }).map(function (r) {
    return { id: String(r[0]), prevu: r[1] instanceof Date ? r[1].getTime() : 0, statut: String(r[2]), to: String(r[3]), subject: String(r[4]), cree: r[5] instanceof Date ? r[5].getTime() : 0, res: String(r[6]) };
  }).reverse();
}

function ricochetProgrammer_(req, quand) {
  req = req || {};
  var t = Number(quand);
  if (!(t > 0)) return { ok: false, error: 'Date et heure d\u2019envoi invalides.' };
  if (t < Date.now() + 120000) return { ok: false, error: 'Choisis une heure au moins 2 minutes dans le futur.' };
  if (t > Date.now() + 366 * 86400000) return { ok: false, error: 'Date trop lointaine (un an maximum).' };
  if (req.essai) return { ok: false, error: 'Un essai ne se programme pas : envoie-le tout de suite.' };
  var to = addrsOf_(req.to), all = addrsOf_(to.concat(addrsOf_(req.cc), addrsOf_(req.bcc)).join(' '));
  if (!to.length) return { ok: false, error: 'Indique au moins un destinataire dans « À ».' };
  if (all.length > ECRIRE.MAX_COPIES) return { ok: false, error: 'Trop de destinataires (maximum ' + ECRIRE.MAX_COPIES + ') : utilise une campagne.' };
  if (!String(req.body || '').trim() && !(req.attachments || []).length) return { ok: false, error: 'Le message est vide.' };
  var total = 0, pj = [];
  (req.attachments || []).slice(0, ECRIRE.MAX_ATT).forEach(function (a) {
    var b64 = String((a && a.data) || ''); total += b64.length * 0.75;
    pj.push({ a: a, b64: b64 });
  });
  if (total > ECRIRE.MAX_ATT_BYTES) return { ok: false, error: 'Pièces jointes trop lourdes (maximum 15 Mo au total).' };
  var payload = {};
  Object.keys(req).forEach(function (k) { if (k !== 'attachments' && k !== 'cid') payload[k] = req[k]; });
  payload.attachments = [];
  if (pj.length) {
    try {
      var folder = dossierDrive_('Ricochet – pièces des envois programmés');
      pj.forEach(function (x) {
        var f = folder.createFile(Utilities.newBlob(Utilities.base64Decode(x.b64), String(x.a.type || 'application/octet-stream'), String(x.a.name || 'piece-jointe').replace(/[\\\/:*?"<>|]/g, '_')));
        payload.attachments.push({ name: String(x.a.name || 'piece-jointe'), type: String(x.a.type || ''), lien: !!x.a.lien, fid: f.getId() });
      });
    } catch (e) { return { ok: false, error: 'Dépôt des pièces jointes impossible (autorisation Drive à accorder : lance ecrireAutoriser dans l\u2019éditeur) : ' + String(e && e.message ? e.message : e) }; }
  }
  var json = JSON.stringify(payload);
  var parts = [];
  for (var i = 0; i < json.length; i += SUIVI.CHUNK) parts.push(json.slice(i, i + SUIVI.CHUNK));
  if (parts.length > SUIVI.MAX_CHUNKS) return { ok: false, error: 'Message trop long pour être programmé.' };
  var sh = progSheet_();
  var id = 'p' + Utilities.getUuid().replace(/-/g, '').slice(0, 10);
  var row = [id, new Date(t), 'En attente', all.join(', ').slice(0, 250), String(req.subject || '(sans objet)').slice(0, 250), new Date(), ''].concat(parts);
  sh.getRange(sh.getLastRow() + 1, 1, 1, row.length).setValues([row]);
  sh.getRange('B:B').setNumberFormat('dd/MM/yyyy HH:mm'); sh.getRange('F:F').setNumberFormat('dd/MM/yyyy HH:mm');
  progTrigger_(true);
  return { ok: true, id: id, prevu: t, programmes: programmesListe_() };
}

function ricochetProgrammeAnnuler_(id) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return { ok: false, error: 'Occupé : réessaie dans un instant.' };
  try {
    var sh = getSS_().getSheetByName(SUIVI.PROG);
    if (!sh || sh.getLastRow() < 2) return { ok: false, error: 'Envoi introuvable.' };
    var v = sh.getRange(2, 1, sh.getLastRow() - 1, 3).getValues();
    for (var i = 0; i < v.length; i++) if (String(v[i][0]) === String(id)) {
      if (v[i][2] !== 'En attente') return { ok: false, error: 'Cet envoi n\u2019est plus en attente (' + v[i][2] + ').' };
      sh.getRange(i + 2, 3).setValue('Annulé');
      progNettoyer_(sh, i + 2);
      if (!progPending_(sh)) progTrigger_(false);
      return { ok: true, programmes: programmesListe_() };
    }
    return { ok: false, error: 'Envoi introuvable.' };
  } finally { lock.releaseLock(); }
}

function progLire_(sh, row) {
  var cells = sh.getRange(row, 8, 1, SUIVI.MAX_CHUNKS).getValues()[0];
  return JSON.parse(cells.filter(function (c) { return c !== ''; }).join(''));
}
function progNettoyer_(sh, row) {
  try {
    var req = progLire_(sh, row);
    (req.attachments || []).forEach(function (a) { if (a.fid) { try { DriveApp.getFileById(a.fid).setTrashed(true); } catch (e) { /* déjà supprimé */ } } });
    sh.getRange(row, 8, 1, SUIVI.MAX_CHUNKS).clearContent();   // le contenu du message n'a pas à rester dans le Sheet
  } catch (e) { Logger.log('Nettoyage programmé : ' + e); }
}

// Déclenché toutes les 5 minutes tant qu'un envoi est en attente
function programmesTick() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) return;
  try {
    var sh = getSS_().getSheetByName(SUIVI.PROG);
    if (!sh || sh.getLastRow() < 2) { progTrigger_(false); return; }
    var now = Date.now();
    var vals = sh.getRange(2, 1, sh.getLastRow() - 1, 7).getValues();
    for (var i = 0; i < vals.length; i++) {
      var r = vals[i], row = i + 2;
      if (r[2] === 'En cours' && r[1] instanceof Date && now - r[1].getTime() > 20 * 60000) {
        sh.getRange(row, 3, 1, 5).setValues([['Erreur', r[3], r[4], r[5], 'Interrompu : vérifie « Envoyés » dans Gmail avant de recommencer.']]);
        continue;
      }
      if (r[2] !== 'En attente' || !(r[1] instanceof Date) || r[1].getTime() > now) continue;
      sh.getRange(row, 3).setValue('En cours');
      var statut = 'Erreur', res = '';
      try {
        var req = progLire_(sh, row);
        req.attachments = (req.attachments || []).map(function (a) {
          var f = DriveApp.getFileById(a.fid), b = f.getBlob();
          return { name: a.name, type: a.type || b.getContentType(), lien: !!a.lien, data: Utilities.base64Encode(b.getBytes()) };
        });
        var out = envoyerLocked_(req);
        if (out.ok) { statut = 'Envoyé'; res = out.sent + ' message' + (out.sent > 1 ? 's' : '') + (out.tracked ? ', suivi activé' : ', sans suivi'); }
        else { statut = out.sent ? 'Erreur partielle' : 'Erreur'; res = (out.error || (out.failed || []).map(function (x) { return x.to + ' (' + x.error + ')'; }).join(' ; ')).slice(0, 300); }
      } catch (e) { res = String(e && e.message ? e.message : e).slice(0, 300); }
      sh.getRange(row, 3).setValue(statut);
      sh.getRange(row, 7).setValue(res);
      progNettoyer_(sh, row);
      if (statut !== 'Envoyé') {
        try { GmailApp.sendEmail(Session.getEffectiveUser().getEmail(), 'Ricochet : envoi programmé non envoyé', 'L\u2019envoi programmé « ' + r[4] + ' » (à ' + r[3] + ') n\u2019a pas pu partir.\n\n' + res + '\n\nVérifie « Envoyés » dans Gmail, puis recommence depuis Ricochet > Écrire.'); } catch (e2) { /* tant pis */ }
      }
    }
    if (!progPending_(sh)) progTrigger_(false);
  } finally { lock.releaseLock(); }
}

// ───────────────────────── Préférences (réglages modifiables dans l'interface) ─────────────────────────
var PREFS_DEF = { opens: true, clicks: true, indiv: false, signature: true, footer: false, relanceJours: 3, compareMs: true, hebdo: false, hebdoJour: 1, hebdoJours: 3 };
function prefs_() {
  var p = propJson_('prefs', {}), o = {};
  Object.keys(PREFS_DEF).forEach(function (k) { o[k] = p[k] === undefined ? PREFS_DEF[k] : p[k]; });
  o.hebdo = hebdoActif_();
  return o;
}
function ricochetSetPrefs_(q) {
  q = q || {};
  var p = propJson_('prefs', {});
  ['opens', 'clicks', 'indiv', 'signature', 'footer', 'compareMs'].forEach(function (k) { if (q[k] !== undefined) p[k] = !!q[k]; });
  var n = function (v, a, b) { v = parseInt(v, 10); return v >= a && v <= b ? v : null; };
  if (q.relanceJours !== undefined) { var rj = n(q.relanceJours, 1, 60); if (rj === null) return { ok: false, error: 'Délai de relance : 1 à 60 jours.' }; p.relanceJours = rj; }
  if (q.hebdoJours !== undefined) { var hj = n(q.hebdoJours, 1, 30); if (hj === null) return { ok: false, error: 'Rapport hebdomadaire : 1 à 30 jours.' }; p.hebdoJours = hj; }
  if (q.hebdoJour !== undefined) { var hd = n(q.hebdoJour, 1, 7); if (hd === null) return { ok: false, error: 'Jour du rapport hebdomadaire invalide.' }; p.hebdoJour = hd; }
  propSet_('prefs', p);
  if (q.hebdo !== undefined || q.hebdoJour !== undefined) {
    if (q.hebdo === undefined ? hebdoActif_() : q.hebdo) hebdoActiver_(); else hebdoDesactiver_();
  }
  return { ok: true, prefs: prefs_() };
}

// ───────────────────────── Rapport hebdomadaire des courriels sans lecture (jamais de relance automatique) ─────────────────────────
function hebdoActif_() { return ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'rapportHebdo'; }); }
function hebdoDesactiver_() { ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'rapportHebdo') ScriptApp.deleteTrigger(t); }); }
function hebdoActiver_() {
  hebdoDesactiver_();
  var j = propJson_('prefs', {}).hebdoJour || 1;
  var jours = [ScriptApp.WeekDay.MONDAY, ScriptApp.WeekDay.TUESDAY, ScriptApp.WeekDay.WEDNESDAY, ScriptApp.WeekDay.THURSDAY, ScriptApp.WeekDay.FRIDAY, ScriptApp.WeekDay.SATURDAY, ScriptApp.WeekDay.SUNDAY];
  ScriptApp.newTrigger('rapportHebdo').timeBased().onWeekDay(jours[(j - 1) % 7]).atHour(resumeHeure_()).create();
}

function rapportHebdo() {
  var sh = getSS_().getSheetByName(CFG.SHEET);
  if (!sh || sh.getLastRow() < 2) return { ok: true, n: 0 };
  var DAY = 86400000, now = Date.now(), seuil = propJson_('prefs', {}).hebdoJours || 3;
  var TZ = 'Europe/Paris';
  var ms = function (d) { var t = d instanceof Date ? d.getTime() : new Date(d).getTime(); return isNaN(t) ? 0 : t; };
  var esc = function (x) { return String(x == null ? '' : x).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var fmt = function (t, f) { return Utilities.formatDate(new Date(t), TZ, f); };
  var rows = sh.getRange(2, 1, sh.getLastRow() - 1, COLS).getValues().filter(function (r) { return r[C.ID]; });
  var lu = lu_;
  var camp = function (r) { return /^camp-/.test(String(r[C.GROUP])); };
  var attente = rows.filter(function (r) { var a = now - ms(r[C.SENT]); return a >= seuil * DAY && a <= 45 * DAY && !lu(r) && !r[C.REP] && !r[C.BNC] && !camp(r); })
    .sort(function (a, b) { return ms(a[C.SENT]) - ms(b[C.SENT]); });
  var campN = rows.filter(function (r) { var a = now - ms(r[C.SENT]); return a >= seuil * DAY && a <= 45 * DAY && !lu(r) && camp(r); }).length;
  var rebonds = rows.filter(function (r) { return r[C.BNC] && now - ms(r[C.BNC]) <= 14 * DAY; });
  var sem = rows.filter(function (r) { return now - ms(r[C.SENT]) <= 7 * DAY; });
  var tile = function (v, l) { return '<td style="padding:10px 12px;background:#fff3e2;border-radius:10px;text-align:center"><div style="font-size:22px;font-weight:700;color:#8a5a14">' + v + '</div><div style="font-size:12px;color:#6b6b76">' + l + '</div></td>'; };
  var url = CFG.APP_URL || (CFG.WEBAPP_URL ? CFG.WEBAPP_URL + '?k=' + CFG.KEY : '');
  var h = '<div style="font-family:Arial,sans-serif;max-width:660px;margin:auto;color:#22222b"><h2 style="margin:0 0 2px">Courriels sans lecture depuis ' + seuil + ' jours ou plus</h2>' +
    '<div style="color:#6b6b76;margin-bottom:14px">Rapport hebdomadaire Ricochet du ' + esc(fmt(now, 'dd/MM/yyyy')) + '</div>' +
    '<table style="border-collapse:separate;border-spacing:8px 0;width:100%"><tr>' + tile(sem.length, 'envoyés (7 j)') + tile(sem.filter(lu).length, 'lus') + tile(sem.filter(function (r) { return r[C.REP]; }).length, 'réponses') + tile(attente.length, 'sans lecture') + '</tr></table>';
  if (!attente.length) h += '<p style="color:#6b6b76;margin-top:18px">Rien à relancer cette semaine.</p>';
  attente.slice(0, 40).forEach(function (r) {
    var j = Math.floor((now - ms(r[C.SENT])) / DAY);
    var lien = r[C.THREAD] ? ' · <a href="https://mail.google.com/mail/u/0/#all/' + esc(r[C.THREAD]) + '" style="color:#8a5a14">Ouvrir dans Gmail</a>' : '';
    h += '<div style="border-top:1px solid #eee;padding:9px 0;font-size:13px"><b>' + esc(r[C.SUBJ] || '(sans objet)') + '</b><br><span style="color:#6b6b76">À ' + esc(String(r[C.TO]).slice(0, 80)) + ' · envoyé le ' + esc(fmt(ms(r[C.SENT]), 'dd/MM')) + ' (il y a ' + j + ' j)' + lien + '</span></div>';
  });
  if (attente.length > 40) h += '<div style="color:#6b6b76;font-size:12px;padding-top:6px">… et ' + (attente.length - 40) + ' autres dans Ricochet.</div>';
  if (campN) h += '<p style="color:#6b6b76;font-size:12px">' + campN + ' message(s) de campagne non lus ne sont pas listés ici.</p>';
  if (rebonds.length) {
    h += '<h3 style="margin:20px 0 6px;color:#8a1c13">Adresses en échec (' + rebonds.length + ')</h3>';
    rebonds.slice(0, 20).forEach(function (r) { h += '<div style="border-top:1px solid #eee;padding:7px 0;font-size:13px">' + esc(r[C.BNCA] || r[C.TO]) + ' · <span style="color:#6b6b76">' + esc(r[C.SUBJ] || '(sans objet)') + '</span></div>'; });
  }
  if (url) h += '<p style="margin-top:20px"><a href="' + esc(url) + '" style="background:#cf8933;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none">Ouvrir Ricochet</a></p>';
  h += '<p style="color:#9a9aa5;font-size:11px">Ricochet ne relance jamais tout seul : dans l\u2019onglet Relances, il prépare des brouillons que tu valides. Pour arrêter ce rapport : Ricochet > Paramètres.</p></div>';
  GmailApp.sendEmail(Session.getEffectiveUser().getEmail(), 'Ricochet : ' + attente.length + ' courriel' + (attente.length > 1 ? 's' : '') + ' sans lecture depuis ' + seuil + ' jours ou plus',
    attente.length + ' courriel(s) sans lecture depuis ' + seuil + ' jours ou plus.' + (url ? '\n' + url : ''), { htmlBody: h, name: 'Ricochet' });
  return { ok: true, n: attente.length };
}
function ricochetRapportHebdoMaintenant_() {
  try { var r = rapportHebdo(); return { ok: true, message: 'Rapport envoyé à ta boîte de réception (' + r.n + ' courriel(s) sans lecture).' }; }
  catch (e) { return { ok: false, error: String(e && e.message || e) }; }
}

// Données jointes à ricochetData_
function suiviExtras_() {
  return { modeles: modelesListe_(), programmes: programmesListe_(), prefs: prefs_(), fichiers: fichiersListe_() };
}

// ───────────────────────── Campagne : réglages, destinataires et vérifications depuis l'interface ─────────────────────────
var CAMP_FIXES = ['Email', 'Prénom', 'Nom', 'Statut', 'Envoyé le', 'ID', 'Erreur'];

function aliasesEnvoi_() {
  var out = [], me = String(Session.getEffectiveUser().getEmail() || '').toLowerCase();
  out.push(me);
  try { GmailApp.getAliases().forEach(function (a) { a = String(a).toLowerCase(); if (out.indexOf(a) < 0) out.push(a); }); } catch (e) { /* alias illisibles */ }
  return out;
}

function ricochetCampagneCfg_() {
  var ss = getSS_(), c = ss.getSheetByName(CAMP.SHEET), d = ss.getSheetByName(CAMP.DEST);
  var res = { ok: true, prepared: !!(c && d), aliases: aliasesEnvoi_(), fixes: CAMP_FIXES };
  if (!c || !d) return res;
  var cfg = campCfg_(c);
  res.cfg = cfg;
  res.images = campImagesListe_();
  var vals = d.getLastRow() >= 1 ? d.getDataRange().getValues() : [];
  var head = vals.length ? vals[0].map(String) : CAMP_FIXES.slice();
  res.extras = head.slice(7).filter(function (h) { return String(h).trim(); });
  res.total = Math.max(0, vals.length - 1);
  res.dest = vals.slice(1, 1001).map(function (r, i) {
    var ex = {};
    head.slice(7).forEach(function (h, k) { if (String(h).trim()) ex[h] = r[7 + k] === undefined ? '' : String(r[7 + k]); });
    return { n: i + 2, email: String(r[0] || ''), prenom: String(r[1] || ''), nom: String(r[2] || ''), statut: String(r[3] || ''), when: r[4] instanceof Date ? r[4].getTime() : 0, err: String(r[6] || ''), ex: ex };
  }).filter(function (x) { return x.email; });
  return res;
}

function ricochetCampagneSave_(q) {
  q = q || {};
  var ss = getSS_(), c = ss.getSheetByName(CAMP.SHEET);
  if (!c || !ss.getSheetByName(CAMP.DEST)) { campagnePreparer(); c = ss.getSheetByName(CAMP.SHEET); }
  if (!c) return { ok: false, error: 'Impossible de préparer la campagne.' };
  var cur = campCfg_(c);
  var de = String(q.de || '').trim().toLowerCase();
  if (de && aliasesEnvoi_().indexOf(de) < 0) return { ok: false, error: '« ' + de + ' » n\u2019est pas une adresse de ce compte.' };
  var lim = parseInt(q.limite, 10);
  if (!(lim >= 1 && lim <= 500)) return { ok: false, error: 'Limite par jour : de 1 à 500.' };
  var changeContenu = ['objet', 'nom', 'msg', 'pied'].some(function (k) { return q[k] !== undefined && String(q[k]) !== String(cur[k]); }) || (q.sig !== undefined && !!q.sig !== cur.sig) || (q.de !== undefined && de !== cur.de);
  if (cur.etat === 'En cours' && changeContenu) return { ok: false, error: 'La campagne est en cours : arrête-la avant de modifier le message.' };
  if (q.objet !== undefined) c.getRange(CAMP_CELLS.OBJET).setValue(String(q.objet).slice(0, 300));
  if (q.nom !== undefined) c.getRange(CAMP_CELLS.NOM).setValue(String(q.nom).slice(0, 100));
  if (q.de !== undefined) c.getRange(CAMP_CELLS.DE).setValue(de);
  if (q.msg !== undefined) c.getRange(CAMP_CELLS.MSG).setValue(String(q.msg).slice(0, 40000));
  c.getRange(CAMP_CELLS.LIMITE).setValue(lim);
  if (q.pied !== undefined) c.getRange(CAMP_CELLS.PIED).setValue(String(q.pied).slice(0, 500));
  if (q.sig !== undefined) { c.getRange(CAMP_CELLS.SIG).setValue(q.sig ? 'oui' : 'non'); if (!String(c.getRange('A10').getValue() || '')) c.getRange('A10').setValue('Signature Gmail').setFontWeight('bold'); }
  return ricochetCampagneCfg_();
}

function ricochetCampagneDest_(q) {
  q = q || {};
  var ss = getSS_(), d = ss.getSheetByName(CAMP.DEST);
  if (!d) { campagnePreparer(); d = ss.getSheetByName(CAMP.DEST); }
  if (!d) return { ok: false, error: 'Feuille « Destinataires » introuvable.' };
  var vals = d.getDataRange().getValues(), head = vals[0].map(String);
  var idx = {}; vals.forEach(function (r, i) { var e = String(r[0] || '').trim().toLowerCase(); if (e && i > 0) idx[e] = i + 1; });
  var colOf = function (nom) {
    var k = normKey_(nom);
    for (var i = 7; i < head.length; i++) if (normKey_(head[i]) === k) return i + 1;
    return 0;
  };
  var ligne = function (x) {
    var r = new Array(Math.max(head.length, 7)).fill('');
    r[0] = String(x.email || '').trim().toLowerCase(); r[1] = String(x.prenom || '').trim(); r[2] = String(x.nom || '').trim();
    Object.keys(x.extra || {}).forEach(function (k) { var c = colOf(k); if (c) r[c - 1] = String(x.extra[k]); });
    return r;
  };
  var okMail = function (e) { return /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(e); };
  var res = { ok: true };
  if (q.op === 'colonne') {
    var nom = String(q.nom || '').trim().slice(0, 40);
    if (!nom) return { ok: false, error: 'Nom de colonne vide.' };
    if (CAMP_FIXES.some(function (f) { return normKey_(f) === normKey_(nom); }) || colOf(nom)) return { ok: false, error: 'Cette colonne existe déjà.' };
    d.getRange(1, head.length + 1).setValue(nom).setFontWeight('bold').setBackground('#cf8933').setFontColor('#ffffff');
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
      var e2 = String(vals[i][0] || '').trim().toLowerCase();
      if (del.indexOf(e2) >= 0 && !vals[i][3]) { d.deleteRow(i + 1); n++; }
    }
    res.supprimes = n;
  } else if (q.op === 'modifier') {
    var row = idx[String(q.email || '').trim().toLowerCase()];
    if (!row) return { ok: false, error: 'Destinataire introuvable.' };
    if (vals[row - 1][3]) return { ok: false, error: 'Ce destinataire a déjà été traité : modification impossible.' };
    var nl = ligne({ email: q.email, prenom: q.prenom, nom: q.nom, extra: q.extra });
    d.getRange(row, 1, 1, 3).setValues([nl.slice(0, 3)]);
    for (var k = 7; k < head.length; k++) if (String(head[k]).trim()) d.getRange(row, k + 1).setValue(nl[k] === undefined ? '' : nl[k]);
  } else if (q.op === 'reessayer') {
    var m = 0;
    for (var j = 1; j < vals.length; j++) if (vals[j][3] === 'Erreur') { d.getRange(j + 1, 4, 1, 4).setValues([['', '', '', '']]); m++; }
    res.relances = m;
  } else return { ok: false, error: 'Opération inconnue.' };
  var cfg = ricochetCampagneCfg_();
  res.dest = cfg.dest; res.extras = cfg.extras; res.total = cfg.total;
  return res;
}

// Contrôles avant lancement : adresses, doublons, désinscrits, rebonds connus, champs inconnus, liens, aperçu
function ricochetCampagneVerif_() {
  var ss = getSS_(), c = ss.getSheetByName(CAMP.SHEET), d = ss.getSheetByName(CAMP.DEST);
  if (!c || !d) return { ok: false, error: 'Feuilles non préparées : enregistre d\u2019abord les réglages.' };
  var cfg = campCfg_(c), vals = d.getDataRange().getValues(), head = vals[0].map(String);
  var okMail = function (e) { return /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(e); };
  var unsub = {}, un = ss.getSheetByName(CFG.UNSUB);
  if (un && un.getLastRow() > 1) un.getRange(2, 1, un.getLastRow() - 1, 1).getValues().forEach(function (x) { unsub[String(x[0]).toLowerCase()] = 1; });
  var bnc = {}, sh = ss.getSheetByName(CFG.SHEET);
  if (sh && sh.getLastRow() > 1) sh.getRange(2, C.BNCA + 1, sh.getLastRow() - 1, 1).getValues().forEach(function (x) { String(x[0] || '').split(',').forEach(function (a) { a = a.trim().toLowerCase(); if (a) bnc[a] = 1; }); });
  var out = { ok: true, objet: cfg.objet, invalides: [], doublons: [], desinscrits: [], rebonds: [], aEnvoyer: 0, dejaTraites: 0, inconnus: [], liens: [], apercu: [], avertissements: [] };
  var seen = {}, apercuRows = [];
  vals.slice(1).forEach(function (r) {
    var e = String(r[0] || '').trim().toLowerCase();
    if (!e) return;
    if (r[3]) { out.dejaTraites++; seen[e] = 1; return; }
    if (!okMail(e)) { out.invalides.push(e); return; }
    if (seen[e]) { out.doublons.push(e); return; }
    seen[e] = 1;
    if (unsub[e]) { out.desinscrits.push(e); return; }
    if (bnc[e]) out.rebonds.push(e);
    out.aEnvoyer++;
    if (apercuRows.length < 3) apercuRows.push(r);
  });
  ['invalides', 'doublons', 'desinscrits', 'rebonds'].forEach(function (k) { out[k + 'N'] = out[k].length; out[k] = out[k].slice(0, 20); });
  if (!cfg.objet.trim()) out.avertissements.push('L\u2019objet est vide.');
  if (!cfg.msg.trim()) out.avertissements.push('Le message est vide.');
  if (!cfg.pied.trim()) out.avertissements.push('Pas de mention de pied : seul le lien « Se désinscrire » sera ajouté en bas.');
  var citees = campImagesCitees_(cfg.msg), connues = campImages_();
  citees.forEach(function (k) { if (!connues[k]) out.avertissements.push('Le message cite [image:' + k + '] mais cette image n\u2019existe pas : elle sera ignorée.'); });
  // Champs {{…}} sans colonne correspondante
  var known = {}; head.forEach(function (h) { if (String(h).trim()) known[normKey_(h)] = 1; }); known.prenom = 1;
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
  // Aperçu des 3 premiers messages
  apercuRows.forEach(function (r) {
    var f = champsDe_(head, r);
    out.apercu.push({ to: String(r[0]), objet: merge_(cfg.objet, f), texte: merge_(cfg.msg, f) });
  });
  if (out.aEnvoyer > cfg.limite) out.avertissements.push('Avec ' + cfg.limite + ' envois par jour, la campagne durera ' + Math.ceil(out.aEnvoyer / cfg.limite) + ' jours.');
  out.pret = !out.avertissements.some(function (a) { return /vide/.test(a); }) && out.aEnvoyer > 0;
  return out;
}


// ───────────── Campagne : images dans le message ─────────────
// Syntaxe dans le message : [image:img1]. L'image est déposée (en privé) dans Drive, puis jointe « en ligne » à chaque courriel.
const CAMP_IMG = { MAX: 8, MAX_OCTETS: 1500000, TYPES: ['image/jpeg', 'image/png', 'image/gif'], DOSSIER: 'Ricochet – images campagne' };
var CAMP_BLOBS_ = {};

function campImages_() { return propJson_('campImages') || {}; }

function campImagesListe_() {
  var m = campImages_();
  return Object.keys(m).sort(function (a, b) { return parseInt(a.slice(3), 10) - parseInt(b.slice(3), 10); }).map(function (k) { return { key: k, name: m[k].name, size: m[k].size }; });
}

function ricochetCampagneImg_(q) {
  q = q || {};
  var m = campImages_();
  if (q.op === 'retirer') {
    var k = String(q.key || '');
    if (!m[k]) return { ok: false, error: 'Image inconnue.' };
    try { DriveApp.getFileById(m[k].id).setTrashed(true); } catch (e) { /* déjà supprimée */ }
    delete m[k]; propSet_('campImages', m);
    return { ok: true, images: campImagesListe_() };
  }
  if (q.op !== 'ajouter') return { ok: false, error: 'opération inconnue' };
  if (Object.keys(m).length >= CAMP_IMG.MAX) return { ok: false, error: 'Huit images au maximum : retire-en une.' };
  var type = String(q.type || '').toLowerCase();
  if (CAMP_IMG.TYPES.indexOf(type) < 0) return { ok: false, error: 'Format accepté : JPEG, PNG ou GIF.' };
  var bytes;
  try { bytes = Utilities.base64Decode(String(q.data || '')); } catch (e) { return { ok: false, error: 'Image illisible.' }; }
  if (!bytes.length) return { ok: false, error: 'Image vide.' };
  if (bytes.length > CAMP_IMG.MAX_OCTETS) return { ok: false, error: 'Image trop lourde (' + Math.round(bytes.length / 1024) + ' Ko, maximum ' + Math.round(CAMP_IMG.MAX_OCTETS / 1024) + ' Ko).' };
  var nom = String(q.name || 'image').replace(/[\\\/:*?"<>|]/g, '_').slice(0, 80);
  var f = DriveApp.createFile(Utilities.newBlob(bytes, type, nom));
  var dossier = dossierCamp_();
  if (dossier) { try { dossier.addFile(f); DriveApp.getRootFolder().removeFile(f); } catch (e2) { /* reste à la racine */ } }
  var n = 0; Object.keys(m).forEach(function (k) { n = Math.max(n, parseInt(k.slice(3), 10) || 0); });
  var key = 'img' + (n + 1);
  m[key] = { id: f.getId(), name: nom, type: type, size: bytes.length };
  propSet_('campImages', m);
  return { ok: true, key: key, images: campImagesListe_() };
}

function dossierCamp_() {
  var it = DriveApp.getFoldersByName(CAMP_IMG.DOSSIER);
  return it.hasNext() ? it.next() : DriveApp.createFolder(CAMP_IMG.DOSSIER);
}

// Clés d'images citées dans un texte
function campImagesCitees_(texte) {
  var cles = [], re = /\[image:(img\d+)\]/g, x;
  while ((x = re.exec(String(texte || ''))) !== null) { if (cles.indexOf(x[1]) < 0) cles.push(x[1]); }
  return cles;
}

// Prépare l'envoi : { html: fonction de remplacement, inline: {clé: blob}, texte: texte sans balises }
function campImagesPrep_(texte) {
  var cles = campImagesCitees_(texte), m = campImages_(), inline = {};
  cles.forEach(function (k) {
    if (!m[k]) return;
    if (!CAMP_BLOBS_[k]) CAMP_BLOBS_[k] = DriveApp.getFileById(m[k].id).getBlob().setName(m[k].name);
    inline[k] = CAMP_BLOBS_[k];
  });
  return {
    inline: inline,
    html: function (h) {
      return String(h).replace(/\[image:(img\d+)\]/g, function (x, k) {
        return inline[k] ? '<img src="cid:' + k + '" alt="' + escHtml_(m[k].name) + '" style="display:block;max-width:100%;height:auto;margin:10px 0;border:0">' : '';
      });
    },
    texte: String(texte || '').replace(/\[image:img\d+\]\s*/g, '')
  };
}
