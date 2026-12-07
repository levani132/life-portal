'use client';
import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { AppShell } from '../../../components/app-shell';
import { AiConversation } from '../../../components/ai-chat';
import { DeskChatBackdrop, Inbox } from '../../../components/messages';

function WithDraft() {
  // LP-61: "Ask in chat" from the meal guess opens here with what the AI saw as a draft.
  const params = useSearchParams();
  const draft = params.get('draft') ?? undefined;
  // LP-102: …or, when the photo was kept as a scan, with the photo and what the AI saw in the chat.
  const scan = params.get('scan') ?? undefined;
  return <AiConversation draft={draft?.slice(0, 1500)} scan={scan && /^[0-9a-f]{24}$/.test(scan) ? scan : undefined} />;
}

export default function AiChatPage() {
  return (
    <AppShell>
      {/* LP-265: at desktop width the chats stay beside the coach. */}
      <div className="hidden desk:block">
        <Inbox pane />
      </div>
      <DeskChatBackdrop />
      <Suspense>
        <WithDraft />
      </Suspense>
    </AppShell>
  );
}
