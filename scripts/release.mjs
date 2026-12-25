// Publishes a new version to GitHub Releases. Installed copies find it within
// a few hours (or at once via the tray's "Check for updates"), download it in
// the background and install it when they quit.
//
//   npm run release              0.1.0 -> 0.1.1 (patch)
//   npm run release -- minor     0.1.0 -> 0.2.0
//   npm run release -- 0.3.0     that exact version
//   npm run release -- --current publish package.json's version as it is
//                                (the first release, or a retry after a failed build)
//   --with-clips                 also ship the clips in your game folder (the
//                                installer's Spoken item names page); left out
//                                by default, since releases are public
//
// What it does: checks the working tree is clean, bumps the version (commit +
// tag vX.Y.Z), pushes both, makes a draft release, then runs `npm run dist:win`
// with `--publish always`, which builds the installer and uploads it with
// latest.yml (what installed copies read) to that draft, checks that the Path
// of Building it ships works (scripts/check-pob.mjs), and publishes it.
//
// Needs Windows (the NSIS build), git, and the GitHub CLI (gh) logged in to the
// account that owns the repo in package.json "build.publish". The token is
// asked from gh for that account, so another logged-in account is never used.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const args = process.argv.slice(2);
const current = args.includes('--current');
const withClips = args.includes('--with-clips');
const bump = args.find((a) => !a.startsWith('--')) ?? 'patch';

const pkg = () => JSON.parse(readFileSync('package.json', 'utf8'));
const publish = [pkg().build?.publish].flat().find((p) => p?.provider === 'github');
if (!publish?.owner || !publish?.repo) fail('package.json build.publish has no GitHub owner/repo.');
const { owner, repo } = publish;

function fail(message) {
  console.error(`release: ${message}`);
  process.exit(1);
}

// npm is a .cmd script on Windows, which only runs through the shell; the
// shell joins arguments as they are, so quote the ones with spaces.
const viaShell = (cmd) => cmd === 'npm' && process.platform === 'win32';
const quote = (arg) => (/\s/.test(arg) ? `"${arg}"` : arg);

function run(cmd, cmdArgs, opts = {}) {
  const shell = viaShell(cmd);
  const res = spawnSync(cmd, shell ? cmdArgs.map(quote) : cmdArgs, { stdio: 'inherit', shell, ...opts });
  if (res.status !== 0) fail(`${cmd} ${cmdArgs.join(' ')} failed (exit ${res.status ?? res.error?.message}).`);
}

function out(cmd, cmdArgs) {
  return execFileSync(cmd, cmdArgs, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

// 1. A clean tree on main, pushing to the repo the installed copies read.
const origin = out('git', ['remote', 'get-url', 'origin']);
if (!origin.toLowerCase().includes(`github.com/${owner}/${repo}`.toLowerCase())) {
  fail(`git remote origin (${origin}) is not github.com/${owner}/${repo}.`);
}
if (out('git', ['status', '--porcelain'])) fail('commit or stash your changes first (git status is not clean).');
const branch = out('git', ['rev-parse', '--abbrev-ref', 'HEAD']);
if (branch !== 'main') fail(`releases come from main, not ${branch}.`);

// 2. The repo owner's token (never whichever gh account happens to be active).
let token = process.env.GH_TOKEN;
if (!token) {
  try {
    token = out('gh', ['auth', 'token', '--hostname', 'github.com', '--user', owner]);
  } catch {
    fail(`gh has no login for ${owner}. Run: gh auth login (as ${owner}).`);
  }
}
const env = { ...process.env, GH_TOKEN: token, GITHUB_TOKEN: token };

// 3. Version commit and tag.
if (!current) run('npm', ['version', bump, '-m', 'Release v%s']);
const version = pkg().version;
const tag = `v${version}`;
if (current) {
  const existing = spawnSync('git', ['rev-parse', '--verify', '--quiet', `refs/tags/${tag}^{commit}`], { encoding: 'utf8' });
  if (existing.status === 0) {
    if (existing.stdout.trim() !== out('git', ['rev-parse', 'HEAD'])) fail(`tag ${tag} exists on another commit.`);
  } else {
    run('git', ['tag', '-a', tag, '-m', `Release ${tag}`]);
  }
}

// 4. Push the commit and tag. The repo's git config sends GitHub logins to gh
// (credential.helper "!gh auth git-credential"), which uses GH_TOKEN, so the
// push goes out as the repo owner.
run('git', ['push', '--follow-tags', 'origin', 'HEAD:main'], { env });

// 5. Build and upload the installer to the release.
console.log(`release: building and publishing ${tag} to github.com/${owner}/${repo}`);
// Without --with-clips, scripts/voice-pack.mjs gets an empty clip folder, so the
// installer has no Spoken item names page. Voice packs from scripts/voices.mjs
// ship either way.
const buildEnv = { ...env };
if (!withClips) buildEnv.POE2PC_VOICE_DIR = mkdtempSync(join(tmpdir(), 'poe2pc-no-clips-'));
// electron-builder uploads the installer and its .blockmap at once, and each
// upload creates the release when it finds none, which can leave two releases
// with the same tag. A draft made first is found by both (and installed copies
// don't see the release until every file is up); it is published at the end.
const ghRepo = ['--repo', `${owner}/${repo}`];
const hasRelease = spawnSync('gh', ['release', 'view', tag, ...ghRepo], { env, stdio: 'ignore' }).status === 0;
if (!hasRelease) run('gh', ['release', 'create', tag, ...ghRepo, '--draft', '--verify-tag', '--title', version, '--notes', ''], { env });
run('npm', ['run', 'dist:win', '--', '--publish', 'always'], { env: buildEnv });
// The copy of Path of Building in this build works, or the draft stays a draft.
run('node', [join('scripts', 'check-pob.mjs')]);
run('gh', ['release', 'edit', tag, ...ghRepo, '--draft=false'], { env });
console.log(`release: done. https://github.com/${owner}/${repo}/releases/tag/${tag}`);
