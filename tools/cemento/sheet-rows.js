/**
 * שורת יומן עבודה בפורמט של הלשונית DailyLogs, מיומן שהומר מ-Cemento (tools/cemento/convert.js).
 * משותף לטעינה המקומית (dev/import-cemento.js) ולהעברה לגיליון האמיתי (tools/cemento/to-sheet.js),
 * כדי ששתיהן יתנהגו אותו דבר.
 *
 * person(name) מחזיר את מה שנכתב בעמודות author_id / signed_by / approved_by:
 * בטעינה המקומית מזהה של משתמש, ובגיליון האמיתי השם עצמו (החותמים אינם משתמשים באפליקציה).
 */
function dailyLogRow(l, person) {
  const [signer, approver] = l.signedBy || [];
  const officials = {
    projectManager: l.officials.projectManager || [],
    foreman: [...new Set([...(l.officials.signedForeman || []), ...(l.officials.foreman || [])])],
    safetyAssistant: l.officials.safetyAssistant || [],
    additional: l.officials.additional || [],
  };
  const json = (v) => JSON.stringify(v);
  const signed = l.status !== 'draft';
  const approved = l.status === 'approved';
  return {
    log_date: l.date, serial: l.serial || '', status: l.status,
    work_start: l.workStart, work_end: l.workEnd, weather: l.weather, weather_note: l.weatherNote, total_workers: l.totalWorkers,
    officials: json(officials),
    contractors: json(l.contractors.map(({ company, trade, workers, description, location }) => ({ company, trade, workers, description, location }))),
    tools: json(l.tools),
    pourings: json(l.pourings.map(({ approvalUris, ...rest }) => rest)), // אישורי קונסטרוקטור לא מועברים
    notes: json(l.notes),
    author_id: person(l.author), created_at: l.createdAt, updated_at: l.createdAt,
    signed_by: signed ? person(signer || l.author) : '', signed_at: signed ? l.createdAt : '',
    approved_by: approved ? person(approver || signer) : '', approved_at: approved ? l.createdAt : '',
  };
}

/** שם קובץ ה-PDF של יומן, כפי ש-linkLogFiles() בשרת מחפש אותו: "2025-10-29 #844.pdf". */
const logFileName = (l) => `${l.date} #${l.serial || 0}.pdf`;

module.exports = { dailyLogRow, logFileName };
