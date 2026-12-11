// Labs → Value Map: what the tenant's Checkmarx One has been used for since its first scan, and the value it brought.
// One dashboard on top, everything at once; the detail in tabs below (GET /api/labs/value-map; src/routes/value-map.js).
import { $, can } from './state.js';
import { escapeHtml } from './format.js';
import { api, handleAuthLoss, toast } from './core.js';
import { csvText, save, stamp } from '../labs-common.js';
import { SLIDES, drawValueSlides, valuePdf, valuePptx } from './value-slides.js';

const vm = { data: null, timer: null, previews: [] };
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
    render();
  } catch (error) {
    if (handleAuthLoss(error)) return;
    if (!quiet) $('vm-progress').innerHTML = `<span class="status error">${escapeHtml(error.message)}</span>`;
  }
  // While the history is being read, the page follows it every 10 seconds; once read, every minute.
  clearTimeout(vm.timer);
  if (vm.data && !document.getElementById('page-valuemap')?.hidden) vm.timer = setTimeout(() => loadValueMap({ quiet: true }), vm.data.progress.detail?.done ? 60_000 : 10_000);
}

const fig = (label, value, note = '', tone = '', title = '') => `<div class="vm-fig${tone ? ` ${tone}` : ''}"${title ? ` title="${escapeHtml(title)}"` : ''}><span class="vm-k">${label}</span><b>${value}</b>${note ? `<small>${note}</small>` : ''}</div>`;

function sevBar(by, total) {
  if (!total) return '';
  return `<span class="vm-sev" aria-label="Open by severity">${SEV.filter((s) => by?.[s]).map((s) => `<i class="sev-${s.toLowerCase()}" style="flex:${by[s]}" title="${SEV_LABEL[s]}: ${n0(by[s])}"></i>`).join('')}</span>`;
}

function render() {
  const v = vm.data;
  const d = v.dashboard;
  const p = v.progress;
  const u = v.usage?.licence ?? {};
  renderStatus(v);
  // How far the history has been read (the bar at the bottom says more).
  $('vm-progress').innerHTML = !p.scans
    ? `<span>${v.error ? escapeHtml(v.error) : 'Reading the tenant\'s projects and scans from Checkmarx One… the figures fill in as it goes.'}</span>`
    : `<span class="vm-bar" style="--p:${Math.round((p.walked / p.scans) * 100)}%"></span> <span>History read: ${n0(p.walked)} of ${n0(p.scans)} completed scans (primary branches ${p.primaryDone ? 'done' : `${n0(p.primaryWalked)} of ${n0(p.primaryScans)}`}).</span>${p.done ? ' <span>Up to date; new scans are read every hour.</span>' : ' <span>The figures grow as more is read.</span>'}${v.error ? ` <span class="status error">${escapeHtml(v.error)}</span>` : ''}`;
  const usageTone = u.state === 'high' ? 'bad' : u.state === 'low' ? 'warn' : u.state === 'equal' ? 'ok' : '';
  $('vm-dash').innerHTML = [
    fig('Findings reported', n0(d.reported), 'each issue once'),
    fig('Fixed in code', n0(d.fixed), `${pct(d.fixedShare)} of reported`, 'ok'),
    fig('Changed away', n0(d.changedAway), `${pct(d.changedAwayShare)} of closures`, 'warn', 'No longer reported, but something like it was newly reported in the same scan: the code changed, so Checkmarx One could not match them.'),
    fig('Reoccurred', n0(d.reoccurred), `${pct(d.reoccurredShare)} of fixes`, d.reoccurred ? 'bad' : ''),
    fig('Open now', n0(d.open), sevBar(d.openBy, d.open)),
    fig('Days to fix', d.avgFixDays === null ? '—' : n1(d.avgFixDays), 'on average'),
    fig('Scans', n0(d.scans), `${n0(d.failedScans)} failed`),
    fig('Projects', n0(d.projects), `${n0(d.activeProjects)} active · ${n0(d.dormantProjects)} dormant`),
    fig('Branches', n0(d.branches), ''),
    fig('Integrations', n0(d.integrations), d.topIntegration ? `most: ${escapeHtml(d.topIntegration)}` : ''),
    fig('People onboarded', n0(d.people), `${n0(d.peopleThisMonth)} this month`),
    fig('Bots', n0(d.bots + (v.usage?.bots ?? 0)), `${n0(d.bots)} start scans · ${n0(v.usage?.bots ?? 0)} commit`, '', 'Bots, pipelines and service accounts, counted apart from people: those that start scans, and those that commit to the repositories scanned.'),
    fig(`Contributing developers (${v.usage?.days ?? 90} d)`, u.known ? n0(u.developers) : '—', u.known ? `${many(v.usage.bots, 'bot')} apart` : 'from the git hosts'),
    fig('Licence usage', pct(u.pct), u.state ? `${u.state.toUpperCase()} · ${n0(u.counted)} of ${n0(u.licensed)}` : 'licence not given', usageTone),
    fig('AI hours saved', d.ai ? n1(d.ai.hours) : '—', d.ai ? `${n0(d.ai.noiseRemoved)} cleared · ${n0(d.ai.aiFixed)} fixed` : ''),
  ].join('');
  renderCharts(v);
  renderLifecycle(v);
  renderProjects(v);
  renderBranches(v);
  renderIntegrations(v);
  renderPeople(v);
  renderLicence(v);
  renderReport();
}

const span = (min) => (min === null || min === undefined ? null : min < 1 ? 'under a minute' : min < 60 ? `${Math.round(min)} min` : min < 48 * 60 ? `${Math.floor(min / 60)} h ${Math.round(min % 60)} min` : `about ${Math.round(min / 1440)} days`);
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
  box.classList.toggle('is-done', d.done);
  box.innerHTML = `<div class="vm-status-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${d.percent}" aria-label="History read"><i style="width:${d.percent}%"></i></div><div class="vm-status-line">${line}${d.startedAt ? `<span class="vm-since">Started ${escapeHtml(new Date(d.startedAt).toLocaleString())}</span>` : ''}</div><ol class="vm-steps">${steps}</ol>`;
}

/** Two compact charts: the lifecycle by month, and scans by month by where they came from. */
function renderCharts(v) {
  const months = v.months.slice(-18);
  const bars = (rows, series, height = 90) => {
    const max = Math.max(1, ...rows.map((r) => series.reduce((n, [k]) => n + (r[k] ?? 0), 0)));
    return `<div class="vm-bars" style="--h:${height}px">${rows.map((r) => `<span class="vm-col" title="${escapeHtml(`${r.month}: ${series.map(([k, l]) => `${l} ${n0(r[k] ?? 0)}`).join(', ')}`)}">${series.map(([k, , cls]) => `<i class="${cls}" style="height:${((r[k] ?? 0) / max) * 100}%"></i>`).join('')}<em>${escapeHtml(r.month.slice(2))}</em></span>`).join('')}</div>`;
  };
  const key = (series) => `<span class="vm-key">${series.map(([, l, cls]) => `<span><i class="${cls}"></i>${l}</span>`).join('')}</span>`;
  const life = [['reported', 'Reported', 'c-rep'], ['fixed', 'Fixed in code', 'c-fix'], ['changedAway', 'Changed away', 'c-chg'], ['reoccurred', 'Reoccurred', 'c-reo']];
  const top = v.integrations.slice(0, 5).map((i) => i.origin);
  const scanRows = months.map((m) => ({ month: m.month, ...Object.fromEntries(top.map((o, i) => [`o${i}`, m.origins?.[o] ?? 0])), other: Object.entries(m.origins ?? {}).filter(([o]) => !top.includes(o)).reduce((n, [, c]) => n + c, 0) }));
  const scanSeries = [...top.map((o, i) => [`o${i}`, o, `c-o${i}`]), ['other', 'Other', 'c-oth']];
  $('vm-charts').innerHTML = months.length
    ? `<figure><figcaption>Findings, month by month ${key(life)}</figcaption>${bars(months, life)}</figure><figure><figcaption>Scans by integration ${key(scanSeries)}</figcaption>${bars(scanRows, scanSeries)}</figure>`
    : '';
}

function tableHtml(head, rows, { empty = 'Nothing yet.' } = {}) {
  if (!rows.length) return `<p class="hint">${empty}</p>`;
  return `<div class="table-wrap"><table class="probe vm-table"><thead><tr>${head.map((h) => `<th${h.num ? ' class="num"' : ''}>${escapeHtml(h.label ?? h)}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
}
const td = (v, num = false) => `<td${num ? ' class="num"' : ''}>${v}</td>`;
const exportButton = (id) => `<button type="button" class="sm" data-vm-csv="${id}">Export CSV</button>`;

function renderLifecycle(v) {
  const rows = [...v.months].reverse().map((m) => `<tr>${td(escapeHtml(m.month))}${td(n0(m.reported), true)}${td(n0(m.fixed), true)}${td(n0(m.changedAway), true)}${td(n0(m.reoccurred), true)}${td(n0(m.scans), true)}${td(n0(m.failed), true)}</tr>`);
  $('vm-lifecycle').innerHTML = `<div class="vm-tools"><span class="hint">Each issue once per project${v.branches === 'all' ? ', whatever branch reports it' : ', on its primary branch'}. <b>Fixed in code</b>: gone from the next scan of its branch with nothing like it in its place. <b>Changed away</b>: gone, but the same rule in the same file (or the same vulnerability in the same package) was newly reported: the code changed. <b>Reoccurred</b>: back after it was fixed.</span>${exportButton('lifecycle')}</div>${tableHtml([{ label: 'Month' }, { label: 'Reported', num: true }, { label: 'Fixed in code', num: true }, { label: 'Changed away', num: true }, { label: 'Reoccurred', num: true }, { label: 'Scans', num: true }, { label: 'Failed', num: true }], rows)}`;
}

function renderProjects(v) {
  const rows = v.projects.map((p) => `<tr class="${p.removed ? 'vm-removed' : ''}"><td><details><summary>${escapeHtml(p.name)}${p.removed ? ' <span class="badge">removed</span>' : ''}${p.dormant && !p.removed ? ' <span class="badge warn">dormant</span>' : ''}</summary>${p.branches.length ? `<table class="vm-sub"><tbody>${p.branches.map((b) => `<tr><td>${escapeHtml(b.name || '(no branch)')}${b.primary ? ' <span class="badge ok">primary</span>' : ''}</td>${td(`${n0(b.walked)} / ${n0(b.completed)} read`, true)}${td(n0(b.reported), true)}${td(n0(b.fixed), true)}${td(n0(b.changedAway), true)}${td(n0(b.reoccurred), true)}${td(n0(b.open), true)}${td(day(b.last), true)}</tr>`).join('')}</tbody></table>` : ''}</details></td>${td(escapeHtml(p.primary || '—'))}${td(n0(p.scans), true)}${td(n0(p.reported), true)}${td(n0(p.fixed), true)}${td(n0(p.changedAway), true)}${td(n0(p.reoccurred), true)}${td(`${n0(p.open)} ${sevBar(Object.fromEntries(Object.entries(p.openBy ?? {}).map(([k, n]) => [{ c: 'CRITICAL', h: 'HIGH', m: 'MEDIUM', l: 'LOW', i: 'INFO' }[k], n])), p.open)}`, true)}${td(p.avgFixDays === null ? '—' : n1(p.avgFixDays), true)}${td(day(p.lastScan), true)}</tr>`);
  $('vm-projects').innerHTML = `<div class="vm-tools"><span class="hint">Open a project for its branches (scans read, and each branch's own counts).</span>${exportButton('projects')}</div>${tableHtml([{ label: 'Project' }, { label: 'Primary branch' }, { label: 'Scans', num: true }, { label: 'Reported', num: true }, { label: 'Fixed', num: true }, { label: 'Changed away', num: true }, { label: 'Reoccurred', num: true }, { label: 'Open', num: true }, { label: 'Days to fix', num: true }, { label: 'Last scan', num: true }], rows)}`;
}

function renderBranches(v) {
  const list = v.projects.flatMap((p) => p.branches.map((b) => ({ project: p.name, ...b })));
  const rows = list.sort((a, b) => (b.last ?? '').localeCompare(a.last ?? '')).map((b) => `<tr>${td(escapeHtml(b.project))}${td(`${escapeHtml(b.name || '(no branch)')}${b.primary ? ' <span class="badge ok">primary</span>' : ''}`)}${td(n0(b.scans), true)}${td(`${n0(b.walked)} / ${n0(b.completed)}`, true)}${td(n0(b.open), true)}${td(day(b.first), true)}${td(day(b.last), true)}</tr>`);
  $('vm-branches-tab').innerHTML = `<div class="vm-tools"><span class="hint">Every branch scanned. Choose "All" branches above to see them in the lifecycle too.</span>${exportButton('branches')}</div>${tableHtml([{ label: 'Project' }, { label: 'Branch' }, { label: 'Scans', num: true }, { label: 'Read', num: true }, { label: 'Open', num: true }, { label: 'First scan', num: true }, { label: 'Last scan', num: true }], rows)}`;
}

function renderIntegrations(v) {
  const total = v.integrations.reduce((n, i) => n + i.scans, 0);
  const rows = v.integrations.map((i) => `<tr>${td(escapeHtml(i.origin))}${td(n0(i.scans), true)}${td(pct(total ? (i.scans / total) * 100 : null), true)}${td(n0(i.projects), true)}${td(n0(i.bots), true)}${td(day(i.first), true)}${td(day(i.last), true)}</tr>`);
  const engines = Object.entries(v.dashboard.engines ?? {}).sort((a, b) => b[1] - a[1]).map(([e, n]) => `<span class="vm-chip">${escapeHtml(e)} <b>${n0(n)}</b></span>`).join('');
  $('vm-integrations').innerHTML = `<div class="vm-tools"><span class="hint">Where scans came from (Checkmarx One's source of each scan). Projects connected to a repository: <b>${n0(v.dashboard.repoProjects)}</b> of ${n0(v.dashboard.projects)}.</span>${exportButton('integrations')}</div><p class="vm-chips">Engines run: ${engines || '—'}</p>${tableHtml([{ label: 'Integration' }, { label: 'Scans', num: true }, { label: 'Share', num: true }, { label: 'Projects', num: true }, { label: 'By bots', num: true }, { label: 'First', num: true }, { label: 'Last', num: true }], rows)}`;
}

function renderPeople(v) {
  const person = (p) => `<tr>${td(escapeHtml(p.name || '—'))}${td(escapeHtml([...p.emails, ...p.usernames.filter((u) => !p.emails.includes(u))].join(', ')))}${td(escapeHtml(p.sources.join(', ')))}${td(n0(p.scans), true)}${td(escapeHtml(Object.keys(p.origins ?? {}).join(', ') || '—'))}${td(day(p.first), true)}${td(day(p.last), true)}</tr>`;
  const head = [{ label: 'Name' }, { label: 'Emails and usernames' }, { label: 'Known from' }, { label: 'Scans', num: true }, { label: 'Integrations' }, { label: 'First', num: true }, { label: 'Last', num: true }];
  $('vm-people').innerHTML = `<div class="vm-tools"><span class="hint"><b>${n0(v.people.length)}</b> people, one each: the same email in any case or with a "+tag", and a username that is an email's name part or has a known address, are one person. <b>${n0(v.bots.length)}</b> bots and service accounts, apart.</span>${exportButton('people')}</div>${tableHtml(head, v.people.map(person), { empty: 'No people yet: they come from Checkmarx One users and scan initiators.' })}<h4 class="vm-h4">Bots and service accounts (${n0(v.bots.length)})</h4>${tableHtml(head, v.bots.map(person), { empty: 'None found.' })}`;
}

function renderLicence(v) {
  const s = v.usage;
  const u = s.licence;
  const admin = can('integration.cxone');
  const state = u.state ? `<span class="badge ${u.state === 'high' ? 'bad' : u.state === 'low' ? 'warn' : 'ok'}">${u.state.toUpperCase()}</span>` : '';
  const people = s.people.map((p) => `<tr>${td(escapeHtml(p.name))}${td(escapeHtml(p.emails.join(', ') || p.logins.join(', ')))}${td(n0(p.repos), true)}${td(n0(p.commits), true)}${td(day(p.lastCommitAt), true)}</tr>`);
  const bots = s.botList.map((p) => `<tr>${td(escapeHtml(p.name))}${td(escapeHtml(p.emails.join(', ') || p.logins.join(', ')))}${td(n0(p.repos), true)}${td(n0(p.commits), true)}${td(day(p.lastCommitAt), true)}</tr>`);
  const head = [{ label: 'Developer' }, { label: 'Emails or logins' }, { label: 'Repositories', num: true }, { label: 'Commits', num: true }, { label: 'Last commit', num: true }];
  $('vm-licence').innerHTML = `<div class="vm-tools"><label>Window <select id="vm-window">${s.windows.map((w) => `<option value="${w}"${w === s.days ? ' selected' : ''}>${w === 365 ? 'last 12 months' : `last ${w} days`}</option>`).join('')}</select></label><span class="hint">Contributing developers: the unique people who committed to the default branch of the repositories scanned (merges left out), read the way cloc-fusion reads them, through the git connections under Settings${s.readAt ? ` (read ${escapeHtml(new Date(s.readAt).toLocaleString())}; ${n0(s.repos)} repositories, ${n0(s.unread)} not found through a connection)` : ' (read once the history has been read)'}.</span>${exportButton('licence')}</div>
  <div class="vm-licence">
    ${fig('By developers', u.known ? n0(u.developers) : '—', u.licensed ? `${pct(u.byDevPct)} of the licence` : '')}
    ${fig('By lines of code', n0(u.byLoc), `${n0(u.loc)} lines in ${n0(s.locProjects)} projects ÷ ${n0(u.locPerDeveloper)}`)}
    ${fig('Counted', n0(u.counted), u.extra ? `${n0(u.extra)} more for the code` : 'the higher of the two', 'key')}
    ${fig('Licensed', u.licensed ? n0(u.licensed) : '—', 'contributing developers')}
    ${fig('Usage', `${pct(u.pct)} ${state}`, 'over 105% high · 95–105% equal · under 95% low', u.state === 'high' ? 'bad' : u.state === 'low' ? 'warn' : u.state === 'equal' ? 'ok' : '')}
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
  return [];
}

export function wireValueMap() {
  for (const id of ['vm-since', 'vm-branches']) $(id).addEventListener('change', () => loadValueMap());
  $('vm-refresh').addEventListener('click', async () => {
    await api('/api/labs/value-map/refresh', { method: 'POST' }).catch((error) => toast(error.message, 'error'));
    toast('Reading Checkmarx One again: new projects and scans in the next minutes.');
    loadValueMap();
  });
  const page = $('page-valuemap');
  page.addEventListener('change', (event) => {
    if (event.target.id === 'vm-window') loadValueMap();
  });
  page.addEventListener('click', async (event) => {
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
