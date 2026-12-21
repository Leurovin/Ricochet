/**
 * Ricochet – certificat de suivi en PDF (version 211226-0511)
 * Fichier séparé du projet Apps Script, à nommer « Certificat ».
 * Le certificat reprend, personne par personne, les ouvertures, les clics, les réponses et les rebonds enregistrés pour un courriel
 * (ou pour tout un envoi en copies individuelles). Version « en lot » : un seul PDF pour plusieurs courriels.
 */
var CERT_LOGO = 'data:image/png;base64,data:image/png;base64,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';
var CERT_MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
var CERT_MAX = 40;

function certEsc_(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
function certDate_(ms, tz) {
  var d = new Date(ms);
  var j = Number(Utilities.formatDate(d, tz, 'd')), m = Number(Utilities.formatDate(d, tz, 'M')) - 1;
  return j + ' ' + CERT_MOIS[m] + ' ' + Utilities.formatDate(d, tz, 'yyyy') + ' à ' + Utilities.formatDate(d, tz, 'HH:mm:ss');
}
// « Marc BATAILLE [MBAT] <a@b.fr> » → nom et adresse
function certPersonne_(s) {
  s = String(s || '').trim();
  var m = s.match(/^(.*?)\s*<([^>]+)>\s*$/);
  if (m) return { nom: m[1].replace(/^"|"$/g, '').trim(), mail: m[2].trim() };
  return { nom: '', mail: s };
}
function certLibelle_(p) { return p.nom || p.mail || 'destinataire'; }

// Identifiant « Message-ID » de l'en-tête du courriel envoyé (au mieux ; sinon l'identifiant Ricochet)
function certMessageId_(m) {
  try {
    if (!m.thread) return '';
    var th = GmailApp.getThreadById(m.thread); if (!th) return '';
    var best = null, bd = 1e15;
    th.getMessages().forEach(function (g) {
      var dt = Math.abs(g.getDate().getTime() - m.sent);
      if (dt < bd) { bd = dt; best = g; }
    });
    if (!best) return '';
    var r = Gmail.Users.Messages.get('me', best.getId(), { format: 'metadata', metadataHeaders: ['Message-ID', 'Message-Id'] });
    var h = (r.payload && r.payload.headers) || [];
    for (var i = 0; i < h.length; i++) if (/^message-id$/i.test(h[i].name)) return h[i].value;
  } catch (e) { Logger.log('Message-ID : ' + e); }
  return '';
}

// Lit les feuilles une seule fois et prépare les données de chaque certificat
function certCollecte_(ids) {
  var ss = getSS_();
  var sh = ss.getSheetByName(CFG.SHEET), raw = ss.getSheetByName(CFG.RAW), ck = ss.getSheetByName(CFG.CLICKS);
  var ms = function (d) { var t = d instanceof Date ? d.getTime() : (d ? new Date(d).getTime() : 0); return isNaN(t) ? 0 : t; };
  if (!sh || sh.getLastRow() < 2) return { error: 'Aucun courriel suivi.' };
  var rows = sh.getRange(2, 1, sh.getLastRow() - 1, COLS).getValues().filter(function (r) { return r[C.ID]; });
  var byId = {}; rows.forEach(function (r) { byId[String(r[C.ID])] = r; });
  var done = {}, certs = [];
  ids.forEach(function (id) {
    var base = byId[String(id)];
    if (!base) return;
    var grp = String(base[C.GROUP] || '');
    var key = grp || String(base[C.ID]);
    if (done[key]) return; done[key] = 1;
    var sel = grp ? rows.filter(function (r) { return String(r[C.GROUP] || '') === grp; }) : [base];
    certs.push({ grp: grp, mails: sel.map(function (r) {
      return { id: String(r[C.ID]), sent: ms(r[C.SENT]), from: String(r[C.FROM] || ''), to: String(r[C.TO] || '').split(',').map(function (x) { return x.trim(); }).filter(String), subject: String(r[C.SUBJ] || ''), thread: String(r[C.THREAD] || ''), rep: ms(r[C.REP]), bnc: ms(r[C.BNC]), bnca: String(r[C.BNCA] || ''), pj: String(r[C.PJ] || '') };
    }) });
  });
  var want = {}; certs.forEach(function (c) { c.mails.forEach(function (m) { want[m.id] = m; }); });
  var ev = {};
  var push = function (id, e) { (ev[id] = ev[id] || []).push(e); };
  if (raw && raw.getLastRow() > 1) raw.getRange(2, 1, raw.getLastRow() - 1, 3).getValues().forEach(function (r) { if (want[String(r[1])] && r[2] === 'open') push(String(r[1]), { t: ms(r[0]), type: 'open', url: '' }); });
  if (ck && ck.getLastRow() > 1) ck.getRange(2, 1, ck.getLastRow() - 1, 4).getValues().forEach(function (r) { if (want[String(r[1])] && r[3] === 'click') push(String(r[1]), { t: ms(r[0]), type: 'click', url: String(r[2] || '') }); });
  // noms des fichiers déposés sur Drive (liens suivis)
  var fich = {};
  try { fichiersListe_().forEach(function (f) { fich[f[0]] = f[1]; }); } catch (e) { /* facultatif */ }
  certs.forEach(function (c) {
    c.events = [];
    c.mails.forEach(function (m) {
      var who = m.to.length === 1 ? certLibelle_(certPersonne_(m.to[0])) : null;
      (ev[m.id] || []).forEach(function (e) { c.events.push({ t: e.t, type: e.type, who: who, url: e.url, doc: fich[e.url] || '' }); });
      if (m.rep) c.events.push({ t: m.rep, type: 'reply', who: who, url: '', doc: '' });
      if (m.bnc) c.events.push({ t: m.bnc, type: 'bounce', who: who, url: m.bnca, doc: '' });
    });
    c.events.sort(function (a, b) { return b.t - a.t; });
  });
  return { certs: certs };
}

function certBloc_(c, tz, avecMid) {
  var mails = c.mails, grp = c.grp, m0 = mails[0];
  var tous = []; mails.forEach(function (m) { m.to.forEach(function (t) { tous.push(t); }); });
  var envoi = mails.reduce(function (a, m) { return Math.min(a, m.sent || a); }, mails[0].sent);
  var multi = !grp && m0.to.length > 1;
  var cnt = function (t) { return c.events.filter(function (e) { return e.type === t; }).length; };
  var nbOpen = cnt('open'), nbClick = cnt('click'), nbRep = cnt('reply'), nbBnc = cnt('bounce');
  var mid = avecMid ? certMessageId_(m0) : '';
  var from = certPersonne_(m0.from);
  var th = 'style="width:120px;padding:9px 12px;border-bottom:1px solid #e6e1d8;font-weight:bold;vertical-align:top;font-size:11px;"';
  var td = 'style="padding:9px 12px;border-bottom:1px solid #e6e1d8;vertical-align:top;font-size:11px;"';
  var tr = function (k, v) { return '<tr><td ' + th + '>' + k + '</td><td ' + td + '>' + v + '</td></tr>'; };
  var dest = tous.map(function (t) { var p = certPersonne_(t); return certEsc_(p.nom ? p.nom + ' <' + p.mail + '>' : p.mail); }).join(', ');
  var libelles = { open: ['Ouvert', '#cf8933'], click: ['Clic', '#2f7d5b'], reply: ['Réponse reçue', '#2d6cc0'], bounce: ['Échec de remise', '#b3261e'] };
  var lignes = c.events.map(function (e) {
    var qui = e.who ? ' de <b>' + certEsc_(e.who) + '</b>' : '';
    var lib = libelles[e.type];
    var phrase;
    if (e.type === 'open') phrase = '<b>Ouvert</b> le ' + certEsc_(certDate_(e.t, tz)) + (e.who ? ' par <b>' + certEsc_(e.who) + '</b>' : ' par l\u2019un des destinataires');
    else if (e.type === 'click') phrase = '<b>Clic</b> le ' + certEsc_(certDate_(e.t, tz)) + (e.who ? ' par <b>' + certEsc_(e.who) + '</b>' : ' par l\u2019un des destinataires');
    else if (e.type === 'reply') phrase = '<b>Réponse reçue</b> le ' + certEsc_(certDate_(e.t, tz)) + qui;
    else phrase = '<b>Échec de remise</b> le ' + certEsc_(certDate_(e.t, tz)) + (e.url ? ' (adresse : ' + certEsc_(e.url) + ')' : '');
    var det = '';
    if (e.type === 'click' && e.url) det = '<br><span style="color:#777;font-size:9px;">' + (e.doc ? 'Document : <b>' + certEsc_(e.doc) + '</b> · ' : '') + certEsc_(e.url.length > 90 ? e.url.slice(0, 87) + '…' : e.url) + '</span>';
    return '<tr><td style="width:14px;padding:7px 0 7px 12px;border-bottom:1px solid #f0ece4;vertical-align:top;"><span style="color:' + lib[1] + ';font-size:13px;">&#9679;</span></td>' +
      '<td style="padding:7px 12px 7px 8px;border-bottom:1px solid #f0ece4;font-size:11px;">' + phrase + det + '</td></tr>';
  }).join('');
  if (!lignes) lignes = '<tr><td style="padding:14px 12px;font-size:11px;color:#777;">Aucune ouverture ni aucun clic enregistré à ce jour.</td></tr>';
  var syn = nbOpen + ' ouverture' + (nbOpen > 1 ? 's' : '') + ' · ' + nbClick + ' clic' + (nbClick > 1 ? 's' : '') + ' · ' + nbRep + ' réponse' + (nbRep > 1 ? 's' : '') + (nbBnc ? ' · ' + nbBnc + ' échec de remise' : '');
  var pj = mails.map(function (m) { return m.pj; }).filter(String)[0];
  return '<table style="width:100%;border-collapse:collapse;border:1px solid #e6e1d8;">' +
    tr('De', certEsc_(from.nom ? from.nom + ' <' + from.mail + '>' : from.mail)) +
    tr('Objet', certEsc_(m0.subject || '(sans objet)')) +
    tr('ID du message', certEsc_(mid || 'Identifiant Ricochet : ' + m0.id)) +
    tr('Envoyé le', certEsc_(certDate_(envoi, tz))) +
    tr('Fuseau horaire', certEsc_(tz)) +
    tr('Envoyé à', dest) +
    (pj ? tr('Pièces jointes', certEsc_(pj)) : '') +
    (grp ? tr('Mode d\u2019envoi', 'Une copie par destinataire (' + mails.length + ' copies)') : '') +
    tr('Synthèse', syn) +
    '</table>' +
    '<div style="font-size:13px;font-weight:bold;margin:24px 0 8px 0;">Historique de tracking</div>' +
    '<table style="width:100%;border-collapse:collapse;">' + lignes + '</table>' +
    (multi ? '<p style="font-size:9px;color:#777;margin-top:14px;">Ce courriel a été envoyé en un seul exemplaire à plusieurs destinataires : le suivi indique qu\u2019il a été lu, mais pas par lequel d\u2019entre eux. Pour connaître précisément qui a lu, utilisez l\u2019envoi en copies individuelles.</p>' : '');
}

function certPage_(titre, corps, tz) {
  return '<html><head><meta charset="utf-8"></head><body style="font-family:Arial,Helvetica,sans-serif;color:#222;margin:0;">' + corps + '</body></html>';
}
function certEntete_(titre) {
  return '<table style="width:100%;border-collapse:collapse;background:#fdf0dc;"><tr>' +
    '<td style="width:46px;padding:14px 0 14px 28px;"><img src="' + CERT_LOGO + '" width="30" height="30"></td>' +
    '<td style="padding:14px 28px 14px 10px;font-size:14px;font-weight:bold;">' + certEsc_(titre) + '</td></tr></table>';
}
function certPied_(tz, note) {
  return '<p style="font-size:9px;color:#777;margin-top:18px;">Les lectures automatiques (chargements d\u2019images par la messagerie ou un antivirus juste après l\u2019envoi) et les consultations de l\u2019expéditeur sont écartées. Les dates et heures sont indiquées dans le fuseau ' + certEsc_(tz) + '.' + (note || '') + '</p>' +
    '<table style="width:100%;margin-top:26px;border-top:1px solid #e6e1d8;"><tr><td style="font-size:9px;color:#777;padding-top:8px;">Certificat généré le ' + certEsc_(certDate_(Date.now(), tz)) + '</td>' +
    '<td style="font-size:9px;color:#777;padding-top:8px;text-align:right;"><b>Ricochet</b> · suivi de courriels hébergé par l\u2019expéditeur</td></tr></table>';
}
function certNom_(sujet, envoi, tz, lot) {
  if (lot) return 'Certificats-Ricochet-' + Utilities.formatDate(new Date(), tz, 'yyyyMMdd-HHmm') + '.pdf';
  return 'Certificat-Ricochet-' + Utilities.formatDate(new Date(envoi), tz, 'yyyyMMdd-HHmm') + '-' + String(sujet || 'courriel').replace(/[^A-Za-z0-9À-ÿ]+/g, '_').slice(0, 40).replace(/^_+|_+$/g, '') + '.pdf';
}

function ricochetCertificat_(id, htmlSeul) {
  id = String(id || '');
  if (!id) return { ok: false, error: 'Courriel non précisé.' };
  var t0 = Date.now(), etapes = [];
  var top = function (n) { etapes.push(n + ' ' + (Date.now() - t0) + ' ms'); };
  var tz = Session.getScriptTimeZone() || 'Europe/Paris';
  var col = certCollecte_([id]);
  top('lecture des feuilles');
  if (col.error) return { ok: false, error: col.error };
  if (!col.certs.length) return { ok: false, error: 'Courriel introuvable.' };
  var c = col.certs[0], m0 = c.mails[0];
  var html = certPage_('', certEntete_('Certificat de suivi d\u2019email généré par Ricochet') + '<div style="padding:22px 28px;">' + certBloc_(c, tz, !htmlSeul) + certPied_(tz, '') + '</div>', tz);
  top('mise en page');
  var envoi = c.mails.reduce(function (a, m) { return Math.min(a, m.sent || a); }, m0.sent);
  var cnt = function (t) { return c.events.filter(function (e) { return e.type === t; }).length; };
  var nom = certNom_(m0.subject, envoi, tz, false);
  if (htmlSeul) return { ok: true, name: nom, html: html };
  var pdf;
  try { pdf = Utilities.newBlob(html, 'text/html', 'certificat.html').getAs('application/pdf'); }
  catch (e) {
    Logger.log('Conversion PDF : ' + e + ' | ' + etapes.join(' ; '));
    return { ok: false, error: 'La conversion en PDF a échoué (' + String(e && e.message ? e.message : e) + ').', repli: true };
  }
  top('conversion PDF');
  Logger.log('Certificat : ' + etapes.join(' ; '));
  return { ok: true, name: nom, b64: Utilities.base64Encode(pdf.getBytes()), ouvertures: cnt('open'), clics: cnt('click'), reponses: cnt('reply') };
}

/** À lancer depuis l'éditeur Apps Script en cas de problème : mesure chaque étape sur le dernier courriel suivi. */
function diagCertificat() {
  var sh = getSS_().getSheetByName(CFG.SHEET), id = String(sh.getRange(sh.getLastRow(), C.ID + 1).getValue());
  var t = Date.now(), p = function (n) { Logger.log(n + ' : ' + (Date.now() - t) + ' ms'); t = Date.now(); };
  var col = certCollecte_([id]); p('lecture des feuilles');
  var c = col.certs[0];
  try { certMessageId_(c.mails[0]); p('Message-ID (Gmail)'); } catch (e) { Logger.log('Message-ID : ' + e); }
  var h = certEntete_('Test') + certBloc_(c, 'Europe/Paris', false); p('mise en page');
  try { Utilities.newBlob(certPage_('', h, 'Europe/Paris'), 'text/html', 'a.html').getAs('application/pdf'); p('PDF avec logo'); } catch (e2) { Logger.log('PDF avec logo : ' + e2); }
  try { Utilities.newBlob('<html><body>Bonjour</body></html>', 'text/html', 'b.html').getAs('application/pdf'); p('PDF minimal'); } catch (e3) { Logger.log('PDF minimal : ' + e3); }
}

// Un seul PDF pour plusieurs courriels : page de synthèse puis un certificat par page
function ricochetCertificats_(ids) {
  ids = (ids || []).map(String).filter(String);
  if (!ids.length) return { ok: false, error: 'Aucun courriel sélectionné.' };
  if (ids.length > CERT_MAX * 3) return { ok: false, error: 'Trop de courriels : affine les filtres (' + CERT_MAX + ' certificats au maximum par PDF).' };
  var tz = Session.getScriptTimeZone() || 'Europe/Paris';
  var col = certCollecte_(ids);
  if (col.error) return { ok: false, error: col.error };
  var certs = col.certs;
  if (!certs.length) return { ok: false, error: 'Courriels introuvables.' };
  if (certs.length > CERT_MAX) return { ok: false, error: 'Trop de courriels (' + certs.length + ') : ' + CERT_MAX + ' certificats au maximum par PDF. Affine les filtres.' };
  if (certs.length === 1) return ricochetCertificat_(certs[0].mails[0].id);
  var cnt = function (c, t) { return c.events.filter(function (e) { return e.type === t; }).length; };
  var tot = { o: 0, c: 0, r: 0 };
  var lignes = certs.map(function (c) {
    var m = c.mails[0], o = cnt(c, 'open'), k = cnt(c, 'click'), r = cnt(c, 'reply');
    tot.o += o; tot.c += k; tot.r += r;
    var dest = []; c.mails.forEach(function (x) { x.to.forEach(function (t) { dest.push(certLibelle_(certPersonne_(t))); }); });
    var d = dest.slice(0, 3).join(', ') + (dest.length > 3 ? ' +' + (dest.length - 3) : '');
    var td = 'style="padding:6px 8px;border-bottom:1px solid #f0ece4;font-size:10px;vertical-align:top;"';
    return '<tr><td ' + td + '>' + certEsc_(Utilities.formatDate(new Date(m.sent), tz, 'dd/MM/yyyy HH:mm')) + '</td><td ' + td + '>' + certEsc_(m.subject || '(sans objet)') + '</td><td ' + td + '>' + certEsc_(d) + '</td><td ' + td + ' align="center">' + o + '</td><td ' + td + ' align="center">' + k + '</td><td ' + td + ' align="center">' + r + '</td></tr>';
  }).join('');
  var th = 'style="padding:7px 8px;border-bottom:2px solid #cf8933;font-size:10px;text-align:left;"';
  var synth = '<div style="padding:22px 28px;"><div style="font-size:13px;font-weight:bold;margin-bottom:6px;">Synthèse : ' + certs.length + ' courriels</div>' +
    '<div style="font-size:11px;color:#555;margin-bottom:10px;">' + tot.o + ' ouvertures · ' + tot.c + ' clics · ' + tot.r + ' réponses</div>' +
    '<table style="width:100%;border-collapse:collapse;"><tr><td ' + th + '>Envoyé le</td><td ' + th + '>Objet</td><td ' + th + '>Destinataires</td><td ' + th + ' align="center">Ouv.</td><td ' + th + ' align="center">Clics</td><td ' + th + ' align="center">Rép.</td></tr>' + lignes + '</table>' + certPied_(tz, '') + '</div>';
  var corps = certEntete_('Certificats de suivi d\u2019emails générés par Ricochet') + synth;
  certs.forEach(function (c) {
    corps += '<div style="page-break-before:always;"></div>' + certEntete_('Certificat de suivi d\u2019email généré par Ricochet') + '<div style="padding:22px 28px;">' + certBloc_(c, tz, false) + '</div>';
  });
  var pdf = Utilities.newBlob(certPage_('', corps, tz), 'text/html', 'certificats.html').getAs('application/pdf');
  return { ok: true, name: certNom_('', 0, tz, true), b64: Utilities.base64Encode(pdf.getBytes()), certificats: certs.length, ouvertures: tot.o, clics: tot.c, reponses: tot.r };
}
