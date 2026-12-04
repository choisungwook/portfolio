#!/usr/bin/env node
// What changed in AWS Emulator since emulator-baseline.json, as far as this
// console cares: release bullets that touch a service the console has a page
// for, new features, and CLI options added or removed in the CLI reference.
// The weekly workflow hands the report to an agent that updates the console.
//
//   node scripts/emulator-changes.mjs [--out report.md] [--update]
//
// --update moves the baseline to the latest release and current CLI options.
// Writes relevant=true|false and latest=<tag> to $GITHUB_OUTPUT when set.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASELINE = path.join(ROOT, 'emulator-baseline.json');
const REPO = 'aws/aws-emulator';
const CLI_DOC = 'https://docs.aws.amazon.com/emulator/latest/userguide/cli-reference.html';

// Release slugs spell some services differently from their signing names.
const ALIASES = { elasticloadbalancing: ['elb', 'elbv2', 'elasticloadbalancing'], logs: ['logs', 'cloudwatchlogs'], secretsmanager: ['secretsmanager'], ssm: ['ssm'] };

// Signing names the console calls, read from the service pages, so a new
// page is watched without editing this file.
export function consoleServices(srcDir = path.join(ROOT, 'src', 'services')) {
  const names = new Set(['sts']);
  for (const f of fs.readdirSync(srcDir)) {
    const code = fs.readFileSync(path.join(srcDir, f), 'utf8');
    for (const m of code.matchAll(/api\.(?:query|json)\('([a-z0-9-]+)'|service: '([a-z0-9-]+)'/g)) names.add(m[1] || m[2]);
  }
  return [...names].sort();
}

// "- fix: ec2-ecs-elbv2-a-task-..." -> { kind: 'fix', slug, text }
export function parseBullets(body) {
  return (body || '').split(/\r?\n/).map((l) => l.match(/^\s*[-*]\s+(?:(\w+)(?:\([^)]*\))?!?:\s*)?(.+?)\s*$/)).filter(Boolean)
    .map(([, kind, text]) => ({ kind: (kind || '').toLowerCase(), text, slug: text.toLowerCase() }));
}

// The console services a bullet touches: any slug token that is a watched name.
export function touches(bullet, services) {
  const tokens = new Set(bullet.slug.split(/[^a-z0-9]+/));
  return services.filter((s) => (ALIASES[s] || [s]).some((a) => tokens.has(a)));
}

// Long options in the options table of the CLI reference, each in its own
// <code> element. Prose and examples (curl --cacert) are left out.
export function cliOptions(html) {
  const start = html.indexOf('id="cli-reference-options"');
  if (start < 0) return [];
  const from = html.indexOf('<table', start);
  const table = from < 0 ? '' : html.slice(from, html.indexOf('</table>', from));
  return [...new Set([...table.matchAll(/<code[^>]*>\s*(--[a-z][a-z-]*[a-z])\s*<\/code>/g)].map((m) => m[1]))].sort();
}

const newer = (a, b) => a.localeCompare(b, undefined, { numeric: true }) > 0;

export function report({ baseline, releases, services, options }) {
  const fresh = releases.filter((r) => newer(r.tag_name, baseline.release)).sort((a, b) => a.tag_name.localeCompare(b.tag_name, undefined, { numeric: true }));
  const hits = [];
  const features = [];
  for (const r of fresh) {
    for (const b of parseBullets(r.body)) {
      const on = touches(b, services);
      if (on.length) hits.push({ release: r.tag_name, services: on, ...b });
      else if (b.kind === 'feat') features.push({ release: r.tag_name, ...b });
    }
  }
  const added = options ? options.filter((o) => !baseline.cliOptions.includes(o)) : [];
  const removed = options ? baseline.cliOptions.filter((o) => !options.includes(o)) : [];
  const latest = fresh.at(-1)?.tag_name || baseline.release;
  const relevant = hits.length + features.length + added.length + removed.length > 0;
  const md = [
    `# AWS Emulator changes since ${baseline.release}`,
    '',
    `Latest release: ${latest} (${fresh.length} new). Console services watched: ${services.join(', ')}.`,
    '',
    `Code diff: https://github.com/${REPO}/compare/${baseline.release}...${latest} (read \`services/\` and \`issues/things-that-now-work/\` there, not memory).`,
    '',
    '## CLI options',
    '',
    options ? (added.length || removed.length ? [...added.map((o) => `- added: \`${o}\``), ...removed.map((o) => `- removed: \`${o}\``)].join('\n') : '- No change.') : '- The CLI reference could not be read; check it by hand.',
    '',
    '## Changes to services the console uses',
    '',
    hits.length ? hits.map((x) => `- ${x.release} [${x.services.join(', ')}] ${x.kind ? x.kind + ': ' : ''}${x.text}`).join('\n') : '- None.',
    '',
    '## New features in other services',
    '',
    features.length ? features.map((x) => `- ${x.release} ${x.text}`).join('\n') : '- None.',
    '',
  ].join('\n');
  return { md, relevant, latest, options };
}

async function fetchReleases(since) {
  const out = [];
  const headers = { accept: 'application/vnd.github+json', ...(process.env.GITHUB_TOKEN ? { authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}) };
  for (let page = 1; page <= 10; page++) {
    const res = await fetch(`https://api.github.com/repos/${REPO}/releases?per_page=100&page=${page}`, { headers });
    if (!res.ok) throw new Error(`GitHub releases: ${res.status} ${await res.text()}`);
    const list = await res.json();
    out.push(...list.filter((r) => !r.draft));
    // Newest first: stop once a page reaches the baseline.
    if (list.length < 100 || list.some((r) => !newer(r.tag_name, since))) break;
  }
  return out;
}

async function fetchOptions() {
  try {
    const res = await fetch(CLI_DOC);
    if (!res.ok) return null;
    const found = cliOptions(await res.text());
    return found.length ? found : null;
  } catch { return null; }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const outFile = args.includes('--out') ? args[args.indexOf('--out') + 1] : null;
  const baseline = JSON.parse(fs.readFileSync(BASELINE, 'utf8'));
  const [releases, options] = await Promise.all([fetchReleases(baseline.release), fetchOptions()]);
  const r = report({ baseline, releases, services: consoleServices(), options });
  if (outFile) fs.writeFileSync(outFile, r.md); else process.stdout.write(r.md);
  if (args.includes('--update')) {
    fs.writeFileSync(BASELINE, JSON.stringify({ release: r.latest, checkedAt: new Date().toISOString().slice(0, 10), cliOptions: r.options || baseline.cliOptions }, null, 2) + '\n');
  }
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `relevant=${r.relevant}\nlatest=${r.latest}\n`);
}
