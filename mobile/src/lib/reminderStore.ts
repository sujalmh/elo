import { File, Paths } from 'expo-file-system';

/**
 * Tiny persisted flag for dismissing Today's "Time to practise" reminder once per Proof Day.
 * Best-effort: any filesystem error just means the banner may show again after a restart.
 */

const STORE_FILE = 'elo-reminder-dismissed.json';

interface ReminderStoreShape {
  dismissedDay?: string;
}

function storeFile(): File {
  return new File(Paths.document, STORE_FILE);
}

export async function hasDismissedReminder(dayKey: string): Promise<boolean> {
  try {
    const file = storeFile();
    if (!file.exists) return false;
    const data = JSON.parse(await file.text()) as ReminderStoreShape | null;
    return data?.dismissedDay === dayKey;
  } catch {
    return false;
  }
}

export async function markReminderDismissed(dayKey: string): Promise<void> {
  try {
    const file = storeFile();
    if (!file.exists) file.create({ overwrite: true, intermediates: true });
    await file.write(JSON.stringify({ dismissedDay: dayKey } satisfies ReminderStoreShape));
  } catch {
    // best-effort only
  }
}
