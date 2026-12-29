import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { PAGES, type ProofQuestionResponse } from '@/lib/contracts';
import { getSessionUserId } from '@/lib/authz';
import { fixtureReceiptRiyaDay2 } from '@/lib/fixtures';
import { OllieAnswerScreen } from '@/components/ollie/OllieAnswerScreen';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Ollie asks | Elo',
  description: "Answer Ollie's one follow-up question about today's proof, by voice or by typing.",
};

interface OllieAskPageProps {
  params: Promise<{ proofId: string }>;
  searchParams: Promise<{ preview?: string }>;
}

/** Dev-only fixture question built from Riya's Day-2 proof. */
function buildPreviewQuestion(): ProofQuestionResponse {
  const base = fixtureReceiptRiyaDay2.proof;
  const questionText = 'You said your pinky drags on the C change. What did you try next?';
  return {
    proof: {
      ...base,
      status: 'awaiting_answer',
      proofScore: null,
      capped: false,
      checks: null,
      grid: null,
      scoredAt: null,
    },
    question: {
      text: questionText,
      textNative: questionText,
      audioUrl: null,
      languageCode: 'en-IN',
    },
    next: { answerPath: PAGES.receipt(base.id) },
  };
}

/**
 * Ollie asks screen (`/app/today/ollie/[proofId]`).
 * Real: session → loads the question from GET /api/proofs/:id/question and
 * answers via POST /api/proofs/:id/answer in the client screen.
 * Dev preview: `?preview=1` renders the Riya Day-2 fixture question.
 */
export default async function OllieAskPage({ params, searchParams }: OllieAskPageProps) {
  const { proofId } = await params;
  const search = await searchParams;

  if (process.env.NODE_ENV !== 'production' && search.preview === '1') {
    const fixtureProofId = fixtureReceiptRiyaDay2.proof.id;
    return (
      <OllieAnswerScreen
        proofId={fixtureProofId}
        preview
        initialQuestion={buildPreviewQuestion()}
        skillName="Guitar"
      />
    );
  }

  const userId = await getSessionUserId();
  if (!userId) redirect(PAGES.landing);

  return <OllieAnswerScreen proofId={proofId} preview={false} />;
}
