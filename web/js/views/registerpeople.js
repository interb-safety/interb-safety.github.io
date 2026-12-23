import { quick } from '../live.js';

/** עובדי הפרויקט להשלמה אוטומטית של שם ות"ז. בלי קליטה פשוט אין הצעות. */
export async function peekWorkers(projectId) {
  try {
    return (await quick('listRecords', { kind: 'workers', projectId })).records || [];
  } catch {
    return [];
  }
}
