import { File, Paths } from 'expo-file-system';

/**
 * Tiny persisted flag so Ollie's spoken daily brief auto-plays once per Proof Day
 * (keyed by the IST date / proof date) and stays replayable on demand.
 * Best-effort: any filesystem error just means the brief may play again.
 */

const STORE_FILE = 'elo-ollie-brief.json';

interface BriefStoreShape {
  playedDay?: string;
}

function storeFile(): File {
  return new File(Paths.document, STORE_FILE);
}

export async function hasPlayedBrief(dayKey: string): Promise<boolean> {
  try {
    const file = storeFile();
    if (!file.exists) return false;
    const data = JSON.parse(await file.text()) as BriefStoreShape | null;
    return data?.playedDay === dayKey;
  } catch {
    return false;
  }
}

export async function markBriefPlayed(dayKey: string): Promise<void> {
  try {
    const file = storeFile();
    if (!file.exists) file.create({ overwrite: true, intermediates: true });
    await file.write(JSON.stringify({ playedDay: dayKey } satisfies BriefStoreShape));
  } catch {
    // best-effort only
  }
}
