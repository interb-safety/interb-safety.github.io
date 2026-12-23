/** חד-פעמי: נותן שם לכל תעודה שיובאה מ-Safeguard. מריצים sgl_labels, בודקים את היומן ומוחקים את הקובץ. */
var SGL_DATA_ = /*DATA*/{};

function sgl_labels() {
  MEMO_ = { fresh: true };
  var labelOf = {};
  Object.keys(SGL_DATA_).forEach(function (l) {
    (SGL_DATA_[l].match(/.{8}/g) || []).forEach(function (k) { labelOf[k] = l; });
  });
  // שם הקובץ ב-Drive: w_<פרויקט>_<שם מקורי>. קוראים אותו מהקובץ עצמו, ולא לפי סדר, כדי לא לטעות בעובד
  var byFile = {};
  readRows_('Projects').forEach(function (p) {
    var subs = projectFolder_(p).getFoldersByName('קבצים מ-Safeguard');
    while (subs.hasNext()) {
      var it = subs.next().getFiles();
      while (it.hasNext()) {
        var f = it.next(), m = /^w_\d+_(.{8})/.exec(f.getName());
        if (m && labelOf[m[1]]) byFile[f.getId()] = labelOf[m[1]];
      }
    }
  });
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  var out = { files: Object.keys(byFile).length, workers: 0, labeled: 0, unnamed: 0, changed: 0 };
  try {
    delete MEMO_['t:Workers'];
    ensureWorkerColumns_([DOC_LABELS_COL_]);
    delete MEMO_['t:Workers'];
    var t = table_('Workers'), sh = sheet_('Workers'), col = t.headers.indexOf(DOC_LABELS_COL_) + 1;
    var last = t.rows[t.rows.length - 1]._row;
    var range = sh.getRange(2, col, last - 1, 1), cells = range.getValues();
    t.rows.forEach(function (r) {
      out.workers += 1;
      var map = docLabels_(r), before = JSON.stringify(map);
      workerDocIds_(r).forEach(function (id) {
        if (!map[id] && byFile[id]) map[id] = byFile[id]; // שם שכבר נבחר באפליקציה נשאר
        if (map[id]) out.labeled += 1; else out.unnamed += 1;
      });
      if (JSON.stringify(map) === before) return;
      cells[r._row - 2][0] = JSON.stringify(map);
      out.changed += 1;
    });
    if (out.changed) range.setNumberFormat('@').setValues(cells);
    touched_('Workers');
  } finally {
    commitWrites_();
    lock.releaseLock();
  }
  bumpTables_(['Workers']);
  Logger.log(JSON.stringify(out));
}
