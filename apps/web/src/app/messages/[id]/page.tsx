'use client';
import { usePathParam } from '../../../lib/path-param';
import { AppShell } from '../../../components/app-shell';
import { Conversation, DeskChatBackdrop, Inbox } from '../../../components/messages';

export default function ConversationPage() {
  const id = usePathParam('id', 1);
  return (
    <AppShell>
      {/* LP-265: at desktop width the chats stay beside the open one. */}
      <div className="hidden desk:block">
        <Inbox pane />
      </div>
      <DeskChatBackdrop />
      <Conversation key={id} id={id} />
    </AppShell>
  );
}
