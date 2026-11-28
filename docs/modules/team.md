# Team board (spec 049)

The app's own development, tracked in the app. Only the developer (`DEVELOPER_USER_ID`) and
accounts whose `users.cohort` is `team` reach it (`AccessService.isTeam()` / `requireTeam()`).
The team group gets every feature the developer gets (`resolveFeatureAccess('team')`), and the
team's screens: Menu → Tasks, Roadmap, Errors, Sync health. Moderation, people, feature access,
Numbers, themes and Team integrations stay the developer's.

## Board

- Statuses `todo → inProgress → toTest → testing → done`; kinds `feature | bug | test | chore`.
- A task is `LP-<number>` (`team_counters`). Epics (`team_epics`) have a stable `key`.
- A bug found while testing a task names it (`foundInId`); the task lists its bugs.
- `context` on a bug: path, viewport, theme, user agent, installed or not. Nothing from the account.
- On an empty board the epics and 30 test tasks (`team/team-seed.ts`) are created, at boot and on
  the first board read (single-flight), as status `toTest`, kind `test`.

## Work, CI and deploys

`team_commits` holds one row per commit sha: `message`, `taskNumbers` (every `LP-<n>` in it), `ci`
(GitHub Actions: pending/success/failure, a failure sticks across workflows), `web` (Vercel's
production deployment status through GitHub: building/ready/failed) and `api` (Render: building/
live/failed). The webhook (`POST /api/team/github`) needs the events Pushes, Workflow runs and
Deployment statuses, content type JSON and the secret from Menu → Team integrations. Render is
polled every two minutes (`@Cron`) once a key and service are chosen there.

## Assistants

The connector (`docs/modules/mcp.md`) carries `list_team_board`, `get_team_task`,
`create_team_task`, `update_team_task`, `comment_on_team_task` and `create_team_epic` for team members; the board also has a **+ Epic** chip. An assistant
working on the app creates a task for its work, names `LP-<n>` in its commits, moves it to `toTest`
with what to check, and comments with details.

## Roadmap

`RoadmapStep.epic` names an epic key; `GET /api/roadmap` adds `progress` (total, done, testing,
in progress) from the board on every read.
