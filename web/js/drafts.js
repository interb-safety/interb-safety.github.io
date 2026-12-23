// "תיבת יציאה": פוסטים שלא נשלחו (אין קליטה) נשמרים במכשיר עד שליחה מוצלחת.
import { api, ApiError } from './api.js';
import { blobToBase64 } from './image.js';

const DB = 'interb-safety';
const STORE = 'drafts';
const memory = new Map(); // גיבוי אם IndexedDB חסום (מצב פרטי)

function openDb() {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) return reject(new Error('no idb'));
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function withStore(mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const result = fn(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(result && 'result' in result ? result.result : undefined);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('aborted'));
  });
}

/** מזהה שהמכשיר יוצר לפוסט (12 תווים, מתחיל באות), כדי ששליחה חוזרת לא תיצור כפילות. */
export function newClientId() {
  const a = new Uint8Array(6);
  crypto.getRandomValues(a);
  return ('c' + Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('')).slice(0, 12);
}

/** שומר טיוטה. מחזיר true אם נשמרה במכשיר (שורדת סגירה), false אם רק בזיכרון (מצב פרטי). */
export async function saveDraft(d) {
  try {
    await withStore('readwrite', (s) => s.put(d));
    memory.delete(d.id);
    return true;
  } catch {
    memory.set(d.id, d);
    return false;
  }
}

export async function deleteDraft(id) {
  memory.delete(id);
  try {
    await withStore('readwrite', (s) => s.delete(id));
  } catch {
    /* אין IndexedDB */
  }
}

export async function listDrafts(projectId) {
  let all = [];
  try {
    all = (await withStore('readonly', (s) => s.getAll())) || [];
  } catch {
    all = [];
  }
  all = all.concat([...memory.values()].filter((m) => !all.some((a) => a.id === m.id)));
  return all.filter((d) => d.projectId === projectId).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

/** שגיאה שכדאי לנסות שוב (קליטה/שרת זמני) — לעומת שגיאת תוכן שצריך לתקן. */
export function isRetryable(err) {
  return !(err instanceof ApiError) || ['NETWORK', 'ERROR'].includes(err.code);
}

/** שולח טיוטה: מעלה תמונות שעוד לא עלו, ואז יוצר את הפוסט. מעדכן את הטיוטה תוך כדי, כדי לא להעלות פעמיים. */
export async function sendDraft(draft, onProgress = () => {}) {
  const total = draft.photos.length;
  for (let i = 0; i < total; i++) {
    const ph = draft.photos[i];
    if (ph.fileId) continue;
    onProgress(`מעלה תמונה ${i + 1} מתוך ${total}…`);
    const { fileId } = await api('uploadPhoto', { projectId: draft.projectId, base64: await blobToBase64(ph.blob), mime: 'image/jpeg' });
    ph.fileId = fileId;
    ph.blob = null;
  }
  onProgress('שומר…');
  return api('createPost', {
    ...draft.payload,
    projectId: draft.projectId,
    type: draft.type,
    clientId: draft.id,
    photoIds: draft.photos.map((p) => p.fileId),
  });
}
