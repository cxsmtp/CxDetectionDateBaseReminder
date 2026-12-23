/**
 * Labs → Scan limits (Beta): the page. The checks run on the server (src/scan-limits.js); this shows every person's
 * running and queued Checkmarx One scans against their limit (People), the limits themselves (Limits: for all users,
 * for named people and for the whole tenant, with the options) and what was past a limit or cancelled (Activity),
 * and switches between Report only and Enforce (asking first).
 *
 * People are known by their email address: the server resolves each scan's initiator from the tenant's users and
 * the initiator addresses. Anyone it cannot resolve can be given an address here (POST /api/initiators/tag), from
 * the tenant's users, and is then known by it everywhere (the Workbench too).
 */
import { ago, csvText, esc, num, save, stamp } from './labs-common.js';

const KINDS = [['running', 'Running'], ['queued', 'Queued'], ['total', 'Total']];
const WHAT = {
  'would-cancel': 'Past a limit',
  cancelled: 'Cancelled',
  'cancel-failed': 'Could not cancel',
  'check-failed': 'Check failed',
  'policy-saved': 'Limits saved',
  'enforcing-on': 'Enforce on',
  'enforcing-off': 'Report only',
};

export function initScanLimits({ api, $, toast, showError, setStatus, fmtDateTime, can }) {
  let view = null;
  let users = [];
  let draft = null;
  let dirty = false;
  let loading = false;
  const open = new Set();
  const fixing = new Set();

  // ---- Reading ---------------------------------------------------------------------------------------------------

  async function load({ quiet = false } = {}) {
    if (loading) return;
    loading = true;
    if (!quiet && !view) setStatus('sl-status', 'Reading the scans running and queued in Checkmarx One…');
    try {
      const [next, people] = await Promise.all([api('/api/scan-limits'), users.length ? null : api('/api/scan-limits/users').catch(() => null)]);
      take(next);
      if (people) users = people.users ?? [];
      setStatus('sl-status', '');
      render();
    } catch (error) {
      setStatus('sl-status', error.message, 'error');
    } finally {
      loading = false;
    }
  }

  function take(next) {
    view = next;
    if (!dirty) draft = fromView();
  }

  const fromView = () => ({
    all: view.policy.all,
    users: view.policy.users.map((u) => ({ id: u.id, limit: u.limit })),
    tenant: view.policy.tenant,
    ...view.options,
  });

  async function act(path, body, { method = 'POST' } = {}) {
    try {
      take(await api(path, { method, body: JSON.stringify(body ?? {}) }));
      render();
      return true;
    } catch (error) {
      showError(error);
      return false;
    }
  }

  // ---- The whole page --------------------------------------------------------------------------------------------

  function render() {
    if (!view) return;
    renderTop();
    renderFigures();
    renderPeople();
    renderPolicy();
    renderActivity();
  }

  function renderTop() {
    const s = view.snapshot;
    $('sl-checked').innerHTML = s ? `<span>Checked</span> <b translate="no">${esc(fmtDateTime(s.at))}</b>` : '';
    const enforcing = view.enforce.on;
    for (const radio of document.querySelectorAll('input[name="sl-mode"]')) {
      radio.checked = radio.value === (enforcing ? 'enforce' : 'report');
      radio.disabled = !view.mayManage;
    }
    $('sl-mode').title = view.mayManage ? '' : 'Only someone with “Scan limits: manage” can switch this.';
    $('sl-check').disabled = !view.connected;

    const note = $('sl-note');
    const set = (tone, html) => {
      note.className = `gv-note ${tone}`.trim();
      note.innerHTML = html;
      note.hidden = false;
    };
    const since = view.enforce.by ? ` <span class="hint"><span>${esc('Switched on')}</span> <span translate="no">${esc(`${fmtDateTime(view.enforce.at)} · ${view.enforce.by}`)}</span></span>` : '';
    if (!view.connected) set('bad', `<strong>${esc('Not connected to Checkmarx One.')}</strong> <span>${esc('The scans are read with the server\'s own key: connect it under Settings → Checkmarx One.')}</span>`);
    else if (view.lastError) set('', `<strong>${esc('The last check did not finish.')}</strong> <span translate="no">${esc(view.lastError)}</span>`);
    else if (!view.active) set('info', `<strong>${esc('No limits yet.')}</strong> <span>${esc('Nothing is held to a limit until one is saved under Limits. The scans running and queued are shown below.')}</span>`);
    else if (enforcing) set('bad', `<strong>${esc('Enforcing:')}</strong> <span>${esc('scans past a limit are cancelled in Checkmarx One.')}</span>${since}`);
    else set('info', `<strong>${esc('Report only:')}</strong> <span>${esc('scans past a limit are shown and listed under Activity; nothing is cancelled.')}</span>`);
  }

  function renderFigures() {
    const s = view.snapshot;
    const box = $('sl-figs');
    if (!s) {
      box.hidden = true;
      return;
    }
    const item = (label, value, { cls = '', title = '' } = {}) => `<span${cls ? ` class="${cls}"` : ''}${title ? ` title="${esc(title)}"` : ''}><span>${esc(label)}</span> <b translate="no">${esc(value)}</b></span>`;
    const scanning = s.people.filter((p) => p.running + p.queued > 0).length;
    box.innerHTML = [
      item('Running', num(s.running)),
      item('Queued', num(s.queued)),
      item('People scanning', num(scanning)),
      item('Past a limit', num(s.pastLimit), { cls: s.pastLimit ? 'is-bad' : '' }),
      item('Without an address', num(s.unresolved), { cls: s.unresolved ? 'is-warn' : 'is-ok', title: 'Scan initiators that are not a bot and could not be resolved to an email address' }),
      s.tenantLimit ? item('Whole tenant', `${num(s.running + s.queued)}`, { title: `Limit: ${s.tenantLimitText}` }) : '',
      `<span class="gv-end" title="${esc('The tenant\'s users whose email addresses initiators are resolved with')}"><span>${esc('Tenant users')}</span> <b translate="no">${esc(num(s.directorySize))}</b></span>`,
    ].join('');
    box.hidden = false;
  }

  // ---- People ----------------------------------------------------------------------------------------------------

  function statusOf(p) {
    if (p.limit?.blocked) return p.running + p.queued ? ['bad', `Blocked · ${p.past} to cancel`] : ['gv-dashed', 'Blocked'];
    if (p.past) return ['bad', `${p.past} past the limit`];
    if (p.limit?.unlimited) return ['gv-info', 'Unlimited'];
    if (!p.limit) return ['gv-dashed', 'No limit'];
    return ['ok', 'Within the limit'];
  }

  const words = () => $('sl-q').value.toLowerCase().split(',').map((w) => w.trim()).filter(Boolean);
  function matches(p) {
    const w = words();
    if (!w.length) return true;
    const hay = [p.name, p.email, ...p.initiators, ...p.scans.flatMap((s) => [s.project, s.branch])].join(' ').toLowerCase();
    return w.some((x) => hay.includes(x));
  }

  function personCell(p) {
    const title = p.email && p.name && p.name.toLowerCase() !== p.email ? `<b translate="no">${esc(p.name)}</b><span class="sl-mail gv-mono" translate="no">${esc(p.email)}</span>` : `<b translate="no">${esc(p.email || p.name)}</b>`;
    const tags = [
      p.bot ? '<span class="badge gv-info">Bot</span>' : '',
      p.via === 'unresolved' ? '<span class="badge warn">No address</span>' : '',
    ].join(' ');
    const also = p.initiators.length ? `<span class="sl-also"><span>Also as</span> <span class="gv-mono" translate="no">${esc(p.initiators.join(', '))}</span></span>` : '';
    const fix = p.via === 'unresolved' && can('initiators.tag') ? ` <button type="button" class="link" data-fix="${esc(p.key)}">Give an address</button>` : '';
    return `<td class="sl-person">${title} ${tags}${fix}${also}</td>`;
  }

  function overCls(p, kind, count) {
    const l = p.limit;
    return l && !l.unlimited && (l.blocked ? count > 0 : l[kind] !== undefined && count > l[kind]) ? ' sl-over' : '';
  }

  function scansRow(p) {
    const enforcing = view.enforce.on;
    const items = p.scans.length
      ? p.scans.map((s) => `<li class="sl-scan${s.why ? ' is-past' : ''}"><span class="sl-st sl-st-${esc(s.status.toLowerCase())}">${esc(s.status)}</span><span class="sl-what"><b translate="no">${esc(s.project)}</b>${s.branch ? ` <span class="gv-mono" translate="no">${esc(s.branch)}</span>` : ''}<small><span translate="no">${esc([s.origin, s.initiator, s.id].filter(Boolean).join(' · '))}</span></small>${s.why ? `<span class="sl-why"><span>${esc(enforcing ? 'Being cancelled:' : 'Would be cancelled:')}</span> <span translate="no">${esc(s.why)}</span></span>` : ''}</span><time class="sl-age" datetime="${esc(s.createdAt)}" title="${esc(fmtDateTime(s.createdAt))}">${esc(ago(s.createdAt))}</time></li>`).join('')
      : `<li class="sl-scan"><span class="hint">${esc('Nothing running or queued.')}</span></li>`;
    const fix = fixing.has(p.key)
      ? `<div class="sl-fix"><label class="gv-inline"><span>${esc('Email address')}</span> <input type="email" list="sl-people-list" data-fix-email="${esc(p.key)}" placeholder="name@company.com" /></label><button type="button" class="primary sm" data-fix-save="${esc(p.key)}">${esc('Save the address')}</button><button type="button" class="sm" data-fix-cancel="${esc(p.key)}">${esc('Cancel')}</button><span class="hint">${esc('Kept under Settings → Initiator addresses: the Workbench and reminders use it too.')}</span></div>`
      : '';
    return `<tr class="sl-detail"><td colspan="5">${fix}<ul class="sl-scans">${items}</ul></td></tr>`;
  }

  function renderPeople() {
    const s = view.snapshot;
    const people = (s?.people ?? []).filter(matches).sort((a, b) => b.past - a.past || (b.running + b.queued) - (a.running + a.queued) || String(a.email || a.name).localeCompare(String(b.email || b.name)));
    $('sl-n-people').textContent = s ? String(s.people.filter((p) => p.running + p.queued > 0).length) : '';
    $('sl-rows').innerHTML = people.map((p) => {
      const [cls, label] = statusOf(p);
      const isOpen = open.has(p.key) || fixing.has(p.key);
      const chip = p.rule === 'own' ? '<span class="badge gv-info sl-rule">own</span>' : p.rule === 'all' ? '<span class="badge gv-dashed sl-rule">all users</span>' : '';
      return `<tr class="sl-row${isOpen ? ' is-open' : ''}" data-key="${esc(p.key)}" tabindex="0" aria-expanded="${isOpen}">${personCell(p)}<td class="num${overCls(p, 'running', p.running)}">${num(p.running)}</td><td class="num${overCls(p, 'queued', p.queued)}">${num(p.queued)}</td><td><span translate="no">${esc(p.limitText)}</span> ${chip}</td><td><span class="badge ${cls}">${esc(label)}</span></td></tr>${isOpen ? scansRow(p) : ''}`;
    }).join('');
    const empty = !s ? 'Reading…' : !people.length ? (words().length ? 'No one matches.' : 'No scans are running or queued in Checkmarx One.') : '';
    $('sl-empty').textContent = empty;
    $('sl-empty').hidden = !empty;
    $('sl-people-list').innerHTML = users.map((u) => `<option value="${esc(u.email)}">${esc(u.name ? `${u.name} · ${u.username}` : u.username)}</option>`).join('');
  }

  $('sl-rows').addEventListener('click', async (event) => {
    const fix = event.target.closest('[data-fix]');
    if (fix) {
      fixing.add(fix.dataset.fix);
      renderPeople();
      $('sl-rows').querySelector(`[data-fix-email="${CSS.escape(fix.dataset.fix)}"]`)?.focus();
      return;
    }
    const cancel = event.target.closest('[data-fix-cancel]');
    if (cancel) {
      fixing.delete(cancel.dataset.fixCancel);
      renderPeople();
      return;
    }
    const saveBtn = event.target.closest('[data-fix-save]');
    if (saveBtn) return giveAddress(saveBtn.dataset.fixSave);
    if (event.target.closest('.sl-detail, button, input, a')) return;
    const row = event.target.closest('tr.sl-row');
    if (!row) return;
    if (open.has(row.dataset.key)) open.delete(row.dataset.key);
    else open.add(row.dataset.key);
    renderPeople();
  });
  $('sl-rows').addEventListener('keydown', (event) => {
    const row = event.target.closest('tr.sl-row');
    if (!row || event.target !== row || !['Enter', ' '].includes(event.key)) return;
    event.preventDefault();
    row.click();
  });
  $('sl-q').addEventListener('input', renderPeople);

  /** Give an unresolved person an address: for every name their scans were started under. */
  async function giveAddress(key) {
    const person = view.snapshot?.people.find((p) => p.key === key);
    const email = $('sl-rows').querySelector(`[data-fix-email="${CSS.escape(key)}"]`)?.value.trim();
    if (!person || !email) return;
    try {
      const names = [...new Set([person.name, ...person.initiators].filter(Boolean))];
      for (const initiator of names) await api('/api/initiators/tag', { method: 'POST', body: JSON.stringify({ initiator, email }), quiet: true });
      fixing.delete(key);
      toast('Address saved: the Workbench and reminders use it too.');
      take(await api('/api/scan-limits/check', { method: 'POST', body: '{}', quiet: true }));
      render();
    } catch (error) {
      showError(error);
    }
  }

  $('sl-csv').addEventListener('click', () => {
    const s = view?.snapshot;
    if (!s) return;
    const rows = [['Person', 'Email address', 'Also as', 'Running', 'Queued', 'Limit', 'Rule', 'Past the limit', 'Address from']];
    for (const p of s.people) rows.push([p.name, p.email, p.initiators.join('; '), p.running, p.queued, p.limitText, p.rule, p.past, p.via]);
    save(`scan-limits-people-${stamp()}.csv`, csvText(rows), 'text/csv');
  });

  // ---- Enforce ---------------------------------------------------------------------------------------------------

  for (const radio of document.querySelectorAll('input[name="sl-mode"]')) {
    radio.addEventListener('change', () => {
      if (!radio.checked || !view) return;
      if (radio.value === 'report') return act('/api/scan-limits/enforce', { on: false });
      // Back to what it was until the dialog is answered.
      for (const r of document.querySelectorAll('input[name="sl-mode"]')) r.checked = r.value === 'report';
      const n = view.snapshot?.pastLimit ?? 0;
      $('sl-dialog-body').innerHTML = `<p>${esc(`From now on, scans past a limit are cancelled in Checkmarx One at every check, every ${view.options.intervalSeconds} seconds. The people whose scans are cancelled have to start them again.`)}</p>${n ? `<p><b>${esc(n === 1 ? '1 scan is past a limit now and will be cancelled at once.' : `${n} scans are past a limit now and will be cancelled at once.`)}</b></p>` : ''}<p class="hint">${esc('Each cancel is in the audit log. Report only stops it again at any time.')}</p>`;
      const dialog = $('sl-dialog');
      dialog.returnValue = '';
      dialog.showModal();
    });
  }
  $('sl-dialog').addEventListener('close', () => {
    if ($('sl-dialog').returnValue === 'go') act('/api/scan-limits/enforce', { on: true });
  });
  $('sl-check').addEventListener('click', () => act('/api/scan-limits/check'));

  // ---- Limits ----------------------------------------------------------------------------------------------------

  const modeOf = (l) => (!l ? 'none' : l.blocked ? 'blocked' : l.unlimited ? 'unlimited' : 'limit');
  function limitFields(l, label, { withMode = true, noneLabel = 'No limit', off = false } = {}) {
    const mode = modeOf(l);
    const disabled = off || (withMode && mode !== 'limit');
    const select = withMode
      ? `<label class="sl-field"><span>${esc('Rule')}</span><select data-k="mode" aria-label="${esc(`Rule: ${label}`)}"${off ? ' disabled' : ''}>${[['limit', 'Limit'], ['unlimited', 'Unlimited'], ['blocked', 'Blocked'], ['none', noneLabel]].map(([v, t]) => `<option value="${v}"${mode === v ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`
      : '';
    const box = ([k, name]) => `<label class="sl-field"><span>${esc(name)}</span><input type="number" min="0" data-k="${k}" value="${l && l[k] !== undefined ? esc(String(l[k])) : ''}" placeholder="${esc('any')}" aria-label="${esc(`${name}: ${label}`)}"${disabled ? ' disabled' : ''} /></label>`;
    return select + KINDS.map(box).join('');
  }
  function readLimit(row, withMode = true) {
    const mode = withMode ? row.querySelector('[data-k=mode]').value : 'limit';
    if (mode === 'blocked') return { blocked: true };
    if (mode === 'unlimited') return { unlimited: true };
    if (mode === 'none') return null;
    const out = {};
    for (const [k] of KINDS) {
      const v = row.querySelector(`[data-k=${k}]`).value.trim();
      if (v !== '') out[k] = Number(v);
    }
    return Object.keys(out).length ? out : null;
  }

  function renderPolicy() {
    if (!draft) return;
    const off = !view.mayManage;
    $('sl-readonly').hidden = !off;
    $('sl-all-row').innerHTML = `<div class="sl-limit sl-limit-all">${limitFields(draft.all, 'all users', { off })}</div>`;
    $('sl-user-rows').innerHTML = draft.users.length
      ? draft.users.map((u, i) => {
          const known = users.find((x) => x.email === u.id);
          return `<div class="sl-limit sl-limit-user" data-i="${i}"><label class="sl-field sl-who"><span>${esc('Person')}</span><input type="text" list="sl-people-list" data-k="id" value="${esc(u.id)}" placeholder="${esc('name@company.com')}" aria-label="${esc(`Person ${i + 1}`)}"${off ? ' disabled' : ''} />${known?.name ? `<small translate="no">${esc(known.name)}</small>` : ''}</label>${limitFields(u.limit, u.id || `person ${i + 1}`, { off, noneLabel: 'As all users' })}${off ? '' : `<button type="button" class="sl-remove" data-remove="${i}" aria-label="${esc(`Remove ${u.id || 'this person'}`)}" title="${esc('Remove')}">×</button>`}</div>`;
        }).join('')
      : `<p class="hint">${esc('No one yet.')}</p>`;
    $('sl-tenant-row').innerHTML = `<div class="sl-limit sl-limit-tenant">${limitFields(draft.tenant, 'whole tenant', { withMode: false, off })}</div>`;
    $('sl-keep-running').checked = Boolean(draft.keepRunning);
    $('sl-notify').checked = Boolean(draft.notifyOwner);
    $('sl-grace').value = draft.graceSeconds;
    $('sl-interval').value = draft.intervalSeconds;
    for (const id of ['sl-keep-running', 'sl-notify', 'sl-grace', 'sl-interval', 'sl-save', 'sl-revert']) $(id).disabled = off;
    $('sl-add').hidden = off;
    $('sl-dirty').hidden = !dirty;
  }

  function collect() {
    draft.all = readLimit($('sl-all-row').firstElementChild);
    draft.users = [...$('sl-user-rows').querySelectorAll('.sl-limit-user')].map((row) => ({ id: row.querySelector('[data-k=id]').value.trim().toLowerCase(), limit: readLimit(row) }));
    draft.tenant = readLimit($('sl-tenant-row').firstElementChild, false);
    draft.keepRunning = $('sl-keep-running').checked;
    draft.notifyOwner = $('sl-notify').checked;
    draft.graceSeconds = Number($('sl-grace').value);
    draft.intervalSeconds = Number($('sl-interval').value);
  }

  const policyPanel = $('sl-policy');
  policyPanel.addEventListener('input', () => {
    dirty = true;
    $('sl-dirty').hidden = false;
    $('sl-policy-msg').textContent = '';
  });
  policyPanel.addEventListener('change', (event) => {
    if (event.target.dataset.k !== 'mode') return;
    const on = event.target.value === 'limit';
    for (const input of event.target.closest('.sl-limit').querySelectorAll('input[type=number]')) input.disabled = !on;
    dirty = true;
    $('sl-dirty').hidden = false;
  });
  policyPanel.addEventListener('click', (event) => {
    const remove = event.target.closest('[data-remove]');
    if (!remove) return;
    collect();
    draft.users.splice(Number(remove.dataset.remove), 1);
    dirty = true;
    renderPolicy();
  });
  $('sl-add').addEventListener('click', () => {
    collect();
    draft.users.push({ id: '', limit: { running: 1, queued: 1 } });
    dirty = true;
    renderPolicy();
    $('sl-user-rows').querySelector('.sl-limit-user:last-child [data-k=id]')?.focus();
  });
  $('sl-revert').addEventListener('click', () => {
    dirty = false;
    draft = fromView();
    $('sl-policy-msg').textContent = '';
    renderPolicy();
  });
  $('sl-save').addEventListener('click', async () => {
    collect();
    const named = draft.users.filter((u) => u.id);
    const seen = new Set();
    for (const u of named) {
      if (seen.has(u.id)) return ($('sl-policy-msg').textContent = `${u.id} is listed twice.`);
      seen.add(u.id);
    }
    const unknown = named.filter((u) => u.id.includes('@') && users.length && !users.some((x) => x.email === u.id));
    try {
      const next = await api('/api/scan-limits/policy', {
        method: 'PUT',
        body: JSON.stringify({ policy: { all: draft.all, users: named, tenant: draft.tenant }, options: { keepRunning: draft.keepRunning, notifyOwner: draft.notifyOwner, graceSeconds: draft.graceSeconds, intervalSeconds: draft.intervalSeconds } }),
      });
      dirty = false;
      take(next);
      render();
      toast(unknown.length ? 'Limits saved. Some addresses are not users of the tenant: their limit applies only to scans started under that address.' : 'Limits saved.');
    } catch (error) {
      $('sl-policy-msg').textContent = error.message;
    }
  });

  // ---- Activity --------------------------------------------------------------------------------------------------

  function renderActivity() {
    const list = view.activity ?? [];
    $('sl-n-activity').textContent = list.length ? String(list.filter((a) => a.action === 'cancelled' || a.action === 'would-cancel').length || '') : '';
    $('sl-activity').tBodies[0].innerHTML = list.map((a) => {
      const tone = a.action === 'cancelled' || a.action === 'cancel-failed' || a.action === 'check-failed' ? 'bad' : a.action === 'would-cancel' ? 'warn' : 'gv-dashed';
      const scan = a.scanId ? `<b translate="no">${esc(a.project ?? '')}</b>${a.branch ? ` <span class="gv-mono" translate="no">${esc(a.branch)}</span>` : ''}<small class="gv-mono" translate="no">${esc(`${String(a.status ?? '').toLowerCase()} · ${a.scanId}`)}</small>` : '';
      const why = a.reason ?? a.policy ?? a.error ?? '';
      return `<tr><td><time datetime="${esc(a.at)}">${esc(fmtDateTime(a.at))}</time></td><td><span class="badge ${tone}">${esc(WHAT[a.action] ?? a.action)}</span></td><td class="sl-act-scan">${scan}</td><td translate="no">${esc(a.person || a.by || '')}</td><td translate="no">${esc(why)}${a.error && a.reason ? ` <span class="hint">${esc(a.error)}</span>` : ''}</td></tr>`;
    }).join('');
    $('sl-activity-empty').hidden = list.length > 0;
  }

  $('sl-activity-csv').addEventListener('click', () => {
    const rows = [['When', 'What', 'Scan', 'Project', 'Branch', 'Status', 'Person', 'Why', 'Error']];
    for (const a of view?.activity ?? []) rows.push([a.at, WHAT[a.action] ?? a.action, a.scanId ?? '', a.project ?? '', a.branch ?? '', a.status ?? '', a.person || a.by || '', a.reason ?? a.policy ?? '', a.error ?? '']);
    save(`scan-limits-activity-${stamp()}.csv`, csvText(rows), 'text/csv');
  });

  // Coming back to the page or a tab: read again quietly (the server's own check keeps the picture fresh).
  return { load, tabShown: () => load({ quiet: true }) };
}
