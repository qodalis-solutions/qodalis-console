# @qodalis/console-module-ai

The AI assistant of the Qodalis Console: a side panel on every page (`Mod+J`) and the page **Assistant activity** (`/x/ai`) with **History** and **Usage**.

It needs the server plugin `@qodalis/server-plugin-ai` (Python `qodalis-server-plugin-ai`, .NET `Qodalis.Server.Plugin.Ai`). Without it the Console shows the missing-plugin notice.

- The panel streams a turn from `/api/v1/qd/ai/conversations/{id}/events`, asks before a tool runs (edit the arguments, run once, always allow in the conversation, or don't run, with a reason if you like) and after a change tells the page in view to refetch (the pages that follow server events do it by themselves) and shows a page that does not again once, when the turn ends.
- The module registers a panel and keeps its menu entry (the menu ignores `widgets`); `menu: false` would hide it.
- Texts are in the 11 languages of the Console (`src/messages.*.ts`).

```bash
npx vitest run modules/ai --maxWorkers=2
```
