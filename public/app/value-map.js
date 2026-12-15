// Labs → Value Map: what the tenant's Checkmarx One has been used for since its first scan, and the value it brought.
// One dashboard on top, everything at once; the detail in tabs below (GET /api/labs/value-map; src/routes/value-map.js).
import { $, can } from './state.js';
import { escapeHtml } from './format.js';
import { api, handleAuthLoss, helpTip, toast } from './core.js';
import { csvText, save, stamp } from '../labs-common.js';
import { SLIDES, drawValueSlides, valuePdf, valuePptx } from './value-slides.js';

const vm = { data: null, timer: null, previews: [], snapshots: null, snapshotsKey: '', picked: null, downloadKey: '' };
const n0 = (v) => (v === null || v === undefined ? '—' : Number(v).toLocaleString(undefined, { maximumFractionDigits: 0 }));
const n1 = (v) => (v === null || v === undefined ? '—' : Number(v).toLocaleString(undefined, { maximumFractionDigits: 1 }));
const many = (n, one, more = `${one}s`) => `${n0(n)} ${Number(n) === 1 ? one : more}`;
const pct = (v) => (v === null || v === undefined ? '—' : `${n1(v)}%`);
const day = (iso) => (iso ? String(iso).slice(0, 10) : '—');
const SEV = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'INFO'];
const SEV_LABEL = { CRITICAL: 'Critical', HIGH: 'High', MEDIUM: 'Medium', LOW: 'Low', INFO: 'Info' };

export async function loadValueMap({ quiet = false } = {}) {
  const q = `since=${encodeURIComponent($('vm-since').value)}&branches=${encodeURIComponent($('vm-branches').value)}&window=${encodeURIComponent($('vm-window')?.value || '90')}`;
  try {
    vm.data = await api(`/api/labs/value-map?${q}`, { quiet: true });
    keepingTipsOpen(render);
  } catch (error) {
    if (handleAuthLoss(error)) return;
    if (!quiet) $('vm-progress').innerHTML = `<span class="status error">${escapeHtml(error.message)}</span>`;
  }
  // While the history is being read, the page follows it every 10 seconds; once read, every minute.
  clearTimeout(vm.timer);
  if (vm.data && !document.getElementById('page-valuemap')?.hidden) vm.timer = setTimeout(() => loadValueMap({ quiet: true }), vm.data.progress.detail?.done ? 60_000 : 10_000);
}

// What each figure, chart and column means: behind the ? beside its name.
const DEFINE = {
  reported: 'Every security issue Checkmarx One reported in the period, each once however many scans report it again. An issue is one result of one engine (SAST, SCA, IaC, …), followed from scan to scan by Checkmarx One\'s similarity ID. With "primary" branches chosen, the primary branch\'s issues; with "all", each issue once whatever branch reports it. Reported = open + fixed in code + changed away.',
  fixed: 'Issues gone from their branch\'s latest scans with nothing like them newly reported in their place: the code was fixed. Each issue once, while it stays gone: one that came back is no longer counted here (see Reoccurred). An issue whose engine did not run in a scan is never counted as fixed. With "all", gone from every branch that reported it. The share is of the issues reported.',
  changedAway: 'Issues gone from a scan, but in that same scan a new issue of the same kind appeared in the same place (the same rule in the same file, or the same vulnerability in the same package). Most likely the code moved or changed rather than being fixed, so Checkmarx One could not match the two; the new one counts as reported. The share is of all issues that closed (fixed in code plus changed away).',
  reoccurred: 'Issues that came back in a later scan after they had been fixed in code, each once however many times it came back. The share is of the issues reported. "Back N times" counts every return: many mean some scans do not report the same results each time (part of the code, or an engine, missing from them).',
  returns: 'Times this project\'s issues came back after a fix, every return counted. Many mean its scans do not report the same results each time: each issue is still counted once.',
  open: 'Issues in the latest scan read of each project\'s primary branch, projects removed from Checkmarx One left out. The bar splits them by severity: critical, high, medium, low and info. While the history is still being read, it is the latest scan read so far.',
  days: 'The average number of days from the scan that first found an issue to the scan it has been gone from since, over the issues fixed in code. One that came back keeps the day it was first found.',
  scans: 'Every scan started in the period, on every branch and with every outcome (completed, failed, canceled). "Failed": scans Checkmarx One marked as failed.',
  projects: 'Projects in the tenant\'s Checkmarx One, removed ones left out. Active: scanned in the last 30 days. Dormant: not scanned in the last 90 days, or never.',
  branches: 'Branches scanned in the period, each project\'s branches counted apart (main in two projects is two branches).',
  integrations: 'The different sources scans were started from, as Checkmarx One records each scan\'s origin: for example Push Webhook, PR Webhook, the CLI, a scheduled or a manual project scan. "Most" is the one that started the most scans.',
  people: 'The people who use the tenant, each counted once: Checkmarx One users and everyone who started a scan. The same email in any case or with a "+tag", and a username that matches an email, are one person. Bots and service accounts are counted apart. "This month": first seen this month.',
  bots: 'Bots, pipelines and service accounts, counted apart from people: those that start scans in Checkmarx One, and those that commit to the scanned repositories (read from the git hosts). An Admin can add name patterns under Developers & licence.',
  developers: 'The unique people who committed to the default branch of the scanned repositories in the window (90 days unless changed under Developers & licence), merges and bots left out, read from the git connections under Settings. This is how Checkmarx counts contributing developers for the licence.',
  licence: 'The developers counted, as a share of the licensed number an Admin entered under Developers & licence. Counted is the higher of the contributing developers and the lines of code ÷ 15 million (one developer for every 15 million lines). Over 105% is high, 95–105% equal, under 95% low.',
  ai: 'Hours of manual review and fixing saved by AI in the whole tenant since MissionZero first read it, worked out as on the Impact page: findings AI Triage cleared as not exploitable, and fixes AI Remediation wrote.',
  chartFindings: 'For each month: issues newly reported, fixed in code, changed away and reoccurred, on the branches chosen at the top. Point at a column for its numbers.',
  chartScans: 'Scans started each month, by where they came from: the five sources with the most scans, and the rest as Other. Point at a column for its numbers.',
  month: 'The calendar month (UTC) of the scan that showed the change.',
  project: 'The project in Checkmarx One. Removed: no longer in Checkmarx One, kept for its history. Dormant: not scanned in the last 90 days.',
  primaryBranch: 'The branch whose results count for the project when "primary" is chosen: its main branch in Checkmarx One, else main or master, else the branch with the most completed scans.',
  branch: 'The branch scanned. "primary" marks the project\'s primary branch.',
  scansCol: 'Scans of this project or branch in the period, every outcome.',
  read: 'Completed scans whose results have been read, of the completed scans. Each scan is compared with the one before it on the same branch.',
  openCol: 'Issues in the latest scan read of the primary branch (of the branch, in a branch row), with their severities.',
  daysCol: 'The average days from first found to fixed in code, for this project\'s issues.',
  firstScan: 'The date of the first scan in Checkmarx One.',
  lastScan: 'The date of the latest scan in Checkmarx One.',
  failed: 'Scans that month that Checkmarx One marked as failed.',
  integration: 'Where the scans came from, as Checkmarx One records each scan\'s origin.',
  share: 'This source\'s scans as a share of all scans in the period.',
  integrationProjects: 'Projects with at least one scan from this source.',
  byBots: 'Scans from this source started by a bot or service account.',
  name: 'The person\'s name, from Checkmarx One where known.',
  ids: 'Every email address and username found for this person, merged into one.',
  knownFrom: 'Where the person was found: a Checkmarx One user, someone who started a scan, or both.',
  personScans: 'Scans this person started in the tenant.',
  personIntegrations: 'The sources this person\'s scans came from.',
  first: 'The first day seen: the day the Checkmarx One user was created or the first scan this person started, whichever is earlier.',
  last: 'The day of the latest scan this person started.',
  developer: 'A unique commit author: the same person under several emails or logins counted once.',
  logins: 'The commit emails and git host logins this developer used.',
  repos: 'Scanned repositories this developer committed to in the window.',
  commits: 'Commits to the default branches in the window, merges left out.',
  lastCommit: 'The day of this developer\'s latest commit in the window.',
  byDev: 'Contributing developers in the window, as a share of the licence.',
  byLoc: 'Lines of code Checkmarx One counted in the scanned projects ÷ the lines of code per developer: one developer for every 15 million lines unless an Admin changes it.',
  counted: 'The higher of the two: by developers or by lines of code. This is the number held against the licence.',
  licensed: 'Contributing developers in the tenant\'s Checkmarx licence, as an Admin entered it below.',
  usage: 'Counted ÷ licensed. Over 105% is high, 95–105% equal, under 95% low.',
  change: 'The change since the last snapshot that differs from now. A snapshot keeps the figures with the time, each time the whole history has been read: the first once it is all read, then after each later reading that found something new, at most one an hour. Shown with "Since: the first scan", which is what snapshots keep.',
  snapTaken: 'When the snapshot was kept: the whole history had been read up to then.',
  snapRead: 'Completed scans read up to the snapshot.',
  snapDevelopers: 'Contributing developers in the 90 days before the snapshot, read from the git hosts.',
  snapChange: 'Each figure with its change from the snapshot before it, in brackets.',
};
/** The page is drawn again every 10 seconds while reading: a definition someone opened stays open through it. */
function keepingTipsOpen(draw) {
  const page = document.getElementById('page-valuemap');
  const tipOf = (button) => document.getElementById((button.getAttribute('aria-controls') || '').split(/\s+/)[0]);
  const before = page ? [...page.querySelectorAll('.help-q')] : [];
  const open = before.flatMap((button, i) => {
    const tip = button.getAttribute('aria-expanded') === 'true' ? tipOf(button) : null;
    return tip ? [{ i, text: tip.textContent, flip: ['vm-tip-start', 'vm-tip-end'].filter((c) => tip.classList.contains(c)) }] : [];
  });
  draw();
  if (!open.length) return;
  const after = [...page.querySelectorAll('.help-q')];
  for (const { i, text, flip } of open) {
    const tip = after[i] && tipOf(after[i]);
    if (!tip || tip.textContent !== text) continue;
    tip.classList.add('help-open', ...flip);
    after[i].setAttribute('aria-expanded', 'true');
  }
}

const fig = (label, value, note = '', tone = '', define = '') => {
  const help = define ? helpTip(define, { className: 'help-note vm-tip' }) : { button: '', text: '' };
  return `<div class="vm-fig${tone ? ` ${tone}` : ''}"><span class="vm-kh"><span class="vm-k" title="${escapeHtml(label.replace(/<[^>]*>/g, ''))}">${label}</span>${help.button}</span><b>${value}</b>${note ? `<small>${note}</small>` : ''}${help.text}</div>`;
};

function sevBar(by, total) {
  if (!total) return '';
  return `<span class="vm-sev" aria-label="Open by severity">${SEV.filter((s) => by?.[s]).map((s) => `<i class="sev-${s.toLowerCase()}" style="flex:${by[s]}" title="${SEV_LABEL[s]}: ${n0(by[s])}"></i>`).join('')}</span>`;
}

/** The change since the last snapshot that differs from now, beside a tile's figure. */
function changeChip(v, key) {
  const c = v.snapshots?.change;
  const n = c?.by?.[key];
  if (!n) return '';
  const when = new Date(c.at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  return ` <span class="vm-delta ${n > 0 ? 'up' : 'down'}" title="${escapeHtml(`${n > 0 ? '+' : ''}${n1(n)} since the snapshot of ${when}`)}">${n > 0 ? '▲' : '▼'} ${n1(Math.abs(n))}</span>`;
}

function render() {
  const v = vm.data;
  const d = v.dashboard;
  const c = (key) => changeChip(v, key);
  const p = v.progress;
  const u = v.usage?.licence ?? {};
  renderStatus(v);
  renderDownload(v);
  // How far the history has been read (the bar at the bottom says more).
  $('vm-progress').innerHTML = !p.scans
    ? `<span>${v.error ? escapeHtml(v.error) : 'Reading the tenant\'s projects and scans from Checkmarx One… the figures fill in as it goes.'}</span>`
    : `<span class="vm-bar" style="--p:${Math.round((p.walked / p.scans) * 100)}%"></span> <span>History read: ${n0(p.walked)} of ${n0(p.scans)} completed scans (primary branches ${p.primaryDone ? 'done' : `${n0(p.primaryWalked)} of ${n0(p.primaryScans)}`}).</span>${p.done ? ' <span>Up to date; new scans are read every hour.</span>' : ' <span>The figures grow as more is read.</span>'}${snapshotLine(v)}${v.error ? ` <span class="status error">${escapeHtml(v.error)}</span>` : ''}${countingLine(v)}`;
  const usageTone = u.state === 'high' ? 'bad' : u.state === 'low' ? 'warn' : u.state === 'equal' ? 'ok' : '';
  $('vm-dash').innerHTML = [
    fig('Findings reported', n0(d.reported) + c('reported'), 'each issue once', '', DEFINE.reported),
    fig('Fixed in code', n0(d.fixed) + c('fixed'), `${pct(d.fixedShare)} of reported`, 'ok', DEFINE.fixed),
    fig('Changed away', n0(d.changedAway) + c('changedAway'), `${pct(d.changedAwayShare)} of closures`, 'warn', DEFINE.changedAway),
    fig('Reoccurred', n0(d.reoccurred) + c('reoccurred'), `${pct(d.reoccurredShare)} of reported${d.returns > d.reoccurred ? ` · back ${n0(d.returns)} times` : ''}`, d.reoccurred ? 'bad' : '', DEFINE.reoccurred),
    fig('Open now', n0(d.open) + c('open'), sevBar(d.openBy, d.open), '', DEFINE.open),
    fig('Days to fix', (d.avgFixDays === null ? '—' : n1(d.avgFixDays)) + c('avgFixDays'), 'on average', '', DEFINE.days),
    fig('Scans', n0(d.scans) + c('scans'), `${n0(d.failedScans)} failed`, '', DEFINE.scans),
    fig('Projects', n0(d.projects) + c('projects'), `${n0(d.activeProjects)} active · ${n0(d.dormantProjects)} dormant`, '', DEFINE.projects),
    fig('Branches', n0(d.branches) + c('branches'), '', '', DEFINE.branches),
    fig('Integrations', n0(d.integrations) + c('integrations'), d.topIntegration ? `most: ${escapeHtml(d.topIntegration)}` : '', '', DEFINE.integrations),
    fig('People onboarded', n0(d.people) + c('people'), `${n0(d.peopleThisMonth)} this month`, '', DEFINE.people),
    fig('Bots', n0(d.bots + (v.usage?.bots ?? 0)) + c('bots'), `${n0(d.bots)} start scans · ${n0(v.usage?.bots ?? 0)} commit`, '', DEFINE.bots),
    fig(`Contributing developers (${v.usage?.days ?? 90} d)`, u.known ? n0(u.developers) : '—', u.known ? `${many(v.usage.bots, 'bot')} apart` : 'from the git hosts', '', DEFINE.developers),
    fig('Licence usage', pct(u.pct), u.state ? `${u.state.toUpperCase()} · ${n0(u.counted)} of ${n0(u.licensed)}` : 'licence not given', usageTone, DEFINE.licence),
    fig('AI hours saved', d.ai ? n1(d.ai.hours) : '—', d.ai ? `${n0(d.ai.noiseRemoved)} cleared · ${n0(d.ai.aiFixed)} fixed` : '', '', DEFINE.ai),
  ].join('');
  renderCharts(v);
  renderLifecycle(v);
  renderProjects(v);
  renderBranches(v);
  renderIntegrations(v);
  renderPeople(v);
  renderLicence(v);
  renderReport();
  loadSnapshots(v);
}

/**
 * Counting each issue once (from MZ-01.01.34): while a history counted the old way is read again, say so; and when issues
 * keep coming back, say where (those projects' scans do not report the same results each time).
 */
function countingLine(v) {
  const d = v.dashboard;
  const parts = [];
  if (v.recountedAt && !v.progress.done) parts.push('<span class="status warn">Counting again, each issue once: the history is read again from Checkmarx One, and the figures grow as it goes.</span>');
  if (d.returns >= Math.max(100, 2 * d.reoccurred) && d.returnsTop?.length) {
    parts.push(`<span class="status warn">Issues came back ${n0(d.returns)} times: some scans do not report the same results each time. Each issue is counted once. Most of all in:</span> <span translate="no">${d.returnsTop.map((p) => `${escapeHtml(p.name)} (${n0(p.returns)})`).join(', ')}</span>`);
  }
  return parts.length ? ` ${parts.join(' ')}` : '';
}

/** "Snapshot of …": the last one kept, and the change chips' ?. */
function snapshotLine(v) {
  const s = v.snapshots;
  if (!s) return '';
  const help = helpTip(DEFINE.change, { className: 'help-note vm-tip' });
  const text = s.count
    ? `Last snapshot ${escapeHtml(new Date(s.last).toLocaleString())} (${many(s.count, 'snapshot')} kept)${s.change ? `; ▲▼ beside a figure: its change since ${escapeHtml(new Date(s.change.at).toLocaleString())}` : ''}.`
    : 'A snapshot of the figures is kept once the whole history has been read, then after each later reading that finds something new.';
  return ` <span class="vm-snapline">${text}${help.button}${help.text}</span>`;
}

/** The Snapshots tab: read again only when a new snapshot was kept, or the branches chosen changed. */
async function loadSnapshots(v) {
  const key = `${v.snapshots?.count ?? 0}|${v.snapshots?.last ?? ''}`;
  if (vm.snapshotsKey === key && vm.snapshots) return renderSnapshots(v);
  vm.snapshotsKey = key;
  try {
    vm.snapshots = (await api('/api/labs/value-map/snapshots', { quiet: true })).snapshots ?? [];
  } catch {
    vm.snapshots = vm.snapshots ?? [];
  }
  renderSnapshots(vm.data ?? v);
}

const SNAP_COLUMNS = [
  ['Reported', (s, b) => s[b]?.reported, 'reported'],
  ['Fixed in code', (s, b) => s[b]?.fixed, 'fixed'],
  ['Changed away', (s, b) => s[b]?.changedAway, 'changedAway'],
  ['Reoccurred', (s, b) => s[b]?.reoccurred, 'reoccurred'],
  ['Open', (s, b) => s[b]?.open, 'open'],
  ['Scans', (s, b) => s[b]?.scans, 'scans'],
  ['Projects', (s, b) => s[b]?.projects, 'projects'],
  ['People', (s, b) => s[b]?.people, 'people'],
  ['Developers (90 d)', (s) => s.usage?.developers, 'snapDevelopers'],
];

function renderSnapshots(v) {
  const box = document.getElementById('vm-snapshots');
  if (!box) return;
  const list = vm.snapshots ?? [];
  const b = v.branches === 'all' ? 'all' : 'primary';
  const cell = (now, then) => {
    if (now === null || now === undefined) return td('—', true);
    const d = then === null || then === undefined ? 0 : Math.round((now - then) * 10) / 10;
    return td(`${n0(now)}${d ? ` <span class="vm-delta ${d > 0 ? 'up' : 'down'}">(${d > 0 ? '+' : '−'}${n1(Math.abs(d))})</span>` : ''}`, true);
  };
  // Kept before MZ-01.01.34 (every disappearance a fix): marked, and never compared with one counted each issue once.
  const counted = (s) => s?.counting === v.counting;
  const rows = list.map((s, i) => [s, counted(s) === counted(list[i - 1]) ? list[i - 1] : null]).reverse().map(([s, prev]) => `<tr class="${counted(s) ? '' : 'vm-old-count'}">${td(`${escapeHtml(new Date(s.at).toLocaleString())}${counted(s) ? '' : ' <span class="badge" title="Counted before each issue was counted once (MZ-01.01.34): not comparable with the newer snapshots">old counting</span>'}`)}${cell(s.walked, prev?.walked)}${SNAP_COLUMNS.map(([, get]) => cell(get(s, b), prev ? get(prev, b) : null)).join('')}</tr>`);
  const head = [{ label: 'Taken', help: DEFINE.snapTaken }, { label: 'Scans read', num: true, help: DEFINE.snapRead }, ...SNAP_COLUMNS.map(([label, , k]) => ({ label, num: true, help: DEFINE[k] }))];
  box.innerHTML = `<div class="vm-tools"><span class="hint">The figures kept with their time, newest first, ${b === 'all' ? 'all branches' : 'primary branches'}, since the first scan. ${escapeHtml(DEFINE.snapChange)} A snapshot is kept once the whole history has been read, then after each later reading that found something new (new scans are read every hour), at most one an hour.</span>${exportButton('snapshots')}</div>${tableHtml(head, rows, { empty: 'No snapshot yet: the first is kept once the whole history has been read.' })}`;
}

const span = (min) => (min === null || min === undefined ? null : min < 1 ? 'under a minute' : min < 60 ? `${Math.round(min)} min` : min < 48 * 60 ? `${Math.floor(min / 60)} h ${Math.round(min % 60)} min` : `${Math.round(min / 1440)} days`);
function ago(iso) {
  if (!iso) return '';
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  return s < 60 ? 'just now' : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86_400 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86_400)} days ago`;
}

/** The bar at the bottom: how far the reading has got, step by step, its pace, the time left and what it reads now. */
function renderStatus(v) {
  const box = $('vm-status');
  const d = v.progress.detail;
  if (!d) {
    box.hidden = true;
    return;
  }
  box.hidden = false;
  // Someone is choosing the speed or typing a cap: the bar is drawn again on the next refresh, not under their hand.
  if (['vm-speed', 'vm-cap'].includes(document.activeElement?.id)) return;
  const current = d.steps.find((x) => !x.done);
  const figure = (x) => {
    if (x.id === 'results') return `${n0(x.count)} / ${x.estimated ? '~' : ''}${n0(x.of)}${x.primary?.of ? ` <small>(primary ${n0(x.primary.count)} / ${n0(x.primary.of)})</small>` : ''}`;
    if (x.of !== null && x.of !== undefined) return `${n0(x.count)} / ${n0(x.of)}`;
    return x.done ? n0(x.count) : '…';
  };
  const steps = d.steps.map((x, i) => `<li class="${x.done ? 'done' : x === current ? 'now' : 'todo'}" title="${escapeHtml(x.at ? `Read ${new Date(x.at).toLocaleString()}` : x.done ? 'Read' : x === current ? 'Being read' : 'Still to read')}"><span class="vm-step-n" aria-hidden="true">${x.done ? '✓' : i + 1}</span><span>${escapeHtml(x.label)}</span><b>${figure(x)}</b></li>`).join('');
  const left = span(d.etaMinutes);
  const rate = (n) => (n >= 10 ? n0(n) : n1(n));
  const pace = [d.scansPerMinute ? `${rate(d.scansPerMinute)} scans a minute` : '', d.leftProjects && d.projectsPerMinute ? `${rate(d.projectsPerMinute)} projects' scan lists a minute` : ''].filter(Boolean).join(' · ');
  const line = d.done
    ? `<span><b>Up to date.</b> The whole history is read: ${n0(v.progress.walked)} scans of ${n0(v.dashboard.projects)} projects. New scans are read every hour${d.lastTickAt ? `; last read ${ago(d.lastTickAt)}` : ''}.</span>`
    : `<span><b>${n1(d.percent)}%</b> read</span><span>${left ? `about <b>${left}</b> left` : 'working out the time left (a few minutes of reading first)'}${pace ? ` at ${pace}` : ''}</span><span class="vm-now">${d.activity ? `Now: ${escapeHtml(d.activity.text)}` : `Next reading within a minute${d.lastTickAt ? ` (last ${ago(d.lastTickAt)})` : ''}`}</span>`;
  const c = d.control ?? { paused: false, speed: 'full', cap: 0 };
  const capTitle = 'The most requests Value Map sends to Checkmarx One in any 5 minutes: each page of results, each list of scans, each retry. Reaching it, the reading waits for room; people\'s own pages are never held back by it. 0: no cap.';
  const pausedLine = c.paused ? `<span class="vm-paused"><b>Paused</b>${c.by ? ` by ${escapeHtml(c.by)}` : ''}${c.at ? ` ${ago(c.at)}` : ''}: nothing is read from Checkmarx One until reading is resumed.</span>` : '';
  const controls = c.canChange
    ? `<span class="vm-control"><button type="button" class="sm${c.paused ? ' primary' : ''}" id="vm-pause" data-paused="${c.paused ? '1' : '0'}">${c.paused ? 'Resume reading' : 'Pause reading'}</button><label>Speed <select id="vm-speed"><option value="full"${c.speed === 'full' ? ' selected' : ''}>Full: ${n0(c.readers && c.speed === 'full' ? c.readers : 8)} at once</option><option value="gentle"${c.speed === 'gentle' ? ' selected' : ''}>Gentle: 2 at once, a round a minute</option></select></label><label title="${escapeHtml(capTitle)}">At most <input type="number" id="vm-cap" min="0" max="100000" step="100" value="${Number(c.cap) || 0}" aria-describedby="vm-cap-unit"> <span id="vm-cap-unit">requests / 5 min</span></label></span>`
    : `<span class="vm-control hint">${[c.paused ? '' : c.speed === 'gentle' ? 'Reading gently (2 at once).' : '', c.cap ? `At most ${n0(c.cap)} requests to Checkmarx One per 5 minutes.` : ''].filter(Boolean).join(' ')}</span>`;
  box.classList.toggle('is-done', d.done);
  box.classList.toggle('is-paused', Boolean(c.paused));
  box.innerHTML = `<div class="vm-status-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${d.percent}" aria-label="History read"><i style="width:${d.percent}%"></i></div><div class="vm-status-line">${c.paused ? pausedLine : line}${controls}${d.startedAt ? `<span class="vm-since">Started ${escapeHtml(new Date(d.startedAt).toLocaleString())}</span>` : ''}<a class="vm-log" href="/api/labs/value-map/log" download title="Every scan read or failed (with Checkmarx One's answer), each round, each scan set aside and each snapshot, with their times: one JSON line each">Download log</a></div><ol class="vm-steps">${steps}</ol>${readingLine(d)}`;
}

/**
 * Where the time goes, over the last 5 minutes: each scan's read (its results and pages), the wait for a free
 * connection behind what people are doing, Checkmarx One asking to slow down, and scans it failed on.
 */
function readingLine(d) {
  const r = d.reading;
  const a = d.setAside ?? { count: 0, last: [] };
  if (!r && !a.count) return '';
  const parts = [];
  const q = r?.requests;
  if (q && (q.count || q.waiting)) parts.push(q.waiting ? `<b class="vm-capped">${n0(q.count)} requests to Checkmarx One, the cap of ${n0(q.cap)}: waiting for room</b>` : `${n0(q.count)} requests to Checkmarx One${q.cap ? ` of the ${n0(q.cap)} allowed` : ''}`);
  if (r?.scans) parts.push(`each scan ${n1(r.secondsPerScan)} s on average (${n0(r.resultsPerScan)} results, ${n1(r.pagesPerScan)} ${r.pagesPerScan === 1 ? 'page' : 'pages'}), ${r.readers} read at once`);
  else if (r && !d.done) parts.push(`${r.readers} scans read at once`);
  if (r?.waitSeconds) parts.push(`waiting ${n1(r.waitSeconds)} s a request behind what people are doing`);
  if (r?.slowDowns) parts.push(`Checkmarx One asked to slow down ${many(r.slowDowns, 'time')}`);
  if (r?.failed) parts.push(`${many(r.failed, 'scan')} failed in the last 5 minutes (tried again; set aside after 3 tries)`);
  if (a.count) parts.push(`${many(a.count, 'scan')} set aside, counted as read`);
  const why = [r?.lastError ? `Last error: ${r.lastError.text}` : '', ...(a.last ?? []).slice(0, 3).map((x) => `${x.project} / ${x.branch || '(no branch)'}, scan of ${String(x.scanAt ?? '').slice(0, 10)}: ${x.reason}`)].filter(Boolean).join('\n');
  return parts.length ? `<p class="vm-reading"${why ? ` title="${escapeHtml(why)}"` : ''}>Last 5 minutes: ${parts.join(' · ')}.${r?.lastError ? ` <span class="status error">${escapeHtml(r.lastError.text)}</span>` : ''}</p>` : '';
}

/** Two compact charts: the lifecycle by month, and scans by month by where they came from. */
function renderCharts(v) {
  const months = v.months.slice(-18);
  const bars = (rows, series, height = 90) => {
    const max = Math.max(1, ...rows.map((r) => series.reduce((n, [k]) => n + (r[k] ?? 0), 0)));
    return `<div class="vm-bars" style="--h:${height}px">${rows.map((r) => `<span class="vm-col" title="${escapeHtml(`${r.month}: ${series.map(([k, l]) => `${l} ${n0(r[k] ?? 0)}`).join(', ')}`)}">${series.map(([k, , cls]) => `<i class="${cls}" style="height:${((r[k] ?? 0) / max) * 100}%"></i>`).join('')}<em>${escapeHtml(r.month.slice(2))}</em></span>`).join('')}</div>`;
  };
  // A series named from the tenant's data (where scans came from) is a name, never translated; "Other" and the
  // lifecycle's words are.
  const key = (series) => `<span class="vm-key">${series.map(([, l, cls, name]) => `<span${name ? ' translate="no"' : ''}><i class="${cls}"></i>${escapeHtml(l)}</span>`).join('')}</span>`;
  const life = [['reported', 'Reported', 'c-rep'], ['fixed', 'Fixed in code', 'c-fix'], ['changedAway', 'Changed away', 'c-chg'], ['reoccurred', 'Reoccurred', 'c-reo']];
  const top = v.integrations.slice(0, 5).map((i) => i.origin);
  const scanRows = months.map((m) => ({ month: m.month, ...Object.fromEntries(top.map((o, i) => [`o${i}`, m.origins?.[o] ?? 0])), other: Object.entries(m.origins ?? {}).filter(([o]) => !top.includes(o)).reduce((n, [, c]) => n + c, 0) }));
  const scanSeries = [...top.map((o, i) => [`o${i}`, o, `c-o${i}`, true]), ['other', 'Other', 'c-oth']];
  $('vm-charts').innerHTML = months.length
    ? [['Findings, month by month', life, months, DEFINE.chartFindings], ['Scans by integration', scanSeries, scanRows, DEFINE.chartScans]].map(([title, series, rows, define]) => {
        const help = helpTip(define, { className: 'help-note vm-tip' });
        return `<figure><figcaption><span class="vm-kh">${title}${help.button}</span> ${key(series)}${help.text}</figcaption>${bars(rows, series)}</figure>`;
      }).join('')
    : '';
}

function tableHtml(head, rows, { empty = 'Nothing yet.' } = {}) {
  if (!rows.length) return `<p class="hint">${empty}</p>`;
  const th = (h) => {
    if (!h.help) return `<th${h.num ? ' class="num"' : ''}>${escapeHtml(h.label ?? h)}</th>`;
    const help = helpTip(h.help, { className: 'th-help vm-tip' });
    return `<th class="${h.num ? 'num ' : ''}th-help-host">${escapeHtml(h.label)}${help.button}${help.text}</th>`;
  };
  return `<div class="table-wrap"><table class="probe vm-table"><thead><tr>${head.map(th).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
}
const td = (v, num = false) => `<td${num ? ' class="num"' : ''}>${v}</td>`;
const exportButton = (id) => `<button type="button" class="sm" data-vm-csv="${id}">Export CSV</button>`;

function renderLifecycle(v) {
  const rows = [...v.months].reverse().map((m) => `<tr>${td(escapeHtml(m.month))}${td(n0(m.reported), true)}${td(n0(m.fixed), true)}${td(n0(m.changedAway), true)}${td(n0(m.reoccurred), true)}${td(n0(m.scans), true)}${td(n0(m.failed), true)}</tr>`);
  $('vm-lifecycle').innerHTML = `<div class="vm-tools"><span class="hint">Each issue once per project${v.branches === 'all' ? ', whatever branch reports it' : ', on its primary branch'}. <b>Fixed in code</b>: gone from the next scan of its branch with nothing like it in its place. <b>Changed away</b>: gone, but the same rule in the same file (or the same vulnerability in the same package) was newly reported: the code changed. <b>Reoccurred</b>: back after it was fixed.</span>${exportButton('lifecycle')}</div>${tableHtml([{ label: 'Month', help: DEFINE.month }, { label: 'Reported', num: true, help: DEFINE.reported }, { label: 'Fixed in code', num: true, help: DEFINE.fixed }, { label: 'Changed away', num: true, help: DEFINE.changedAway }, { label: 'Reoccurred', num: true, help: DEFINE.reoccurred }, { label: 'Scans', num: true, help: DEFINE.scansCol }, { label: 'Failed', num: true, help: DEFINE.failed }], rows)}`;
}

function renderProjects(v) {
  const rows = v.projects.map((p) => `<tr class="${p.removed ? 'vm-removed' : ''}"><td><details><summary>${escapeHtml(p.name)}${p.removed ? ' <span class="badge">removed</span>' : ''}${p.dormant && !p.removed ? ' <span class="badge warn">dormant</span>' : ''}</summary>${p.branches.length ? `<table class="vm-sub"><tbody>${p.branches.map((b) => `<tr><td>${escapeHtml(b.name || '(no branch)')}${b.primary ? ' <span class="badge ok">primary</span>' : ''}</td>${td(`${n0(b.walked)} / ${n0(b.completed)} read`, true)}${td(n0(b.reported), true)}${td(n0(b.fixed), true)}${td(n0(b.changedAway), true)}${td(n0(b.reoccurred), true)}${td(n0(b.open), true)}${td(day(b.last), true)}</tr>`).join('')}</tbody></table>` : ''}</details></td>${td(escapeHtml(p.primary || '—'))}${td(n0(p.scans), true)}${td(n0(p.reported), true)}${td(n0(p.fixed), true)}${td(n0(p.changedAway), true)}${td(n0(p.reoccurred), true)}${td(`${n0(p.open)} ${sevBar(Object.fromEntries(Object.entries(p.openBy ?? {}).map(([k, n]) => [{ c: 'CRITICAL', h: 'HIGH', m: 'MEDIUM', l: 'LOW', i: 'INFO' }[k], n])), p.open)}`, true)}${td(p.avgFixDays === null ? '—' : n1(p.avgFixDays), true)}${td(n0(p.returns ?? 0), true)}${td(day(p.lastScan), true)}</tr>`);
  $('vm-projects').innerHTML = `<div class="vm-tools"><span class="hint">Open a project for its branches (scans read, and each branch's own counts).</span>${exportButton('projects')}</div>${tableHtml([{ label: 'Project', help: DEFINE.project }, { label: 'Primary branch', help: DEFINE.primaryBranch }, { label: 'Scans', num: true, help: DEFINE.scansCol }, { label: 'Reported', num: true, help: DEFINE.reported }, { label: 'Fixed', num: true, help: DEFINE.fixed }, { label: 'Changed away', num: true, help: DEFINE.changedAway }, { label: 'Reoccurred', num: true, help: DEFINE.reoccurred }, { label: 'Open', num: true, help: DEFINE.openCol }, { label: 'Days to fix', num: true, help: DEFINE.daysCol }, { label: 'Came back', num: true, help: DEFINE.returns }, { label: 'Last scan', num: true, help: DEFINE.lastScan }], rows)}`;
}

function renderBranches(v) {
  const list = v.projects.flatMap((p) => p.branches.map((b) => ({ project: p.name, ...b })));
  const rows = list.sort((a, b) => (b.last ?? '').localeCompare(a.last ?? '')).map((b) => `<tr>${td(escapeHtml(b.project))}${td(`${escapeHtml(b.name || '(no branch)')}${b.primary ? ' <span class="badge ok">primary</span>' : ''}`)}${td(n0(b.scans), true)}${td(`${n0(b.walked)} / ${n0(b.completed)}`, true)}${td(n0(b.open), true)}${td(day(b.first), true)}${td(day(b.last), true)}</tr>`);
  $('vm-branches-tab').innerHTML = `<div class="vm-tools"><span class="hint">Every branch scanned. Choose "All" branches above to see them in the lifecycle too.</span>${exportButton('branches')}</div>${tableHtml([{ label: 'Project', help: DEFINE.project }, { label: 'Branch', help: DEFINE.branch }, { label: 'Scans', num: true, help: DEFINE.scansCol }, { label: 'Read', num: true, help: DEFINE.read }, { label: 'Open', num: true, help: DEFINE.openCol }, { label: 'First scan', num: true, help: DEFINE.firstScan }, { label: 'Last scan', num: true, help: DEFINE.lastScan }], rows)}`;
}

function renderIntegrations(v) {
  const total = v.integrations.reduce((n, i) => n + i.scans, 0);
  const rows = v.integrations.map((i) => `<tr>${td(escapeHtml(i.origin))}${td(n0(i.scans), true)}${td(pct(total ? (i.scans / total) * 100 : null), true)}${td(n0(i.projects), true)}${td(n0(i.bots), true)}${td(day(i.first), true)}${td(day(i.last), true)}</tr>`);
  const engines = Object.entries(v.dashboard.engines ?? {}).sort((a, b) => b[1] - a[1]).map(([e, n]) => `<span class="vm-chip">${escapeHtml(e)} <b>${n0(n)}</b></span>`).join('');
  $('vm-integrations').innerHTML = `<div class="vm-tools"><span class="hint">Where scans came from (Checkmarx One's source of each scan). Projects connected to a repository: <b>${n0(v.dashboard.repoProjects)}</b> of ${n0(v.dashboard.projects)}.</span>${exportButton('integrations')}</div><p class="vm-chips">Engines run: ${engines || '—'}</p>${tableHtml([{ label: 'Integration', help: DEFINE.integration }, { label: 'Scans', num: true, help: DEFINE.scansCol }, { label: 'Share', num: true, help: DEFINE.share }, { label: 'Projects', num: true, help: DEFINE.integrationProjects }, { label: 'By bots', num: true, help: DEFINE.byBots }, { label: 'First', num: true, help: DEFINE.firstScan }, { label: 'Last', num: true, help: DEFINE.lastScan }], rows)}`;
}

function renderPeople(v) {
  const person = (p) => `<tr>${td(escapeHtml(p.name || '—'))}${td(escapeHtml([...p.emails, ...p.usernames.filter((u) => !p.emails.includes(u))].join(', ')))}${td(escapeHtml(p.sources.join(', ')))}${td(n0(p.scans), true)}${td(escapeHtml(Object.keys(p.origins ?? {}).join(', ') || '—'))}${td(day(p.first), true)}${td(day(p.last), true)}</tr>`;
  const head = [{ label: 'Name', help: DEFINE.name }, { label: 'Emails and usernames', help: DEFINE.ids }, { label: 'Known from', help: DEFINE.knownFrom }, { label: 'Scans', num: true, help: DEFINE.personScans }, { label: 'Integrations', help: DEFINE.personIntegrations }, { label: 'First', num: true, help: DEFINE.first }, { label: 'Last', num: true, help: DEFINE.last }];
  $('vm-people').innerHTML = `<div class="vm-tools"><span class="hint"><b>${n0(v.people.length)}</b> people, one each: the same email in any case or with a "+tag", and a username that is an email's name part or has a known address, are one person. <b>${n0(v.bots.length)}</b> bots and service accounts, apart.</span>${exportButton('people')}</div>${tableHtml(head, v.people.map(person), { empty: 'No people yet: they come from Checkmarx One users and scan initiators.' })}<h4 class="vm-h4">Bots and service accounts (${n0(v.bots.length)})</h4>${tableHtml(head, v.bots.map(person), { empty: 'None found.' })}`;
}

function renderLicence(v) {
  const s = v.usage;
  const u = s.licence;
  const admin = can('integration.cxone');
  const state = u.state ? `<span class="badge ${u.state === 'high' ? 'bad' : u.state === 'low' ? 'warn' : 'ok'}">${u.state.toUpperCase()}</span>` : '';
  const people = s.people.map((p) => `<tr>${td(escapeHtml(p.name))}${td(escapeHtml(p.emails.join(', ') || p.logins.join(', ')))}${td(n0(p.repos), true)}${td(n0(p.commits), true)}${td(day(p.lastCommitAt), true)}</tr>`);
  const bots = s.botList.map((p) => `<tr>${td(escapeHtml(p.name))}${td(escapeHtml(p.emails.join(', ') || p.logins.join(', ')))}${td(n0(p.repos), true)}${td(n0(p.commits), true)}${td(day(p.lastCommitAt), true)}</tr>`);
  const windowHelp = helpTip('How far back commits count: 90 days is how Checkmarx counts contributing developers for the licence; up to 12 months to see the trend.', { className: 'help-note vm-tip' });
  const head = [{ label: 'Developer', help: DEFINE.developer }, { label: 'Emails or logins', help: DEFINE.logins }, { label: 'Repositories', num: true, help: DEFINE.repos }, { label: 'Commits', num: true, help: DEFINE.commits }, { label: 'Last commit', num: true, help: DEFINE.lastCommit }];
  $('vm-licence').innerHTML = `<div class="vm-tools"><label>Window ${windowHelp.button}${windowHelp.text} <select id="vm-window">${s.windows.map((w) => `<option value="${w}"${w === s.days ? ' selected' : ''}>${w === 365 ? 'last 12 months' : `last ${w} days`}</option>`).join('')}</select></label><span class="hint">Contributing developers: the unique people who committed to the default branch of the repositories scanned (merges left out), read the way cloc-fusion reads them, through the git connections under Settings${s.readAt ? ` (read ${escapeHtml(new Date(s.readAt).toLocaleString())}; ${n0(s.repos)} repositories, ${n0(s.unread)} not found through a connection)` : ' (read once the history has been read)'}.</span>${exportButton('licence')}</div>
  <div class="vm-licence">
    ${fig('By developers', u.known ? n0(u.developers) : '—', u.licensed ? `${pct(u.byDevPct)} of the licence` : '', '', DEFINE.byDev)}
    ${fig('By lines of code', n0(u.byLoc), `${n0(u.loc)} lines in ${n0(s.locProjects)} projects ÷ ${n0(u.locPerDeveloper)}`, '', DEFINE.byLoc)}
    ${fig('Counted', n0(u.counted), u.extra ? `${n0(u.extra)} more for the code` : 'the higher of the two', 'key', DEFINE.counted)}
    ${fig('Licensed', u.licensed ? n0(u.licensed) : '—', 'contributing developers', '', DEFINE.licensed)}
    ${fig('Usage', `${pct(u.pct)} ${state}`, 'over 105% high · 95–105% equal · under 95% low', u.state === 'high' ? 'bad' : u.state === 'low' ? 'warn' : u.state === 'equal' ? 'ok' : '', DEFINE.usage)}
  </div>
  ${admin ? `<form class="vm-licence-form" id="vm-licence-form"><label>Licensed contributing developers <input type="number" min="0" step="1" id="vm-licensed" value="${escapeHtml(v.licenceSettings.licensed || '')}"></label><label>Lines of code per developer <input type="number" min="1" step="1000000" id="vm-locper" value="${escapeHtml(v.licenceSettings.locPerDeveloper)}"></label><label>Also bots <input type="text" id="vm-bots" maxlength="400" placeholder="svc-*, *jenkins*" value="${escapeHtml((v.licenceSettings.bots ?? []).join(', '))}"></label><button type="submit" class="sm primary">Save</button><span class="hint">From the tenant's Checkmarx licence. Saved in this tenant; in the audit log.</span></form>` : ''}
  ${s.errors?.length ? `<p class="hint">Not read: ${s.errors.map(escapeHtml).join(' ')}</p>` : ''}
  ${tableHtml(head, people, { empty: 'No commit authors read yet.' })}<h4 class="vm-h4">Bots (${n0(s.bots)}), not counted</h4>${tableHtml(head, bots, { empty: 'None.' })}`;
}

function renderReport() {
  const box = $('vm-report');
  if (box.dataset.ready) return;
  box.dataset.ready = '1';
  box.innerHTML = `<div class="vm-report-form"><fieldset><legend>Slides</legend>${SLIDES.map(([id, label]) => `<label class="check"><input type="checkbox" data-vm-slide="${id}" checked> ${escapeHtml(label)}</label>`).join('')}</fieldset><label>Customer <input type="text" id="vm-customer" maxlength="80" placeholder="Acme Bank"></label><label>Prepared by <input type="text" id="vm-prepared" maxlength="80"></label><div class="actions compact"><button type="button" class="sm" id="vm-preview">Preview</button><button type="button" class="sm primary" id="vm-pptx">Download PowerPoint</button><button type="button" class="sm primary" id="vm-pdf">Download PDF</button></div><p class="hint">16:9 slides in the Checkmarx summary template, made in your browser from the figures above (the period and branches chosen at the top). The PowerPoint has each slide's points in its notes.</p></div><div class="vm-previews" id="vm-previews"></div>`;
}

async function buildSlides() {
  const chosen = [...document.querySelectorAll('[data-vm-slide]:checked')].map((b) => b.dataset.vmSlide);
  if (!chosen.length) throw new Error('Choose at least one slide.');
  const since = $('vm-since');
  const meta = {
    customer: $('vm-customer').value.trim(),
    preparedBy: $('vm-prepared').value.trim(),
    period: since.value === 'all' ? 'Since the first scan' : `Last ${since.selectedOptions[0].textContent}`,
    branches: $('vm-branches').value === 'all' ? 'all branches' : 'primary branches',
  };
  return { pages: await drawValueSlides(vm.data, chosen, meta), name: `${(meta.customer || 'Checkmarx').replace(/[^\w.-]+/g, '_')}_Value-Map_${stamp()}` };
}

/**
 * Download data: a checkbox for each figure, by group (all chosen at first), and one workbook: the figures, how each
 * is worked out, and the raw records behind them. Drawn once; the page's refreshes only update the line under it.
 */
function renderDownload(v) {
  const box = $('vm-download');
  const groups = v.downloads ?? [];
  if (!box || !groups.length) return;
  const all = groups.flatMap((g) => g.items.map((i) => i.id));
  vm.picked ??= new Set(all);
  const key = all.join(',');
  if (vm.downloadKey !== key) {
    vm.downloadKey = key;
    const item = (i) => `<label class="vm-dl-item"><input type="checkbox" data-vm-pick="${escapeHtml(i.id)}"${vm.picked.has(i.id) ? ' checked' : ''}><span>${escapeHtml(i.label)}${i.raw.length ? `<small translate="no">${escapeHtml(i.raw.join(', '))}</small>` : '<small>no raw sheet</small>'}</span></label>`;
    box.innerHTML = `<div class="vm-dl-bar"><span class="hint" id="vm-dl-scope"></span><span class="vm-dl-actions"><button type="button" class="sm" data-vm-pick-all="1">Select all</button><button type="button" class="sm" data-vm-pick-all="0">Clear</button></span></div>`
      + `<div class="vm-dl-groups">${groups.map((g, n) => `<fieldset class="vm-dl-group"><legend><label><input type="checkbox" data-vm-pick-group="${n}"> ${escapeHtml(g.group)}</label></legend>${g.items.map(item).join('')}</fieldset>`).join('')}</div>`
      + `<div class="vm-dl-sum"><span id="vm-dl-sheets"></span><button type="button" class="primary" id="vm-dl-go">Download workbook</button></div>`
      + `<p class="hint">One .xlsx file for Excel, LibreOffice or Google Sheets. <b>Figures</b>: each figure chosen, with its period and branches. <b>How it is calculated</b>: its definition, formula, where it comes from in Checkmarx One, and how to work it out again from the raw sheets. <b>Raw</b>: every record behind the figures chosen, with filters on. Findings fixed, changed away and reoccurred are kept as counts per project, branch and month, not one row per issue.</p>`;
  }
  downloadSummary(v);
}

/** The line under the checkboxes: what the figures cover, and the sheets the workbook will have. */
function downloadSummary(v = vm.data) {
  if (!v?.downloads || !$('vm-dl-sheets')) return;
  const groups = v.downloads;
  for (const [n, g] of groups.entries()) {
    const box = document.querySelector(`[data-vm-pick-group="${n}"]`);
    const on = g.items.filter((i) => vm.picked.has(i.id)).length;
    if (box) Object.assign(box, { checked: on === g.items.length, indeterminate: on > 0 && on < g.items.length });
  }
  const items = groups.flatMap((g) => g.items).filter((i) => vm.picked.has(i.id));
  const raw = [...new Set(items.flatMap((i) => i.raw))];
  const since = $('vm-since').selectedOptions?.[0]?.textContent ?? 'the first scan';
  const p = v.progress;
  $('vm-dl-scope').innerHTML = `Figures for <b>since ${escapeHtml(since)}</b> · <b>${$('vm-branches').value === 'all' ? 'all' : 'primary'}</b> branches (change these at the top).${p.scans && !p.done ? ` History read: <b>${n1((p.walked / p.scans) * 100)}%</b>; the figures so far, and the workbook says so.` : ''}`;
  // The sheets' own names, as the workbook has them (in English): never translated, or they would not match it.
  const chip = (name, cls) => `<span class="vm-dl-chip ${cls}" translate="no">${escapeHtml(name)}</span>`;
  $('vm-dl-sheets').innerHTML = items.length
    ? `<span>${items.length} ${items.length === 1 ? 'choice' : 'choices'} → sheets:</span> ${chip('Figures', 's1')}${chip('How it is calculated', 's2')}${raw.map((r) => chip(r, 's3')).join('')}`
    : 'Choose at least one figure.';
  $('vm-dl-go').disabled = !items.length;
}

async function downloadData(button) {
  const ids = vm.data.downloads.flatMap((g) => g.items.map((i) => i.id)).filter((id) => vm.picked.has(id));
  if (!ids.length) return;
  button.disabled = true;
  const label = button.textContent;
  button.textContent = 'Preparing…';
  try {
    const r = await fetch(`/api/labs/value-map/export?items=${encodeURIComponent(ids.join(','))}&since=${encodeURIComponent($('vm-since').value)}&branches=${encodeURIComponent($('vm-branches').value)}`, { credentials: 'same-origin' });
    if (!r.ok) {
      const body = await r.json().catch(() => ({}));
      throw Object.assign(new Error(body.error || `The download failed: ${r.status}`), { status: r.status });
    }
    const name = /filename="([^"]+)"/.exec(r.headers.get('content-disposition') ?? '')?.[1] ?? `value-map-data-${stamp()}.xlsx`;
    download(await r.blob(), name);
  } catch (error) {
    if (!handleAuthLoss(error)) toast(error.message, 'error');
  } finally {
    button.textContent = label;
    button.disabled = false;
  }
}

function download(blob, name) {
  const url = URL.createObjectURL(blob);
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function csvFor(tab) {
  const v = vm.data;
  if (tab === 'lifecycle') return [['Month', 'Reported', 'Fixed in code', 'Changed away', 'Reoccurred', 'Scans', 'Failed'], ...v.months.map((m) => [m.month, m.reported, m.fixed, m.changedAway, m.reoccurred, m.scans, m.failed])];
  if (tab === 'projects') return [['Project', 'Primary branch', 'Scans', 'Reported', 'Fixed in code', 'Changed away', 'Reoccurred', 'Open', 'Average days to fix', 'Last scan', 'Removed'], ...v.projects.map((p) => [p.name, p.primary, p.scans, p.reported, p.fixed, p.changedAway, p.reoccurred, p.open, p.avgFixDays ?? '', p.lastScan ?? '', p.removed ? 'yes' : ''])];
  if (tab === 'branches') return [['Project', 'Branch', 'Primary', 'Scans', 'Completed', 'Read', 'Open', 'First scan', 'Last scan'], ...v.projects.flatMap((p) => p.branches.map((b) => [p.name, b.name, b.primary ? 'yes' : '', b.scans, b.completed, b.walked, b.open, b.first ?? '', b.last ?? '']))];
  if (tab === 'integrations') return [['Integration', 'Scans', 'Projects', 'Scans by bots', 'First', 'Last'], ...v.integrations.map((i) => [i.origin, i.scans, i.projects, i.bots, i.first ?? '', i.last ?? ''])];
  if (tab === 'people') return [['Kind', 'Name', 'Emails', 'Usernames', 'Known from', 'Scans', 'First', 'Last'], ...v.people.map((p) => ['Person', p.name, p.emails.join(' '), p.usernames.join(' '), p.sources.join('; '), p.scans, p.first ?? '', p.last ?? '']), ...v.bots.map((p) => ['Bot', p.name, p.emails.join(' '), p.usernames.join(' '), p.sources.join('; '), p.scans, p.first ?? '', p.last ?? ''])];
  if (tab === 'licence') return [['Kind', 'Name', 'Emails', 'Logins', 'Repositories', 'Commits', 'Last commit'], ...v.usage.people.map((p) => ['Developer', p.name, p.emails.join(' '), p.logins.join(' '), p.repos, p.commits, p.lastCommitAt]), ...v.usage.botList.map((p) => ['Bot', p.name, p.emails.join(' '), p.logins.join(' '), p.repos, p.commits, p.lastCommitAt])];
  if (tab === 'snapshots') {
    const b = v.branches === 'all' ? 'all' : 'primary';
    return [['Taken (UTC)', 'Branches', 'Scans read', ...SNAP_COLUMNS.map(([label]) => label)], ...(vm.snapshots ?? []).map((s) => [s.at, b, s.walked, ...SNAP_COLUMNS.map(([, get]) => get(s, b) ?? '')])];
  }
  return [];
}

/** Pause or resume the reading, or change its speed (an Admin's; in the audit log), then show it at once. */
async function setReading(change) {
  try {
    const r = await api('/api/labs/value-map/reading', { method: 'PUT', body: JSON.stringify(change) });
    toast(change.paused === true ? 'Value Map paused: nothing more is read from Checkmarx One until you resume.' : change.paused === false ? 'Value Map resumed reading.'
      : change.cap !== undefined ? (r.cap ? `Value Map now sends at most ${n0(r.cap)} requests to Checkmarx One in any 5 minutes.` : 'Value Map now reads with no cap on requests to Checkmarx One.')
      : `Value Map now reads at ${r.speed} speed.`);
  } catch (error) {
    toast(error.message, 'error');
  }
  await loadValueMap({ quiet: true });
}

export function wireValueMap() {
  for (const id of ['vm-since', 'vm-branches']) $(id).addEventListener('change', () => loadValueMap());
  $('vm-refresh').addEventListener('click', async () => {
    await api('/api/labs/value-map/refresh', { method: 'POST' }).catch((error) => toast(error.message, 'error'));
    toast('Reading Checkmarx One again: new projects and scans in the next minutes.');
    loadValueMap();
  });
  const page = $('page-valuemap');
  // A definition opens as a small card under its ?; near the page's edge it opens the other way, so it stays in view.
  // (Registered after public/help-tips.js's own handler, which has already opened it by now.)
  document.addEventListener('click', (event) => {
    const button = event.target.closest?.('#page-valuemap .help-q');
    if (!button) return;
    for (const id of (button.getAttribute('aria-controls') || '').split(/\s+/)) {
      const tip = document.getElementById(id);
      if (!tip?.classList.contains('vm-tip')) continue;
      tip.classList.remove('vm-tip-start', 'vm-tip-end');
      if (!tip.classList.contains('help-open')) continue;
      const box = tip.getBoundingClientRect();
      // Inside a table, the table's scrolling box is the edge; elsewhere the window.
      const wrap = tip.closest('.table-wrap')?.getBoundingClientRect();
      const left = Math.max(8, wrap ? wrap.left : 0);
      const right = Math.min(document.documentElement.clientWidth - 8, wrap ? wrap.right : Infinity);
      if (box.right > right) tip.classList.add('vm-tip-end');
      else if (box.left < left) tip.classList.add('vm-tip-start');
    }
  }, true);
  page.addEventListener('change', (event) => {
    if (event.target.id === 'vm-window') loadValueMap();
    const pick = event.target.closest?.('[data-vm-pick], [data-vm-pick-group]');
    if (pick && vm.data?.downloads) {
      const ids = pick.dataset.vmPick ? [pick.dataset.vmPick] : vm.data.downloads[Number(pick.dataset.vmPickGroup)].items.map((i) => i.id);
      for (const id of ids) pick.checked ? vm.picked.add(id) : vm.picked.delete(id);
      for (const id of ids) {
        const box = document.querySelector(`[data-vm-pick="${CSS.escape(id)}"]`);
        if (box) box.checked = pick.checked;
      }
      downloadSummary();
    }
    if (event.target.id === 'vm-speed') setReading({ speed: event.target.value }).finally(() => event.target.blur());
    if (event.target.id === 'vm-cap') {
      const cap = Number(event.target.value);
      if (!Number.isInteger(cap) || (cap !== 0 && (cap < 100 || cap > 100_000))) {
        toast('The cap is 0 (no cap), or 100 to 100,000 requests per 5 minutes.', 'error');
        return;
      }
      setReading({ cap }).finally(() => event.target.blur());
    }
  });
  page.addEventListener('click', async (event) => {
    const pickAll = event.target.closest('[data-vm-pick-all]');
    if (pickAll && vm.data?.downloads) {
      const on = pickAll.dataset.vmPickAll === '1';
      for (const box of document.querySelectorAll('[data-vm-pick]')) {
        box.checked = on;
        on ? vm.picked.add(box.dataset.vmPick) : vm.picked.delete(box.dataset.vmPick);
      }
      downloadSummary();
      return;
    }
    if (event.target.closest('#vm-dl-go')) {
      downloadData(event.target.closest('#vm-dl-go'));
      return;
    }
    const pause = event.target.closest('#vm-pause');
    if (pause) {
      pause.disabled = true;
      await setReading({ paused: pause.dataset.paused !== '1' });
      return;
    }
    const csv = event.target.closest('[data-vm-csv]');
    if (csv && vm.data) save(`value-map-${csv.dataset.vmCsv}-${stamp()}.csv`, csvText(csvFor(csv.dataset.vmCsv)), 'text/csv');
    const button = event.target.closest('#vm-preview, #vm-pptx, #vm-pdf');
    if (!button || !vm.data) return;
    button.disabled = true;
    try {
      const { pages, name } = await buildSlides();
      if (button.id === 'vm-preview') $('vm-previews').innerHTML = pages.map((p) => `<figure><img src="${p.preview}" alt="${escapeHtml(p.title)}"><figcaption>${escapeHtml(p.title)}</figcaption></figure>`).join('');
      else if (button.id === 'vm-pdf') download(valuePdf(pages, 'Value Map'), `${name}.pdf`);
      else download(valuePptx(pages, 'Value Map'), `${name}.pptx`);
    } catch (error) {
      toast(error.message, 'error');
    } finally {
      button.disabled = false;
    }
  });
  page.addEventListener('submit', async (event) => {
    if (event.target.id !== 'vm-licence-form') return;
    event.preventDefault();
    try {
      await api('/api/labs/value-map/licence', { method: 'PUT', body: JSON.stringify({ licensed: Number($('vm-licensed').value) || 0, locPerDeveloper: Number($('vm-locper').value) || 15_000_000, bots: $('vm-bots').value }) });
      toast('Licence saved.', 'ok');
      loadValueMap();
    } catch (error) {
      toast(error.message, 'error');
    }
  });
}
