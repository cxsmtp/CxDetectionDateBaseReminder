// The start files (start-mz.cmd for Windows and Ubuntu, start-mz.command for macOS): their shell parts build the same
// container command and end with the administrator's username and password, read from CxMissionZero's log and /data.
// A stand-in `podman` plays the container engine, so nothing is pulled or started.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPTS = ['start-mz.cmd', 'start-mz.command'];
const skip = process.platform === 'win32' ? 'needs sh' : false;

// A first-Admin password in the generated shape (letters, digits and dashes), made afresh on every run.
const PASSWORD = Array.from({ length: 4 }, () => randomBytes(3).toString('hex').slice(0, 5)).join('-');
const FIRST_LOG = ['Starting...', '='.repeat(64), '  First start: an administrator was created. Sign in with:', '      Email:    admin@mission-zero.local', `      Password: ${PASSWORD}`, '='.repeat(64)];
const LATER_LOG = ['[access] Users already set up in /data; an administrator is boss@acme.example. Lost the password? Run: node scripts/reset-admin.mjs  (in a container: docker exec <name> node scripts/reset-admin.mjs)'];

function standIn() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mz-start-'));
  const lines = (list) => list.map((l) => `'${l.replace(/'/g, "'\\''")}'`).join(' ');
  fs.writeFileSync(path.join(dir, 'podman'), `#!/bin/sh
case "$1" in
  info|rm|run) exit 0 ;;
  logs) if [ "$CASE" = first ]; then printf '%s\\n' ${lines(FIRST_LOG)}; else printf '%s\\n' ${lines(LATER_LOG)}; fi ;;
  exec) if [ "$CASE" = changed ]; then exit 1; else echo '${PASSWORD}'; fi ;;
esac
`, { mode: 0o755 });
  return dir;
}

function run(script, env) {
  return execFileSync('sh', [path.join(ROOT, script)], { env: { PATH: process.env.PATH, ...env }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

test('both start files build the same container command', { skip }, () => {
  const env = { MZ_DRY_RUN: '1', MZ_TZ: 'Asia/Dubai', MZ_PORT: '8443', MZ_HTTPS: 'off', MZ_NAME: 'mz-two', MZ_VOLUME: 'mz-two-data' };
  const [cmd, command] = SCRIPTS.map((s) => run(s, { ...env, PATH: `${standIn()}:${process.env.PATH}` }));
  assert.equal(cmd, command);
  assert.match(cmd, /^podman run --pull=always -d --name mz-two --restart unless-stopped -p 8443:3000 -v mz-two-data:\/data -e TZ=Asia\/Dubai -e HTTPS=off --read-only --tmpfs \/tmp --cap-drop ALL --security-opt no-new-privileges:true ghcr\.io\/cxsmtp\/cxdetectiondatebasereminder:latest\n$/);
});

test('a port that is not a number is refused', { skip }, () => {
  for (const script of SCRIPTS) {
    assert.throws(() => run(script, { MZ_DRY_RUN: '1', MZ_PORT: '80;rm', PATH: `${standIn()}:${process.env.PATH}` }), /MZ_PORT must be a number/);
  }
});

test('the last two lines are the administrator\'s username and password', { skip }, () => {
  const expected = {
    first: ['Username: admin@mission-zero.local', `Password: ${PASSWORD}   (to see it again: podman exec mission-zero cat /data/first-admin-password.txt)`],
    later: ['Username: boss@acme.example', `Password: ${PASSWORD}   (to see it again: podman exec mission-zero cat /data/first-admin-password.txt)`],
    changed: ['Username: boss@acme.example', 'Password: the one the administrator chose at first sign-in. Lost it? podman exec mission-zero node scripts/reset-admin.mjs'],
  };
  const dir = standIn();
  for (const [CASE, last] of Object.entries(expected)) {
    for (const script of SCRIPTS) {
      const out = run(script, { CASE, MZ_TZ: 'Asia/Dubai', PATH: `${dir}:${process.env.PATH}` }).trimEnd().split('\n');
      assert.match(out[0], /^CxMissionZero is starting at https:\/\/localhost:3000 \(time zone Asia\/Dubai\)\.$/, `${script} (${CASE})`);
      assert.deepEqual(out.slice(-2), last, `${script} (${CASE})`);
    }
  }
});

test('the start files keep LF line endings and plain ASCII', () => {
  for (const script of SCRIPTS) {
    const text = fs.readFileSync(path.join(ROOT, script), 'utf8');
    assert.ok(!text.includes('\r'), `${script} has CR line endings: sh cannot run it`);
    assert.ok(/^[\x09\x0a\x20-\x7e]*$/.test(text), `${script} has characters other than ASCII`);
  }
  assert.ok(fs.readFileSync(path.join(ROOT, 'start-mz.cmd'), 'utf8').startsWith(':<<"::END-OF-WINDOWS-PART"\n@echo off\n'), 'cmd skips the first line, sh reads the Windows part as text');
});
