# @qodalis/console-module-tasks

The Tasks page of Qodalis Console (the web interface of a Qodalis server), a [Console extension](../../docs/extensions.md)
built with the kit. The servers' tasks plugins (Node `@qodalis/cli-server-plugin-tasks`, Python
`qodalis-cli-server-plugin-tasks`, .NET `Qodalis.Cli.Plugin.Tasks`) embed its build and register it (id `tasks`, group
`operations`, order 25, permission `tasks:use`). The contract between the page and the plugins is
`web-cli/docs/superpowers/specs/2026-12-26-tasks-plugin-design.md` (the API under `/api/v1/qcli/tasks`, section 6).

Routes below the page (`/x/tasks`):

- `/` **My work**: the items of `GET /my-work` grouped by kind (the kinds of the tasks plugin and of the plugins that
  register a provider) with their counts; "Mark as read" clears the mentions (`POST /my-work/mentions/read` with
  `{ all: true }`); a provider that did not answer is named in a quiet note. The count on the tab is `GET /my-work/count`.
- `/board?project=KEY` **Board**: a column per status with its count, cards (reference, title, priority, assignees, labels,
  due date in relative words, subtask count). Cards are dragged between and inside columns with the pointer, by touch or
  with the keyboard (Space lifts, arrows move, Space drops, Escape cancels), or moved from the card's menu, "Move to…",
  with a status and a position. A move shows at once and is undone with a notice when the server refuses it (409, 404).
  "Load more" per column, a quick add at the top of a column, live updates from the `task:*` events (a card is read again
  by its reference; nothing is replaced while a card is lifted).
- `/list` **List**: every filter of `GET /tasks` (`project`, `status`, `category`, `assignee`, `reporter`, `label`,
  `priority`, `due`, `q`), the sort and the pager live in the URL; rows are selected for a bulk change whose answer is
  shown for each task.
- `/projects`, `/projects/KEY` **Projects**: the list, and per project the settings: general (name, description, private,
  archive, delete), members (people and groups with a role), statuses (drag or arrows to reorder, category, delete with
  "move its tasks to"), labels.
- `?task=KEY-12` on any tab: the **task drawer** (a full-screen sheet on a phone): title and description edited in place
  (markdown, `@` mentions from `GET /people`), fields, subtasks, comments, history, watch, delete, the link to the flow
  that created the task.

What an account sees follows its role in the project (`viewer`, `member`, `admin`): nothing to change for a viewer, no
delete or settings for a member. An account without `tasks:use` gets the no-access state.

```bash
npm run build -w @qodalis/console-module-tasks   # modules/tasks/dist/extension.js and extension.css
npx vitest run modules/tasks
```
