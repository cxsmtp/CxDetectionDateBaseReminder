// Contributing developers read the way cloc-fusion reads them (src/contributors.js readTenantContributors, through
// src/cloc-fusion/'s providers): each scanned repository found in its organisation's list (default branch, id), its
// default branch's commits in the window by the committer's date, merges left out, every page followed; addresses in
// any form found (SSH, Azure DevOps, Bitbucket Data Center, GitLab pages and nested groups); bots as cloc-fusion knows
// them plus an Admin's patterns, never a person for a word in their email's domain.
import test from 'node:test';
import assert from 'node:assert/strict';

import { contributorsByWindow, readTenantContributors, repoKey } from '../src/contributors.js';
import { isBot } from '../src/value-map.js';

const NOW = Date.parse('2026-12-01T00:00:00Z');
const ago = (d) => new Date(NOW - d * 86_400_000).toISOString();
const json = (body, { status = 200, headers = {} } = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

/** Stand-ins for GitHub, GitLab and Bitbucket Cloud's APIs, as they answer. */
function hosts() {
  const asked = [];
  const fetchImpl = async (url) => {
    const u = new URL(String(url));
    asked.push(`${u.host}${u.pathname}`);
    // GitHub: the organisation's repositories, then the default branch's commits.
    if (u.host === 'api.github.com' && u.pathname === '/orgs/acme/repos') return json([{ id: 1, name: 'pay', full_name: 'acme/pay', clone_url: 'https://github.com/acme/pay.git', default_branch: 'trunk', size: 5 }, { id: 2, name: 'empty', full_name: 'acme/empty', clone_url: 'https://github.com/acme/empty.git', default_branch: 'main', size: 0 }]);
    if (u.host === 'api.github.com' && u.pathname === '/repos/acme/pay/commits') {
      assert.equal(u.searchParams.get('sha'), 'trunk', 'the default branch');
      const c = (email, name, committed, { authored = committed, parents = 1 } = {}) => ({ commit: { author: { email, name, date: ago(authored) }, committer: { date: ago(committed) } }, parents: Array.from({ length: parents }, () => ({})) });
      // Two pages, followed by the Link header as GitHub gives it.
      if (u.searchParams.get('page') !== '2') return json([c('jane@acme.com', 'Jane', 10, { authored: 500 }), c('merge@acme.com', 'Merger', 5, { parents: 2 })], { headers: { link: '<https://api.github.com/repos/acme/pay/commits?sha=trunk&page=2>; rel="next"' } });
      return json([c('ci-bot@acme.com', 'ci-bot', 20), c('dependabot[bot]@users.noreply.github.com', 'dependabot[bot]', 3), c('ops@build.acme.com', 'Opal', 30)]);
    }
    // GitLab: a group with subgroups; the project by its numeric id.
    if (u.host === 'gitlab.acme.io' && u.pathname === '/api/v4/groups/grp/projects') return json([{ id: 42, path: 'svc', path_with_namespace: 'grp/sub/svc', http_url_to_repo: 'https://gitlab.acme.io/grp/sub/svc.git', default_branch: 'main' }]);
    if (u.host === 'gitlab.acme.io' && u.pathname === '/api/v4/projects/42/repository/commits') return json([{ committed_date: ago(15), author_email: 'Jane+wip@ACME.com', author_name: 'Jane', parent_ids: ['a'] }, { committed_date: ago(100), author_email: 'sam@acme.com', author_name: 'Sam', parent_ids: ['a'] }]);
    // Bitbucket Cloud: newest first, pages by the `next` address it gives, read until older than the window.
    if (u.host === 'api.bitbucket.org' && u.pathname === '/2.0/repositories/ws') return json({ values: [{ uuid: '{r1}', name: 'app', full_name: 'ws/app', mainbranch: { name: 'develop' }, links: { clone: [{ name: 'https', href: 'https://me@bitbucket.org/ws/app.git' }] } }] });
    if (u.host === 'api.bitbucket.org' && u.pathname === '/2.0/repositories/ws/app/commits/develop') {
      if (!u.searchParams.get('page')) return json({ values: [{ date: ago(1), author: { raw: 'Kim <kim@acme.com>' }, parents: [{}] }], next: 'https://api.bitbucket.org/2.0/repositories/ws/app/commits/develop?pagelen=100&page=xyz' });
      return json({ values: [{ date: ago(60), author: { raw: 'Lee <lee@acme.com>' }, parents: [{}] }, { date: ago(400), author: { raw: 'Ancient <old@acme.com>' }, parents: [{}] }] });
    }
    return json({ message: 'Not Found' }, { status: 404 });
  };
  return { asked, fetchImpl };
}

const SETS = [{ n: 1, github: { token: 'ghp_test0000000000000000000000000000000', apiUrl: 'https://api.github.com' }, scm: { gitlab: { token: 'glpat-test0000000000000', apiUrl: 'https://gitlab.acme.io' }, bitbucket: { token: 'ATBBtest0000000000000000', kind: 'cloud', username: '' } } }];

test('each repository is found in its organisation and its default branch read as cloc-fusion reads it', async () => {
  const { asked, fetchImpl } = hosts();
  const repos = ['git@github.com:acme/pay.git', 'https://github.com/acme/empty', 'https://gitlab.acme.io/grp/sub/svc/-/tree/main', 'https://bitbucket.org/ws/app', 'https://github.com/acme/gone', 'https://git.example.org/x/y'];
  const r = await readTenantContributors(repos, { sets: SETS, fetchImpl, now: NOW, windowDays: 365 });
  assert.equal(r.repos, 6);
  assert.equal(r.read, 4, 'pay, empty, svc and app');
  assert.equal(r.unread, 2, 'acme/gone is not in its organisation; git.example.org has no connection');
  assert.equal(asked.filter((a) => a === 'api.github.com/orgs/acme/repos').length, 1, 'each organisation listed once');
  assert.ok(!asked.includes('api.github.com/repos/acme/empty/commits'), 'an empty repository has no commits to read');
  const who = r.authors.map((a) => a.email).sort();
  // Jane's commit was authored 500 days ago but committed 10 days ago: in the window. The merge is not counted.
  assert.ok(who.includes('jane@acme.com'));
  assert.ok(!who.includes('merge@acme.com'), 'merges left out');
  assert.ok(who.includes('lee@acme.com') && !who.includes('old@acme.com'), 'Bitbucket: the next page followed, and only the window');
  const w = contributorsByWindow(r.authors, NOW, [90, 365], { bots: ['*-bot'] });
  // 90 days: Jane (also Jane+wip@ACME.com on GitLab), Opal (a "build" domain is not a bot), Kim, Lee. Sam is older.
  assert.deepEqual(w[90].people.map((p) => p.name).sort(), ['Jane', 'Kim', 'Lee', 'Opal']);
  assert.deepEqual(w[90].botList.map((p) => p.name).sort(), ['ci-bot', 'dependabot[bot]']);
  assert.equal(w[365].developers, 5, 'and Sam, within 12 months');
});

test('repository addresses in any form', () => {
  const k = (u) => repoKey(u)?.key;
  assert.equal(k('https://github.com/Acme/Pay.git'), 'acme/pay');
  assert.equal(k('git@github.com:acme/pay.git'), 'acme/pay');
  assert.equal(k('https://dev.azure.com/acme/My%20Proj/_git/api'), 'acme/my proj/api');
  assert.equal(k('https://acme.visualstudio.com/DefaultCollection/My%20Proj/_git/api'), 'acme/my proj/api');
  assert.equal(k('git@ssh.dev.azure.com:v3/acme/My Proj/api'), 'acme/my proj/api');
  assert.equal(k('https://bb.acme.io/bitbucket/scm/PAY/api.git'), 'pay/api');
  assert.equal(k('https://bb.acme.io/projects/PAY/repos/api/browse'), 'pay/api');
  assert.equal(k('https://gitlab.acme.io/grp/sub/proj/-/tree/main'), 'grp/sub/proj');
  assert.equal(k('ssh://git@gitlab.acme.io:2222/grp/proj.git'), 'grp/proj');
  assert.equal(repoKey('https://127.0.0.1:4101/acme/p').host, '127.0.0.1:4101', 'the port is part of the host');
});

test('a bot by its name, never by a word in a person\'s email domain', () => {
  assert.ok(isBot({ username: 'ci@acme.com' }));
  assert.ok(!isBot({ username: 'jane@build.acme.com' }));
  assert.ok(!isBot({ username: 'opal@acme-system.io' }));
  assert.ok(!isBot({ username: 'jane+ci@acme.com' }), 'a "+tag" is the person\'s own');
});
