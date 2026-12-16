// Labs → Value Map → Value report: the value the tenant's Checkmarx One brought, as 16:9 slides in the template the
// Cx Credits Calculator's summary uses (dark header band, eyebrow, title, page number, KPI cards, footer), drawn on a
// canvas page by page. Downloaded as a PDF (one picture a page: pdfFromJpegs) or a PowerPoint file (one picture a
// slide, with each slide's points in its notes), both made here in the browser: nothing is sent anywhere.
import { pdfFromJpegs } from './pdf-jpegs.js';
import { zipStore } from './zip-store.js';

const W = 1920;
const H = 1080;
const M = 80;
const C = { head: '#14171c', ink: '#14171c', muted: '#5c636e', line: '#e2e5e9', soft: '#f4f6fb', key: '#eef2fc', accent: '#2856c9', ok: '#0f7b55', warn: '#b7791f', bad: '#c2362b', fusion: '#0d9488', white: '#ffffff', changed: '#9aa1ab' };
const FONT = '"IBM Plex Sans", system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", Arial, sans-serif';
const SEV_COLOURS = { CRITICAL: '#8b1d1d', HIGH: '#c2362b', MEDIUM: '#d98a1c', LOW: '#3f7dd8', INFO: '#9aa1ab' };

const n0 = (v) => (v === null || v === undefined ? '—' : Number(v).toLocaleString('en', { maximumFractionDigits: 0 }));
const n1 = (v) => (v === null || v === undefined ? '—' : Number(v).toLocaleString('en', { maximumFractionDigits: 1 }));
const many = (n, one, more = `${one}s`) => `${n0(n)} ${Number(n) === 1 ? one : more}`;
const pct = (v) => (v === null || v === undefined ? '—' : `${n1(v)}%`);
const font = (size, weight = 400) => `${weight} ${size}px ${FONT}`;

/** Every slide the report can have, in order: [id, title]. */
export const SLIDES = [
  ['cover', 'Cover'],
  ['summary', 'Value at a glance'],
  ['lifecycle', 'Findings, month by month'],
  ['usage', 'How the platform is used'],
  ['licence', 'Contributing developers and licence'],
  ['ai', 'What AI did'],
  ['projects', 'Projects'],
  ['next', 'Next steps'],
];

function wrap(ctx, text, max) {
  const words = String(text).split(/\s+/);
  const lines = [];
  let line = '';
  for (const w of words) {
    const t = line ? `${line} ${w}` : w;
    if (ctx.measureText(t).width > max && line) {
      lines.push(line);
      line = w;
    } else line = t;
  }
  if (line) lines.push(line);
  return lines;
}

function frame(ctx, { customer, eyebrow, title, subtitle, index, total, footer }) {
  ctx.fillStyle = C.white;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = C.head;
  ctx.fillRect(0, 0, W, 170);
  ctx.fillStyle = C.accent;
  ctx.fillRect(0, 170, W, 6);
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#c3c8cf';
  ctx.font = font(26);
  ctx.fillText(eyebrow, M, 66);
  ctx.fillStyle = C.white;
  ctx.font = font(48, 600);
  ctx.fillText(customer ? `${customer}: ${title}` : title, M, 128, W - 2 * M - 160);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#c3c8cf';
  ctx.font = font(26);
  ctx.fillText(`${index} / ${total}`, W - M, 128);
  ctx.textAlign = 'left';
  if (subtitle) {
    ctx.fillStyle = C.muted;
    ctx.font = font(30);
    ctx.fillText(subtitle, M, 232, W - 2 * M);
  }
  ctx.fillStyle = C.muted;
  ctx.font = font(22);
  ctx.fillText(footer, M, H - 40);
}

function card(ctx, x, y, w, h, { label, value, note, key = false, tone = '' }) {
  ctx.fillStyle = key ? C.key : C.soft;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = C.muted;
  ctx.font = font(24, 500);
  ctx.fillText(label, x + 28, y + 46, w - 56);
  ctx.fillStyle = tone === 'ok' ? C.ok : tone === 'bad' ? C.bad : tone === 'warn' ? C.warn : key ? C.accent : C.ink;
  ctx.font = font(54, 600);
  ctx.fillText(value, x + 28, y + 118, w - 56);
  if (note) {
    ctx.fillStyle = C.muted;
    ctx.font = font(22);
    wrap(ctx, note, w - 56).slice(0, 2).forEach((line, i) => ctx.fillText(line, x + 28, y + 156 + i * 28));
  }
}

function grid(ctx, cards, { top = 280, cols = 3, height = 220, gap = 28 } = {}) {
  const w = (W - 2 * M - gap * (cols - 1)) / cols;
  cards.forEach((c, i) => card(ctx, M + (i % cols) * (w + gap), top + Math.floor(i / cols) * (height + gap), w, height, c));
}

function bullets(ctx, lines, x, y, width, size = 28) {
  ctx.font = font(size);
  ctx.fillStyle = C.ink;
  let at = y;
  for (const line of lines) {
    const wrapped = wrap(ctx, line, width - 30);
    ctx.fillStyle = C.accent;
    ctx.fillRect(x, at - size * 0.42, 10, 10);
    ctx.fillStyle = C.ink;
    wrapped.forEach((l, i) => ctx.fillText(l, x + 30, at + i * (size + 10)));
    at += wrapped.length * (size + 10) + 14;
  }
  return at;
}

/** Bars grouped by month: each series a colour, with a key. */
function monthBars(ctx, months, series, { x = M, y = 290, w = W - 2 * M, h = 600 } = {}) {
  const list = months.slice(-12);
  const max = Math.max(1, ...list.flatMap((m) => series.map(([k]) => m[k] ?? 0)));
  const chartH = h - 110;
  const base = y + chartH;
  ctx.strokeStyle = C.line;
  ctx.lineWidth = 2;
  for (let i = 0; i <= 4; i += 1) {
    const gy = base - (chartH * i) / 4;
    ctx.beginPath();
    ctx.moveTo(x, gy);
    ctx.lineTo(x + w, gy);
    ctx.stroke();
    ctx.fillStyle = C.muted;
    ctx.font = font(20);
    ctx.textAlign = 'right';
    ctx.fillText(n0((max * i) / 4), x - 10, gy + 7);
    ctx.textAlign = 'left';
  }
  const slot = w / Math.max(1, list.length);
  const bw = Math.min(40, (slot - 20) / series.length);
  list.forEach((m, i) => {
    series.forEach(([k, , colour], j) => {
      const v = m[k] ?? 0;
      const bh = (chartH * v) / max;
      ctx.fillStyle = colour;
      ctx.fillRect(x + i * slot + (slot - bw * series.length) / 2 + j * bw, base - bh, bw - 4, bh);
    });
    ctx.fillStyle = C.muted;
    ctx.font = font(20);
    ctx.textAlign = 'center';
    ctx.fillText(m.month, x + i * slot + slot / 2, base + 32);
    ctx.textAlign = 'left';
  });
  let kx = x;
  for (const [, label, colour] of series) {
    ctx.fillStyle = colour;
    ctx.fillRect(kx, base + 62, 22, 22);
    ctx.fillStyle = C.ink;
    ctx.font = font(22);
    ctx.fillText(label, kx + 32, base + 81);
    kx += ctx.measureText(label).width + 80;
  }
}

/** Horizontal bars: [label, value] (at most 8). */
function hBars(ctx, rows, { x, y, w, rowH = 62, colour = C.accent, format = n0 }) {
  const list = rows.slice(0, 8);
  const max = Math.max(1, ...list.map(([, v]) => v));
  const labelW = 300;
  list.forEach(([label, v], i) => {
    const yy = y + i * rowH;
    ctx.fillStyle = C.ink;
    ctx.font = font(24);
    ctx.fillText(String(label), x, yy + 30, labelW - 20);
    ctx.fillStyle = colour;
    const bw = ((w - labelW - 140) * v) / max;
    ctx.fillRect(x + labelW, yy + 8, Math.max(2, bw), 30);
    ctx.fillStyle = C.ink;
    ctx.font = font(24, 600);
    ctx.fillText(format(v), x + labelW + bw + 14, yy + 32);
  });
}

function table(ctx, head, rows, { x = M, y = 290, widths, rowH = 52 }) {
  ctx.font = font(22, 600);
  ctx.fillStyle = C.muted;
  let cx = x;
  head.forEach((h, i) => {
    ctx.textAlign = i ? 'right' : 'left';
    ctx.fillText(h, i ? cx + widths[i] : cx, y, widths[i]);
    cx += widths[i];
  });
  rows.forEach((row, r) => {
    const yy = y + (r + 1) * rowH;
    if (r % 2 === 0) {
      ctx.fillStyle = C.soft;
      ctx.fillRect(x - 12, yy - 34, widths.reduce((a, b) => a + b, 0) + 24, rowH);
    }
    let cx2 = x;
    ctx.font = font(22);
    ctx.fillStyle = C.ink;
    row.forEach((cell, i) => {
      ctx.textAlign = i ? 'right' : 'left';
      ctx.fillText(String(cell), i ? cx2 + widths[i] : cx2, yy, widths[i] - 10);
      cx2 += widths[i];
    });
  });
  ctx.textAlign = 'left';
}

/** The points each slide makes, in words (also the PowerPoint notes). */
export function slidePoints(id, v) {
  const d = v.dashboard;
  const u = v.usage?.licence;
  switch (id) {
    case 'summary':
      return [
        `${n0(d.reported)} issues reported, each once; ${n0(d.fixed)} fixed in code and still gone (${pct(d.fixedShare)}).`,
        `${n0(d.changedAway)} closed only because the code changed (${pct(d.changedAwayShare)} of closures), and ${n0(d.reoccurred)} came back after a fix (${pct(d.reoccurredShare)} of reported).`,
        `${n0(d.open)} open now on the primary branches${d.avgFixDays === null ? '' : `; ${n1(d.avgFixDays)} days on average to fix`}.`,
      ];
    case 'usage':
      return [
        `${n0(d.scans)} scans over ${n0(d.projects)} projects and ${n0(d.branches)} branches; ${n0(d.activeProjects)} projects scanned in the last 30 days, ${n0(d.dormantProjects)} not for 90 days.`,
        `${n0(d.integrations)} ways in${d.topIntegration ? `, most of all ${d.topIntegration}` : ''}; ${n0(d.failedScans)} scans failed.`,
        `${n0(d.people)} people onboarded, one each however many names and addresses they use; ${n0(d.bots)} bots and service accounts scan too.`,
      ];
    case 'licence':
      return u?.known
        ? [
            `${many(u.developers, 'contributing developer')} in the last ${v.usage.days} days (unique commit authors of the repositories scanned; ${many(v.usage.bots, 'bot')} apart).`,
            `${n0(u.loc)} lines of code scanned: ${many(u.byLoc, 'developer')} at ${n0(u.locPerDeveloper)} lines each${u.extra ? `, ${n0(u.extra)} more than the developers` : ''}.`,
            u.licensed ? `${n0(u.counted)} counted against ${n0(u.licensed)} licensed: ${pct(u.pct)} (${u.state}).` : 'Give the licensed number of contributing developers to compare.',
          ]
        : ['Contributing developers are read from the git hosts connected under Settings once the history has been read.'];
    case 'ai':
      return d.ai
        ? [`${n1(d.ai.hours)} hours of manual work saved by AI Triage and AI Remediation since the first reading.`, `${n0(d.ai.noiseRemoved)} findings cleared as not exploitable, ${n0(d.ai.aiFixed)} fixed with AI, ${n0(d.ai.credits)} credits used.`]
        : ['No AI Triage or Remediation readings yet.'];
    case 'next': {
      const out = [];
      if (d.dormantProjects) out.push(`Scan again the ${n0(d.dormantProjects)} projects not scanned for 90 days, or retire them.`);
      if (d.reoccurredShare !== null && d.reoccurredShare > 5) out.push(`${pct(d.reoccurredShare)} of issues came back after a fix: add the fixed rules to code review and pipeline gates.`);
      if (d.returns >= Math.max(100, 2 * d.reoccurred) && d.returnsTop?.length) out.push(`Issues came back ${n0(d.returns)} times, most of all in ${d.returnsTop.map((p) => p.name).join(', ')}: check those projects' scans cover the same code and engines each time.`);
      if (d.changedAwayShare !== null && d.changedAwayShare > 10) out.push(`${pct(d.changedAwayShare)} of closures were code changes, not fixes: confirm them before counting them as fixed.`);
      if (d.openBy?.CRITICAL || d.openBy?.HIGH) out.push(`${n0((d.openBy.CRITICAL ?? 0) + (d.openBy.HIGH ?? 0))} critical and high findings are open: triage them with AI first.`);
      if (u?.state === 'high') out.push(`Usage is above the licence (${pct(u.pct)}): review the contributing developers and lines of code counted.`);
      if (u?.state === 'low') out.push(`Usage is below the licence (${pct(u.pct)}): onboard the teams and repositories not yet scanned.`);
      if (!out.length) out.push('Keep scanning every primary branch, and fix critical and high findings first.');
      return out;
    }
    default:
      return [];
  }
}

function drawSlide(ctx, id, v, meta) {
  const d = v.dashboard;
  const title = SLIDES.find(([s]) => s === id)?.[1] ?? '';
  if (id === 'cover') {
    ctx.fillStyle = C.head;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = C.accent;
    ctx.fillRect(M, 360, 120, 10);
    ctx.fillStyle = '#c3c8cf';
    ctx.font = font(32);
    ctx.fillText(meta.eyebrow, M, 320);
    ctx.fillStyle = C.white;
    ctx.font = font(96, 600);
    ctx.fillText('Value Map', M, 480);
    ctx.font = font(48, 400);
    ctx.fillText(meta.customer || 'Checkmarx One', M, 570, W - 2 * M);
    ctx.fillStyle = '#c3c8cf';
    ctx.font = font(30);
    ctx.fillText(`${meta.period} · ${meta.branches}`, M, 640);
    ctx.font = font(24);
    ctx.fillText(meta.footer, M, H - 60);
    return;
  }
  frame(ctx, { ...meta, title, index: meta.index, total: meta.total });
  if (id === 'summary') {
    grid(ctx, [
      { label: 'Findings reported', value: n0(d.reported), note: 'each issue once, however many scans and branches' },
      { label: 'Fixed in code', value: n0(d.fixed), note: `${pct(d.fixedShare)} of reported, and still gone`, key: true },
      { label: 'Changed away', value: n0(d.changedAway), note: 'gone only because the code changed', tone: 'warn' },
      { label: 'Reoccurred', value: n0(d.reoccurred), note: `${pct(d.reoccurredShare)} of reported came back after a fix`, tone: d.reoccurred ? 'bad' : '' },
      { label: 'Open now', value: n0(d.open), note: Object.entries(d.openBy ?? {}).map(([s, n]) => `${s.toLowerCase()} ${n0(n)}`).join(' · ') || 'on the primary branches' },
      { label: 'Days to fix', value: d.avgFixDays === null ? '—' : n1(d.avgFixDays), note: 'on average, from first seen to fixed' },
    ], { top: 280 });
    bullets(ctx, slidePoints('summary', v).slice(2), M, 820, W - 2 * M, 26);
  } else if (id === 'lifecycle') {
    monthBars(ctx, v.months, [['reported', 'Reported', C.accent], ['fixed', 'Fixed in code', C.ok], ['changedAway', 'Changed away', C.changed], ['reoccurred', 'Reoccurred', C.bad]], { y: 280, h: 680 });
  } else if (id === 'usage') {
    grid(ctx, [
      { label: 'Scans', value: n0(d.scans), note: `${n0(d.failedScans)} failed` },
      { label: 'Projects', value: n0(d.projects), note: `${n0(d.activeProjects)} active in 30 days · ${n0(d.dormantProjects)} dormant`, key: true },
      { label: 'Branches', value: n0(d.branches), note: 'scanned at least once' },
      { label: 'People onboarded', value: n0(d.people), note: 'one each' },
      { label: 'Bots and service accounts', value: n0(d.bots), note: `${n0(d.botScans)} scans` },
    ], { top: 280, cols: 5, height: 210, gap: 22 });
    ctx.fillStyle = C.ink;
    ctx.font = font(28, 600);
    ctx.fillText('Scans by integration', M, 570);
    hBars(ctx, v.integrations.map((i) => [i.origin, i.scans]), { x: M, y: 600, w: W - 2 * M, rowH: 52 });
  } else if (id === 'licence') {
    const u = v.usage?.licence ?? {};
    const tone = u.state === 'high' ? 'bad' : u.state === 'low' ? 'warn' : u.state === 'equal' ? 'ok' : '';
    grid(ctx, [
      { label: `Contributing developers, ${v.usage?.days ?? 90} days`, value: u.known ? n0(u.developers) : '—', note: `${many(v.usage?.bots ?? 0, 'bot')} apart`, key: true },
      { label: 'By lines of code', value: n0(u.byLoc), note: `${n0(u.loc)} lines at ${n0(u.locPerDeveloper)} each` },
      { label: 'Counted (the higher)', value: n0(u.counted), note: u.extra ? `${n0(u.extra)} more for the code` : 'the developers cover the code' },
      { label: 'Licensed', value: u.licensed ? n0(u.licensed) : '—', note: 'contributing developers' },
      { label: 'Usage', value: pct(u.pct), note: u.state ? u.state.toUpperCase() : 'licence not given', tone },
      { label: 'People onboarded', value: n0(d.people), note: `${n0(d.peopleThisMonth)} this month` },
    ], { top: 280 });
    bullets(ctx, slidePoints('licence', v), M, 820, W - 2 * M, 24);
  } else if (id === 'ai') {
    const a = d.ai ?? {};
    grid(ctx, [
      { label: 'Hours saved', value: n1(a.hours), note: 'AI Triage and AI Remediation', key: true },
      { label: 'Noise removed', value: n0(a.noiseRemoved), note: 'shown not exploitable by AI' },
      { label: 'Fixed with AI', value: n0(a.aiFixed), note: 'gone from the next scan' },
      { label: 'Credits used', value: n0(a.credits), note: 'AI Triage, Auto Triage, AI Remediation' },
    ], { top: 280, cols: 4 });
    bullets(ctx, slidePoints('ai', v), M, 600, W - 2 * M);
  } else if (id === 'projects') {
    const rows = v.projects.filter((p) => !p.removed).slice(0, 10).map((p) => [p.name, n0(p.reported), n0(p.fixed), n0(p.changedAway), n0(p.reoccurred), n0(p.open), p.avgFixDays === null ? '—' : n1(p.avgFixDays)]);
    table(ctx, ['Project', 'Reported', 'Fixed', 'Changed away', 'Reoccurred', 'Open', 'Days to fix'], rows, { y: 300, widths: [700, 160, 160, 200, 180, 140, 200] });
  } else if (id === 'next') {
    bullets(ctx, slidePoints('next', v), M, 320, W - 2 * M, 32);
  }
}

/**
 * Draw the chosen slides: [{ id, bytes (JPEG), width, height, points }].
 * `meta`: { customer, preparedBy, period, branches }.
 */
export async function drawValueSlides(view, chosen, meta) {
  await Promise.all([400, 600].map((weight) => document.fonts?.load(`${weight} 28px ${FONT}`))).catch(() => {});
  await document.fonts?.ready;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const ids = SLIDES.map(([id]) => id).filter((id) => chosen.includes(id));
  const date = new Date().toLocaleDateString('en', { year: 'numeric', month: 'long', day: 'numeric' });
  const footer = `Made ${date}${meta.preparedBy ? ` by ${meta.preparedBy}` : ''} · from Checkmarx One, read by CxMissionZero`;
  const pages = [];
  for (const [i, id] of ids.entries()) {
    drawSlide(ctx, id, view, { ...meta, eyebrow: 'Checkmarx One · Value Map', footer, index: i + 1, total: ids.length });
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
    pages.push({ id, bytes: new Uint8Array(await blob.arrayBuffer()), width: W, height: H, title: SLIDES.find(([s]) => s === id)[1], points: slidePoints(id, view), preview: canvas.toDataURL('image/jpeg', 0.6) });
  }
  return pages;
}

export function valuePdf(pages, title) {
  return new Blob([pdfFromJpegs(pages, { title })], { type: 'application/pdf' });
}

// ---------------------------------------------------------------------------
// PowerPoint: one picture a slide, 16:9, each slide's points in its notes
// ---------------------------------------------------------------------------

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const CX = 12192000;
const CY = 6858000;
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

const THEME = `${XML}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Value Map"><a:themeElements><a:clrScheme name="Value Map"><a:dk1><a:srgbClr val="14171C"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="14171C"/></a:dk2><a:lt2><a:srgbClr val="F4F6FB"/></a:lt2><a:accent1><a:srgbClr val="2856C9"/></a:accent1><a:accent2><a:srgbClr val="0D9488"/></a:accent2><a:accent3><a:srgbClr val="0F7B55"/></a:accent3><a:accent4><a:srgbClr val="B7791F"/></a:accent4><a:accent5><a:srgbClr val="C2362B"/></a:accent5><a:accent6><a:srgbClr val="5C636E"/></a:accent6><a:hlink><a:srgbClr val="2856C9"/></a:hlink><a:folHlink><a:srgbClr val="5C636E"/></a:folHlink></a:clrScheme><a:fontScheme name="Value Map"><a:majorFont><a:latin typeface="IBM Plex Sans"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="IBM Plex Sans"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme><a:fmtScheme name="Value Map"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln w="6350"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="12700"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="19050"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`;
const EMPTY_TREE = '<p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree></p:cSld>';

function slideXml(i, title) {
  return `${XML}<p:sld ${NS}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr><p:pic><p:nvPicPr><p:cNvPr id="2" name="${esc(title)}" descr="${esc(title)}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${CX}" cy="${CY}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;
}

function notesXml(points) {
  const paras = (points.length ? points : ['']).map((p) => `<a:p><a:r><a:rPr lang="en-US"/><a:t>${esc(p)}</a:t></a:r></a:p>`).join('');
  return `${XML}<p:notes ${NS}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/><p:sp><p:nvSpPr><p:cNvPr id="2" name="Notes"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/>${paras}</p:txBody></p:sp></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>`;
}

/** The slides as a .pptx Blob. */
export function valuePptx(pages, title) {
  const n = pages.length;
  const files = [];
  const add = (name, data) => files.push({ name, data });
  const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  add('[Content_Types].xml', `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpeg" ContentType="image/jpeg"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/><Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/><Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/><Override PartName="/ppt/notesMasters/notesMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesMaster+xml"/><Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/><Override PartName="/ppt/theme/theme2.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>${pages.map((_, i) => `<Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/><Override PartName="/ppt/notesSlides/notesSlide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml"/>`).join('')}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>`);
  add('_rels/.rels', `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="ppt/presentation.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="${REL}/extended-properties" Target="docProps/app.xml"/></Relationships>`);
  add('docProps/core.xml', `${XML}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${esc(title)}</dc:title><dc:creator>CxMissionZero</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified></cp:coreProperties>`);
  add('docProps/app.xml', `${XML}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>CxMissionZero</Application><Slides>${n}</Slides><Notes>${n}</Notes></Properties>`);
  add('ppt/presentation.xml', `${XML}<p:presentation ${NS} saveSubsetFonts="1"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:notesMasterIdLst><p:notesMasterId r:id="rId2"/></p:notesMasterIdLst><p:sldIdLst>${pages.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${10 + i}"/>`).join('')}</p:sldIdLst><p:sldSz cx="${CX}" cy="${CY}"/><p:notesSz cx="${CY}" cy="${CX}"/><p:defaultTextStyle/></p:presentation>`);
  add('ppt/_rels/presentation.xml.rels', `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/slideMaster" Target="slideMasters/slideMaster1.xml"/><Relationship Id="rId2" Type="${REL}/notesMaster" Target="notesMasters/notesMaster1.xml"/><Relationship Id="rId3" Type="${REL}/theme" Target="theme/theme1.xml"/>${pages.map((_, i) => `<Relationship Id="rId${10 + i}" Type="${REL}/slide" Target="slides/slide${i + 1}.xml"/>`).join('')}</Relationships>`);
  add('ppt/theme/theme1.xml', THEME);
  add('ppt/theme/theme2.xml', THEME);
  add('ppt/slideMasters/slideMaster1.xml', `${XML}<p:sldMaster ${NS}>${EMPTY_TREE}<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>`);
  add('ppt/slideMasters/_rels/slideMaster1.xml.rels', `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/slideLayout" Target="../slideLayouts/slideLayout1.xml"/><Relationship Id="rId2" Type="${REL}/theme" Target="../theme/theme1.xml"/></Relationships>`);
  add('ppt/slideLayouts/slideLayout1.xml', `${XML}<p:sldLayout ${NS} type="blank" preserve="1"><p:cSld name="Blank"><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`);
  add('ppt/slideLayouts/_rels/slideLayout1.xml.rels', `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/slideMaster" Target="../slideMasters/slideMaster1.xml"/></Relationships>`);
  add('ppt/notesMasters/notesMaster1.xml', `${XML}<p:notesMaster ${NS}>${EMPTY_TREE}<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/></p:notesMaster>`);
  add('ppt/notesMasters/_rels/notesMaster1.xml.rels', `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/theme" Target="../theme/theme2.xml"/></Relationships>`);
  pages.forEach((page, i) => {
    add(`ppt/slides/slide${i + 1}.xml`, slideXml(i, page.title));
    add(`ppt/slides/_rels/slide${i + 1}.xml.rels`, `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/slideLayout" Target="../slideLayouts/slideLayout1.xml"/><Relationship Id="rId2" Type="${REL}/image" Target="../media/image${i + 1}.jpeg"/><Relationship Id="rId3" Type="${REL}/notesSlide" Target="../notesSlides/notesSlide${i + 1}.xml"/></Relationships>`);
    add(`ppt/notesSlides/notesSlide${i + 1}.xml`, notesXml(page.points ?? []));
    add(`ppt/notesSlides/_rels/notesSlide${i + 1}.xml.rels`, `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/notesMaster" Target="../notesMasters/notesMaster1.xml"/><Relationship Id="rId2" Type="${REL}/slide" Target="../slides/slide${i + 1}.xml"/></Relationships>`);
    add(`ppt/media/image${i + 1}.jpeg`, page.bytes);
  });
  return new Blob([zipStore(files)], { type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' });
}
