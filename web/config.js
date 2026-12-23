// הגדרות חיבור לשרת. אחרי פרסום ה-Web App ב-Apps Script מדביקים כאן את הכתובת (ראו SETUP.md).
export const CONFIG = {
  apiUrl: 'https://script.google.com/macros/s/AKfycbzolwskv72Kf5WbZnl916uZeyV-quVY632DN6NNa_z1MOT2KYPIJmRrUkQPw8lIHN3LMA/exec',

  // תמונות נשמרות ב-Google Drive ומשותפות בקישור. כך הדפדפן מציג אותן:
  photoUrl: (id, w = 1200) => 'https://drive.google.com/thumbnail?id=' + encodeURIComponent(id) + '&sz=w' + w,
  photoFallbackUrl: (id, w = 1200) => 'https://lh3.googleusercontent.com/d/' + encodeURIComponent(id) + '=w' + w,
  fileUrl: (id) => 'https://drive.google.com/file/d/' + encodeURIComponent(id) + '/view',
};
