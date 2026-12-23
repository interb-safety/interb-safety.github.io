// מראה: אוטומטי (לפי הטלפון), בהיר או כהה. נשמר במכשיר.
const KEY = 'sib.theme';
const BAR = { light: '#F2F2F7', dark: '#000000' };

export function getTheme() {
  try {
    const t = localStorage.getItem(KEY);
    return t === 'dark' || t === 'light' ? t : 'auto';
  } catch {
    return 'auto';
  }
}

/** צבע סרגל המערכת (theme-color) לפי המראה שנבחר; באוטומטי — לפי media של כל תגית. */
function syncThemeColor(t) {
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => {
    const media = m.getAttribute('media') || '';
    const own = media.includes('dark') ? BAR.dark : BAR.light;
    m.setAttribute('content', t === 'auto' ? own : BAR[t]);
  });
}

export function setTheme(t) {
  try {
    if (t === 'auto') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, t);
  } catch {
    /* אחסון חסום — המראה יחול רק עד שהאפליקציה תיסגר */
  }
  if (t === 'auto') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = t;
  syncThemeColor(t);
}
