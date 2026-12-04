# Knowledge Update Log

## 2026-12-04 (file watcher)

* **Update**: [File search uses its own in-memory index](decisions/2026-12-own-file-index-in-memory.md) now follows changes with a watcher on macOS and Windows; Linux keeps the periodic rebuild.

## 2026-12-04

* **Creation**: [Extra search rows come from providers](decisions/2026-12-providers-as-commands.md).
* **Creation**: Decisions for file search, clipboard history and window moves.
* **Update**: File index waits for the first open and walks breadth first; clipboard history skips password-manager texts; window moves need Automation too.
* **Update**: [App commands live in the search results](decisions/2026-12-commands-in-the-search-box.md) now covers clipboard history and window rows.

## 2026-12-03

* **Creation**: Four decisions for the first version of akbun-launcher: stack, shortcut fallback, commands in the search box, app discovery.
