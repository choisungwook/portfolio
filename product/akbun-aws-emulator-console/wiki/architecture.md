# Architecture

## Shape

```mermaid
flowchart LR
  page["Page (src/)<br/>signs with SigV4"] -->|"desktop: invoke"| rust["commands.rs<br/>reqwest + emulator CA"]
  page -->|"web: POST /api/*"| node["server.mjs<br/>https + emulator CA"]
  rust --> emu["AWS Emulator<br/>https://127.0.0.1:9297"]
  node --> emu
  rust -.reads.-> files["~/.aws/emulator/&lt;port&gt;/<br/>ca.pem, emulator_credentials, config"]
  node -.reads.-> files
```

The page does all AWS work: it builds the request for the service's protocol, signs it with SigV4 in `lib.js` (WebCrypto), and parses the reply. The two backends are byte forwarders with three jobs: read the emulator's keys, trust the emulator's CA, and refuse any host that is not an IP literal or `localhost`. Keeping signing in the page is what lets both backends stay about fifty lines and behave the same.

## Backend surface

Both backends take and return the same JSON. Bodies are base64 so binary objects survive.

| Call | Desktop (`invoke`) | Web (`POST`, header `x-akbun-console: 1`) | Returns |
|---|---|---|---|
| Identity | `emulator_identity { port }` | `/api/identity { port }` | `{ accessKeyId, secretAccessKey, region, endpoint }` from `~/.aws/emulator/<port>/` |
| Send | `emulator_send { req }` | `/api/send req` | `{ status, headers, body }` |

`req` is `{ port, method, path, headers, body }` with `path` already encoded and carrying the query string. `EMULATOR_HOME` overrides `~/.aws/emulator` in both.

The emulator writes a new CA and new keys on every start, so both backends read the files per request instead of caching them. A stopped emulator shows up as a missing `emulator_credentials`, which both report as "Start the emulator first".

## Page

| File | Role |
|---|---|
| `lib.js` | Pure: SigV4, awsQuery and awsJson builders, DynamoDB JSON, routing, base64, INI. Loaded by node tests too, exported as `consoleLib` |
| `backend.js` | `consoleBackend`: session, credentials, `raw`, and the protocol helpers `query` (XML), `json`, `rest` |
| `ui.js` | `consoleUi`: element builder, table, modal (a form page by default, an overlay with `dialog: true`), delete confirmation, flashbar, form field, key-value pairs |
| `services/*.js` | One file per service. Each pushes `{ id, name, title, desc, category, nav, render(route, page, ctx) }` onto `consoleServices`. `category` is one of the AWS console's menu categories, spelled as AWS does (`CATEGORIES` in `app.js`); categories and services are listed alphabetically, as in the AWS menu; `nav` holds `[label, href]` items and strings that start a section |
| `ui.js` | `table({ details })` adds the split panel: `{ title(item), tabs: [{ label, render(item) }] }`, render may be async |
| `ui.js` | `button()` and menu items run handlers through `guard`: async handlers disable the button until done, failures go to the flashbar. `app.js` also catches unhandled rejections and renders `failed()` for a route that throws |
| `backend.js` | `paged(call, items, next)` collects every page; every list uses it. `raw()` re-reads root keys once on an auth error (emulator restarted); `json()` reports a non-JSON reply by its target |
| `services/vpc.js` | Uses `globalThis.consoleEc2` (ec2.js helpers: `ec2All`, `kids`, `own`, `pairs`, `tagsTab`, `manageTags`), so it loads after ec2.js |
| `ui.js` | `actionsMenu(label, [[label, onclick, disabled]])` is the "Actions ▾" dropdown; `tagEditor(tags)` returns `{ el, value(), removed() }` for key/value rows |
| `app.js` | Shell: top bar, side navigation, breadcrumbs, hash routing, home, sign-in, update check |

Every file is an IIFE that exports one global name, so script tags never collide on top-level identifiers.

Routes are hashes: `#/s3/b/<bucket>?prefix=`, `#/dynamodb/t/<table>`, `#/sqs/q/<queue>`, `#/lambda/f/<function>`, `#/iam/users/<user>`, `#/iam/roles`, `#/signin`. `ctx` gives a service `crumbs(list)`, `caller()` (STS GetCallerIdentity, cached per session) `refresh()`, which re-renders without clearing the flashbar, and `poll(busy)`.

Long changes are asynchronous in the emulator as in AWS: a delete, modify, start, stop or create returns at once with a busy status (`deleting`, `modifying`, `creating`, `stopping`, `pending`, `UPDATING`). A list page calls `ctx.poll(true)` while any row is busy, and `app.js` re-renders the same route quietly every 3 s until nothing is busy. It skips a tick while a modal or form page is open and stops when the route changes. `ui.table()` remembers the selected rows, filter text and detail tab per route and table title, so the quiet re-render keeps what the user picked. Busy statuses render as `status('progress', ...)`, a spinner.

## Protocols

| Service | Protocol | Notes |
|---|---|---|
| S3 | REST-XML, path style | The payload hash is signed; the canonical path is not double-encoded |
| DynamoDB, SQS | awsJson1.0 | Operation in `X-Amz-Target` |
| Secrets Manager, SSM, CloudWatch Logs | awsJson1.1 | `api.json(service, target, payload, '1.1')` |
| EC2 | ec2 query | Form body; list params are `Name.N`, list replies are `<item>` elements |
| SNS, ELB (v2) | awsQuery | Maps are `Attributes.entry.N.key/value`, written as flat keys |
| RDS | awsQuery | List members are named (`SubnetIds.SubnetIdentifier.N`, `Tags.Tag.N.Key`), so `rds.js` writes list params by hand; replies page with `Marker` |
| Lambda | REST-JSON | `/2015-03-31/functions/`; invoke with `X-Amz-Log-Type: Tail` |
| IAM, STS | awsQuery | Form body, XML reply; list items are direct `member` children |

A 501 reply is the emulator's `NotImplemented`; `awsError` adds that a newer emulator release may implement it.

## Sign-in and sessions

Settings (host, port) live in `localStorage` (`awsConsoleSettings`); they hold no secret, and saving them signs out. The region menu writes `awsConsoleRegion`; `credentials()` signs for it, or for the emulator's config region when it is unset. Switching region keeps the session, as the keys are the same in every region. A session lives in `sessionStorage` (`awsConsoleSession`): `mode: emulator` (shown as Root user) or `mode: iam` with an access key. Without a session every route redirects to `#/signin`, as the AWS console starts at sign-in. Emulator-mode keys are never stored; they are read from the emulator's file. An IAM key created on a user page can sign in at once ("Sign in as this user"). The emulator accepts keys created through its own IAM, so the console needs no login service of its own.

`aws-emulator -a off` writes no `emulator_credentials`. Both backends then return placeholder keys with `auth: 'off'` when `ca.pem` exists, and the page shows "Authentication off". Recently visited services sit in `localStorage` (`awsConsoleRecent`).

## Adding a service

Copy the closest `services/*.js`, set `category` and `nav`, add the script tag to `index.html` before `app.js`, teach `test/mock-emulator.mjs` the operations, and add the routes to [features.md](features.md).
