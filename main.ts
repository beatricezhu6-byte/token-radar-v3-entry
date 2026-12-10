// Token radar v3 — turns a sealed snapshot into a ranked board and a dashboard.
//
// The entry point reads /input/snapshot.json (or --input <file|dir>), scores
// every pre-token protocol with the shrunk-comparables model in lib/model.ts,
// writes the ranked board to /output/board.json and the dashboard's data
// beside the page, copies this entry's dashboard/ and screenshots/ into
// /output, and finishes with /output/dossier.json built by the vendored
// make.fun library — the summary the judge reads.
//
// The dashboard is a static page with no framework and no network: it reads
// /output/data.js, written here from the same board, so the page and the
// board can never disagree. The model is this entry's own claim; change it
// in lib/model.ts and the page, the board and the dossier all follow.
//
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json

import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

/** Caps the scorer itself enforces: the text cap shapes the dossier's size, the rest refuse. */
const DOSSIER_TEXT_CAP = 65_536;
const SHOT_LIMITS = { max: 4, max_bytes: 524_288 };
const DASHBOARD_LIMITS = { max_files: 400, max_bytes: 4_194_304 };
const SHOT_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

/** The value of `--name <value>` (or `--name=<value>`) among the arguments, else `fallback`. */
function cliValue(name: string, fallback: string): string {
  const spaced = process.argv.indexOf(`--${name}`);
  if (spaced >= 0 && spaced + 1 < process.argv.length) return process.argv[spaced + 1]!;
  const joined = process.argv.find((arg) => arg.startsWith(`--${name}=`));
  return joined === undefined ? fallback : joined.slice(name.length + 3);
}

function die(message: string, code = 1): never {
  process.stderr.write(`token radar v3: ${message}\n`);
  process.exit(code);
}

const rootDir = fileURLToPath(new URL('.', import.meta.url));
const inputOpt = cliValue('input', '/input');
const snapshotPath = inputOpt.endsWith('.json') ? inputOpt : join(inputOpt, 'snapshot.json');
if (!existsSync(snapshotPath)) {
  die(`no snapshot at ${snapshotPath}: pass --input <snapshot.json|directory> or mount the sealed /input`, 2);
}
const outDir = cliValue('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(snapshotPath, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) die(`the model wrote a board the gate refuses: ${issue}`);

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(outDir, 'data.js'), dataScript(radar));

/** Mirror a directory's regular files into `to`, skipping dot-names, and return the copied paths.
 * `to` is emptied first, so a stale screenshot from an earlier run never rides along. */
function mirrorDir(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  rmSync(to, { recursive: true, force: true });
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    const info = statSync(path);
    if (info.isDirectory()) {
      for (const inner of mirrorDir(path, join(to, name))) copied.push(`${name}/${inner}`);
    } else if (info.isFile()) {
      copyFileSync(path, join(to, name));
      copied.push(name);
    }
  }
  return copied;
}

mirrorDir(join(rootDir, 'dashboard'), join(outDir, 'dashboard'));
const shots = mirrorDir(join(rootDir, 'screenshots'), join(outDir, 'screenshots'));
if (shots.length < 3 || shots.length > 4) {
  die(`screenshots/ holds ${shots.length} image${shots.length === 1 ? '' : 's'}: hand in 3, the board, a detail view and a filtered view (at most 4)`);
}
for (const name of shots) {
  if (!SHOT_NAME.test(name)) die(`screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters`);
}

/** Make every output readable by every user: the grader collects them as another user. */
function makeReadable(dir: string): void {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    const info = statSync(path);
    if (info.isDirectory()) {
      chmodSync(path, 0o755);
      makeReadable(path);
    } else if (info.isFile()) {
      chmodSync(path, 0o644);
    }
  }
}
makeReadable(outDir);

// The dossier is written last: the scorer rebuilds it from this /output and compares bytes.
writeFileSync(join(outDir, 'dossier.json'), buildDossier(outDir, { text_max_bytes: DOSSIER_TEXT_CAP, screenshots: SHOT_LIMITS, dashboard: DASHBOARD_LIMITS }));
chmodSync(join(outDir, 'dossier.json'), 0o644);

process.stdout.write(
  `token radar v3: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} on the watchlist, ${board.length} rows scored (${radar.early_size} early, ${radar.live_size} live set aside)\n` +
    `token radar v3: wrote ${join(outDir, 'board.json')}, ${join(outDir, 'data.js')}, ${join(outDir, 'dashboard')}, ${join(outDir, 'screenshots')} (${shots.length} images) and ${join(outDir, 'dossier.json')}\n`,
);
