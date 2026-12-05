#!/usr/bin/env node
// Terminal CLI over the same operations the MCP server exposes. Output is JSON.
import * as ops from './ops.mjs';

const HELP = `akbun-edithtmlvideo <command> <shot folder> [options]

  info <dir>                                 shots in play order (len, CUE, SAY), comment count, exported files
  comments <dir>                             print comments.json
  comment-add <dir> --shot s03.html --t <sec> --body <text> [--rect x,y,w,h]
  comment-rm <dir> <id>
  frame <dir> --shot s03.html --t <sec> [--out file.png]   render one frame (runs the app headless)
  export <dir> [--fps 30]                    all shots into export/<name>.mp4, .srt, .fcpxml

Rendering needs the desktop app installed, or AKBUN_EDITHTMLVIDEO_BIN set.`;

function opt(args, name) {
  const i = args.indexOf('--' + name);
  return i >= 0 ? args[i + 1] : undefined;
}

async function main(argv) {
  const [cmd, dir, ...rest] = argv;
  if (!cmd || cmd === '--help' || cmd === '-h' || cmd === 'help') return HELP;
  if (!dir) throw new Error('shot folder is required');
  switch (cmd) {
    case 'info': return ops.info(dir);
    case 'comments': return ops.listComments(dir);
    case 'comment-add': {
      const r = opt(rest, 'rect');
      const rect = r ? Object.fromEntries(r.split(',').map(Number).map((v, i) => [['x', 'y', 'w', 'h'][i], v])) : null;
      return ops.addComment(dir, { shot: opt(rest, 'shot'), t: Number(opt(rest, 't')), body: opt(rest, 'body'), rect });
    }
    case 'comment-rm': return ops.deleteComment(dir, rest[0]);
    case 'frame': return { png: await ops.renderFrame(dir, { shot: opt(rest, 'shot'), t: Number(opt(rest, 't') ?? 0), out: opt(rest, 'out') }) };
    case 'export': return { outputs: await ops.exportVideo(dir, { fps: Number(opt(rest, 'fps') ?? 30) }) };
    default: throw new Error(`unknown command ${cmd}\n\n${HELP}`);
  }
}

main(process.argv.slice(2)).then(
  (result) => {
    if (typeof result === 'string') console.log(result);
    else console.log(JSON.stringify(result, null, process.stdout.isTTY ? 2 : 0));
  },
  (err) => {
    console.error(err.message);
    process.exit(1);
  },
);
