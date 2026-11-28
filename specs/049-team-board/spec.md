# Spec 049: The team's board

Asked by the owner on 2026-11-28: a tester and QA engineer joins; every piece of work is tracked
in the app (not GitHub) and marked as needing a test; the roadmap follows the board.

## Decisions (owner, 2026-11-28)

- **In the app, for the team only.** A new `team` group (Menu → Feature access → an account's
  group) gets every feature the developer has, plus the board, the roadmap, the error log and sync
  health. **Not** moderation (the review queue), people administration, feature access, Numbers,
  themes or the integrations: those stay the developer's.
- **Columns:** To do → In progress → To test → Testing → Done. A failed test goes back with a bug
  linked to it (`foundInId`). Kinds: feature, bug, test, chore. **Epics** group the work by area.
- **About 30 test tasks to start**, each a whole workflow ("do a full workout"), short enough to
  read at once; details are added afterwards as comments. Seeded once, on an empty board.
- **Bugs from anywhere:** Menu → Report a bug, a task's "Report a bug found on this", and shaking
  the phone (switched on per device; iOS asks for motion access). A report carries where it was
  seen (path, screen size, theme, browser, installed or not), never account data.
- **Assistants log work** through the existing connector: `list_team_board`, `get_team_task`,
  `create_team_task`, `update_team_task`, `comment_on_team_task`, for the team only.
- **The roadmap follows the board:** a step names an epic (`epic: 'portal'`) and shows its tasks'
  progress, counted on every read.
- **Commits, CI and deploys:** a commit naming `LP-<n>` is linked to that task. GitHub sends pushes,
  workflow runs (CI) and deployment statuses (Vercel's) to a webhook signed with a secret made in
  Menu → Team integrations. Render is asked every two minutes for its deploys with an API key pasted
  there. Both secrets are sealed (AES-GCM with a key derived from `JWT_SECRET`) and never returned.

## Records

`team_epics`, `team_tasks` (number, title, description, kind, status, epicId, assigneeId,
reporterId, foundInId, context, statusChangedAt), `team_task_comments`, `team_counters`,
`team_commits` (sha, message, url, at, taskNumbers, ci, web, api), `team_settings` (one row).
Deleting an account takes it off tasks as assignee and reporter and deletes its comments.

## Routes (all `/api/team`, team only unless said)

`GET board`, `GET tasks/:ref`, `POST tasks`, `PATCH tasks/:ref`, `DELETE tasks/:ref`,
`POST tasks/:ref/comments`, `POST bugs`, `POST epics`, `PUT epics/:id`, `GET integrations`;
developer only: `POST integrations/github` (a new secret, answered once), `DELETE
integrations/:which`, `PUT integrations/render/key`, `GET integrations/render/services`,
`PUT integrations/render/service`. `POST github` is GitHub's webhook: `@TokenAuth()`, checked by
its HMAC signature against the exact raw body (`rawBody: true` on the Nest app).

## Tested

`integration/team-board.integration.ts` (access, seed, moves, bugs, comments, roadmap progress,
the signed webhook, the connector tools), `e2e/tests/07-team.spec.ts` (the board at phone size,
moving a task, a bug from a task), `portal.spec.ts` (the team's features).
