import { redirect } from 'next/navigation';
import RecorderScreen from '@/components/recorder/RecorderScreen';
import {
  EVENT_ORDER,
  type EventType,
  type ProofMode,
} from '@/lib/contracts';
import { fixtureToday } from '@/lib/fixtures';

export const dynamic = 'force-dynamic';

interface RecordPageProps {
  searchParams: Promise<{
    checkinId?: string;
    mode?: string;
    preview?: string;
    event?: string;
  }>;
}

function parseMode(value: string | undefined): ProofMode {
  if (value === 'rescue') return 'rescue';
  if (value === 'bonus') return 'bonus';
  return 'full';
}

function isEventType(value: string | undefined): value is EventType {
  return typeof value === 'string' && (EVENT_ORDER as readonly string[]).includes(value);
}

/**
 * Recorder route (`/app/today/record`).
 *
 * - Real flow: `?checkinId=…&mode=full|rescue|bonus` renders the working
 *   recorder; the screen fetches today's event + plan from `/api/app/bootstrap`.
 * - Preview scaffold (development only): `?preview=1` renders the fixture
 *   event with sending disabled.
 * - Production Day 0 without a check-in redirects back to Today.
 */
export default async function RecordPage({ searchParams }: RecordPageProps) {
  const params = await searchParams;
  const isDev = process.env.NODE_ENV !== 'production';
  const checkinId =
    typeof params.checkinId === 'string' && params.checkinId.trim().length > 0
      ? params.checkinId.trim()
      : null;
  const mode = parseMode(params.mode);

  if (checkinId) {
    return <RecorderScreen event={null} mode={mode} checkinId={checkinId} preview={false} />;
  }

  if (!isDev || params.preview !== '1') {
    redirect('/app/today');
  }

  const previewEvent = isEventType(params.event) ? params.event : fixtureToday.event;

  return (
    <RecorderScreen
      event={previewEvent}
      mode={mode}
      checkinId={null}
      preview
    />
  );
}
