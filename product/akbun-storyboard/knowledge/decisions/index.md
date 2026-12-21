# Decisions

Decisions made while building akbun-storyboard, with their reasons.

* [The desktop app binary is the CLI](2026-12-desktop-app-is-the-cli.md) - one install gives the window and the agent command; the page stays a web page.
* [One freeform board replaces the tabs, sidebar and inspector](2026-12-freeform-board.md) - order is a line, position is free, details open on request.
* [Sheets are a separate page, and an undrawn picture is a row](2026-12-sheets-show-what-is-missing.md) - missing references stay visible; older versions cannot delete sheet pictures.
* [Web UI, MCP and CLI share one operation registry](2026-11-one-operation-registry.md) - same operations everywhere; live updates from a revision counter.
* [Import and export the storyboard skills' storyboard.json exactly](2026-11-skill-json-compatibility.md) - lossless round trip with the skills.
* [Images are files in a chosen folder, removed when unused, with sizes shown](2026-11-images-are-files-with-visible-size.md) - disk use stays visible and does not grow from replaced images.
* [A project moves as one zip that carries its images](2026-11-project-files-are-zip-bundles.md) - save and open as a zip of project.json and media/.
* [Scene-relative keyframes](2026-12-scene-keyframes.md) - preserve camera and sound cues when scenes move and keep timed artwork in project backups.
