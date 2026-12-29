/**
 * Ricochet – synchronisation Gmail / Google Sheets (version 291226-0523)
 * À coller dans un Google Sheet (Extensions > Apps Script), puis lancer le menu « Ricochet > Installer ».
 *
 * Rôle :
 *  1. récupère les envois enregistrés et les ouvertures depuis le serveur Ricochet (OVH) ;
 *  2. retrouve la conversation Gmail de chaque envoi ;
 *  3. pose les pastilles orange : 🟠✔ (envoyé) puis 🟠✔✔ (ouvert) ;
 *  4. (facultatif) compare avec les pastilles ✔✔ d'un autre outil de suivi dans la feuille « Comparaison » et le « Bilan ».
 */
const CFG = {
  SERVER: 'https://ricochet.example.com',
  KEY: 'REMPLACER_PAR_VOTRE_CLE_SECRETE',
  WEBAPP_URL: '', // adresse du déploiement actif ; vide = détection automatique
  APP_URL: 'https://leurovin.github.io/Ricochet/app/', // adresse de l'appli GitHub Pages : lien des courriels de rapport (sans clé) ; vide = lien du déploiement
  LABEL_SENT: '🟠⏳',
  LABEL_OPEN: '🟠✅',
  // Anciens noms : renommés automatiquement (les fils étiquetés gardent leur pastille)
  LEGACY: { '🟠⏳': '🟠✔', '🟠✅': '🟠✔✔' },
  MS_SENT: '✔',
  MS_OPEN: '✔✔',
  // Couleurs de la palette Gmail (orange clair = envoyé, orange soutenu = ouvert)
  COLOR_SENT: { backgroundColor: '#ffd6a2', textColor: '#000000' },
  COLOR_OPEN: { backgroundColor: '#cf8933', textColor: '#ffffff' },
  SHEET: 'Comparaison',
  RAW: 'Ouvertures',
  CLICKS: 'Clics',
  UNSUB: 'Désinscrits',
  BILAN: 'Bilan',
  COMPARE_DAYS: 14,
  RETRY_DAYS: 14,
  MAX_GMAIL_OPS: 40
};

const C = { ID: 0, SENT: 1, FROM: 2, TO: 3, SUBJ: 4, THREAD: 5, OPENS: 6, FIRST: 7, IGN: 8, MS: 9, RIC: 10, RES: 11, PAST: 12, UPD: 13, GROUP: 14, CLICKS: 15, RELANCE: 16, REP: 17, BNC: 18, BNCA: 19, PJ: 20, MOI: 21 };
const COLS = 22;
const HEAD = ['ID', 'Envoi', 'Expéditeur', 'Destinataires', 'Objet', 'Conversation Gmail', 'Ouvertures Ricochet', '1re ouverture', 'Ouvertures ignorées', 'Mailsuite', 'Ricochet', 'Résultat', 'Pastille', 'Mis à jour', 'Groupe', 'Clics', 'Relance', 'Répondu', 'Rebond', 'Adresse en échec', 'Pièces jointes', 'Ignorer mes lectures'];

// Ligne vide d'un courriel suivi (toutes les colonnes)
// « Ignorer mes lectures » : les ouvertures et clics de ce courriel ne comptent plus (tests, envois à soi-même).
function lu_(r) { return String(r[C.MOI] || '').toLowerCase() !== 'oui' && (Number(r[C.OPENS]) > 0 || Number(r[C.CLICKS]) > 0); }
function ricochetIgnorer_(id, on) {
  var sh = getSS_().getSheetByName(CFG.SHEET);
  if (!sh || sh.getLastRow() < 2) return { ok: false, error: 'Aucun courriel suivi.' };
  var ids = sh.getRange(2, C.ID + 1, sh.getLastRow() - 1, 1).getValues();
  var grp = '', rows = [];
  for (var i = 0; i < ids.length; i++) if (String(ids[i][0]) === String(id)) { rows.push(i + 2); }
  if (!rows.length) return { ok: false, error: 'Courriel introuvable.' };
  sh.getRange(rows[0], C.MOI + 1).setValue(on ? 'oui' : '');
  return { ok: true, id: String(id), moi: !!on };
}
function newRow_(id, sent, from, to, subject, group) {
  var r = [];
  for (var i = 0; i < COLS; i++) r.push('');
  r[C.ID] = id; r[C.SENT] = sent; r[C.FROM] = from; r[C.TO] = to; r[C.SUBJ] = subject;
  r[C.OPENS] = 0; r[C.IGN] = 0; r[C.MS] = '?'; r[C.RIC] = 'NON'; r[C.UPD] = sent; r[C.GROUP] = group || ''; r[C.CLICKS] = 0;
  return r;
}

function onOpen() {
  SpreadsheetApp.getUi().createMenu('🟠 Ricochet')
    .addItem('Synchroniser maintenant', 'sync')
    .addItem('Installer (feuilles, libellés, synchro toutes les 5 min)', 'installer')
    .addItem('Tester la connexion au serveur', 'testerConnexion')
    .addItem('Adresses (interface et extension)', 'afficherAdresses')
    .addItem('Essai à blanc de l\'envoi individuel', 'testerEnvoiIndividuel')
    .addItem('Ajouter le logo en haut des feuilles', 'ajouterLogo')
    .addItem('Appliquer le même design à toutes les feuilles', 'appliquerDesign')
    .addSeparator()
    .addSubMenu(SpreadsheetApp.getUi().createMenu('Campagne')
      .addItem('Préparer les feuilles', 'campagnePreparer')
      .addItem('M\'envoyer un essai', 'campagneEssai')
      .addItem('Lancer ou reprendre', 'campagneLancerMenu')
      .addItem('Arrêter', 'campagneArreterMenu'))
    .addSubMenu(SpreadsheetApp.getUi().createMenu('Résumé quotidien')
      .addItem('Activer (à l\u2019heure des Paramètres)', 'activerResume')
      .addItem('Désactiver', 'desactiverResume'))
    .addSeparator()
    .addSubMenu(SpreadsheetApp.getUi().createMenu('Verrou d\u2019accès')
      .addItem('Définir identifiant, mot de passe et PIN', 'verrouDefinir')
      .addItem('Changer le PIN', 'verrouChangerPin')
      .addItem('Durée du PIN (jours)', 'verrouDuree')
      .addItem('État du verrou', 'verrouEtat')
      .addItem('Fermer toutes les sessions', 'verrouFermerSessions')
      .addItem('Débloquer après trop d\u2019essais', 'verrouDebloquer')
      .addItem('Désactiver le verrou', 'verrouDesactiver'))
    .addItem('Arrêter la synchro automatique', 'desinstaller')
    .addToUi();
}

function installer() {
  ensureSheets_();
  getOrCreateLabel_(CFG.LABEL_SENT, CFG.COLOR_SENT);
  getOrCreateLabel_(CFG.LABEL_OPEN, CFG.COLOR_OPEN);
  desinstaller();
  ScriptApp.newTrigger('sync').timeBased().everyMinutes(5).create();
  try { appliquerDesign(true); } catch (e) { /* design facultatif */ }
  testerConnexion();
}

function desinstaller() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'sync') ScriptApp.deleteTrigger(t);
  });
}

function testerConnexion() {
  var msg;
  try {
    var r = UrlFetchApp.fetch(CFG.SERVER + '/api/ping', { muteHttpExceptions: true });
    var e = UrlFetchApp.fetch(CFG.SERVER + '/api/events?since=0', { headers: { 'X-Ricochet-Key': CFG.KEY }, muteHttpExceptions: true });
    msg = 'ping : ' + r.getResponseCode() + ' ' + r.getContentText().slice(0, 80) + '\n' +
          'événements (clé) : ' + e.getResponseCode() + (e.getResponseCode() === 200 ? ' OK' : ' ' + e.getContentText().slice(0, 80));
  } catch (err) { msg = 'Erreur : ' + err; }
  try { SpreadsheetApp.getUi().alert('Ricochet', msg, SpreadsheetApp.getUi().ButtonSet.OK); } catch (x) { Logger.log(msg); }
  return msg;
}

function ensureSheets_() {
  var ss = getSS_();
  var sh = ss.getSheetByName(CFG.SHEET);
  if (!sh) {
    sh = ss.insertSheet(CFG.SHEET);
    sh.getRange(1, 1, 1, COLS).setValues([HEAD]).setFontWeight('bold').setBackground('#cf8933').setFontColor('#ffffff');
    sh.setFrozenRows(1);
    sh.getRange('B:B').setNumberFormat('dd/MM/yyyy HH:mm');
    sh.getRange('H:H').setNumberFormat('dd/MM/yyyy HH:mm');
    sh.getRange('N:N').setNumberFormat('dd/MM/yyyy HH:mm');
  }
  if (sh.getMaxColumns() < COLS) sh.insertColumnsAfter(sh.getMaxColumns(), COLS - sh.getMaxColumns());
  if (sh.getRange(1, COLS).getValue() !== HEAD[COLS - 1]) {
    sh.getRange(1, 1, 1, COLS).setValues([HEAD]).setFontWeight('bold').setBackground('#cf8933').setFontColor('#ffffff');
    sh.getRange('Q:S').setNumberFormat('dd/MM/yyyy HH:mm');
  }
  var ck = ss.getSheetByName(CFG.CLICKS);
  if (!ck) {
    ck = ss.insertSheet(CFG.CLICKS);
    ck.getRange(1, 1, 1, 4).setValues([['Date', 'ID', 'Adresse du lien', 'Classe']]).setFontWeight('bold');
    ck.setFrozenRows(1);
    ck.getRange('A:A').setNumberFormat('dd/MM/yyyy HH:mm:ss');
  }
  var un = ss.getSheetByName(CFG.UNSUB);
  if (!un) {
    un = ss.insertSheet(CFG.UNSUB);
    un.getRange(1, 1, 1, 3).setValues([['Adresse', 'Date', 'ID']]).setFontWeight('bold');
    un.setFrozenRows(1);
    un.getRange('B:B').setNumberFormat('dd/MM/yyyy HH:mm');
  }
  var raw = ss.getSheetByName(CFG.RAW);
  if (!raw) {
    raw = ss.insertSheet(CFG.RAW);
    raw.getRange(1, 1, 1, 6).setValues([['Date', 'ID', 'Classe', 'Navigateur', 'IP (empreinte)', 'Proxy Google']]).setFontWeight('bold');
    raw.setFrozenRows(1);
    raw.getRange('A:A').setNumberFormat('dd/MM/yyyy HH:mm:ss');
  }
  var b = ss.getSheetByName(CFG.BILAN);
  if (!b) {
    b = ss.insertSheet(CFG.BILAN, 0);
    b.getRange('A1:B1').setValues([['Bilan Ricochet / Mailsuite', '']]).setFontWeight('bold');
    b.getRange('A2:A7').setValues([['Courriels suivis'], ['Concordance (même résultat)'], ['Ricochet seul (Mailsuite non lu)'], ['Mailsuite seul (Ricochet non lu)'], ['Mailsuite sans pastille (non comparable)'], ['Taux de concordance']]);
    b.setColumnWidth(1, 300);
  }
  majBilan_(ss);
  return ss;
}

// Bilan : chiffres calculés par le script (pas de formules), mis à jour à chaque synchro
function majBilan_(ss) {
  var b = ss.getSheetByName(CFG.BILAN), sh = ss.getSheetByName(CFG.SHEET);
  if (!b || !sh) return;
  var n = sh.getLastRow() - 1, res = n > 0 ? sh.getRange(2, C.RES + 1, n, 1).getValues() : [];
  var tot = 0, conc = 0, ric = 0, ms = 0, inc = 0;
  res.forEach(function (x) {
    var v = String(x[0] || '');
    if (!v) return;
    tot++;
    if (v.indexOf('Concordance') === 0) conc++;
    else if (v === 'Ricochet seul') ric++;
    else if (v === 'Mailsuite seul') ms++;
    else if (v === 'Mailsuite ?') inc++;
  });
  var base = conc + ric + ms;
  b.getRange('B2:B7').clearContent();
  b.getRange('B2:B7').setValues([[tot], [conc], [ric], [ms], [inc], [base ? conc / base : '']]);
  b.getRange('B7').setNumberFormat('0%');
}

function getOrCreateLabel_(name, color) {
  var l = GmailApp.getUserLabelByName(name);
  if (l) return l;
  var old = CFG.LEGACY && CFG.LEGACY[name];
  if (old) {
    try {
      var all = Gmail.Users.Labels.list('me').labels || [];
      for (var i = 0; i < all.length; i++) {
        if (all[i].name === old) {
          Gmail.Users.Labels.patch({ name: name }, 'me', all[i].id);
          var r = GmailApp.getUserLabelByName(name);
          if (r) return r;
        }
      }
    } catch (eR) { Logger.log('Renommage ' + old + ' → ' + name + ' impossible : ' + eR); }
  }
  try {
    Gmail.Users.Labels.create({ name: name, labelListVisibility: 'labelShow', messageListVisibility: 'show', color: color }, 'me');
  } catch (e) {
    Logger.log('Couleur refusée pour ' + name + ' (' + e + ') : création sans couleur.');
    try { GmailApp.createLabel(name); } catch (e2) { /* déjà créé */ }
  }
  return GmailApp.getUserLabelByName(name);
}

function sync() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) return;
  try { syncLocked_(); } finally { lock.releaseLock(); }
}

function fetchEvents_(since) {
  var r = UrlFetchApp.fetch(CFG.SERVER + '/api/events?since=' + since, { headers: { 'X-Ricochet-Key': CFG.KEY }, muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) throw new Error('Serveur Ricochet : HTTP ' + r.getResponseCode());
  var d = JSON.parse(r.getContentText());
  if (!d.ok) throw new Error('Serveur Ricochet : réponse refusée');
  return d;
}

function syncLocked_() {
  var ss = ensureSheets_();
  var sh = ss.getSheetByName(CFG.SHEET);
  var raw = ss.getSheetByName(CFG.RAW);
  var props = PropertiesService.getScriptProperties();
  var since = Number(props.getProperty('seq') || 0);
  var data = fetchEvents_(since);

  var last = sh.getLastRow();
  var rows = last > 1 ? sh.getRange(2, 1, last - 1, COLS).getValues() : [];
  var idx = {};
  rows.forEach(function (r, i) { idx[r[C.ID]] = i; });
  var rawRows = [], clickRows = [], unsubRows = [], unsubSeen = {};
  var un = ss.getSheetByName(CFG.UNSUB);
  if (un && un.getLastRow() > 1) un.getRange(2, 1, un.getLastRow() - 1, 1).getValues().forEach(function (x) { unsubSeen[String(x[0]).toLowerCase()] = 1; });
  var now = new Date();

  data.events.forEach(function (e) {
    if (e.t === 'reg') {
      var sent = e.sentAt && e.sentAt > 0 ? new Date(e.sentAt) : new Date(e.ts);
      if (idx[e.id] === undefined) {
        rows.push(newRow_(e.id, sent, e.from || '', (e.to || []).join(', '), e.subject || '', ''));
        idx[e.id] = rows.length - 1;
      } else {
        var r0 = rows[idx[e.id]];
        r0[C.SENT] = sent; r0[C.FROM] = e.from || r0[C.FROM]; r0[C.TO] = (e.to || []).join(', ') || r0[C.TO]; r0[C.SUBJ] = e.subject || r0[C.SUBJ];
      }
    } else if (e.t === 'hit') {
      rawRows.push([new Date(e.ts), e.id, e.cls || '', e.ua || '', e.ip || '', e.proxy ? 'oui' : '']);
      var i = idx[e.id];
      if (i === undefined) return;
      var r1 = rows[i];
      if (e.cls === 'open') {
        r1[C.OPENS] = Number(r1[C.OPENS]) + 1;
        if (!r1[C.FIRST]) r1[C.FIRST] = new Date(e.ts);
      } else {
        r1[C.IGN] = Number(r1[C.IGN]) + 1;
      }
      r1[C.UPD] = now;
    } else if (e.t === 'click') {
      clickRows.push([new Date(e.ts), e.id, e.url || '', e.cls || '']);
      var ic = idx[e.id];
      if (ic === undefined) return;
      var rc = rows[ic];
      if (e.cls === 'click') { rc[C.CLICKS] = Number(rc[C.CLICKS]) + 1; rc[C.UPD] = now; }
    } else if (e.t === 'unsub') {
      var iu = idx[e.id];
      if (iu === undefined) return;
      String(rows[iu][C.TO] || '').split(',').forEach(function (a) {
        a = a.trim().toLowerCase();
        if (a && !unsubSeen[a]) { unsubSeen[a] = 1; unsubRows.push([a, new Date(e.ts), e.id]); }
      });
    }
  });

  // 2. Retrouver les conversations Gmail, poser les pastilles, comparer avec Mailsuite
  var ops = 0;
  var labelSent = null, labelOpen = null;
  rows.forEach(function (r) {
    if (ops >= CFG.MAX_GMAIL_OPS) return;
    var sentMs = new Date(r[C.SENT]).getTime();
    var age = Date.now() - sentMs;
    if (!r[C.THREAD] && age < CFG.RETRY_DAYS * 86400000) {
      ops++;
      var tid = findThread_(r, sentMs, age);
      if (tid) r[C.THREAD] = tid;
    }
    if (r[C.THREAD]) {
      var wanted = lu_(r) ? CFG.LABEL_OPEN : CFG.LABEL_SENT;
      if (r[C.PAST] !== wanted) {
        ops++;
        try {
          var th = GmailApp.getThreadById(r[C.THREAD]);
          if (th) {
            if (!labelSent) labelSent = getOrCreateLabel_(CFG.LABEL_SENT, CFG.COLOR_SENT);
            if (!labelOpen) labelOpen = getOrCreateLabel_(CFG.LABEL_OPEN, CFG.COLOR_OPEN);
            if (wanted === CFG.LABEL_OPEN) { th.removeLabel(labelSent); th.addLabel(labelOpen); } else { th.addLabel(labelSent); }
            r[C.PAST] = wanted;
          }
        } catch (err) { Logger.log('Pastille : ' + err); }
      }
      if (age < CFG.COMPARE_DAYS * 86400000) {
        ops++;
        try {
          var th2 = GmailApp.getThreadById(r[C.THREAD]);
          if (th2) {
            var names = th2.getLabels().map(function (l) { return l.getName(); });
            r[C.MS] = names.indexOf(CFG.MS_OPEN) >= 0 ? 'OUI' : (names.indexOf(CFG.MS_SENT) >= 0 ? 'NON' : '?');
          }
        } catch (err2) { Logger.log('Comparaison : ' + err2); }
      }
    }
    r[C.RIC] = lu_(r) ? 'OUI' : 'NON';
    r[C.RES] = verdict_(r[C.MS], r[C.RIC]);
  });

  // 2bis. Réponses et rebonds (fichier Suivi.gs)
  try { suiviReponses_(rows); } catch (esr) { Logger.log('Réponses et rebonds : ' + esr); }

  // 3. Écriture
  if (rows.length) sh.getRange(2, 1, rows.length, COLS).setValues(rows);
  if (rawRows.length) raw.getRange(raw.getLastRow() + 1, 1, rawRows.length, 6).setValues(rawRows);
  var cks = ss.getSheetByName(CFG.CLICKS);
  if (clickRows.length && cks) cks.getRange(cks.getLastRow() + 1, 1, clickRows.length, 4).setValues(clickRows);
  if (unsubRows.length && un) un.getRange(un.getLastRow() + 1, 1, unsubRows.length, 3).setValues(unsubRows);
  props.setProperty('seq', String(data.seq));
  try { majBilan_(ss); } catch (eb) { Logger.log('Bilan : ' + eb); }
}

function verdict_(ms, ric) {
  if (ms === '?') return 'Mailsuite ?';
  if (ms === 'OUI' && ric === 'OUI') return 'Concordance (lu)';
  if (ms === 'NON' && ric === 'NON') return 'Concordance (non lu)';
  if (ms === 'OUI' && ric === 'NON') return 'Mailsuite seul';
  return 'Ricochet seul';
}

function norm_(s) { return String(s || '').replace(/^((re|tr|fwd|fw|rép)\s*:\s*)+/i, '').trim().toLowerCase(); }
function emailOf_(s) { var m = /[\w.+-]+@[\w.-]+\.[a-z]{2,}/i.exec(String(s || '')); return m ? m[0].toLowerCase() : ''; }

function findThread_(row, sentMs, age) {
  var span = age > 3600000 ? 14 * 86400000 : 900000;   // au-delà d'1 h : peut être un envoi programmé
  var q = 'in:sent after:' + Math.floor((sentMs - 120000) / 1000) + ' before:' + Math.ceil((sentMs + span) / 1000);
  var threads = GmailApp.search(q, 0, 30);
  var subj = norm_(row[C.SUBJ]);
  var fromAddr = emailOf_(row[C.FROM]);
  var tos = String(row[C.TO] || '').toLowerCase().split(/[,\s]+/).filter(function (x) { return x.indexOf('@') > 0; });
  for (var i = 0; i < threads.length; i++) {
    var msgs = threads[i].getMessages();
    for (var j = 0; j < msgs.length; j++) {
      var m = msgs[j];
      var d = m.getDate().getTime();
      if (d < sentMs - 120000 || d > sentMs + span) continue;
      if (fromAddr && emailOf_(m.getFrom()) !== fromAddr) continue;
      if (subj && norm_(m.getSubject()) !== subj) continue;
      if (tos.length) {
        var dest = (m.getTo() + ',' + m.getCc() + ',' + m.getBcc()).toLowerCase();
        if (!tos.some(function (t) { return dest.indexOf(t) >= 0; })) continue;
      }
      return threads[i].getId();
    }
  }
  return '';
}

// Feuille de calcul liée : fonctionne aussi depuis l'application web (où « active » peut être vide)
function getSS_() {
  var props = PropertiesService.getScriptProperties();
  var ss = null;
  try { ss = SpreadsheetApp.getActiveSpreadsheet(); } catch (e) { ss = null; }
  if (ss) { if (props.getProperty('sheetId') !== ss.getId()) props.setProperty('sheetId', ss.getId()); return ss; }
  return SpreadsheetApp.openById(props.getProperty('sheetId'));
}

// ───────────────────────── Interface web (application web Apps Script) ─────────────────────────
function doGet(e) {
  if (!e || !e.parameter || e.parameter.k !== CFG.KEY) {
    return ContentService.createTextOutput('Accès refusé : adresse incomplète. Utilise « Ricochet > Adresses (interface et extension) » dans le Sheet.');
  }
  return HtmlService.createHtmlOutputFromFile('Interface')
    .setTitle('Ricochet – suivi des courriels')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

// Données envoyées à l'interface (dates en millisecondes : un objet Date ne passe pas par google.script.run)
function ricochetData_() {
  var ss = getSS_();
  var sh = ss.getSheetByName(CFG.SHEET), raw = ss.getSheetByName(CFG.RAW), ck = ss.getSheetByName(CFG.CLICKS);
  if (sh && sh.getMaxColumns() < COLS) { ensureSheets_(); sh = ss.getSheetByName(CFG.SHEET); }
  var ms = function (d) { var t = d instanceof Date ? d.getTime() : (d ? new Date(d).getTime() : 0); return isNaN(t) ? 0 : t; };
  var mails = [], opens = [], clicks = [], allRows = [];
  if (sh && sh.getLastRow() > 1) {
    var n = Math.min(sh.getLastRow() - 1, 3000);
    sh.getRange(sh.getLastRow() - n + 1, 1, n, COLS).getValues().forEach(function (r) {
      if (!r[C.ID]) return;
      allRows.push(r);
      mails.push({
        id: String(r[C.ID]), sent: ms(r[C.SENT]), from: String(r[C.FROM] || ''),
        to: String(r[C.TO] || '').split(',').map(function (x) { return x.trim(); }).filter(String),
        subject: String(r[C.SUBJ] || ''), thread: String(r[C.THREAD] || ''),
        opens: Number(r[C.OPENS]) || 0, first: ms(r[C.FIRST]), ignored: Number(r[C.IGN]) || 0,
        ms: String(r[C.MS] || ''), verdict: String(r[C.RES] || ''), group: String(r[C.GROUP] || ''),
        clicks: Number(r[C.CLICKS]) || 0, relance: ms(r[C.RELANCE]),
        rep: ms(r[C.REP]), bnc: ms(r[C.BNC]), bnca: String(r[C.BNCA] || ''), pj: String(r[C.PJ] || ''), moi: String(r[C.MOI] || '').toLowerCase() === 'oui'
      });
    });
  }
  if (raw && raw.getLastRow() > 1) {
    var m = Math.min(raw.getLastRow() - 1, 6000);
    raw.getRange(raw.getLastRow() - m + 1, 1, m, 3).getValues().forEach(function (r) {
      if (r[2] === 'open') opens.push([ms(r[0]), String(r[1])]);
    });
  }
  if (ck && ck.getLastRow() > 1) {
    var q = Math.min(ck.getLastRow() - 1, 3000);
    ck.getRange(ck.getLastRow() - q + 1, 1, q, 4).getValues().forEach(function (r) {
      if (r[3] === 'click') clicks.push([ms(r[0]), String(r[1]), String(r[2])]);
    });
  }
  // Le détail des clics fait foi : le compteur de la feuille ne doit jamais être inférieur à la liste affichée
  var nbc = {}; clicks.forEach(function (c) { nbc[c[1]] = (nbc[c[1]] || 0) + 1; });
  mails.forEach(function (m) { if ((nbc[m.id] || 0) > m.clicks) m.clicks = nbc[m.id]; });
  var camp = null;
  try { camp = campagneStats_(ss, allRows); } catch (ec) { Logger.log('Campagne : ' + ec); }
  var extra = {};
  try { extra = suiviExtras_(); } catch (ex) { Logger.log('Extras : ' + ex); }
  return { version: '291226-0523', now: Date.now(), mails: mails, opens: opens, clicks: clicks, campagne: camp, relanceModele: relanceModele_(), params: resumeParams_(), modeles: extra.modeles || [], programmes: extra.programmes || [], prefs: extra.prefs || {}, fichiers: extra.fichiers || [] };
}

// Bouton « Actualiser » de l'interface : lance une synchro puis renvoie les données
function ricochetSync_() {
  sync();
  return ricochetData_();
}

// ───────────────────────── Envoi en copies individuelles (un pixel par destinataire) ─────────────────────────
// L'extension enregistre le brouillon Gmail puis appelle cette adresse. Les destinataires sont lus DANS LE BROUILLON
// (jamais dans la requête) : même avec la clé, personne ne peut faire envoyer un message qui n'existe pas déjà dans tes brouillons.
const MULTI = { MAX_COPIES: 25 };

function doPost(e) {
  var out = function (o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); };
  try {
    var req = JSON.parse(e.postData.contents);
    if (req.k !== CFG.KEY) return out({ ok: false, error: 'clé refusée' });
    if (req.action === 'ping') return out({ ok: true, v: '291226-0523' });
    if (req.action === 'multi') return out(multiSend_(req));
    if (req.action === 'rpc') return out(rpc_(req));
    return out({ ok: false, error: 'action inconnue' });
  } catch (err) {
    return out({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

function multiSend_(req) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return { ok: false, retry: true, error: 'script occupé (synchronisation en cours), nouvel essai' };
  try { return multiSendLocked_(req); } finally { lock.releaseLock(); }
}

function addrsOf_(s) {
  var m = String(s || '').match(/[\w.+'-]+@[\w.-]+\.[a-z]{2,}/gi) || [];
  var seen = {}, out = [];
  m.forEach(function (a) { a = a.toLowerCase(); if (!seen[a]) { seen[a] = 1; out.push(a); } });
  return out;
}

function nameOf_(from) {
  var m = /^\s*"?([^"<]*?)"?\s*</.exec(String(from || ''));
  return m ? m[1].trim() : '';
}

function escHtml_(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

function newId_() {
  return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, Utilities.getUuid())).replace(/[^A-Za-z0-9_-]/g, '').substring(0, 12);
}

// Décodage tolérant du base64 renvoyé par Gmail (variante web-safe ou classique, avec ou sans « = »)
function b64bytes_(data) {
  var t = String(data || '').replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '');
  while (t.length % 4) t += '=';
  try { return Utilities.base64Decode(t); } catch (e1) { return Utilities.base64DecodeWebSafe(String(data || '').replace(/\s+/g, '')); }
}

// Pièces jointes et images incorporées du brouillon (service Gmail avancé : conserve les identifiants cid)
function collectParts_(messageId, html) {
  var m = Gmail.Users.Messages.get('me', messageId, { format: 'full' });
  var atts = [], inl = {}, gm = null;
  function viaGmailApp(name, type) {          // repli : lecture par GmailApp, retrouvée par nom de fichier
    if (!gm) gm = GmailApp.getMessageById(messageId).getAttachments({ includeInlineImages: true, includeAttachments: true });
    for (var i = 0; i < gm.length; i++) if (gm[i].getName() === name && (!type || gm[i].getContentType() === type)) return gm[i].copyBlob();
    for (var j = 0; j < gm.length; j++) if (gm[j].getName() === name) return gm[j].copyBlob();
    return null;
  }
  (function walk(p) {
    if (!p) return;
    var h = {};
    (p.headers || []).forEach(function (x) { h[String(x.name).toLowerCase()] = x.value; });
    var aid = p.body && p.body.attachmentId;
    var inlineData = !aid && p.filename && p.body && p.body.data;      // petite pièce jointe : données dans le message lui-même
    if (aid || inlineData) {
      var name = p.filename || 'piece-jointe', blob = null, why = '';
      try {
        var data = aid ? Gmail.Users.Messages.Attachments.get('me', messageId, aid).data : p.body.data;
        blob = Utilities.newBlob(b64bytes_(data), p.mimeType, name);
      } catch (e1) {
        why = String(e1 && e1.message ? e1.message : e1);
        try { blob = viaGmailApp(name, p.mimeType); } catch (e2) { why += ' / ' + e2; }
      }
      if (!blob) throw new Error('pièce jointe illisible (' + name + ', ' + p.mimeType + ') : ' + why);
      var cid = String(h['content-id'] || '').replace(/^<|>$/g, '');
      if (cid && html.indexOf('cid:' + cid) >= 0) inl[cid] = blob; else atts.push(blob);
    }
    (p.parts || []).forEach(walk);
  })(m.payload);
  return { attachments: atts, inline: inl };
}

function multiSendLocked_(req) {
  var draftId = String(req.draftId || '').replace(/^#?msg-a:/, '');
  if (!/^r-?\d+$/.test(draftId)) return { ok: false, error: 'identifiant de brouillon invalide' };
  var draft;
  try { draft = GmailApp.getDraft(draftId); } catch (e0) { return { ok: false, retry: true, error: 'brouillon introuvable (pas encore enregistré ?)' }; }
  var msg = draft.getMessage();
  var subject = msg.getSubject();
  var to = addrsOf_(msg.getTo()), cc = addrsOf_(msg.getCc()), bcc = addrsOf_(msg.getBcc());
  var all = addrsOf_(to.concat(cc, bcc).join(' '));

  // Le brouillon enregistré doit correspondre à ce que tu as à l'écran (sinon : nouvel essai)
  if (!req.skipChecks) {
    var want = (req.expect || []).map(function (a) { return String(a).toLowerCase(); }).sort().join(',');
    if (want !== all.slice().sort().join(',') || String(req.subject || '').trim() !== String(subject || '').trim()) {
      return { ok: false, retry: true, error: 'le brouillon enregistré ne correspond pas encore au message à l\u2019écran' };
    }
  }
  if (!req.skipChecks && req.bodyLen != null) {
    var pl = String(msg.getPlainBody() || '').replace(/\s+/g, ' ').trim().length, bl = Number(req.bodyLen) || 0;
    // On ne refuse que si le brouillon enregistré est NETTEMENT plus court que l'écran (enregistrement pas fini).
    // Plus long = normal : le texte cité d'une réponse ou d'un transfert est replié à l'écran mais présent dans le brouillon.
    if (pl < 0.65 * bl - 40) return { ok: false, retry: true, error: 'le texte enregistré ne correspond pas encore au message à l\u2019écran' };
  }
  if (all.length < 2) return { ok: false, error: 'moins de 2 destinataires : envoi normal' };
  if (all.length > MULTI.MAX_COPIES) return { ok: false, error: 'trop de destinataires (' + all.length + ', maximum ' + MULTI.MAX_COPIES + ') : utilise une campagne' };
  var quota = MailApp.getRemainingDailyQuota();
  if (quota < all.length) return { ok: false, error: 'quota quotidien Google insuffisant (reste ' + quota + ' envois)' };

  // Adresse d'expédition (alias « Envoyer en tant que »)
  var fromAddr = addrsOf_(msg.getFrom())[0] || '';
  var me = String(Session.getEffectiveUser().getEmail() || '').toLowerCase();
  var opts = { name: nameOf_(msg.getFrom()) || undefined };
  if (fromAddr && fromAddr !== me) {
    var aliases = GmailApp.getAliases().map(function (a) { return a.toLowerCase(); });
    if (aliases.indexOf(fromAddr) < 0) return { ok: false, error: 'l\u2019adresse ' + fromAddr + ' n\u2019est pas un alias de ce compte : rien envoyé' };
    opts.from = fromAddr;
  }

  var html;
  try { html = msg.getBody(); } catch (eh) { return { ok: false, error: 'lecture du texte du brouillon : ' + (eh && eh.message ? eh.message : eh) }; }
  var parts;
  try { parts = collectParts_(msg.getId(), html); } catch (ep) { return { ok: false, error: 'lecture des pièces jointes : ' + (ep && ep.message ? ep.message : ep) }; }
  if (parts.attachments.length) opts.attachments = parts.attachments;
  if (Object.keys(parts.inline).length) opts.inlineImages = parts.inline;

  if (req.dry) {
    return { ok: true, dry: true, from: fromAddr || me, copies: all, attachments: parts.attachments.length, inline: Object.keys(parts.inline).length, aliasOk: true };
  }

  var visible = to.concat(cc);
  var footerHtml = '', footerTxt = '';
  if (req.footer && visible.length > 1) {
    footerHtml = '<div style="margin-top:18px;font-size:12px;color:#777777">Message adressé à : ' + escHtml_(visible.join(', ')) + '</div>';
    footerTxt = '\n\nMessage adressé à : ' + visible.join(', ');
  }
  var plain = msg.getPlainBody();
  var sh = getSS_().getSheetByName(CFG.SHEET);
  var group = newId_();
  var sent = [], failed = [];

  all.forEach(function (r) {
    var id = newId_();
    try {
      var tl = req.clicks === false ? { html: html, links: [] } : trackLinks_(html, id);   // clics : suivis sauf si la fenêtre d'envoi les a décochés
      var rr = UrlFetchApp.fetch(CFG.SERVER + '/api/register', {
        method: 'post', contentType: 'application/json', muteHttpExceptions: true,
        headers: { 'X-Ricochet-Key': CFG.KEY },
        payload: JSON.stringify({ id: id, from: fromAddr || me, to: [r], subject: subject, sentAt: Date.now(), dev: 'multi', links: tl.links })
      });
      if (rr.getResponseCode() !== 200) throw new Error('enregistrement refusé (HTTP ' + rr.getResponseCode() + ')');
      var pixel = req.opens === false ? '' : pixelHtml_(id);   // ouvertures : suivies sauf si décochées
      var row = sh.getLastRow() + 1;
      var now = new Date();
      sh.getRange(row, 1, 1, COLS).setValues([newRow_(id, now, fromAddr || me, r, subject, group)]);
      var o = {};
      Object.keys(opts).forEach(function (k) { if (opts[k] !== undefined) o[k] = opts[k]; });
      o.htmlBody = tl.html + footerHtml + pixel;
      try {
        GmailApp.sendEmail(r, subject, plain + footerTxt, o);
        sent.push(r);
      } catch (es) {
        sh.deleteRow(row);   // rien n'est parti : on retire la ligne
        throw es;
      }
    } catch (e) {
      failed.push({ to: r, error: String(e && e.message ? e.message : e) });
    }
  });

  if (!failed.length) { try { draft.deleteDraft(); } catch (ed) { Logger.log('Brouillon non supprimé : ' + ed); } }
  return { ok: failed.length === 0, group: group, sent: sent, failed: failed };
}

// Menu : essai à blanc sur le brouillon le plus récent (n'envoie rien)
function testerEnvoiIndividuel() {
  var ui = SpreadsheetApp.getUi();
  var ds = GmailApp.getDrafts();
  if (!ds.length) { ui.alert('Aucun brouillon trouvé. Écris un brouillon avec 2 destinataires ou plus, puis relance cet essai.'); return; }
  var r = multiSendLocked_({ draftId: ds[0].getId(), dry: true, skipChecks: true });
  if (!r.ok) { ui.alert('Essai à blanc : ' + r.error); return; }
  ui.alert('Essai à blanc réussi (rien n\u2019a été envoyé)\n\nExpéditeur : ' + r.from + '\nCopies : ' + r.copies.length + '\n' + r.copies.join('\n') + '\nPièces jointes : ' + r.attachments + '\nImages incorporées : ' + r.inline);
}

// Menu : adresses à copier (interface et extension)
function afficherAdresses() {
  var url = '';
  url = CFG.WEBAPP_URL || '';
  if (!url) { try { url = ScriptApp.getService().getUrl(); } catch (e) { url = ''; } }
  var ui = SpreadsheetApp.getUi();
  if (!url) { ui.alert('Aucune application web déployée pour l\u2019instant. Fais « Déployer > Nouveau déploiement > Application web » (accès : tout le monde), puis reviens ici.'); return; }
  ui.alert('Adresses Ricochet',
    'INTERFACE (à mettre en favori) :\n' + url + '?k=' + CFG.KEY +
    '\n\nEXTENSION (à coller dans secret.js, ligne RICOCHET_SCRIPT_URL) :\n' + url +
    '\n\nNe partage jamais ces adresses : elles contiennent ta clé.', ui.ButtonSet.OK);
}

// ───────────────────────── Suivi des clics : réécriture des liens ─────────────────────────
// Chaque lien web du message (hors signature et citation) devient SERVER/l/<id>/<n>. Les destinations d'origine sont
// enregistrées sur le serveur avec la clé : le serveur ne redirige que vers elles (pas de redirection ouverte).
function trackLinks_(html, id) {
  var cut = html.length;
  ['gmail_signature', 'gmail_quote'].forEach(function (m) {
    var i = html.indexOf(m);
    if (i >= 0) { var lt = html.lastIndexOf('<', i); if (lt >= 0 && lt < cut) cut = lt; }
  });
  var head = html.slice(0, cut), tail = html.slice(cut), links = [];
  head = head.replace(/<a\b([^>]*?)\bhref\s*=\s*(["'])(.*?)\2/gi, function (all, pre, q, url) {
    var u = url.replace(/&amp;/g, '&').trim();
    if (!/^https?:\/\//i.test(u) || u.length > 2000 || u.indexOf(CFG.SERVER + '/') === 0 || links.length >= 60) return all;
    links.push(u);
    return '<a' + pre + 'href=' + q + CFG.SERVER + '/l/' + id + '/' + (links.length - 1) + q;
  });
  return { html: head + tail, links: links };
}

// ───────────────────────── Écrire : envoi depuis la fenêtre Ricochet, avec les options de suivi ─────────────────────────
// La fenêtre « Écrire » de l'interface envoie le message elle-même : l'heure d'envoi est connue au clic, le pixel et les
// liens suivis sont posés avant le départ et l'envoi est enregistré sur le serveur. Marche aussi sur téléphone et tablette
// (dans le navigateur). Limite : nouveau message uniquement (pas de réponse dans un fil existant).
const ECRIRE = { MAX_COPIES: 25, MAX_ATT: 10, MAX_ATT_BYTES: 15 * 1024 * 1024 };

function pixelHtml_(id) {
  return '<img src="' + CFG.SERVER + '/i/' + id + '.gif" alt="" width="0" height="0" style="display:flex;width:0;height:0;border:0">';
}

function sendAsMap_() {
  var out = {};
  var r = Gmail.Users.Settings.SendAs.list('me');
  (r.sendAs || []).forEach(function (s) { if (s.sendAsEmail) out[String(s.sendAsEmail).toLowerCase()] = s; });
  return out;
}

function htmlEnTexte_(html) {
  return String(html || '').replace(/<br\s*\/?>|<\/(div|p|tr|li)>/gi, '\n').replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n').trim();
}

// Expéditeurs possibles (adresse principale et alias « Envoyer en tant que ») avec leur signature
function ricochetEcrireInit_() {
  var me = String(Session.getEffectiveUser().getEmail() || '').toLowerCase();
  var list = [], sigOk = true, def = me;
  try {
    var m = sendAsMap_();
    Object.keys(m).forEach(function (k) {
      var s = m[k];
      if (s.verificationStatus && s.verificationStatus !== 'accepted') return;
      list.push({ email: k, name: s.displayName || '', sig: s.signature || '', def: !!s.isDefault });
      if (s.isDefault) def = k;
    });
  } catch (e) { sigOk = false; Logger.log('Alias et signatures indisponibles : ' + e); }
  if (!list.length) {
    list.push({ email: me, name: '', sig: '', def: true });
    GmailApp.getAliases().forEach(function (a) { a = String(a).toLowerCase(); if (a !== me) list.push({ email: a, name: '', sig: '', def: false }); });
  }
  return { ok: true, me: me, def: def, from: list, sigOk: sigOk, quota: MailApp.getRemainingDailyQuota() };
}

// Contacts Google (nom + adresse) pour les suggestions des champs À, Cc et Cci de la fenêtre Écrire
function ricochetContacts_() {
  var out = [], seen = {};
  var add = function (nom, mail) {
    var e = String(mail || '').toLowerCase().trim();
    if (!e || e.indexOf('@') < 1 || seen[e]) return;
    seen[e] = 1;
    out.push({ n: String(nom || '').replace(/\s*\[[^\]]*\]\s*$/, '').trim(), e: e });   // « Prénom NOM [P123] » : le code entre crochets est retiré à l'affichage
  };
  try {
    var token = '', pages = 0;
    do {
      var params = { personFields: 'names,emailAddresses', pageSize: 1000 };
      if (token) params.pageToken = token;
      var r = People.People.Connections.list('people/me', params);
      (r.connections || []).forEach(function (p) {
        var nom = (p.names && p.names[0] && p.names[0].displayName) || '';
        (p.emailAddresses || []).forEach(function (m) { add(nom, m.value); });
      });
      token = r.nextPageToken || '';
      pages++;
    } while (token && pages < 10);
    return { ok: true, list: out, src: 'people' };
  } catch (e1) {
    try {
      ContactsApp.getContacts().forEach(function (c) {
        c.getEmails().forEach(function (m) { add(c.getFullName(), m.getAddress()); });
      });
      return { ok: true, list: out, src: 'contactsapp' };
    } catch (e2) {
      return { ok: false, error: String(e1 && e1.message ? e1.message : e1) };
    }
  }
}

// À lancer une fois depuis l'éditeur Apps Script après la mise à jour : Google demande l'autorisation de lire
// les signatures et les contacts
function ecrireAutoriser() {
  var r = ricochetEcrireInit_();
  var c = ricochetContacts_();
  try { DriveApp.getRootFolder().getName(); Logger.log('Drive : autorisé'); } catch (e) { Logger.log('Drive : ' + e); }
  Logger.log('Expéditeurs : ' + r.from.map(function (x) { return x.email; }).join(', ') + ' · signatures lisibles : ' + r.sigOk +
             ' · contacts : ' + (c.ok ? c.list.length + ' adresses' : 'illisibles (' + c.error + ')'));
  return r;
}

function ricochetEnvoyer_(req) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return { ok: false, error: 'Une synchronisation est en cours : réessaie dans quelques secondes.' };
  try { return envoyerLocked_(req || {}); }
  catch (e) { return { ok: false, error: String(e && e.message ? e.message : e) }; }
  finally { lock.releaseLock(); }
}

function envoyerLocked_(req) {
  var essai = !!req.essai;
  var me = String(Session.getEffectiveUser().getEmail() || '').toLowerCase();
  var subject = String(req.subject || '').trim() || '(sans objet)';
  var texte = String(req.body || '').replace(/\r\n/g, '\n');
  var to = addrsOf_(req.to), cc = addrsOf_(req.cc), bcc = addrsOf_(req.bcc);
  if (essai) { to = [me]; cc = []; bcc = []; }
  var all = addrsOf_(to.concat(cc, bcc).join(' '));
  if (!to.length) return { ok: false, error: 'Indique au moins un destinataire dans « À ».' };
  var atts = [], lienBlobs = [], total = 0;
  (req.attachments || []).slice(0, ECRIRE.MAX_ATT).forEach(function (a) {
    var b64 = String((a && a.data) || '');
    total += b64.length * 0.75;
    var blob = Utilities.newBlob(Utilities.base64Decode(b64), String((a && a.type) || 'application/octet-stream'), String((a && a.name) || 'piece-jointe').replace(/[\\\/:*?"<>|]/g, '_'));
    if (a && a.lien && !essai) lienBlobs.push(blob); else atts.push(blob);   // « lien suivi » : fichier déposé sur Drive, le message contient le lien
  });
  if (total > ECRIRE.MAX_ATT_BYTES) return { ok: false, error: 'Pièces jointes trop lourdes (maximum 15 Mo au total).' };
  if (!texte.trim() && !atts.length && !lienBlobs.length) return { ok: false, error: 'Le message est vide.' };
  var indiv = !essai && !!req.individual && all.length > 1;
  if (all.length > ECRIRE.MAX_COPIES) return { ok: false, error: 'Trop de destinataires (' + all.length + ', maximum ' + ECRIRE.MAX_COPIES + ') : utilise une campagne.' };
  var quota = MailApp.getRemainingDailyQuota();
  if (quota < all.length) return { ok: false, error: 'Quota quotidien Google insuffisant (il reste ' + quota + ' envois).' };

  // Expéditeur : le compte lui-même ou un de ses alias « Envoyer en tant que »
  var fromAddr = addrsOf_(req.from)[0] || me;
  var opts = {};
  if (fromAddr !== me) {
    if (GmailApp.getAliases().map(function (a) { return String(a).toLowerCase(); }).indexOf(fromAddr) < 0) {
      return { ok: false, error: 'L\u2019adresse ' + fromAddr + ' n\u2019est pas un alias de ce compte : rien envoyé.' };
    }
    opts.from = fromAddr;
  }
  var sigHtml = '', warn = '';
  var map = null;
  try { map = sendAsMap_(); } catch (e0) { map = null; }
  if (map && map[fromAddr]) {
    if (map[fromAddr].displayName) opts.name = map[fromAddr].displayName;
    if (req.signature) sigHtml = String(map[fromAddr].signature || '');
  } else if (req.signature) {
    warn = 'Signature non ajoutée (lecture des signatures non autorisée).';
  }
  if (!opts.name && req.fromName) opts.name = String(req.fromName).slice(0, 80);
  if (atts.length) opts.attachments = atts;

  var opens = req.opens !== false, clicks = !!req.clicks;
  // Pièces jointes « en lien suivi » : déposées sur Drive (partage par lien), le lien est ajouté au message et suivi comme un clic
  var liens = [];
  if (lienBlobs.length) {
    try { liens = fichiersSuivis_(lienBlobs, fromAddr, subject); }
    catch (ef) { return { ok: false, error: 'Dépôt des fichiers sur Drive impossible : ' + String(ef && ef.message ? ef.message : ef) + ' (autorisation Drive à accorder : lance ecrireAutoriser dans l\u2019éditeur).' }; }
    if (!clicks && !essai) clicks = true;   // sans suivi des liens, le dépôt n'aurait aucun intérêt
    texte = texte.replace(/\s+$/, '') + '\n\nPièce' + (liens.length > 1 ? 's' : '') + ' jointe' + (liens.length > 1 ? 's' : '') + ' (à ouvrir en ligne) :\n' + liens.map(function (l) { return '• ' + l.name + ' : ' + l.url; }).join('\n');
  }
  var track = !essai && (opens || clicks);
  var pjTxt = atts.map(function (b) { return b.getName(); }).concat(liens.map(function (l) { return l.name + ' (lien)'; })).join(', ');
  var names = req.names && typeof req.names === 'object' ? req.names : {};
  var texteBase = texte, subjectBase = subject;
  var build_ = function (rcpt) {
    var v = varsDest_(rcpt, names);
    var tx = fillVars_(texteBase, v);
    return { subject: fillVars_(subjectBase, v), html: texteEnHtml_(tx) + (sigHtml ? '<div class="gmail_signature" style="margin-top:14px">' + sigHtml + '</div>' : ''), plain: tx + (sigHtml ? '\n\n-- \n' + htmlEnTexte_(sigHtml) : '') };
  };
  var visible = to.concat(cc);
  var footerHtml = '', footerTxt = '';
  if (indiv && req.footer && visible.length > 1) {
    footerHtml = '<div style="margin-top:18px;font-size:12px;color:#777777">Message adressé à : ' + escHtml_(visible.join(', ')) + '</div>';
    footerTxt = '\n\nMessage adressé à : ' + visible.join(', ');
  }

  var sh = getSS_().getSheetByName(CFG.SHEET);
  var group = indiv ? newId_() : '';
  var copies = indiv ? all.map(function (r) { return [r]; }) : [all];
  var sent = [], failed = [], ids = [];
  copies.forEach(function (rcpt) {
    var id = track ? newId_() : '';
    var row = 0;
    try {
      var bc = build_(rcpt), html = bc.html, links = [];
      if (track && clicks) { var tl = trackLinks_(html, id); html = tl.html; links = tl.links; }
      if (track) {
        var rr = UrlFetchApp.fetch(CFG.SERVER + '/api/register', {
          method: 'post', contentType: 'application/json', muteHttpExceptions: true, headers: { 'X-Ricochet-Key': CFG.KEY },
          payload: JSON.stringify({ id: id, from: fromAddr, to: rcpt, subject: bc.subject, sentAt: Date.now(), dev: 'ecrire', links: links })
        });
        if (rr.getResponseCode() !== 200) throw new Error('enregistrement refusé (HTTP ' + rr.getResponseCode() + ')');
        row = sh.getLastRow() + 1;
        var now = new Date();
        var nr = newRow_(id, now, fromAddr, rcpt.join(', '), bc.subject, group); nr[C.PJ] = pjTxt;
        if (req.moi) nr[C.MOI] = 'oui';
        sh.getRange(row, 1, 1, COLS).setValues([nr]);
      }
      var o = {};
      Object.keys(opts).forEach(function (k) { o[k] = opts[k]; });
      o.htmlBody = html + footerHtml + (track && opens ? pixelHtml_(id) : '');
      if (!indiv) {
        if (cc.length) o.cc = cc.join(',');
        if (bcc.length) o.bcc = bcc.join(',');
      }
      try {
        GmailApp.sendEmail(indiv ? rcpt[0] : to.join(','), (essai ? '[ESSAI] ' : '') + bc.subject, bc.plain + footerTxt, o);
      } catch (es) {
        if (row) sh.deleteRow(row);   // rien n'est parti : on retire la ligne
        throw es;
      }
      sent.push(rcpt.join(', '));
      if (id) ids.push(id);
    } catch (e) {
      failed.push({ to: rcpt.join(', '), error: String(e && e.message ? e.message : e) });
    }
  });
  return { ok: failed.length === 0 && sent.length > 0, essai: essai, sent: sent.length, failed: failed, group: group, tracked: track, ids: ids, warn: warn };
}

// ───────────────────────── Relances (brouillons uniquement : rien ne part sans toi) ─────────────────────────
const RELANCE_DEFAUT = 'Je me permets de revenir vers vous au sujet du message ci-dessous, au cas où il vous aurait échappé.\nPourriez-vous me tenir informé de la suite ?\n\nCordialement,\n{{signature}}';

function relanceModele_() {
  return PropertiesService.getScriptProperties().getProperty('relanceModele') || RELANCE_DEFAUT;
}

function ricochetSetRelanceModele_(txt) {
  txt = String(txt || '').trim();
  PropertiesService.getScriptProperties().setProperty('relanceModele', txt || RELANCE_DEFAUT);
  return relanceModele_();
}

function encB64Url_(s) { return Utilities.base64EncodeWebSafe(Utilities.newBlob(s).getBytes()); }
function encWord_(s) { return /^[\x20-\x7e]*$/.test(s) ? s : '=?UTF-8?B?' + Utilities.base64Encode(Utilities.newBlob(s).getBytes()) + '?='; }

// Crée dans Gmail un brouillon de relance, dans la même conversation (ne l'envoie jamais)
function relanceBrouillon_(sh, rowNo, modele) {
  var r = sh.getRange(rowNo, 1, 1, COLS).getValues()[0];
  if (!r[C.THREAD]) return { ok: false, error: 'conversation Gmail introuvable pour ce courriel' };
  var th = GmailApp.getThreadById(r[C.THREAD]);
  if (!th) return { ok: false, error: 'conversation Gmail introuvable' };
  var msgs = th.getMessages(), last = msgs[msgs.length - 1];
  var dest = addrsOf_(r[C.TO]);
  if (!dest.length) return { ok: false, error: 'aucun destinataire' };
  var fromAddr = addrsOf_(r[C.FROM])[0] || '';
  var me = String(Session.getEffectiveUser().getEmail() || '').toLowerCase();
  var fromHdr = '';
  if (fromAddr && fromAddr !== me && GmailApp.getAliases().map(function (a) { return a.toLowerCase(); }).indexOf(fromAddr) >= 0) {
    var nm = nameOf_(r[C.FROM]);
    fromHdr = (nm ? encWord_(nm) + ' ' : '') + '<' + fromAddr + '>';
  }
  var meta = Gmail.Users.Messages.get('me', last.getId(), { format: 'metadata', metadataHeaders: ['Message-ID', 'References'] });
  var hd = {};
  ((meta.payload && meta.payload.headers) || []).forEach(function (x) { hd[String(x.name).toLowerCase()] = x.value; });
  var subj = String(r[C.SUBJ] || '(sans objet)');
  if (!/^(re|rép)\s*:/i.test(subj)) subj = 'Re: ' + subj;
  var sign = nameOf_(r[C.FROM]) || '';
  var corps = String(modele || relanceModele_()).replace(/\{\{signature\}\}/g, sign);
  var citation = String(last.getPlainBody() || '').split(/\r?\n/).slice(0, 40).map(function (l) { return '> ' + l; }).join('\n');
  var quoted = 'Le ' + Utilities.formatDate(last.getDate(), 'Europe/Paris', 'dd/MM/yyyy à HH:mm') + ', ' + (nameOf_(last.getFrom()) || addrsOf_(last.getFrom())[0] || '') + ' a écrit :\n' + citation;
  var lines = [];
  if (fromHdr) lines.push('From: ' + fromHdr);
  lines.push('To: ' + dest.join(', '));
  lines.push('Subject: ' + encWord_(subj));
  if (hd['message-id']) { lines.push('In-Reply-To: ' + hd['message-id']); lines.push('References: ' + ((hd['references'] ? hd['references'] + ' ' : '') + hd['message-id'])); }
  lines.push('MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '');
  lines.push(Utilities.base64Encode(Utilities.newBlob(corps + '\n\n' + quoted).getBytes()));
  var d = Gmail.Users.Drafts.create({ message: { raw: encB64Url_(lines.join('\r\n')), threadId: th.getId() } }, 'me');
  sh.getRange(rowNo, C.RELANCE + 1).setValue(new Date());
  return { ok: true, url: 'https://mail.google.com/mail/u/0/#drafts?compose=' + (d.message && d.message.id ? d.message.id : '') };
}

function rowOfId_(sh, id) {
  var n = sh.getLastRow() - 1;
  if (n < 1) return 0;
  var ids = sh.getRange(2, 1, n, 1).getValues();
  for (var i = ids.length - 1; i >= 0; i--) if (String(ids[i][0]) === String(id)) return i + 2;
  return 0;
}

// Interface : « Relancer » (un courriel)
function ricochetRelance_(id, modele) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return { ok: false, error: 'script occupé, réessaie dans un instant' };
  try {
    var sh = getSS_().getSheetByName(CFG.SHEET), no = rowOfId_(sh, id);
    if (!no) return { ok: false, error: 'courriel introuvable' };
    return relanceBrouillon_(sh, no, modele);
  } catch (e) { return { ok: false, error: String(e && e.message ? e.message : e) }; } finally { lock.releaseLock(); }
}

// Interface : plusieurs brouillons d'un coup (maximum 20 à la fois)
function ricochetRelanceMulti_(ids, modele) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return { ok: false, error: 'script occupé, réessaie dans un instant' };
  var done = 0, errors = [];
  try {
    var sh = getSS_().getSheetByName(CFG.SHEET);
    (ids || []).slice(0, 20).forEach(function (id) {
      try {
        var no = rowOfId_(sh, id);
        var r = no ? relanceBrouillon_(sh, no, modele) : { ok: false, error: 'introuvable' };
        if (r.ok) done++; else errors.push(id + ' : ' + r.error);
      } catch (e) { errors.push(id + ' : ' + String(e && e.message ? e.message : e)); }
    });
    return { ok: errors.length === 0, done: done, errors: errors };
  } finally { lock.releaseLock(); }
}

// ───────────────────────── Résumé quotidien par e-mail ─────────────────────────
function resumeQuotidien() {
  var ss = getSS_(), sh = ss.getSheetByName(CFG.SHEET);
  if (!sh || sh.getLastRow() < 2) return;
  var TZ = 'Europe/Paris', DAY = 86400000;
  var rows = sh.getRange(2, 1, sh.getLastRow() - 1, COLS).getValues();
  var now = Date.now();
  var ms = function (d) { var t = d instanceof Date ? d.getTime() : new Date(d).getTime(); return isNaN(t) ? 0 : t; };
  var fmt = function (t, f) { return Utilities.formatDate(new Date(t), TZ, f); };
  var esc = function (x) { return String(x == null ? '' : x).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var aujourdhui = fmt(now, 'yyyy-MM-dd');
  var veille = fmt(now - DAY, 'yyyy-MM-dd');
  var jourTxt = fmt(now - DAY, 'dd/MM/yyyy');
  var lu = lu_;
  var hier = rows.filter(function (r) { return r[C.ID] && fmt(ms(r[C.SENT]), 'yyyy-MM-dd') === veille; })
    .sort(function (a, b) { return ms(a[C.SENT]) - ms(b[C.SENT]); });
  var dest = {};
  hier.forEach(function (r) { String(r[C.TO]).split(/[;,]\s*/).forEach(function (a) { a = a.trim().toLowerCase(); if (a) dest[a] = 1; }); });
  var ouverts = hier.filter(lu);
  var clics = hier.reduce(function (n, r) { return n + (Number(r[C.CLICKS]) || 0); }, 0);
  // Reçus : messages arrivés la veille (minuit à minuit, heure de Paris), hors mes propres envois.
  var recus = '–', expediteurs = '–';
  try {
    var tMin = Math.round(Utilities.parseDate(veille, TZ, 'yyyy-MM-dd').getTime() / 1000);
    var tMax = tMin + 86400;
    var moi = String(Session.getEffectiveUser().getEmail()).toLowerCase();
    var q = '-in:sent -in:drafts -in:spam -in:trash -in:chats after:' + tMin + ' before:' + tMax;
    var fils = GmailApp.search(q, 0, 200);
    var nMsg = 0, exp = {};
    var groupes = GmailApp.getMessagesForThreads(fils);
    groupes.forEach(function (g) {
      g.forEach(function (m) {
        var t = m.getDate().getTime();
        if (t < tMin * 1000 || t >= tMax * 1000 || m.isDraft()) return;
        var de = String(m.getFrom()).toLowerCase();
        if (de.indexOf(moi) >= 0) return;
        nMsg++;
        var em = (de.match(/<([^>]+)>/) || [0, de])[1].trim();
        exp[em] = 1;
      });
    });
    recus = String(nMsg); expediteurs = String(Object.keys(exp).length);
  } catch (e) {
    try { recus = String(GmailApp.search('-in:sent -in:drafts -in:spam -in:trash after:' + veille.replace(/-/g, '/') + ' before:' + aujourdhui.replace(/-/g, '/'), 0, 500).length); } catch (e2) { recus = '–'; }
  }
  var attente = rows.filter(function (r) {
    var age = now - ms(r[C.SENT]);
    return r[C.ID] && age > 3 * DAY && age < 30 * DAY && !lu(r) && !r[C.RELANCE];
  }).sort(function (a, b) { return ms(b[C.SENT]) - ms(a[C.SENT]); });
  var taux = hier.length ? Math.round(ouverts.length / hier.length * 100) : 0;

  var tile = function (v, l) { return '<td style="padding:12px 14px;background:#fff3e2;border-radius:10px;text-align:center"><div style="font-size:24px;font-weight:700;color:#8a5a14">' + v + '</div><div style="font-size:11px;color:#6b6b76;text-transform:uppercase;letter-spacing:.04em">' + l + '</div></td><td width="8"></td>'; };
  var h = '<div style="font-family:Arial,sans-serif;max-width:640px;margin:auto;color:#22222b">' +
    '<h2 style="margin:0 0 2px">Rapport quotidien Ricochet</h2><div style="color:#6b6b76;margin-bottom:16px">' + esc(jourTxt) + '</div>' +
    '<table style="border-collapse:separate;width:100%"><tr>' + tile(hier.length, 'Envoyés') + tile(Object.keys(dest).length, 'Destinataires') + tile(recus, 'Reçus') + tile(expediteurs, 'Expéditeurs') + '</tr></table>' +
    '<table style="border-collapse:separate;width:100%;margin-top:8px"><tr>' + tile(taux + ' %<span style="font-size:12px;font-weight:400"> ' + ouverts.length + '/' + hier.length + '</span>', 'Taux de lecture') + tile(clics, 'Clics sur les liens') + '</tr></table>';
  h += '<h3 style="margin:22px 0 8px">Emails lus (' + ouverts.length + ')</h3>';
  if (!ouverts.length) h += '<div style="color:#6b6b76">Aucun courriel lu pour cette journée.</div>';
  ouverts.forEach(function (r) {
    var o = Number(r[C.OPENS]) || 0, c = Number(r[C.CLICKS]) || 0;
    var act = (o ? o + ' ouverture' + (o > 1 ? 's' : '') : '') + (o && c ? ' · ' : '') + (c ? c + ' clic' + (c > 1 ? 's' : '') : '');
    var tos = String(r[C.TO]).split(/[;,]\s*/).filter(String);
    var aff = tos.slice(0, 2).join(', ') + (tos.length > 2 ? ' et ' + (tos.length - 2) + ' de plus' : '');
    h += '<div style="border-top:1px solid #eee;padding:10px 0"><div style="color:#6b6b76;font-size:12px">Envoyé le ' + esc(fmt(ms(r[C.SENT]), "dd/MM/yyyy 'à' HH:mm")) + ' · Activité : <b>' + esc(act) + '</b></div>' +
      '<div style="font-size:13px">À : ' + esc(aff) + '</div><div style="font-weight:700">' + esc(r[C.SUBJ] || '(sans objet)') + '</div></div>';
  });
  var nonLus = hier.filter(function (r) { return !lu(r); });
  if (nonLus.length) {
    h += '<h3 style="margin:22px 0 8px">Envoyés, pas encore lus (' + nonLus.length + ')</h3>';
    nonLus.forEach(function (r) { h += '<div style="border-top:1px solid #eee;padding:8px 0;font-size:13px">' + esc(fmt(ms(r[C.SENT]), 'HH:mm')) + ' · ' + esc(String(r[C.TO]).slice(0, 70)) + ' · <b>' + esc(r[C.SUBJ] || '(sans objet)') + '</b></div>'; });
  }
  h += '<h3 style="margin:22px 0 8px">Sans lecture depuis plus de 3 jours (' + attente.length + ')</h3>';
  if (!attente.length) h += '<div style="color:#6b6b76">Rien à relancer.</div>';
  attente.slice(0, 12).forEach(function (r) { h += '<div style="border-top:1px solid #eee;padding:8px 0;font-size:13px">' + esc(fmt(ms(r[C.SENT]), 'dd/MM')) + ' · ' + esc(String(r[C.TO]).slice(0, 60)) + ' · <b>' + esc(String(r[C.SUBJ] || '(sans objet)').slice(0, 70)) + '</b></div>'; });
  var url = CFG.APP_URL || (CFG.WEBAPP_URL ? CFG.WEBAPP_URL + '?k=' + CFG.KEY : '');
  if (url) h += '<p style="margin-top:22px"><a href="' + esc(url) + '" style="background:#cf8933;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none">Voir le rapport complet</a></p>';
  h += '<p style="color:#9a9aa5;font-size:11px">Pour ne plus recevoir ce rapport : menu Ricochet &gt; Résumé quotidien &gt; Désactiver.</p></div>';
  var txt = 'Rapport Ricochet du ' + jourTxt + ' : ' + hier.length + ' envoyés, ' + ouverts.length + ' lus, ' + clics + ' clics, ' + attente.length + ' sans lecture depuis 3 jours.' + (url ? '\n' + url : '');
  GmailApp.sendEmail(Session.getEffectiveUser().getEmail(), 'Rapport quotidien Ricochet ' + jourTxt + ' : ' + hier.length + ' envoyé' + (hier.length > 1 ? 's' : '') + ', ' + ouverts.length + ' lu' + (ouverts.length > 1 ? 's' : ''), txt, { name: 'Ricochet', htmlBody: h });
}

function resumeHeure_() {
  var h = parseInt(PropertiesService.getScriptProperties().getProperty('resumeHeure'), 10);
  return h >= 0 && h <= 23 ? h : 8;
}
function resumeActif_() {
  return ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'resumeQuotidien'; });
}
function resumeParams_() { return { actif: resumeActif_(), heure: resumeHeure_() }; }
function activerResume() {
  desactiverResume(true);
  var h = resumeHeure_();
  ScriptApp.newTrigger('resumeQuotidien').timeBased().everyDays(1).atHour(h).create();
  try { SpreadsheetApp.getUi().alert('Résumé quotidien activé : un courriel chaque jour vers ' + h + ' h, envoyé à ta propre adresse. L\u2019heure se change dans l\u2019interface Ricochet, onglet Paramètres.'); } catch (e) { /* hors menu */ }
}
function desactiverResume(silencieux) {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'resumeQuotidien') ScriptApp.deleteTrigger(t); });
  if (silencieux !== true) { try { SpreadsheetApp.getUi().alert('Résumé quotidien désactivé.'); } catch (e) { /* hors menu */ } }
}
/** Paramètres depuis l'interface : { actif: bool, heure: 0-23 }. */
function ricochetSetParams_(p) {
  p = p || {};
  var h = parseInt(p.heure, 10);
  if (!(h >= 0 && h <= 23)) return { ok: false, error: 'Heure invalide (0 à 23).' };
  PropertiesService.getScriptProperties().setProperty('resumeHeure', String(h));
  if (p.actif) activerResumeSilencieux_(); else desactiverResume(true);
  return { ok: true, params: resumeParams_() };
}
function activerResumeSilencieux_() {
  desactiverResume(true);
  ScriptApp.newTrigger('resumeQuotidien').timeBased().everyDays(1).atHour(resumeHeure_()).create();
}
/** Bouton « Envoyer un rapport maintenant ». */
function ricochetResumeMaintenant_() {
  try { resumeQuotidien(); return { ok: true, message: 'Rapport envoyé à ta boîte de réception.' }; }
  catch (e) { return { ok: false, error: String(e && e.message || e) }; }
}

// ───────────────────────── Campagnes (publipostage par lots, avec désinscription) ─────────────────────────
const CAMP = { SHEET: 'Campagne', DEST: 'Destinataires', BUDGET_MS: 270000, RESERVE: 5 };
// Cases de la feuille « Campagne » : B2 objet, B3 nom affiché, B4 adresse d'expédition, B5 message, B6 limite par jour, B7 état, B8 identifiant, B9 mention de pied
const CAMP_CELLS = { OBJET: 'B2', NOM: 'B3', DE: 'B4', MSG: 'B5', LIMITE: 'B6', ETAT: 'B7', ID: 'B8', PIED: 'B9', SIG: 'B10' };

function campagnePreparer() {
  var ss = getSS_(), c = ss.getSheetByName(CAMP.SHEET), d = ss.getSheetByName(CAMP.DEST);
  if (!c) {
    c = ss.insertSheet(CAMP.SHEET);
    c.getRange('A1:C10').setValues([
      ['Campagne', '', 'Explications'],
      ['Objet', '', 'Objet du courriel. Peut contenir {{prénom}}.'],
      ['Nom affiché', '', 'Nom de l’expéditeur (ex. Prénom NOM).'],
      ['Adresse d’expédition', '', 'Vide = ton adresse Gmail. Sinon un alias « Envoyer en tant que ».'],
      ['Message', '', 'Texte du courriel. Champs : {{prénom}}, {{nom}} et toute colonne ajoutée dans « Destinataires ». Les adresses web deviennent des liens suivis.'],
      ['Limite par jour', 90, 'Gmail grand public : environ 100 envois par jour. Les envois reprennent chaque matin jusqu’à la fin de la liste.'],
      ['État', 'Brouillon', 'Brouillon, En cours, Terminée ou Arrêtée (géré par le menu Ricochet > Campagne).'],
      ['Identifiant', '', 'Rempli automatiquement au lancement.'],
      ['Mention de pied', 'Vous recevez ce message parce que vous figurez dans mes contacts.', 'Facultative. Le lien « Se désinscrire » est toujours ajouté en bas.'],
      ['Signature Gmail', 'oui', 'oui = la signature Gmail de l’adresse d’expédition est ajoutée sous le message.']
    ]);
    c.getRange('A1:C1').setFontWeight('bold').setBackground('#cf8933').setFontColor('#ffffff');
    c.getRange('A2:A10').setFontWeight('bold');
    c.setColumnWidth(1, 160); c.setColumnWidth(2, 460); c.setColumnWidth(3, 520);
    c.getRange('B2:B10').setWrap(true).setVerticalAlignment('top');
    c.getRange('B5').setBackground('#fff8ec');
  }
  if (!d) {
    d = ss.insertSheet(CAMP.DEST);
    d.getRange(1, 1, 1, 7).setValues([['Email', 'Prénom', 'Nom', 'Statut', 'Envoyé le', 'ID', 'Erreur']]).setFontWeight('bold').setBackground('#cf8933').setFontColor('#ffffff');
    d.setFrozenRows(1);
    d.getRange('E:E').setNumberFormat('dd/MM/yyyy HH:mm');
    d.getRange('A2:C2').setValues([['exemple@exemple.test', 'Prénom', 'Nom']]);
  }
  try { appliquerDesign(true); } catch (e) { /* design facultatif */ }
  try { SpreadsheetApp.getUi().alert('Feuilles « Campagne » et « Destinataires » prêtes.\n\n1. Remplis la feuille « Campagne » (objet, message).\n2. Colle les adresses dans « Destinataires » (Email, Prénom, Nom). Tu peux ajouter d’autres colonnes à droite de « Erreur » ; leur titre devient un champ {{titre}}.\n3. Menu Ricochet > Campagne > Envoyer un essai à moi, puis Lancer.'); } catch (e) { /* hors menu */ }
}

function normKey_(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, ''); }

function campCfg_(c) {
  var g = function (k) { return c.getRange(CAMP_CELLS[k]).getValue(); };
  return { objet: String(g('OBJET') || ''), nom: String(g('NOM') || ''), de: String(g('DE') || '').trim().toLowerCase(), msg: String(g('MSG') || ''),
           limite: Number(g('LIMITE')) || 90, etat: String(g('ETAT') || ''), id: String(g('ID') || ''), pied: String(g('PIED') || ''), sig: String(g('SIG') || '').trim().toLowerCase() === 'oui',
           debut: Number(PropertiesService.getScriptProperties().getProperty('campDebut')) || 0 };
}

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

function campagneEssai_() {
  var ss = getSS_(), c = ss.getSheetByName(CAMP.SHEET), d = ss.getSheetByName(CAMP.DEST);
  if (!c || !d) return { ok: false, error: 'Feuilles non préparées : enregistre d\u2019abord les réglages de la campagne.' };
  var cfg = campCfg_(c);
  if (!cfg.objet || !cfg.msg) return { ok: false, error: 'Renseigne l\u2019objet et le message.' };
  var exp;
  try { exp = campagneExpediteur_(cfg); } catch (e) { return { ok: false, error: String(e.message || e) }; }
  var vals = d.getDataRange().getValues(), champs = vals.length > 1 ? champsDe_(vals[0], vals[1]) : {};
  var moi = String(Session.getEffectiveUser().getEmail());
  try { campagneEnvoyer_(cfg, champs, moi, { essai: true, from: exp.from, alias: exp.alias, id: 'essai000000' }); }
  catch (e2) { return { ok: false, error: String(e2 && e2.message ? e2.message : e2) }; }
  return { ok: true, message: 'Essai envoyé à ' + moi + ' (avec les données de la 1re ligne de « Destinataires »). Le lien de désinscription de l\u2019essai est inactif.' };
}
function campagneEssai() {
  var ui = SpreadsheetApp.getUi(), r = campagneEssai_();
  ui.alert(r.ok ? r.message : r.error);
}

function campagneLancerMenu() {
  var ui = SpreadsheetApp.getUi();
  var r = campagneLancer_();
  ui.alert(r.ok ? 'Campagne lancée.\n' + r.message : 'Impossible : ' + r.error);
}

function campagneLancer_() {
  var ss = getSS_(), c = ss.getSheetByName(CAMP.SHEET), d = ss.getSheetByName(CAMP.DEST);
  if (!c || !d) return { ok: false, error: 'feuilles non préparées (menu Ricochet > Campagne > Préparer)' };
  var cfg = campCfg_(c);
  if (!cfg.objet || !cfg.msg) return { ok: false, error: 'objet ou message vide' };
  try { campagneExpediteur_(cfg); } catch (e) { return { ok: false, error: String(e.message || e) }; }
  if (!cfg.id) c.getRange(CAMP_CELLS.ID).setValue('camp-' + Utilities.formatDate(new Date(), 'Europe/Paris', 'yyMMdd-HHmm'));
  campagneDebutEffacer_();
  c.getRange(CAMP_CELLS.ETAT).setValue('En cours');
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'campagneTick') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('campagneTick').timeBased().everyDays(1).atHour(8).create();
  var r = campagneTick();
  return { ok: true, message: r.sent + ' message(s) envoyé(s) maintenant, ' + r.left + ' restant(s). La suite part chaque matin vers 8 h (' + cfg.limite + ' par jour au maximum).' };
}


// ───────────── Campagne programmée : départ à une date et une heure choisies ─────────────
function campagneDebutEffacer_() {
  PropertiesService.getScriptProperties().deleteProperty('campDebut');
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'campagneDemarrer') ScriptApp.deleteTrigger(t); });
}

function campagneProgrammer_(quand) {
  var t = Number(quand);
  if (!(t > Date.now() + 60000)) return { ok: false, error: 'Choisis une date et une heure dans le futur (au moins une minute).' };
  if (t > Date.now() + 366 * 86400000) return { ok: false, error: 'Date trop lointaine (un an maximum).' };
  var ss = getSS_(), c = ss.getSheetByName(CAMP.SHEET), d = ss.getSheetByName(CAMP.DEST);
  if (!c || !d) return { ok: false, error: 'feuilles non préparées (menu Ricochet > Campagne > Préparer)' };
  var cfg = campCfg_(c);
  if (cfg.etat === 'En cours') return { ok: false, error: 'La campagne est déjà en cours.' };
  if (!cfg.objet || !cfg.msg) return { ok: false, error: 'objet ou message vide' };
  try { campagneExpediteur_(cfg); } catch (e) { return { ok: false, error: String(e.message || e) }; }
  if (d.getLastRow() < 2) return { ok: false, error: 'La liste des destinataires est vide.' };
  campagneDebutEffacer_();
  if (!cfg.id) c.getRange(CAMP_CELLS.ID).setValue('camp-' + Utilities.formatDate(new Date(t), 'Europe/Paris', 'yyMMdd-HHmm'));
  PropertiesService.getScriptProperties().setProperty('campDebut', String(t));
  c.getRange(CAMP_CELLS.ETAT).setValue('Programmée');
  ScriptApp.newTrigger('campagneDemarrer').timeBased().at(new Date(t)).create();
  var quand2 = Utilities.formatDate(new Date(t), 'Europe/Paris', "dd/MM/yyyy 'à' HH:mm");
  return { ok: true, message: 'Campagne programmée le ' + quand2 + '. Les premiers messages partent à ce moment-là, puis la suite chaque jour à la même heure (' + cfg.limite + ' par jour au maximum). Tu peux l\u2019annuler tant qu\u2019elle n\u2019est pas partie.' };
}

// Déclenché à l'heure choisie
function campagneDemarrer() {
  var ss = getSS_(), c = ss.getSheetByName(CAMP.SHEET);
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'campagneDemarrer') ScriptApp.deleteTrigger(t); });
  if (!c) return;
  var cfg = campCfg_(c);
  if (cfg.etat !== 'Programmée') return;                       // annulée entre-temps
  PropertiesService.getScriptProperties().deleteProperty('campDebut');
  try {
    campagneExpediteur_(cfg);
    c.getRange(CAMP_CELLS.ETAT).setValue('En cours');
    var h = Number(Utilities.formatDate(new Date(), 'Europe/Paris', 'H'));
    ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'campagneTick') ScriptApp.deleteTrigger(t); });
    ScriptApp.newTrigger('campagneTick').timeBased().everyDays(1).atHour(h).create();
    campagneTick();
  } catch (e) {
    c.getRange(CAMP_CELLS.ETAT).setValue('Brouillon');
    try { MailApp.sendEmail(Session.getEffectiveUser().getEmail(), 'Ricochet : la campagne programmée n\u2019a pas démarré', 'Raison : ' + String(e && e.message ? e.message : e) + '\nElle repasse en brouillon : ouvre Ricochet > Suivi > Campagne pour la relancer.'); } catch (e2) { /* rien */ }
  }
}

function campagneArreter_() {
  var c = getSS_().getSheetByName(CAMP.SHEET);
  if (c) c.getRange(CAMP_CELLS.ETAT).setValue('Arrêtée');
  campagneDebutEffacer_();
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'campagneTick') ScriptApp.deleteTrigger(t); });
  return { ok: true };
}
function campagneArreterMenu() { campagneArreter_(); SpreadsheetApp.getUi().alert('Campagne arrêtée. Les messages déjà envoyés restent suivis.'); }

// Un lot d'envois : s'arrête à la limite du jour, au quota Google ou au temps imparti
function campagneTick() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return { sent: 0, left: -1 };
  var sent = 0, left = 0;
  try {
    var ss = getSS_(), c = ss.getSheetByName(CAMP.SHEET), d = ss.getSheetByName(CAMP.DEST), cmp = ss.getSheetByName(CFG.SHEET);
    if (!c || !d) return { sent: 0, left: 0 };
    var cfg = campCfg_(c);
    if (cfg.etat !== 'En cours') return { sent: 0, left: 0 };
    var exp = campagneExpediteur_(cfg);
    var vals = d.getDataRange().getValues(), head = vals[0];
    var tz = 'Europe/Paris', today = Utilities.formatDate(new Date(), tz, 'yyyyMMdd'), already = 0;
    for (var i = 1; i < vals.length; i++) {
      var dt = vals[i][4];
      if (dt instanceof Date && Utilities.formatDate(dt, tz, 'yyyyMMdd') === today && vals[i][3] === 'Envoyé') already++;
    }
    var allowed = Math.max(0, Math.min(cfg.limite - already, MailApp.getRemainingDailyQuota() - CAMP.RESERVE));
    var unsub = {}, un = ss.getSheetByName(CFG.UNSUB);
    if (un && un.getLastRow() > 1) un.getRange(2, 1, un.getLastRow() - 1, 1).getValues().forEach(function (x) { unsub[String(x[0]).toLowerCase()] = 1; });
    var seen = {}, t0 = Date.now(), out = [];
    for (var k = 1; k < vals.length; k++) { var e0 = String(vals[k][0] || '').trim().toLowerCase(); if (e0 && vals[k][3] === 'Envoyé') seen[e0] = 1; }
    for (var j = 1; j < vals.length; j++) {
      var row = vals[j], email = String(row[0] || '').trim().toLowerCase();
      if (!email || row[3]) continue;                                   // déjà traité
      var st = '', err = '', id = '', when = '';
      if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(email)) st = 'Invalide';
      else if (unsub[email]) st = 'Désinscrit';
      else if (seen[email]) st = 'Doublon';
      else if (sent >= allowed || Date.now() - t0 > CAMP.BUDGET_MS) { left++; continue; }
      else {
        try {
          id = campagneEnvoyer_(cfg, champsDe_(head, row), email, { from: exp.from, alias: exp.alias });
          st = 'Envoyé'; when = new Date(); sent++; seen[email] = 1;
          cmp.appendRow(newRow_(id, when, exp.from, email, merge_(cfg.objet, champsDe_(head, row)), cfg.id));
          Utilities.sleep(300);
        } catch (e) { st = 'Erreur'; err = String(e && e.message ? e.message : e).slice(0, 200); }
      }
      d.getRange(j + 1, 4, 1, 4).setValues([[st, when, id, err]]);
      row[3] = st;
    }
    if (left === 0) {
      c.getRange(CAMP_CELLS.ETAT).setValue('Terminée');
      ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'campagneTick') ScriptApp.deleteTrigger(t); });
    }
  } finally { lock.releaseLock(); }
  return { sent: sent, left: left };
}

// Chiffres de la campagne pour l'interface
function campagneStats_(ss, rows) {
  var c = ss.getSheetByName(CAMP.SHEET), d = ss.getSheetByName(CAMP.DEST);
  if (!c || !d) return null;
  var cfg = campCfg_(c), vals = d.getLastRow() > 1 ? d.getRange(2, 1, d.getLastRow() - 1, 4).getValues() : [];
  var st = { total: 0, envoyes: 0, erreurs: 0, desinscrits: 0, invalides: 0, doublons: 0 };
  vals.forEach(function (r) {
    if (!String(r[0] || '').trim()) return;
    st.total++;
    if (r[3] === 'Envoyé') st.envoyes++; else if (r[3] === 'Erreur') st.erreurs++; else if (r[3] === 'Désinscrit') st.desinscrits++; else if (r[3] === 'Invalide') st.invalides++; else if (r[3] === 'Doublon') st.doublons++;
  });
  var lus = 0, clics = 0;
  if (cfg.id) rows.forEach(function (r) { if (String(r[C.GROUP]) === cfg.id) { if (Number(r[C.OPENS]) > 0 || Number(r[C.CLICKS]) > 0) lus++; if (Number(r[C.CLICKS]) > 0) clics++; } });
  var un = ss.getSheetByName(CFG.UNSUB), nun = un ? Math.max(0, un.getLastRow() - 1) : 0;
  return { id: cfg.id, objet: cfg.objet, etat: cfg.etat, debut: cfg.debut, limite: cfg.limite, total: st.total, envoyes: st.envoyes, restants: st.total - st.envoyes - st.erreurs - st.desinscrits - st.invalides - st.doublons,
           erreurs: st.erreurs, desinscrits: nun, ignores: st.desinscrits + st.invalides + st.doublons, lus: lus, clics: clics };
}

function ricochetCampagne_(action, quand) {
  try {
    if (action === 'lancer') return campagneLancer_();
    if (action === 'programmer') return campagneProgrammer_(quand);
    if (action === 'arreter') return campagneArreter_();
    if (action === 'essai') return campagneEssai_();
    if (action === 'lot') { var r = campagneTick(); return { ok: true, message: r.sent + ' envoyé(s), ' + r.left + ' restant(s)' }; }
    return { ok: false, error: 'action inconnue' };
  } catch (e) { return { ok: false, error: String(e && e.message ? e.message : e) }; }
}


// ───────────────────────── Logo en haut de chaque feuille ─────────────────────────
/**
 * Met le logo Ricochet en ligne 1, juste à droite des titres de chaque feuille Ricochet.
 * Aucune ligne n'est insérée : les données et les formules de lecture ne bougent pas.
 * L'image doit se trouver sur le serveur : CFG.SERVER + '/icone-512.png'.
 */
function ajouterLogo() {
  var ss = getSS_(), url = CFG.SERVER + '/icone-512.png', n = 0;
  [CFG.SHEET, CFG.CLICKS, CFG.UNSUB, 'Campagne', 'Destinataires'].forEach(function (nom) {
    var sh = ss.getSheetByName(nom);
    if (!sh) return;
    var last = Math.max(sh.getLastColumn(), 1);
    var row = sh.getRange(1, 1, 1, last).getFormulas()[0];
    if (row.some(function (f) { return /IMAGE\(/i.test(f); })) return; // déjà posé
    var col = last + 2;
    sh.getRange(1, col).setFormula('=IMAGE("' + url + '";2)');
    sh.setColumnWidth(col, 56);
    if (sh.getRowHeight(1) < 56) sh.setRowHeight(1, 56);
    n++;
  });
  var msg = n ? 'Logo ajouté sur ' + n + ' feuille(s), à droite des titres.' : 'Le logo est déjà en place sur toutes les feuilles.';
  try { SpreadsheetApp.getUi().alert(msg); } catch (e) { /* hors menu */ }
  return msg;
}


// ───────────────────────── Design commun des feuilles ─────────────────────────
var DESIGN = { ORANGE: '#cf8933', CLAIR: '#fff8ec', TEXTE: '#22222b', LIGNE: '#ead9bd' };
var LARGEURS = { 'Objet': 300, 'Destinataires': 260, 'Expéditeur': 210, 'Conversation Gmail': 150, 'Adresse du lien': 380, 'Email': 240, 'Erreur': 220, 'Ouvertures Ricochet': 150, 'Ouvertures ignorées': 150, '1re ouverture': 140, 'Envoi': 140, 'Mis à jour': 140 };
/** Même style partout : titres orange, texte clair, lignes alternées, ligne 1 figée. */
function appliquerDesign(silencieux) {
  var ss = getSS_(), n = 0;
  var feuilles = [
    { nom: CFG.SHEET, fige: true }, { nom: CFG.CLICKS, fige: true }, { nom: CFG.UNSUB, fige: true },
    { nom: CFG.RAW, fige: true }, { nom: 'Destinataires', fige: true },
    { nom: CFG.BILAN, fige: false }, { nom: 'Campagne', fige: false }
  ];
  feuilles.forEach(function (f) {
    var sh = ss.getSheetByName(f.nom);
    if (!sh) return;
    var lastCol = Math.max(sh.getLastColumn(), 1), lastRow = Math.max(sh.getLastRow(), 2);
    // largeur du bandeau = jusqu'à la dernière colonne de titres (hors cellule logo)
    var tit = sh.getRange(1, 1, 1, lastCol).getValues()[0], formules = sh.getRange(1, 1, 1, lastCol).getFormulas()[0], w = 0;
    for (var i = 0; i < lastCol; i++) { if (tit[i] !== '' && !/IMAGE\(/i.test(formules[i])) w = i + 1; }
    if (w < 1) w = 1;
    var tout = sh.getRange(1, 1, sh.getMaxRows(), w);
    tout.setFontFamily('Arial').setFontSize(10).setFontColor(DESIGN.TEXTE).setVerticalAlignment('middle');
    sh.getBandings().forEach(function (b) { b.remove(); });
    if (f.fige) {
      var ban = sh.getRange(1, 1, Math.max(sh.getMaxRows(), 2), w).applyRowBanding(SpreadsheetApp.BandingTheme.ORANGE, true, false);
      ban.setHeaderRowColor(DESIGN.ORANGE).setFirstRowColor('#ffffff').setSecondRowColor(DESIGN.CLAIR);
      sh.setFrozenRows(1);
    } else { sh.setFrozenRows(0); }
    var head = sh.getRange(1, 1, 1, w);
    head.setBackground(DESIGN.ORANGE).setFontColor('#ffffff').setFontWeight('bold').setFontSize(11).setVerticalAlignment('middle');
    sh.setRowHeight(1, 32);
    sh.getRange(1, 1, 1, w).setBorder(null, null, true, null, null, null, DESIGN.LIGNE, SpreadsheetApp.BorderStyle.SOLID);
    for (var c = 0; c < w; c++) {
      var largeur = LARGEURS[String(tit[c])] || Math.max(sh.getColumnWidth(c + 1), 110);
      if (f.fige || f.nom === CFG.BILAN) sh.setColumnWidth(c + 1, largeur);
    }
    sh.setTabColor(DESIGN.ORANGE);
    n++;
  });
  var msg = 'Design appliqué à ' + n + ' feuille(s).';
  if (silencieux !== true) { try { SpreadsheetApp.getUi().alert(msg); } catch (e) { /* hors menu */ } }
  return msg;
}
