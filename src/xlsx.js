/**
 * A small .xlsx writer (Office Open XML spreadsheet), with no library: what Value Map's "Download data" hands out.
 *
 * Each sheet: a bold header row, frozen, with filters on, then the rows. A cell is a string, a number, a boolean
 * (written yes / no), null (empty), or { date: ISO string } (a real date, shown as yyyy-mm-dd hh:mm). Strings are
 * written inline and never as formulas, so a value starting with "=" stays text.
 */
import zlib from 'node:zlib';

/** Excel's limits. */
export const MAX_ROWS = 1_048_576;
const MAX_CELL = 32_767;

const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

/** Text safe inside XML: escaped, and without the control characters XML 1.0 refuses. */
function xmlText(value) {
  return String(value)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
    .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** A0, B0, …, Z, AA, …: the column's letters. */
export function columnName(i) {
  let n = i + 1;
  let s = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/** A sheet name Excel accepts: at most 31 characters, none of []:*?/\, not empty, unique in the book. */
function sheetName(name, used) {
  let base = String(name ?? '').replace(/[[\]:*?/\\]/g, ' ').replace(/^'+|'+$/g, '').trim().slice(0, 31) || 'Sheet';
  let candidate = base;
  for (let i = 2; used.has(candidate.toLowerCase()); i++) candidate = `${base.slice(0, 31 - String(i).length - 1)} ${i}`;
  used.add(candidate.toLowerCase());
  return candidate;
}

/** Days since 1899-12-30, as Excel counts dates. */
function serial(iso) {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t / 86_400_000 + 25_569 : null;
}

function cellXml(value, ref, header) {
  if (value === null || value === undefined || value === '') return '';
  if (header) return `<c r="${ref}" t="inlineStr" s="1"><is><t xml:space="preserve">${xmlText(String(value).slice(0, MAX_CELL))}</t></is></c>`;
  if (typeof value === 'number') return Number.isFinite(value) ? `<c r="${ref}"><v>${value}</v></c>` : '';
  if (typeof value === 'boolean') return `<c r="${ref}" t="inlineStr"><is><t>${value ? 'yes' : 'no'}</t></is></c>`;
  if (typeof value === 'object' && 'date' in value) {
    const d = value.date ? serial(value.date) : null;
    return d === null ? '' : `<c r="${ref}" s="2"><v>${Math.round(d * 1e6) / 1e6}</v></c>`;
  }
  const text = String(value).slice(0, MAX_CELL);
  return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xmlText(text)}</t></is></c>`;
}

function displayLength(value) {
  if (value === null || value === undefined) return 0;
  if (typeof value === 'object' && 'date' in value) return 16;
  if (typeof value === 'number') return String(Math.round(value * 100) / 100).length;
  return Math.min(60, String(value).split('\n').reduce((n, line) => Math.max(n, line.length), 0));
}

function sheetXml({ columns, rows, wrap = [] }) {
  const width = columns.length;
  const widths = columns.map((c, i) => Math.max(displayLength(c), ...rows.slice(0, 500).map((r) => displayLength(r[i]))));
  const cols = widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${Math.min(wrap.includes(i) ? 70 : 60, Math.max(8, w + 2))}" customWidth="1"${wrap.includes(i) ? ' style="3"' : ''}/>`).join('');
  const out = [`${XML_HEAD}<worksheet xmlns="${NS}" xmlns:r="${REL}">`];
  out.push(`<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`);
  out.push(`<cols>${cols}</cols><sheetData>`);
  out.push(`<row r="1">${columns.map((c, i) => cellXml(c, `${columnName(i)}1`, true)).join('')}</row>`);
  rows.forEach((row, r) => {
    const n = r + 2;
    out.push(`<row r="${n}">${row.slice(0, width).map((v, i) => {
      const xml = cellXml(v, `${columnName(i)}${n}`, false);
      return wrap.includes(i) && xml ? xml.replace(/^<c r="([A-Z]+\d+)"( t="inlineStr")?>/, '<c r="$1"$2 s="3">') : xml;
    }).join('')}</row>`);
  });
  out.push('</sheetData>');
  if (width) out.push(`<autoFilter ref="A1:${columnName(width - 1)}${rows.length + 1}"/>`);
  out.push('</worksheet>');
  return out.join('');
}

const STYLES = `${XML_HEAD}<styleSheet xmlns="${NS}"><numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy-mm-dd hh:mm"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEEF3FE"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

/** Zip the entries, each deflated (what an .xlsx is). */
function zip(entries, at = new Date()) {
  const time = ((at.getUTCHours() << 11) | (at.getUTCMinutes() << 5) | (at.getUTCSeconds() >> 1)) & 0xffff;
  const date = (((at.getUTCFullYear() - 1980) << 9) | ((at.getUTCMonth() + 1) << 5) | at.getUTCDate()) & 0xffff;
  const locals = [];
  const central = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const raw = Buffer.from(data, 'utf8');
    const packed = zlib.deflateRawSync(raw, { level: 6 });
    const crc = zlib.crc32(raw) >>> 0;
    const fileName = Buffer.from(name, 'utf8');
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(fileName.length, 26);
    locals.push(local, fileName, packed);
    const head = Buffer.alloc(46);
    head.writeUInt32LE(0x02014b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(20, 6);
    head.writeUInt16LE(0x0800, 8);
    head.writeUInt16LE(8, 10);
    head.writeUInt16LE(time, 12);
    head.writeUInt16LE(date, 14);
    head.writeUInt32LE(crc, 16);
    head.writeUInt32LE(packed.length, 20);
    head.writeUInt32LE(raw.length, 24);
    head.writeUInt16LE(fileName.length, 28);
    head.writeUInt32LE(offset, 42);
    central.push(head, fileName);
    offset += 30 + fileName.length + packed.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}

/**
 * The workbook, as the bytes of an .xlsx file.
 * @param {{ name: string, columns: string[], rows: any[][], wrap?: number[] }[]} sheets  `wrap`: the columns whose
 *   text wraps (long explanations). Rows beyond Excel's limit are left out: say so in the sheet's own words.
 */
export function writeXlsx(sheets, { at = new Date(), title = '' } = {}) {
  const used = new Set();
  const list = sheets.map((s) => ({ ...s, name: sheetName(s.name, used), rows: s.rows.slice(0, MAX_ROWS - 1) }));
  const filters = list.map((s, i) => (s.columns.length ? `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${xmlText(s.name.replace(/'/g, "''"))}'!$A$1:$${columnName(s.columns.length - 1)}$${s.rows.length + 1}</definedName>` : '')).join('');
  const entries = [
    { name: '[Content_Types].xml', data: `${XML_HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${list.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>` },
    { name: '_rels/.rels', data: `${XML_HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>` },
    { name: 'docProps/core.xml', data: `${XML_HEAD}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${xmlText(title)}</dc:title><dc:creator>CxMissionZero</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${at.toISOString().slice(0, 19)}Z</dcterms:created></cp:coreProperties>` },
    { name: 'xl/workbook.xml', data: `${XML_HEAD}<workbook xmlns="${NS}" xmlns:r="${REL}"><bookViews><workbookView/></bookViews><sheets>${list.map((s, i) => `<sheet name="${xmlText(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>${filters ? `<definedNames>${filters}</definedNames>` : ''}</workbook>` },
    { name: 'xl/_rels/workbook.xml.rels', data: `${XML_HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${list.length + 1}" Type="${REL}/styles" Target="styles.xml"/></Relationships>` },
    { name: 'xl/styles.xml', data: STYLES },
    ...list.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: sheetXml(s) })),
  ];
  return zip(entries, at);
}
