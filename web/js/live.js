// טעינה מהירה: מציגים מיד את מה שכבר נטען בפעם הקודמת, ומעדכנים מהשרת ברקע.
import { api, peek, writeCount } from './api.js';
import { toast } from './dom.js';

const FRESH_MS = 20000; // נתון שנטען לפני פחות מזה (למשל בטעינה מראש) לא נטען שוב
let lastOfflineToast = 0;

/**
 * מחזיר נתונים לקריאה. אם יש עותק שמור הוא חוזר מיד, והשרת נבדק ברקע:
 * onFresh(data) נקרא רק אם משהו השתנה, ו-onError(e) רק אם הבדיקה ברקע נכשלה.
 */
export async function quick(action, payload, onFresh = () => {}, onError = null) {
  const hit = peek(action, payload);
  if (!hit) return api(action, payload);
  if (Date.now() - hit.at > FRESH_MS) refresh(action, payload, hit.json, onFresh, onError);
  return hit.data;
}

async function refresh(action, payload, oldJson, onFresh, onError) {
  try {
    let data;
    let seen;
    let tries = 0;
    do { // אם שמרו משהו בזמן הבדיקה, התשובה כבר ישנה: שואלים שוב
      seen = writeCount();
      data = await api(action, payload);
    } while (seen !== writeCount() && ++tries < 3);
    if (JSON.stringify(data) !== oldJson) onFresh(data);
  } catch (e) {
    if (e.code === 'AUTH') return;
    if (onError) onError(e);
    if (Date.now() - lastOfflineToast > 30000) {
      lastOfflineToast = Date.now();
      toast('לא הצלחנו לעדכן. מוצגים הנתונים מהפעם הקודמת.', 'error');
    }
  }
}

/** ממלא מראש קריאות שעוד אין להן עותק, אחת אחרי השנייה. שגיאות לא מעניינות כאן. */
export async function prefetch(calls) {
  for (const [action, payload] of calls) {
    if (peek(action, payload)) continue;
    try {
      await api(action, payload);
    } catch {
      return;
    }
  }
}
