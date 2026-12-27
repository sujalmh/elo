import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { getRemindersIcs } from '@/api/endpoints';

/**
 * Downloads the server-generated recurring practice reminder (.ics) for the active skill plan,
 * writes it to the cache directory and opens the OS share sheet so the learner can hand it to
 * their calendar app. Throws an ApiError (404 when no plan yet) or a friendly Error otherwise.
 */
export async function shareReminderIcs(): Promise<void> {
  const { text, filename } = await getRemindersIcs();
  if (!text || !text.includes('BEGIN:VCALENDAR')) {
    throw new Error("Elo couldn't build your reminder just now. Please try again.");
  }
  const available = await Sharing.isAvailableAsync();
  if (!available) {
    throw new Error("Sharing isn't available on this device right now.");
  }
  const safeName = filename && /^[\w.-]+\.ics$/i.test(filename) ? filename : 'elo-reminder.ics';
  const file = new File(Paths.cache, safeName);
  if (!file.exists) {
    file.create({ overwrite: true, intermediates: true });
  }
  await file.write(text);
  await Sharing.shareAsync(file.uri, {
    mimeType: 'text/calendar',
    UTI: 'public.calendar-event',
    dialogTitle: 'Add practice reminder to calendar',
  });
}
