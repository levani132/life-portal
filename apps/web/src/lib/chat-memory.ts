import type { ChatMessage } from '@life-portal/shared-types';

/**
 * The newest messages of each chat opened in this tab, so opening it again draws them at once
 * (memory only: gone with the tab, and cleared at sign-out). In the app the kept copy on the
 * phone (LP-137) does the same after a restart.
 */
export const shownThisSession = new Map<string, { messages: ChatMessage[]; nextBefore?: string }>();

export function forgetShownChats() {
  shownThisSession.clear();
}
