# akbun-aws-emulator-console

An unofficial local console for [AWS Emulator](https://github.com/aws/aws-emulator). The app calls itself akbun Sandbox Console. AWS Emulator itself has only a CLI and SDK interface. It lists and changes the emulator's EC2, VPC, Lambda, S3, DynamoDB, RDS, SQS, SNS, CloudWatch Logs, Systems Manager Parameter Store, Secrets Manager and IAM resources from a console-style UI. It runs as a local web app (`node server.mjs`, no dependencies) and as a desktop app (Tauri, macOS and Windows); both use the same page.

Every request goes to the emulator host set under the gear (Settings), `127.0.0.1:9297` by default. The host must be an IP address or `localhost`, never a hostname, so nothing reaches AWS. This project is not affiliated with or endorsed by Amazon Web Services.

## What it does

| Service | Pages and actions |
|---|---|
| Console Home | Recently visited services, all services by category, emulator health, the identity the console signs as |
| EC2 | Instances: launch, start, stop, terminate, change type and security groups, tags. Launch templates, snapshots, Elastic IPs (allocate, associate, release). AMIs, volumes (modify), security groups with inbound and outbound rules, key pairs, load balancers (attributes, listeners), target groups (health checks, targets) |
| VPC | VPCs, subnets, route tables (routes, subnet associations), internet gateways (attach, detach), NAT gateways |
| S3 | Buckets: create, empty, delete, versioning, tags. Objects: browse folders, upload, create folder, preview text, delete |
| DynamoDB | Tables: create (partition and sort key, on-demand), edit capacity, delete. Items: scan 50 per page, create and edit as plain JSON, delete |
| RDS | Databases: instances grouped under their Aurora cluster (each group expands and collapses), then standalone instances. Create (PostgreSQL, MySQL, MariaDB, or Aurora, which creates the cluster and its writer; password or a secret managed in Secrets Manager), add reader, modify, start, stop, reboot, delete with a final snapshot. Snapshots: take, restore, delete. Subnet groups. Parameter groups: create, edit a parameter, delete |
| SQS | Queues: create (standard or FIFO), edit settings and dead-letter queue, purge, delete. Queue page: send, poll and delete messages |
| Lambda | Functions: create from a .zip, delete. Function page: edit settings and environment variables, upload code, triggers (event source mappings), versions and aliases, test invoke with the log tail, link to its CloudWatch logs |
| SNS | Topics (standard and FIFO) with display name, subscriptions with filter policy and raw delivery, publish |
| CloudWatch Logs | Log groups with editable retention, streams, events |
| Systems Manager | Parameter Store: String, StringList, SecureString, edit as a new version |
| Secrets Manager | Store, retrieve, update value and description, delete secrets |
| IAM | User groups with members, users with access keys, roles with a trust policy, customer managed policies edited as new versions; attach and detach policies, inline policies. Deletes remove attachments first, as the console does |
| Errors | Every list follows its pagination, so resources created with the AWS CLI all show. A failed action shows in the flashbar; a page that cannot load says whether the resource was deleted, access is denied or the emulator does not implement the call. After an emulator restart the new root keys are read again |
| Sign in | Comes first, as in the AWS console. Root user (the keys the emulator generated at start), or an IAM user access key created in this run |
| Region | The region chip in the top bar picks the region requests are signed for, as in the AWS console; the emulator keeps regional resources apart |
| Settings | The gear at the top right: emulator host and port. Saving signs out. An emulator started with `-a off` is detected and shown as "Authentication off" |
| Update | Check for Updates… in the account menu (desktop) |

Press `/` to search services.

## Directory layout

| Directory | Description |
|---|---|
| `workspace/src/` | The page, shared by both apps. `lib.js` signs requests (SigV4); `services/` holds one file per service |
| `workspace/server.mjs` | The web app: serves the page on 127.0.0.1 and forwards signed requests to the emulator |
| `workspace/src-tauri/` | The desktop app. `crates/core` holds the parts tested without Tauri |
| `workspace/test/` | Node tests, and `mock-emulator.mjs`, a small stand-in for the emulator |
| `workspace/release-notes/` | One release note per version; the release workflow publishes it |
| `workspace/scripts/`, `workspace/emulator-baseline.json` | The weekly check for AWS Emulator changes since the last checked release |
| `AGENTS.md` | Agent rules: read the emulator baseline first, judge from AWS Emulator's GitHub code and release notes, move the baseline when done |
| `wiki/` | Notes the next agent reads before taking over |
| `knowledge/` | Decision records |

## Quick start

Start AWS Emulator. On macOS and Windows it runs in Docker from an image you build once; the [Docker guide](https://docs.aws.amazon.com/emulator/latest/userguide/getting-started-docker.html) has the Dockerfile. Mount `~/.aws/emulator` so the console can read the emulator's CA and keys:

```bash
docker run --rm --memory=2g --memory-swap=2g -p 127.0.0.1:9297:9297 -e HOME="$HOME" -v "$HOME/.aws/emulator:$HOME/.aws/emulator" aws-emulator -p 9297
```

Run the web app and open <http://127.0.0.1:4597>:

```bash
cd product/akbun-aws-emulator-console/workspace && npm run web
```

Without an emulator, run the mock in one terminal and the web app in another; both share the mock's folder through `EMULATOR_HOME`:

```bash
cd product/akbun-aws-emulator-console/workspace && EMULATOR_HOME=/tmp/akbun-mock-emulator npm run mock
```

```bash
cd product/akbun-aws-emulator-console/workspace && EMULATOR_HOME=/tmp/akbun-mock-emulator npm run web
```

Run the desktop app in development (needs a Rust toolchain):

```bash
cd product/akbun-aws-emulator-console/workspace && npm install && npm start
```

## Install

Download the dmg (macOS, Apple Silicon) or the exe installer (Windows) from the `akbun-aws-emulator-console-v*` release. The builds are unsigned. On macOS, after moving the app to Applications:

```bash
xattr -cr /Applications/akbun-aws-emulator-console.app
```

On Windows choose "More info" and then "Run anyway" past the SmartScreen warning.

## Credits

The look follows the [Cloudscape Design System](https://cloudscape.design) (Apache-2.0); its token values are used in plain CSS and no Cloudscape code is bundled. The page has no images: no icons, badges, favicon or AWS logo; services are named in text only. It names no font and bundles no font file; text uses the operating system's own fonts.
