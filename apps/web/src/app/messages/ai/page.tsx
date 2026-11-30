'use client';
import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { AppShell } from '../../../components/app-shell';
import { AiConversation } from '../../../components/ai-chat';

function WithDraft() {
  // LP-61: "Ask in chat" from the meal guess opens here with what the AI saw as a draft.
  const draft = useSearchParams().get('draft') ?? undefined;
  return <AiConversation draft={draft?.slice(0, 1500)} />;
}

export default function AiChatPage() {
  return (
    <AppShell>
      <Suspense>
        <WithDraft />
      </Suspense>
    </AppShell>
  );
}
