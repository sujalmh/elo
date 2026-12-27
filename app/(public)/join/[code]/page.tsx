import { getSessionUserId } from '@/lib/authz';
import { isAppError } from '@/lib/domain/errors';
import { getAppGate } from '@/lib/services/bootstrap';
import { getInvitePreview } from '@/lib/services/crews';
import type { InvitePreviewResponse } from '@/lib/contracts';
import { JoinCrew } from '@/components/join/JoinCrew';
import { InviteMissing } from '@/components/join/InviteMissing';

export const dynamic = 'force-dynamic';

/**
 * Public invite landing (`/join/[code]`).
 * Looks up the invite preview server-side; unknown codes render a friendly cream page.
 */
export default async function JoinInvitePage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;

  let preview: InvitePreviewResponse | null = null;
  let missingKind: 'inactive' | 'error' = 'inactive';
  try {
    preview = await getInvitePreview(code);
  } catch (error) {
    const isBadCode =
      isAppError(error) && (error.code === 'invalid_code' || error.code === 'not_found' || error.status === 404);
    missingKind = isBadCode ? 'inactive' : 'error';
    preview = null;
  }

  if (!preview) {
    return <InviteMissing kind={missingKind} />;
  }

  const userId = await getSessionUserId();
  let gate = null;
  if (userId) {
    try {
      gate = await getAppGate(userId);
    } catch {
      gate = null;
    }
  }

  return (
    <JoinCrew
      preview={preview}
      code={preview.code.toUpperCase()}
      signedIn={Boolean(userId)}
      alreadyInCrew={Boolean(gate?.crew)}
      onboarded={Boolean(gate && gate.crew && !gate.needsOnboarding)}
      crewName={gate?.crew?.name ?? null}
    />
  );
}
