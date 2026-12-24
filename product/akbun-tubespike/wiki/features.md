# Feature map

Use these names in requests and reviews. Selectors are from `workspace/src/pages/index.astro`; the cards are drawn by `workspace/src/scripts/main.js`.

| Name | Selector | What it does |
|---|---|---|
| Period filter | `input[name=days]` | Keeps videos uploaded within the chosen days |
| Format filter | `input[name=format]` | Switches between regular videos and Shorts |
| Sort | `select[name=sort]` | Orders by spike, views or upload time |
| Field filter | `input[name=category]` | Narrows to one field. The count follows the other filters |
| Status line | `#status` | Number of videos, time of the oldest data shown, empty and error messages |
| Video card | `#list li` | Opens the video on YouTube in a new tab |
| Page buttons | `#pages button` | Previous, next and up to 5 page numbers. 7 videos a page; the page is kept in the URL and a filter change returns to page 1 |
| Retry button | `#retry` | Appears when the list fails to load |
| About page | `/about/` | How a spike is calculated, terms and privacy |
