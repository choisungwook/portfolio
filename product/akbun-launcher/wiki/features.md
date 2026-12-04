# Feature map

What a user can see and act on, by the name this wiki uses for it. Selectors are from `workspace/src/index.html`; rows are rendered by `workspace/src/app.js`.

| Name | Selector | What it does |
|---|---|---|
| Search bar | `#bar` | The always visible strip with the icon and the input |
| Query | `#query` | Typing rebuilds the rows. Arrow keys move the selection, Enter runs it, Cmd/Ctrl+Enter reveals a file, Escape clears, leaves a mode, then hides. The placeholder names the mode |
| Result list | `#results` | The rows. Hidden when empty, so the window is only the bar |
| Row | `#results li` | One result. `.name`, optional `.sub`, and a `.kind` tag. Hover selects, click runs |
| Math row | `.kind` = Math | Calculator result. Enter copies it |
| App row | `.kind` = App | An installed app. Enter opens it |
| Project row | `.kind` = Project | A VS Code project saved with the Project Manager extension. Enter opens it in VS Code |
| Provider rows | `.kind` = the provider's kind | An item printed by a provider in providers.json. Enter opens its URL or path |
| File and Folder rows | `.kind` = File, Folder | A name match under home. Enter opens, Cmd/Ctrl+Enter reveals |
| Snippet row | `.kind` = Snippet | A snippet found by name. Enter copies its text |
| Window row | `.kind` = Window | Left, Right, Top, Bottom Half, Maximize Window, Center Window |
| Command row | `.kind` = Command | Clipboard History, Clear Clipboard History, Open Snippets File, Open Providers File, Check for Updates…, Launch at Login, Open Settings File, Quit akbun-launcher |
| Clipboard mode | `.kind` = Clip | Entered from Clipboard History. Every row is a copied text, filtered by the query; Enter copies it back |
| Web row | `.kind` = Web | Always last. Searches the web for the query |

Row order in the main mode: Math, up to six Apps, up to six Project and provider rows, up to six Files and Folders, up to three Snippets, up to four Commands and Window rows, Web. The window shows nine rows; the list scrolls past that.

## Checking the page

`workspace/src` runs from a static server. Without Tauri the page uses sample apps, a sample project, a sample file, a snippet and two clipboard entries, and every action is a no-op, which is enough to check layout, ranking and keys.

Serve the page locally:

```bash
python3 -m http.server 4390 --directory product/akbun-launcher/workspace/src
```

The window itself (position, focus, hide on blur, shortcut) only exists in the app; check it with `npm start`.
