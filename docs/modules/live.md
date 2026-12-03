# Live updates (websockets)

One websocket per open app tells it, the moment something happens, that it should read again.
Server: `apps/api/src/live/live.ts` (`LiveHub`, `LiveGateway`, `LiveModule`). Web: `lib/live.ts`.

## What travels

Only "this changed", never content:

| Event | Sent to | When |
|---|---|---|
| `{type: 'chat', conversationId}` | the other member, and the sender's other devices | a message sent, a message unsent, a chat read by the other member (only when something of theirs was unread) |
| `{type: 'activity'}` | the recipient | every `notify()` (likes, comments, requests, messages, …), whether or not a push is sent |
| `{type: 'ready'}` | the socket itself | after it proved itself |

The app then reads through the normal routes (`sync`, the inbox, the bell), so every access rule
still applies and nothing private is on the socket. A page's events reach its managers.

## Connection

- `wss://<API host>/api/live`, in the apps and on the website alike: the website reaches the API
  through Vercel's `/api` rewrite, which cannot carry a websocket, so the socket goes to the API's
  own address (`externalApiUrl()`; `NEXT_PUBLIC_API_PUBLIC_URL`, allowed in `connect-src`).
- The first message is `{type: 'auth', token}` with an access token (never in the address, which
  reaches logs), within 5 s. It is checked as a request is: an access token, its sign-in live, never
  the phone's background-sync token (`scope: 'outbox'`). Origins: the web app's and the apps', or
  none. At most 10 sockets an account.
- Ping every 30 s (a socket that does not answer is dropped); sign-ins re-checked every 5 minutes
  (a signed-out one is closed with 4001).
- The app connects while visible and signed in, closes when hidden (push covers that), reconnects
  after 1, 2, 4 … 30 s, and on reconnecting asks every screen to read again once (`resync`).

## What it replaced

Nothing depends on the socket being up. While it is: an open chat syncs on its event and every
10 s (that sync is also the "viewing" signal, which must be under 15 s old to hold back a
notification), the inbox and the unread badge every 60 s. While it is down: as before (3 s and
15 s).

## Several servers

The fan-out is in memory, which is right for one API instance. A second instance needs a shared
channel (Redis pub/sub, or MongoDB change streams on a paid Atlas tier) so an event raised on one
reaches sockets on the other.
