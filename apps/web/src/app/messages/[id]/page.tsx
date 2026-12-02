'use client';
import { usePathParam } from '../../../lib/path-param';
import { AppShell } from '../../../components/app-shell';
import { Conversation } from '../../../components/messages';

export default function ConversationPage() {
  const id = usePathParam('id', 1);
  return (
    <AppShell>
      <Conversation key={id} id={id} />
    </AppShell>
  );
}
