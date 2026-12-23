/**
 * מבנה הפנקס הכללי לעבודות בנייה ובנייה הנדסית.
 * החלקים והעמודות לפי הטופס של המוסד לבטיחות ולגיהות (מהדורה 01/2020), ובנוסף הסעיפים מתיקון תשפ"ו-2025
 * לתקנות הבטיחות בעבודה (עבודות בנייה), שבתוקף מ-16.10.2026: מנהל אתר, בקר בטיחות, ביקורת יומית של גידור מכונות ובקרת מנהל האתר.
 * הכללים שהשרת אוכף (חתימה, תוצאה, קובץ) נמצאים ב-REGISTER_RULES בקובץ server/Logic.gs.
 */

export const STATUS = {
  1: { label: 'כשיר', color: 'green' },
  2: { label: 'טעון תיקון', color: 'yellow' },
  3: { label: 'לא כשיר, אסור לשימוש', color: 'red' },
};

const T = (k, label, o = {}) => ({ k, label, type: 'text', ...o });
const AREA = (k, label, o = {}) => ({ k, label, type: 'area', w: 2.4, ...o });
const SEL = (k, label, opts, o = {}) => ({ k, label, type: 'select', opts, ...o });
const DATE = (k, label, o = {}) => ({ k, label, type: 'date', w: 1, ...o });
const NUM = (k, label, o = {}) => ({ k, label, type: 'number', w: 0.8, ...o });
const YES = (k, label, o = {}) => SEL(k, label, ['כן', 'לא'], { w: 0.8, ...o });

const equipment = (kinds) => [
  SEL('kind', 'סוג הציוד', kinds, { req: true, keep: true }),
  T('ident', 'סימני זיהוי (מס׳ יצרן, שנת ייצור)', { keep: true, w: 1.4 }),
  T('place', 'מיקום באתר', { keep: true }),
  T('testerName', 'שם ומס׳ רישיון הבודק המוסמך', { req: true, keep: true, w: 1.4 }),
  T('reportNo', 'מס׳ התסקיר'),
  DATE('next', 'בדיקה הבאה', { hint: 'אם ריק, המועד מחושב לפי התקנות' }),
  AREA('notes', 'הערות'),
];
const NOTES = AREA('notes', 'ליקויים והערות', { hint: 'חובה לפרט כשהתוצאה אינה "כשיר"' });

export const PARTS = [
  { n: 1, title: 'רישומי זיהוי' },
  { n: 2, title: 'בעלי תפקידים באתר' },
  { n: 3, title: 'ציוד שבודק מוסמך בודק' },
  { n: 4, title: 'בדיקות של מנהל העבודה' },
  { n: 5, title: 'רישומי מפקח עבודה' },
  { n: 6, title: 'רישומי בודק מוסמך' },
  { n: 7, title: 'אירועים מיוחדים' },
  { n: 8, title: 'תיק נספחים' },
  { n: 9, title: 'מידע והדרכת עובדים' },
];

export const ROLES = [
  'מנהל עבודה', 'מנהל עבודה מחליף', 'מנהל אתר', 'בקר בטיחות', 'ממונה על הבטיחות', 'עוזר בטיחות', 'ממונה על ארגז עזרה ראשונה',
  'בונה מקצועי לפיגומים', 'בונה מקצועי להריסות', 'בונה מקצועי לגגות שבירים או תלולים', 'מפעיל מגדל הרמה', 'מפעיל מכונת הרמה', 'אתת',
  'טפסן', 'רתך', 'מדריך עבודה בגובה', 'מפעיל פיגום ממוכן', 'מפעיל מכונת קידוח', 'מפעיל כלי צמ״ה', 'מתכנן',
];

export const DOC_TYPES = [
  'תוכנית בטיחות מאושרת (תקנות 1א, 2)',
  'הודעה מקוונת על מינוי, החלפה או סיום (תקנה 6א)',
  'כתב מינוי או אישור (תקנה 2)',
  'דיווח הממונה על הבטיחות על מפגע (תקנה 5א)',
  'דוח בקר הבטיחות',
  'תוכנית ארגון בטיחותי של האתר (תקנה 166)',
  'תוכנית הנדסית',
  'אישור דגם לפיגום ממוכן (תקנה 45)',
  'תסקיר בדיקה של פיגום ממוכן (תקנה 51)',
  'תוכנית העתקת פיגום ממוכן (תקנה 59)',
  'תוכנית פיגום בתנאים מיוחדים (תקנה 71)',
  'תעודת מעבדה לפיגום זקפים (תקנה 34)',
  'הוראות יצרן לפיגום (תקנה 16)',
  'הקמה ופירוק של פיגום מיוחד (תקנה 17)',
  'חיזוק פיגום למתקן הרמה (תקנה 24)',
  'תוכנית טפסות (תקנה 85)',
  'תוכנית הרכבה של מבנה מתכת (תקנה 106)',
  'תוכנית דיפון לחפירה מעל 4 מ׳ (תקנה 112)',
  'היתר חפירה: חשמל, מים, ביוב, תקשורת, גז (תקנה 114)',
  'תוכנית הריסה (תקנה 128)',
  'תסקיר של מגדל הרמה (תקנה 151)',
  'אישור חברת החשמל (תקנה 164)',
  'מפרט התקן הרמה ממוכן (תקנה 173)',
  'תסקיר של מעלית, מכונת הרמה, אביזר או עגורן צריח',
  'אישור עבודה בגובה',
  'מסמך אחר',
];

const DAILY = ['מדי יום, לפני תחילת העבודה', 'אחרי הפסקה של 7 ימים, לפני חידוש', 'אחרי הפסקה בגלל גשם או הצפה, לפני חידוש'];
const REPORT = 'הרישום כאן לא מחליף את ההודעה למפקח העבודה האזורי. את ההודעה שולחים בנפרד, בטופס של משרד העבודה.';

/**
 * subject: התווית של "על מה הרישום". every: כל כמה זמן חוזרים על הבדיקה.
 * keep: שדה שמועתק מהבדיקה הקודמת של אותו פריט. end: אפשר לסמן סיום. signAs: מי חותם.
 */
export const SECTIONS = [
  { key: 'identity', part: 1, no: '1.1–1.8', title: 'פרטי היזם, המבצע והאתר', law: 'צו פנקס כללי, תש״ך-1959', single: true, signAs: 'חתימת המבצע', fields: [
    T('developer', 'שם היזם (המזמין)', { req: true, keep: true }), T('developerId', 'ח.פ. היזם', { keep: true }),
    T('contractor', 'שם המבצע', { req: true, keep: true }), T('contractorReg', 'מס׳ בפנקס הקבלנים', { req: true, keep: true }),
    T('officeAddress', 'מען המשרד הראשי של המבצע', { req: true, keep: true }), T('officePhone', 'טלפון המשרד', { keep: true }), T('officeEmail', 'דואר אלקטרוני', { keep: true }),
    AREA('managers', 'מנהלי החברה לפי הרישום', { keep: true, hint: 'שם, ת״ז ומען, כל מנהל בשורה' }),
    T('siteName', 'שם האתר', { req: true, keep: true }), T('siteAddress', 'מען האתר', { req: true, keep: true }), T('sitePhone', 'טלפון באתר', { keep: true }),
    SEL('nature', 'מהות הבנייה', ['מגורים', 'ציבורי', 'הנדסית', 'תעשייה', 'תמ״א 38', 'פינוי בינוי', 'שיפוץ', 'תוספת', 'מנהור', 'גשרים', 'אחר'], { req: true, keep: true }),
    NUM('maxWorkers', 'מספר עובדים מרבי', { req: true, keep: true }), NUM('area', 'שטח הבנייה לפי ההיתר (מ״ר)', { keep: true, hint: 'מ־15,000 מ״ר חובה למנות מנהל אתר' }),
  ] },
  { key: 'subcontractors', part: 1, no: '1.9', title: 'קבלני משנה', law: 'צו פנקס כללי, תש״ך-1959', subject: 'שם הקבלן', end: 'סיום עבודת הקבלן', signAs: 'חתימת הקבלן', fields: [
    T('work', 'סוג העבודה', { req: true, keep: true }), T('address', 'מען', { keep: true }), T('phone', 'טלפון', { keep: true }), T('responsible', 'שם האחראי', { req: true, keep: true }), DATE('start', 'תחילת העבודה', { req: true, keep: true }),
  ] },
  { key: 'roles', part: 2, no: '2.1–2.8', title: 'בעלי תפקידים ומינויים', law: 'תקנות 2, 5א, 6א, 155, 187', subject: 'שם מלא', people: true, end: 'סיום התפקיד', signAs: 'חתימת בעל התפקיד', fields: [
    SEL('role', 'התפקיד', ROLES, { req: true }), T('idNumber', 'ת״ז', { req: true, keep: true }), T('license', 'מס׳ רישיון או תעודה', { keep: true }), T('address', 'מען', { keep: true }), T('phone', 'טלפון', { keep: true }),
    DATE('expires', 'תוקף ההסמכה'), AREA('notes', 'הערות', { hint: 'למתכנן: תיאור העבודה המתוכננת' }),
  ] },
  { key: 'equip6', part: 3, no: '3.1', title: 'ציוד שנבדק כל 6 חודשים', law: 'תקנה 50; סעיפים 60, 75, 81 לפקודה', subject: 'תיאור הציוד', every: { months: 6 }, end: 'הציוד יצא מהאתר', fields: equipment(['עגורן צריח', 'במת הרמה', 'פיגום ממוכן', 'אביזר הרמה', 'מעלית']), note: 'תסקיר של עגורן צריח מצורף גם לפנקס העגורן.' },
  { key: 'equip14', part: 3, no: '3.2', title: 'מכונות הרמה, כל 14 חודשים', law: 'סעיף 81 לפקודה', subject: 'תיאור הציוד', every: { months: 14 }, end: 'הציוד יצא מהאתר', fields: equipment(['התקן הרמה', 'מלגזה', 'כננת', 'גלגלת', 'עגורן (לא צריח)']) },
  { key: 'equip26', part: 3, no: '3.3', title: 'קולטי אוויר, כל 26 חודשים', law: 'סעיף 116 לפקודה', subject: 'תיאור הקולט', every: { months: 26 }, end: 'הציוד יצא מהאתר', fields: equipment(['קולט אוויר']) },
  { key: 'hoistTower', part: 3, no: '3.4', title: 'מגדל הרמה: בודק מוסמך', law: 'סעיף 81 לפקודה', subject: 'תיאור המגדל', end: 'המגדל פורק', fields: equipment(['מגדל הרמה']), note: 'אחרי ההתקנה ולפני הכנסה לשימוש.' },
  { key: 'electricFirst', part: 3, no: '3.5.1', title: 'מתקן חשמל ארעי, לפני הפעלה', law: 'תקנה 11 לתקנות החשמל (מיתקן ארעי באתר)', subject: 'שם המתקן', end: 'המתקן פורק', signAs: 'חתימת החשמלאי הבודק', fields: [
    T('source', 'סוג ומקור המתח', { req: true, keep: true }), T('place', 'מיקום באתר', { req: true, keep: true }), T('license', 'מס׳ רישיון החשמלאי הבודק', { req: true, keep: true }), NOTES] },
  { key: 'rcdWeek', part: 3, no: '3.5.2', title: 'מפסק מגן: לחצן, כל שבוע', law: 'תקנה 11 לתקנות החשמל', subject: 'מספר או שם מפסק המגן', every: { days: 7 }, end: 'המפסק הוסר', signAs: 'חתימת הבודק', fields: [T('place', 'מיקום הלוח', { keep: true }), NOTES], note: 'מותר גם למי שאינו חשמלאי.' },
  { key: 'rcdQuarter', part: 3, no: '3.5.3', title: 'מפסק מגן: מכשיר, כל 3 חודשים', law: 'תקנה 11 לתקנות החשמל', subject: 'מספר או שם מפסק המגן', every: { months: 3 }, end: 'המפסק הוסר', signAs: 'חתימת החשמלאי', fields: [T('place', 'מיקום הלוח', { keep: true }), T('license', 'מס׳ רישיון החשמלאי', { req: true, keep: true }), NOTES] },
  { key: 'panelYear', part: 3, no: '3.5.4', title: 'לוחות חשמל, כל שנה', law: 'תקנה 11 לתקנות החשמל', subject: 'שם ומספר הלוח', every: { months: 12 }, end: 'הלוח הוסר', signAs: 'חתימת החשמלאי הבודק', fields: [T('place', 'מיקום באתר', { req: true, keep: true }), T('license', 'מס׳ רישיון החשמלאי הבודק', { req: true, keep: true }), NOTES], note: 'התנגדות הבידוד, רציפות הארקה והתנגדות האלקטרודה.' },
  { key: 'excavation', part: 4, no: '4.1', title: 'חפירה, חציבה, מילוי, דיפון', law: 'תקנות 122, 125', subject: 'מספר או שם החפירה', every: { days: 1 }, end: 'העבודה הסתיימה', signAs: 'חתימת מנהל העבודה', fields: [
    SEL('trigger', 'מתי נבדק', DAILY, { req: true, w: 1.5 }), T('work', 'תיאור העבודה', { req: true, keep: true }), T('place', 'מיקום באתר', { req: true, keep: true }), T('height', 'עומק או גובה (מ׳)', { req: true, keep: true, w: 0.8 }),
    T('distance', 'מרחק ממבנה או מדרך', { keep: true }), T('support', 'סוג הגנת הדפנות', { keep: true }), SEL('soil', 'סוג הקרקע', ['סלע', 'אבן מדומה', 'צרורות', 'אדמה', 'חול'], { req: true, keep: true, w: 0.8 }), NOTES] },
  { key: 'scaffold', part: 4, no: '4.2', title: 'פיגומים', law: 'תקנה 20', subject: 'מספר או שם הפיגום', every: { days: 7 }, end: 'הפיגום פורק', signAs: 'חתימת מנהל העבודה', fields: [
    SEL('trigger', 'מתי נבדק', ['אחת ל־7 ימים', 'עם ההתקנה, לפני השימוש', 'אחרי הפסקה של 3 ימים או יותר', 'אחרי הפסקה של יום או יותר בגלל גשם או רוח', 'אחרי שינוי בפיגום'], { req: true, w: 1.5 }),
    T('kind', 'סוג הפיגום', { req: true, keep: true }), T('size', 'מידות (אורך × גובה)', { req: true, keep: true }), T('purpose', 'מטרת הפיגום', { req: true, keep: true }), T('place', 'מיקום באתר', { req: true, keep: true }), NOTES] },
  { key: 'hoistCheck', part: 4, no: '4.3', title: 'מגדלי הרמה, כל 7 ימים', law: 'הטופס הרשמי, סעיף 4.3 (תקנה 152)', subject: 'מספר, שם יצרן', every: { days: 7 }, end: 'המגדל פורק', signAs: 'חתימת מנהל העבודה', fields: [
    SEL('trigger', 'מתי נבדק', ['אחת ל־7 ימים', 'עם ההתקנה, לפני השימוש', 'אחרי שינוי או הגבהה'], { req: true }), T('place', 'מיקום באתר', { req: true, keep: true }), T('height', 'גובה המגדל', { req: true, keep: true }), T('load', 'עומס עבודה בטוח', { req: true, keep: true }), DATE('built', 'תאריך ההקמה', { keep: true }), NOTES] },
  { key: 'formwork', part: 4, no: '4.4', title: 'טפסות, לפני יציקה', law: 'תקנה 84', subject: 'תיאור הטפסה (מטרה, סימן זיהוי)', signAs: 'חתימת מנהל העבודה', fields: [
    T('place', 'מיקום באתר', { req: true }), SEL('kind', 'סוג הטפסה', ['רגילה', 'מתועשת'], { req: true }), SEL('trigger', 'נסיבות הבדיקה', ['לפני יציקה', 'לפני העמסה'], { req: true }), NOTES] },
  { key: 'liftDevice', part: 4, no: '4.5', title: 'התקני הרמה: גלגלת, שלוחה, חבל', law: 'תקנה 172', subject: 'תיאור הציוד', end: 'הציוד הוסר', signAs: 'חתימת מנהל העבודה', fields: [
    SEL('trigger', 'מתי נבדק', ['אחרי ההתקנה', 'לפני תחילת השימוש'], { req: true }), T('place', 'מיקום באתר', { keep: true }), NOTES] },
  { key: 'machineGuard', part: 4, no: '4.6', title: 'גידור חלקים מסוכנים במכונות', law: 'תקנה 142א', subject: 'המכונה', every: { days: 1 }, end: 'המכונה יצאה מהאתר', signAs: 'חתימת מנהל העבודה', fields: [T('place', 'מיקום באתר', { keep: true }), NOTES], note: 'לפחות פעם ביום. נוסף לטופס לפי תיקון תשפ״ו.' },
  { key: 'scaffoldDefect', part: 4, no: '4.7', title: 'רכיב פיגום שנפסל ותיקון פיגום ממוכן', law: 'תקנות 19(ב), 52(ב)', subject: 'הרכיב או הפיגום', signAs: 'חתימת מנהל העבודה', fields: [
    SEL('kind', 'מה נרשם', ['רכיב נפסל והורחק', 'תיקון פגם בפיגום ממוכן'], { req: true }), AREA('notes', 'הפגם, ההוראה או התיקון', { req: true })] },
  { key: 'siteControl', part: 4, no: '4.8', title: 'בקרת מנהל האתר, כל 30 יום', law: 'תיקון תשפ״ו: חובות מנהל האתר', every: { days: 30 }, signAs: 'חתימת מנהל האתר או מנהל העבודה', fields: [
    YES('resources', 'יש משאבים ומענה לכל הסיכונים בתוכנית הבטיחות', { req: true, w: 1.3 }), YES('plans', 'כל התוכניות ההנדסיות הנדרשות נמצאות באתר', { req: true, w: 1.3 }), YES('trained', 'כל העובדים עברו הדרכת בטיחות', { req: true, w: 1.3 }), AREA('notes', 'ממצאים ומה דווח למבצע הבנייה', { req: true })], note: 'באתר בלי מנהל אתר, הבקרה באחריות מנהל העבודה.' },
  { key: 'inspector', part: 5, no: '5', title: 'הערות מפקח עבודה', law: 'חוק ארגון הפיקוח על העבודה, סעיף 3', subject: 'הנושא', signAs: 'חתימת המפקח', fields: [T('name', 'שם המפקח', { req: true }), AREA('notes', 'הערות המפקח', { req: true })], note: 'אפשר לצרף צילום של צו או דוח.' },
  { key: 'tester', part: 6, no: '6', title: 'הערות בודק מוסמך', law: 'תקנות 50, 51', subject: 'הציוד שנבדק', signAs: 'חתימת הבודק המוסמך', fields: [T('license', 'מס׳ רישיון הבודק', { req: true }), AREA('notes', 'הערות הבודק', { req: true })] },
  { key: 'accident', part: 7, no: '7.1', title: 'תאונות עבודה', law: 'פקודת התאונות ומחלות משלח יד (הודעה), 1945', subject: 'שם הנפגע', people: true, signAs: 'חתימת הרושם', fields: [
    T('time', 'שעה', { req: true, type: 'time', w: 0.6 }), T('idNumber', 'ת״ז', { req: true }), T('birthYear', 'שנת לידה', { w: 0.6 }), T('address', 'כתובת'), T('job', 'מקצוע', { req: true }), T('place', 'מקום התאונה', { req: true }),
    AREA('notes', 'נסיבות התאונה', { req: true }), T('injury', 'מהות הפגיעה', { req: true }), NUM('absence', 'ימי היעדרות')],
    note: `תאונה עם היעדרות של 3 ימים או יותר: חובה להודיע למפקח העבודה האזורי. אשפוז, סכנת חיים או מוות: להודיע מיד גם בטלפון, ובמוות או סכנת חיים גם למשטרה. ${REPORT}` },
  { key: 'danger', part: 7, no: '7.2', title: 'מקרים מסוכנים', law: 'סעיף 4 לפקודת התאונות ומחלות משלח יד', subject: 'המקום באתר', signAs: 'חתימת הרושם', fields: [
    T('time', 'שעה', { req: true, type: 'time', w: 0.6 }),
    SEL('kind', 'סוג המקרה', ['התמוטטות פיגום (מעל 2 מ׳)', 'התמוטטות תבנית ליציקה (מעל 2 מ׳)', 'קריסה או התמוטטות של עגורן', 'נפילת עגורן, כננת או גלגלת', 'ניתוק כבל, חבל או שרשרת בהרמה', 'קלקול במנגנון עגורן, כננת או גלגלת', 'מעלית: נפילה, ניתוק או קלקול', 'התפוצצות או שריפה', 'התפוצצות קולט גז או דוד קיטור', 'התבקעות אבן משחזת, גלגל או מיכל', 'אירוע אחר (כמעט ונפגע)'], { req: true, w: 1.6 }), AREA('notes', 'תיאור המקרה', { req: true })],
    note: `המקרים ברשימה (חוץ מ"אירוע אחר") חייבים בהודעה גם כשאף אחד לא נפגע. ${REPORT}` },
  { key: 'disease', part: 7, no: '7.3', title: 'מחלות מקצוע', law: 'פקודת התאונות ומחלות משלח יד (הודעה), 1945', subject: 'שם העובד', people: true, signAs: 'חתימת הרושם', fields: [
    T('idNumber', 'ת״ז', { req: true }), T('address', 'מען קבוע'), SEL('sex', 'מין', ['זכר', 'נקבה'], { w: 0.6 }), NUM('age', 'גיל'), T('job', 'מקצוע', { req: true }), AREA('notes', 'המחלה המשוערת', { req: true }), DATE('sentOn', 'נשלחה הודעה למפקח ב־')], note: REPORT },
  { key: 'attach', part: 8, no: '8', title: 'מסמכים שצמודים לפנקס', law: 'תקנה 2(ט) והטופס הרשמי, סעיף 8.1', subject: 'שם המסמך', end: 'המסמך כבר לא בתוקף', fields: [SEL('docType', 'סוג המסמך', DOC_TYPES, { req: true, w: 2 }), DATE('expires', 'בתוקף עד'), AREA('notes', 'הערות')] },
  { key: 'training', part: 9, no: '9.1', title: 'הדרכות עובדים', law: 'תקנות מסירת מידע והדרכת עובדים, תשנ״ט-1999', subject: 'שם העובד', people: true, signAs: 'חתימת העובד', fields: [
    T('idNumber', 'ת״ז או דרכון', { req: true }), T('topic', 'נושא ההדרכה', { req: true, keepLast: true, w: 1.5 }), T('instructor', 'שם המדריך או המוסד', { req: true, keepLast: true }), T('duration', 'משך ההדרכה', { req: true, keepLast: true }), T('place', 'מקום ההדרכה', { req: true, keepLast: true })],
    note: 'הדרכת הבטיחות שנחתמת בכרטיס העובד נכנסת לפנקס לבד. כאן רושמים הדרכות נוספות.' },
  { key: 'heights', part: 9, no: '9.2', title: 'הסמכות לעבודה בגובה', law: 'תקנה 5 לתקנות עבודה בגובה, תשס״ז-2007', subject: 'שם העובד', people: true, end: 'העובד עזב', fields: [
    T('idNumber', 'ת״ז או דרכון', { req: true, keep: true }), { k: 'kinds', label: 'סוגי העבודה בגובה', type: 'multi', req: true, keep: true, w: 2.4, opts: ['על סולמות', 'מתוך סלים להרמת אדם', 'בימות הרמה מתרוממות ופיגומים ממוכנים', 'בתוך מקום מוקף', 'מעל פיגומים נייחים', 'מעל גגות', 'מעל מבנה קונסטרוקציה'] }, DATE('expires', 'תאריך חידוש', { req: true })], note: 'כדאי לצרף את האישור החתום של המדריך.' },
];
export const SECTION = Object.fromEntries(SECTIONS.map((s) => [s.key, s]));

const NO_STATUS = new Set(['identity', 'subcontractors', 'roles', 'scaffoldDefect', 'siteControl', 'inspector', 'tester', 'accident', 'danger', 'disease', 'attach', 'training', 'heights']);
const NO_SIGN = new Set(['equip6', 'equip14', 'equip26', 'hoistTower', 'attach', 'heights']);
const SIGN_OPTIONAL = new Set(['roles', 'inspector']);
/** מה הטופס מבקש בכל סעיף. הבדיקות מוודאות שזה תואם לכללים בשרת. */
export const needs = (key) => ({ status: !NO_STATUS.has(key), sign: !NO_SIGN.has(key) && !SIGN_OPTIONAL.has(key), signShown: !NO_SIGN.has(key), file: key === 'attach' });

export function addMonths(ymd, n) {
  const [y, m, d] = ymd.split('-').map(Number);
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + n, Math.min(d, last))).toISOString().slice(0, 10);
}
const addDays = (ymd, n) => new Date(Date.parse(ymd + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const dmy = (ymd) => ymd.split('-').reverse().join('.');

/** עד מתי צריך לבדוק שוב. מועד שרשם הבודק נחשב רק אם הוא מוקדם מהמועד בתקנות. */
export function nextCheck(entry) {
  const s = SECTION[entry.section];
  if (!s || !s.every) return '';
  const max = s.every.days ? addDays(entry.date, s.every.days) : addMonths(entry.date, s.every.months);
  const own = entry.data && entry.data.next;
  return own && own < max ? own : max;
}

/** המצב של פריט לפי הרישום האחרון שלו: { color, text }, או null כשאין מה להציג. */
export function entryState(entry, today) {
  const s = SECTION[entry.section];
  if (!s || entry.voidedAt) return null;
  if (entry.endedOn) return { color: '', text: `הסתיים ב־${dmy(entry.endedOn)}` };
  if (entry.status === 3 && s.key !== 'formwork') return { color: 'red', text: STATUS[3].label };
  if (entry.status === 2 && s.key !== 'formwork') return { color: 'red', text: STATUS[2].label };
  const next = nextCheck(entry);
  if (next) {
    if (s.every.days === 1) return entry.date < today ? { color: 'yellow', text: 'צריך לבדוק היום, לפני תחילת העבודה' } : { color: 'green', text: 'נבדק היום' };
    if (next < today) return { color: 'red', text: `עבר מועד הבדיקה (${dmy(next)})` };
    if (next <= addDays(today, s.every.days ? 1 : 30)) return { color: 'yellow', text: `צריך לבדוק עד ${dmy(next)}` };
    return { color: 'green', text: `הבדיקה הבאה עד ${dmy(next)}` };
  }
  const exp = entry.data && entry.data.expires;
  if (exp) {
    if (exp < today) return { color: 'red', text: `פג תוקף ב־${dmy(exp)}` };
    return exp <= addDays(today, 30) ? { color: 'yellow', text: `בתוקף עד ${dmy(exp)}` } : { color: 'green', text: `בתוקף עד ${dmy(exp)}` };
  }
  return null;
}

/** רישומים שחייבים להיות בכל אתר. מחזיר את מה שעוד חסר. */
export function missingItems(latest) {
  const live = latest.filter((e) => !e.endedOn);
  const has = (section, test = () => true) => live.some((e) => e.section === section && test(e));
  const role = (r) => ({ section: 'roles', preset: { role: r }, text: `חסר מינוי: ${r}`, ok: has('roles', (e) => e.data.role === r) });
  const area = Number((live.find((e) => e.section === 'identity') || { data: {} }).data.area);
  return [
    { section: 'identity', text: 'חסרים פרטי היזם, המבצע והאתר', ok: has('identity') },
    role('מנהל עבודה'),
    ...(area >= 15000 ? [role('מנהל אתר')] : []),
    role('בקר בטיחות'),
    role('ממונה על ארגז עזרה ראשונה'),
    { section: 'attach', preset: { docType: DOC_TYPES[0] }, text: 'חסרה תוכנית בטיחות מאושרת', ok: has('attach', (e) => e.data.docType === DOC_TYPES[0]) },
    { section: 'siteControl', text: 'עוד לא נרשמה בקרה חודשית', ok: has('siteControl') },
  ].filter((x) => !x.ok);
}

/** מה דורש טיפול עכשיו, מהדחוף לפחות דחוף. */
export function dueItems(latest, today) {
  const rank = { red: 0, yellow: 1 };
  return latest.map((e) => ({ entry: e, section: e.section, state: entryState(e, today) }))
    .filter((x) => x.state && x.state.color in rank)
    .sort((a, b) => rank[a.state.color] - rank[b.state.color]);
}
