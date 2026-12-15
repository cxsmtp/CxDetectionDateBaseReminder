// Value Map → Value report (public/app/value-slides.js, public/app/zip-store.js): the PowerPoint file is a valid zip
// of well-formed parts, one 16:9 picture a slide with the slide's points in its notes; the points read the figures.
import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';

import { crc32, zipStore } from '../public/app/zip-store.js';
import { SLIDES, slidePoints, valuePptx } from '../public/app/value-slides.js';

/** The entries of a stored zip, read back from its central directory. */
function unzip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = bytes.length - 22;
  assert.equal(view.getUint32(end, true), 0x06054b50, 'end of central directory');
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const out = new Map();
  for (let i = 0; i < count; i += 1) {
    assert.equal(view.getUint32(at, true), 0x02014b50);
    const crc = view.getUint32(at + 16, true);
    const size = view.getUint32(at + 20, true);
    const nameLen = view.getUint16(at + 28, true);
    const local = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLen));
    const localNameLen = view.getUint16(local + 26, true);
    const data = bytes.subarray(local + 30 + localNameLen, local + 30 + localNameLen + size);
    assert.equal(crc32(data), crc, `${name}: its checksum`);
    out.set(name, data);
    at += 46 + nameLen;
  }
  return out;
}

test('the zip is read back as written, checksums and all', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
  const files = unzip(zipStore([{ name: 'a.txt', data: 'hello' }, { name: 'dir/b.bin', data: new Uint8Array([1, 2, 3]) }]));
  assert.equal(new TextDecoder().decode(files.get('a.txt')), 'hello');
  assert.deepEqual([...files.get('dir/b.bin')], [1, 2, 3]);
  assert.ok(zlib.crc32 === undefined || zlib.crc32('hello') === crc32(new TextEncoder().encode('hello')));
});

test('a PowerPoint file: every part present and well-formed, one picture a slide, the points in the notes', async () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
  const pages = [{ bytes: jpeg, title: 'Value <at> a glance', points: ['A & B'] }, { bytes: jpeg, title: 'Next steps', points: [] }];
  const files = unzip(new Uint8Array(await valuePptx(pages, 'Value Map').arrayBuffer()));
  for (const part of ['[Content_Types].xml', '_rels/.rels', 'ppt/presentation.xml', 'ppt/slideMasters/slideMaster1.xml', 'ppt/slideLayouts/slideLayout1.xml', 'ppt/theme/theme1.xml', 'ppt/slides/slide2.xml', 'ppt/notesSlides/notesSlide1.xml', 'ppt/media/image2.jpeg', 'docProps/core.xml']) assert.ok(files.has(part), part);
  const text = (name) => new TextDecoder().decode(files.get(name));
  assert.match(text('ppt/presentation.xml'), /<p:sldSz cx="12192000" cy="6858000"\/>/, '16:9');
  assert.match(text('ppt/slides/slide1.xml'), /descr="Value &lt;at&gt; a glance"/);
  assert.match(text('ppt/notesSlides/notesSlide1.xml'), /<a:t>A &amp; B<\/a:t>/);
  for (const [name, data] of files) {
    if (!/\.(xml|rels)$/.test(name)) continue;
    const xml = new TextDecoder().decode(data);
    assert.ok(xml.startsWith('<?xml'), name);
    // Balanced: every element opened is closed (a quick check without an XML library).
    const open = (xml.match(/<[A-Za-z][^>]*[^/]>/g) ?? []).filter((t) => !t.startsWith('<?')).length;
    const close = (xml.match(/<\/[^>]+>/g) ?? []).length;
    assert.equal(open, close, `${name}: balanced`);
  }
});

test('each slide says what the figures show', () => {
  assert.equal(SLIDES[0][0], 'cover');
  const view = {
    dashboard: { reported: 1000, fixed: 600, fixedShare: 60, changedAway: 80, changedAwayShare: 11.8, reoccurred: 40, reoccurredShare: 6.7, open: 320, openBy: { CRITICAL: 5, HIGH: 30 }, avgFixDays: 21.5, scans: 5000, failedScans: 12, projects: 40, activeProjects: 30, dormantProjects: 6, branches: 90, integrations: 4, topIntegration: 'GitHub', people: 55, bots: 4, botScans: 900, ai: null },
    usage: { days: 90, bots: 2, licence: { known: true, developers: 48, loc: 900_000_000, byLoc: 60, extra: 12, locPerDeveloper: 15_000_000, counted: 60, licensed: 50, pct: 120, state: 'high' } },
  };
  assert.match(slidePoints('summary', view)[0], /1,000 issues reported, each once; 600 fixed in code and still gone \(60%\)/);
  assert.match(slidePoints('licence', view)[1], /60 developers at 15,000,000 lines each, 12 more than the developers/);
  const next = slidePoints('next', view).join(' ');
  assert.match(next, /6 projects not scanned for 90 days/);
  assert.match(next, /6.7% of issues came back after a fix/);
  assert.doesNotMatch(next, /times, most of all/, 'no returns: no word on them');
  // Issues that keep coming back: the projects named, to check their scans.
  const flapping = { ...view, dashboard: { ...view.dashboard, returns: 9_000, returnsTop: [{ name: 'VFS-NGP/evisa-ngp', returns: 8_500 }] } };
  assert.match(slidePoints('next', flapping).join(' '), /Issues came back 9,000 times, most of all in VFS-NGP\/evisa-ngp: check those projects' scans cover the same code and engines each time\./);
  assert.match(next, /above the licence \(120%\)/);
});
