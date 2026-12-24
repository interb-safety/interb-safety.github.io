/**
 * התראות במייל למנהלים. קובץ נפרד, כי הוא דורש הרשאת שליחת מייל וטריגר.
 * הפעלה: בעורך בוחרים את הפונקציה installAlerts, לוחצים "הפעלה" ומאשרים את ההרשאות. פעם אחת.
 */
var APP_URL_ = 'https://interb-safety.github.io/';
var ALERT_LINES_ = 15; // כמה שורות חדשות לכל פרויקט במייל
var ALERT_HOUR_ = 6;
var URGENT_ = { accident: 'נרשמה תאונת עבודה', danger: 'נרשם מקרה מסוכן', disease: 'נרשמה מחלת מקצוע', inspector: 'נרשמה הערה של מפקח עבודה' };

/** מפעיל מייל יומי בבוקר. בטוח להריץ שוב. */
function installAlerts() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'dailyAlerts') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('dailyAlerts').timeBased().everyDays(1).atHour(ALERT_HOUR_).inTimezone(TZ).create();
  MEMO_ = {};
  Logger.log('הופעל מייל יומי בין 6:00 ל־7:00. מכסת המיילים שנשארה להיום: ' + MailApp.getRemainingDailyQuota() + '. מקבלים: ' + alertEmails_().length + ' מנהלים.');
}

/** מכבה את המייל היומי. */
function stopAlerts() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'dailyAlerts') ScriptApp.deleteTrigger(t);
  });
}

function alertEmails_() {
  var seen = {};
  return readRows_('Users').filter(function (u) { return str_(u.role) === 'admin' && toBool_(u.active); })
    .map(function (u) { return cleanEmail(u.email); })
    .filter(function (m) { if (!m || seen[m]) return false; seen[m] = true; return true; });
}

function sendAlertMail_(emails, subject, html, text) {
  if (MailApp.getRemainingDailyQuota() < emails.length + 1) throw new Error('נגמרה מכסת המיילים היומית של החשבון');
  // הנמענים בעותק נסתר; "אל" הוא החשבון עצמו
  MailApp.sendEmail({ to: Session.getEffectiveUser().getEmail(), bcc: emails.join(','), subject: subject, body: text, htmlBody: html, name: 'שטח בטוח Inter B' });
}

/** מריצים פעם אחת בעורך כדי לאשר לחשבון לשלוח מיילים. לא שולח כלום ולא מפעיל את המייל היומי. */
function approveMail() {
  Logger.log('ההרשאה אושרה. אפשר לשלוח היום עוד ' + MailApp.getRemainingDailyQuota() + ' מיילים.');
}

/** מייל הקוד האישי. נמען אחד בלבד. */
function sendCodeMail_(email, name, phone, pin) {
  if (MailApp.getRemainingDailyQuota() < 1) throw new Error('נגמרה מכסת המיילים היומית. אפשר להמשיך מחר');
  var rows = [['טלפון', phone], ['קוד אישי', pin]];
  var intro = 'זה הקוד האישי שלך לאפליקציית הבטיחות "שטח בטוח" של Inter B.';
  var note = 'הקוד אישי, אין להעביר אותו. קוד קודם שקיבלת כבר לא פעיל.';
  MailApp.sendEmail({
    to: email, subject: 'הקוד האישי שלך לאפליקציה "שטח בטוח"', name: 'שטח בטוח Inter B',
    body: ['שלום ' + name + ',', intro, 'כניסה: ' + APP_URL_].concat(rows.map(function (r) { return r[0] + ': ' + r[1]; }), note).join('\n'),
    htmlBody: '<div dir="rtl" style="font-family:Arial,sans-serif;font-size:16px;line-height:1.6;color:#111;text-align:right"><p>שלום ' + escHtml_(name) + ',</p><p>' + escHtml_(intro) + '</p><p>'
      + rows.map(function (r) { return r[0] + ': <b dir="ltr" style="font-size:20px">' + escHtml_(r[1]) + '</b>'; }).join('<br>')
      + '</p><p style="margin:22px 0"><a href="' + APP_URL_ + '" style="background:#35752a;color:#fff;padding:11px 20px;border-radius:22px;text-decoration:none">כניסה לאפליקציה</a></p><p style="color:#555">' + note + '</p></div>',
  });
}

/** רץ כל בוקר: מייל אחד עם מה שעבר שלב מאז המייל הקודם. ביום ראשון נשלח סיכום גם אם אין חדש. */
function dailyAlerts() {
  var lock = LockService.getScriptLock();
  lock.waitLock(60000);
  try {
    MEMO_ = { fresh: true };
    var emails = alertEmails_();
    if (!emails.length) return Logger.log('אין מנהל פעיל עם כתובת דוא״ל');
    var today = todayYmd_();
    if (!ss_().getSheetByName('AlertLog')) ensureSheet_(ss_(), 'AlertLog');
    var items = alertItems_(today).filter(function (i) { return i.stage !== 'daily'; }); // בדיקה יומית מופיעה באפליקציה, לא כל בוקר במייל
    var known = {};
    readRows_('AlertLog').forEach(function (r) { known[str_(r.key)] = { stage: str_(r.stage), at: str_(r.sent_at) }; });
    var fresh = items.filter(function (i) { return !known[i.key] || known[i.key].stage !== i.stage; });
    var sunday = new Date(today + 'T00:00:00Z').getUTCDay() === 0;
    if (items.length && (fresh.length || sunday)) {
      var mail = alertMail(items, fresh, today, APP_URL_);
      sendAlertMail_(emails, mail.subject, mail.html, mail.text);
    }
    // נשמר רק אחרי שליחה מוצלחת. מה שטופל יוצא מהרשימה, ואם יחזור תישלח עליו התראה חדשה
    var now = nowIso_();
    var rows = items.map(function (i) {
      var old = known[i.key];
      return [i.key, i.stage, old && old.stage === i.stage ? old.at : now].map(sheetSafe);
    });
    var sh = sheet_('AlertLog');
    var last = sh.getLastRow();
    while (rows.length < last - 1) rows.push(['', '', '']);
    if (rows.length) sh.getRange(2, 1, rows.length, 3).setValues(rows);
    touched_('AlertLog');
  } finally {
    commitWrites_();
    lock.releaseLock();
  }
}

function escHtml_(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** בונה את המייל: מספרים לכל פרויקט, ואחריהם מה חדש. */
function alertMail(items, fresh, today, url) {
  var red = items.filter(function (i) { return i.level === 'red'; }).length;
  var groups = {};
  var order = [];
  items.forEach(function (i) {
    if (!groups[i.projectId]) { groups[i.projectId] = { name: i.projectName, red: 0, yellow: 0, fresh: [] }; order.push(i.projectId); }
    groups[i.projectId][i.level]++;
  });
  fresh.forEach(function (i) { groups[i.projectId].fresh.push(i); });
  var subject = 'בטיחות ' + dmy_(today) + ': ' + (fresh.length ? fresh.length + ' התראות חדשות, ' : '') + red + ' חריגות פתוחות';
  var color = { red: '#c0271d', yellow: '#8a5a00' };
  var text = [subject, ''];
  var html = '<div dir="rtl" style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#111;max-width:640px;text-align:right">'
    + '<h2 style="margin:0 0 4px">התראות בטיחות, ' + dmy_(today) + '</h2>'
    + '<p style="margin:0 0 16px">' + red + ' חריגות ו־' + (items.length - red) + ' דברים שמתקרבים למועד.' + (fresh.length ? '' : ' אין חדש מאז המייל הקודם.') + '</p>';
  order.forEach(function (pid) {
    var g = groups[pid];
    text.push(g.name + ': ' + g.red + ' חריגות, ' + g.yellow + ' מתקרבים');
    html += '<h3 style="margin:18px 0 4px;color:#35752a">' + escHtml_(g.name) + '</h3><p style="margin:0 0 6px;color:#555">' + g.red + ' חריגות · ' + g.yellow + ' מתקרבים</p>';
    if (g.fresh.length) {
      html += '<ul style="margin:0;padding:0 18px 0 0">';
      g.fresh.slice(0, ALERT_LINES_).forEach(function (i) {
        text.push('- ' + i.title + ': ' + i.text);
        html += '<li><b>' + escHtml_(i.title) + '</b>: <span style="color:' + color[i.level] + '">' + escHtml_(i.text) + '</span></li>';
      });
      html += '</ul>';
      if (g.fresh.length > ALERT_LINES_) {
        text.push('ועוד ' + (g.fresh.length - ALERT_LINES_) + ' חדשות באפליקציה');
        html += '<p style="margin:4px 0">ועוד ' + (g.fresh.length - ALERT_LINES_) + ' חדשות באפליקציה.</p>';
      }
    }
    text.push('');
  });
  var link = url + '#/alerts';
  text.push('כל ההתראות: ' + link);
  html += '<p style="margin:22px 0"><a href="' + link + '" style="background:#35752a;color:#fff;padding:11px 20px;border-radius:22px;text-decoration:none">כל ההתראות באפליקציה</a></p>'
    + '<p style="color:#777;font-size:13px">המייל נשלח למנהלים. להפסקה: מנהל מוחק את הדוא״ל בכרטיס המשתמש.</p></div>';
  return { subject: subject, html: html, text: text.join('\n') };
}

/** מייל מיידי. בלי שמות נפגעים ובלי פרטים רפואיים: אלה נשארים באפליקציה. */
function sendUrgentAlert_(entry, project) {
  var what = URGENT_[entry.section] || (entry.status === 3 ? 'ציוד או מתקן סומן "לא כשיר, אסור לשימוש"' : '');
  if (!what) return;
  var emails = alertEmails_();
  if (!emails.length) return;
  var name = str_(project.name);
  var detail = entry.status === 3 && !URGENT_[entry.section] ? (REGISTER_TITLES[entry.section] || '') + ': ' + entry.subject : '';
  var link = APP_URL_ + '#/p/' + encodeURIComponent(entry.projectId) + '/register/' + entry.section;
  var lines = [what, 'פרויקט: ' + name, detail, 'תאריך: ' + dmy_(entry.date), 'רשם: ' + entry.authorName].filter(String);
  sendAlertMail_(emails, 'דחוף: ' + what + ', ' + name,
    '<div dir="rtl" style="font-family:Arial,sans-serif;font-size:16px;line-height:1.6;text-align:right">' + lines.map(function (l, i) { return i ? escHtml_(l) : '<b style="color:#c0271d">' + escHtml_(l) + '</b>'; }).join('<br>')
      + '<p><a href="' + link + '">פתיחה באפליקציה</a></p></div>', lines.concat(link).join('\n'));
}
