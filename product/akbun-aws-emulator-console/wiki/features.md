# Feature map

What a user can see and act on, by the name this wiki uses for it. Use these names in requests and reviews. Selectors are from `workspace/src/index.html`; the pages inside `#page` are rendered by `workspace/src/services/*.js` and `workspace/src/app.js`.

| Name | Selector | What it does |
|---|---|---|
| Top bar | `#top-nav` | Brand "akbun Sandbox Console" (link to Console Home), service search, endpoint, region, account menu |
| Service search | `#service-search`, `#search-results` | Empty: Recently visited (`.search-recent`), then every service by category (`.search-group`). Typing: matching services with descriptions. `/` focuses it, Enter opens the first hit |
| Region menu | `#region`, `#region-menu` | The region every request is signed for. Defaults to the emulator's config region; a choice from the menu is kept in `localStorage` (`awsConsoleRegion`) and does not sign out |
| Account menu | `#identity-button`, `#identity-menu` | Who the console signs as, Switch identity, Check for Updates… (desktop), Sign out |
| Side navigation | `#side-nav` | Only on a service: its menu with section headings (`.side-section`), as in the console. Hidden on Home and Sign in |
| Breadcrumbs | `#breadcrumbs` | Path of the current page |
| Flashbar | `#flashbar` | Success, info and error messages; cleared on navigation |
| Page | `#page` | The current route's content |
| Console Home | `#/` | Recently visited tiles (`.tile`), All services by category (`.category`), and the Emulator panel (auth off shows a warning) |
| Sign-in page | `#/signin`, `.signin-card` | Shown first when signed out. Root user (emulator keys) or IAM user (access key); "Change" opens Settings |
| Settings | `#settings-button` (gear with a "Settings" label, top bar; label hidden on narrow screens) | Modal with emulator host (IP or localhost) and port; saving signs out |
| Endpoint chip | `#endpoint` | Shows host:port; green once signed in and reachable |
| Resource table | `.table` | Header with actions, filter (`.filter`), selectable rows; clicking a row selects only it |
| Split panel | `.split-panel`, `.tab` | Opens under a table when one row is selected: the resource's tabs, as in the console. EC2 instances, AMIs, volumes, security groups, key pairs, load balancers, target groups; IAM roles, user groups, policies; SNS subscriptions |
| Failure page | `#page` with "Resource not found", "Access denied", "Not available in this emulator release" or "Could not load this page" | Shown when a route fails; Back to the service and Retry |
| Busy status | `.status-progress` | Spinner on a status that is still changing (`deleting`, `modifying`, `creating`, `pending`, `UPDATING`). The page re-reads every 3 s until it settles, keeping the selection |
| Form page | `.form-page`, `.form-actions` | Every create and edit opens as its own page in `#page`, as in the console: title, breadcrumb (the previous crumb goes back), form, Cancel and the primary button at the bottom. Cancel puts the list back with its selection; errors show above the buttons |
| Modal | `.modal` | Only confirmations and one-time views: delete confirmations (type "delete"), Settings, Update available, Publish new version, a new key pair's private key, a new access key, S3 object preview |
| Actions menu | `.actions-menu`, `.actions-list` | "Actions ▾" on a table header: edits for the selected resource; an item is disabled until the selection fits it |
| Tag editor | `.tag-rows`, `.tag-row` | Key and Value rows with Remove and "Add new tag". Manage tags (EC2), Edit tags (S3), Lambda environment variables |

## Service pages

| Service | Routes (menu sections in brackets) |
|---|---|
| EC2 | `#/ec2` Instances, `#/ec2/launch-templates` [Instances], `#/ec2/amis` [Images], `#/ec2/volumes`, `#/ec2/snapshots` [Elastic Block Store], `#/ec2/security-groups`, `#/ec2/security-groups/<id>`, `#/ec2/elastic-ips`, `#/ec2/key-pairs` [Network & Security], `#/ec2/load-balancers`, `#/ec2/target-groups` [Load Balancing] |
| VPC | `#/vpc` Your VPCs, `#/vpc/subnets`, `#/vpc/route-tables`, `#/vpc/internet-gateways`, `#/vpc/nat-gateways` [Virtual private cloud] |
| Lambda | `#/lambda`, `#/lambda/f/<name>`: configuration, test, triggers, versions, aliases, environment variables (View CloudWatch logs links to the function's log group) |
| S3 | `#/s3` General purpose buckets, `#/s3/b/<bucket>?prefix=` |
| DynamoDB | `#/dynamodb`, `#/dynamodb/t/<table>` |
| RDS | `#/rds` Databases (instances grouped under their cluster, `.tree-toggle` expands or collapses a group; then standalone instances), `#/rds/snapshots`, `#/rds/subnet-groups`, `#/rds/parameter-groups` |
| SQS | `#/sqs`, `#/sqs/q/<queue>` |
| SNS | `#/sns` Topics, `#/sns/t/<arn>`, `#/sns/subscriptions` |
| CloudWatch (Logs) | `#/logs`, `#/logs/g/<group>`, `#/logs/g/<group>/<stream>` |
| Systems Manager (Parameter Store) | `#/ssm` Parameter Store, `#/ssm/p/<name>` |
| Secrets Manager | `#/secretsmanager`, `#/secretsmanager/s/<name>` |
| IAM | `#/iam/groups`, `#/iam` Users, `#/iam/users/<name>`, `#/iam/roles`, `#/iam/policies` |

## Checking the page

`workspace/src` is plain HTML and JS, but every list comes from the emulator, so a static server shows only errors. Run the mock and the web app together (the `akbun-aws-emulator-console` entry in `.claude/launch.json` does both) and open <http://localhost:4597>.

Open the shell headless and list its console errors and controls:

```bash
node .claude/scripts/verify-page.mjs http://localhost:4597 --out /tmp/aws-emulator-console
```

## Edit screens

Each edit opens a form page and saves with the call in brackets.

| Service | Edits |
|---|---|
| EC2 | Instances: Change instance type (stopped only), Change security groups (ModifyInstanceAttribute), Manage tags (CreateTags, DeleteTags). AMIs: Edit AMI description. Volumes: Modify volume (type, size up only, IOPS). Security group page: Add and Delete inbound and outbound rules. Load balancers: Edit load balancer attributes, Add and Delete listener. Target groups: Edit health check settings, Register and Deregister targets |
| S3 | Buckets: Edit bucket versioning, Edit tags |
| DynamoDB | Tables: Edit capacity (on-demand or provisioned RCU and WCU) |
| RDS | Databases: Modify (class, parameter group, storage up only, backup retention, master password, deletion protection), Start, Stop temporarily, Reboot, Take snapshot, Manage tags, Delete (final snapshot or skip). A cluster row: Add reader, Modify, Start, Stop temporarily, Take snapshot, Delete (enabled once it has no instances). A cluster member: Modify, Reboot, Delete without a final snapshot; it starts and stops with its cluster. Create database with an Aurora engine creates the cluster and its writer `<id>-instance-1`. Snapshots: Restore snapshot, Delete. Parameter groups: Edit parameter (custom groups only; a default group shows why in its Parameters tab) |
| EC2 (more) | Snapshots: Create snapshot, Create volume from snapshot. Elastic IPs: Allocate, Associate, Disassociate, Release. Launch templates: Create, Delete |
| VPC | Create and delete each resource; route tables: Add route, Associate subnet; internet gateways: Attach to VPC, Detach (delete detaches first) |
| SQS | Queues: Edit (visibility timeout, retention, delivery delay, maximum size, receive wait time, dead-letter queue and maximum receives) |
| SNS | Topic page: Edit display name. Subscriptions: Edit filter policy and raw message delivery |
| Lambda | Function page: Edit basic settings, Upload code, Edit environment variables, Add, Enable, Disable and Delete trigger, Publish new version, Create, Edit and Delete alias |
| CloudWatch | Log groups: Edit retention setting |
| Secrets Manager | Secret page: Edit description; Retrieve secret value then Save for a new value |
| IAM | Roles: Edit (description, maximum session), Edit trust policy, Manage permissions policies. User groups: Add or remove users, Manage permissions policies. Users: Manage policies. Policies: Edit saves a new default version, deleting the oldest non-default one at five. Inline policies for users, groups and roles: Create, Edit, Delete. Deleting a user, group, role or policy removes its attachments first |
