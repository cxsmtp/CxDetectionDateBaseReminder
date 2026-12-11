// The .xlsx writer behind Value Map's "Download data" (from MZ-01.01.32): a real workbook, with text kept as text.
import test from 'node:test';
import assert from 'node:assert/strict';

import { columnName, writeXlsx } from '../src/xlsx.js';
import { readXlsx } from './xlsx-read.js';

test('a workbook: sheets in order, a header row, numbers, dates, yes/no and text kept as written', () => {
  const buf = writeXlsx([
    { name: 'Figures', columns: ['Figure', 'Value', 'When'], rows: [['Reported', 1234, { date: '2026-12-11T12:00:00Z' }], ['Share', 40.7, null], ['Removed', true, { date: null }]] },
    { name: 'How: it/is [calculated]?', columns: ['Text'], rows: [['=1+1'], ['<b>&"quoted"</b>'], ['line one\nline two'], ['bad \u0001 control'], ['ünïcödé ✓']], wrap: [0] },
    { name: 'Figures', columns: ['Again'], rows: [] },
  ], { at: new Date('2026-12-11T12:00:00Z'), title: 'Value Map data' });
  assert.equal(buf.subarray(0, 2).toString(), 'PK');
  const { files, sheets } = readXlsx(buf);
  assert.deepEqual([...sheets.keys()], ['Figures', 'How  it is  calculated', 'Figures 2'], 'names Excel accepts, unique');
  const fig = sheets.get('Figures');
  assert.deepEqual(fig[0], ['Figure', 'Value', 'When']);
  assert.deepEqual(fig[1].slice(0, 2), ['Reported', 1234]);
  assert.equal(Math.round(fig[1][2] * 100) / 100, 46367.5, '2026-12-11 12:00 as an Excel date');
  assert.deepEqual(fig[2], ['Share', 40.7]);
  assert.deepEqual(fig[3], ['Removed', 'yes']);
  const text = sheets.get('How  it is  calculated').slice(1).map((r) => r[0]);
  assert.deepEqual(text, ['=1+1', '<b>&"quoted"</b>', 'line one\nline two', 'bad  control', 'ünïcödé ✓']);
  // Never a formula: text starting with "=" is an inline string.
  assert.ok(!/<f>/.test(files.get('xl/worksheets/sheet2.xml')));
  // Frozen header, filters on, dates styled.
  assert.match(files.get('xl/worksheets/sheet1.xml'), /state="frozen"/);
  assert.match(files.get('xl/worksheets/sheet1.xml'), /<autoFilter ref="A1:C4"\/>/);
  assert.match(files.get('xl/styles.xml'), /yyyy-mm-dd hh:mm/);
  assert.match(files.get('docProps/core.xml'), /<dc:title>Value Map data<\/dc:title>/);
  for (const [name, xml] of files) if (name.endsWith('.xml') || name.endsWith('.rels')) assert.match(xml, /^<\?xml version="1.0" encoding="UTF-8" standalone="yes"\?>\n</, name);
});

test('column names run A to Z, then AA', () => {
  assert.deepEqual([0, 25, 26, 51, 52, 701, 702].map(columnName), ['A', 'Z', 'AA', 'AZ', 'BA', 'ZZ', 'AAA']);
});

test('a large sheet: 50,000 rows written and read back', () => {
  const rows = Array.from({ length: 50_000 }, (_, i) => [`scan-${i}`, i, { date: new Date(Date.UTC(2025, 0, 1) + i * 60_000).toISOString() }]);
  const buf = writeXlsx([{ name: 'Raw', columns: ['Scan', 'N', 'At'], rows }]);
  const back = readXlsx(buf).sheets.get('Raw');
  assert.equal(back.length, 50_001);
  assert.deepEqual(back[50_000].slice(0, 2), ['scan-49999', 49_999]);
  assert.ok(buf.length < 2_500_000, `compressed: ${buf.length} bytes`);
});
