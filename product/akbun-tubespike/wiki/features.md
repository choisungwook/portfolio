# Feature map

Use these names in requests and reviews. Selectors are from `workspace/src/pages/index.astro`; the cards are drawn by `workspace/src/scripts/main.js`.

| Name | Selector | What it does |
|---|---|---|
| Field menu | `#fields`, `input[name=category]` | Narrows to one field. The count follows the other filters. A side menu on a wide screen; up to 800px a closed menu that shows the chosen field and closes after a choice |
| Format filter | `input[name=format]` | All, regular videos or Shorts. Starts at all |
| Period filter | `select[name=days]` | Keeps videos uploaded within the chosen days. Each option shows how many videos it gives. Starts at 7 days |
| Sort | `select[name=sort]` | Orders by spike, estimated views from Korea or upload time |
| Status line | `#status` | Number of videos, time of the oldest data shown, empty and error messages |
| Video card | `#list li` | Opens the video on YouTube in a new tab. Shows the estimated views from Korea, with the total next to it when under 90% come from Korea |
| Page buttons | `#pages button` | Previous, next and up to 5 page numbers. 7 videos a page; the page is kept in the URL and a filter change returns to page 1 |
| Retry button | `#retry` | Appears when the list fails to load |
| About page | `/about/` | How a spike is calculated, terms and privacy |
