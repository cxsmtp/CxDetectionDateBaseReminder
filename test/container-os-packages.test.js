// The image's OS packages: `apk upgrade` must run on every release build, not come from the build cache.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const dockerfile = fs.readFileSync(new URL('../Dockerfile', import.meta.url), 'utf8');
const workflow = fs.readFileSync(new URL('../.github/workflows/container.yml', import.meta.url), 'utf8');

test('the runtime stage upgrades OS packages in a layer keyed on OS_PACKAGES_AS_OF', () => {
  const runtime = dockerfile.slice(dockerfile.lastIndexOf('\nFROM '));
  const arg = runtime.indexOf('ARG OS_PACKAGES_AS_OF');
  const upgrade = runtime.indexOf('apk upgrade --no-cache');
  assert.ok(arg > 0, 'the runtime stage declares OS_PACKAGES_AS_OF');
  assert.ok(upgrade > arg, 'apk upgrade comes after it');
  const run = runtime.slice(runtime.lastIndexOf('RUN ', upgrade), upgrade);
  assert.match(run, /\$\{OS_PACKAGES_AS_OF/, 'the RUN with apk upgrade uses it, so a new value re-runs the upgrade');
});

test('the release build passes a new OS_PACKAGES_AS_OF each run and checks the packages are current', () => {
  assert.match(workflow, /OS_PACKAGES_AS_OF=\$\{\{ github\.run_id \}\}/);
  assert.match(workflow, /apk version -l "<"/);
});
