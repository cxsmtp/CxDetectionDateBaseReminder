// For the tests: open an .xlsx as src/xlsx.js writes it (zip entries, inline strings), checking each entry's CRC.
import zlib from 'node:zlib';

/** The zip's entries: name → text. Throws if an entry's CRC or size is wrong. */
export function unzip(buf) {
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0) throw new Error('not a zip');
  const count = buf.readUInt16LE(end + 10);
  let at = buf.readUInt32LE(end + 16);
  const out = new Map();
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(at) !== 0x02014b50) throw new Error('bad central directory');
    const method = buf.readUInt16LE(at + 10);
    const crc = buf.readUInt32LE(at + 16);
    const packed = buf.readUInt32LE(at + 20);
    const size = buf.readUInt32LE(at + 24);
    const nameLen = buf.readUInt16LE(at + 28);
    const extra = buf.readUInt16LE(at + 30);
    const comment = buf.readUInt16LE(at + 32);
    const local = buf.readUInt32LE(at + 42);
    const name = buf.toString('utf8', at + 46, at + 46 + nameLen);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const body = buf.subarray(start, start + packed);
    const data = method === 8 ? zlib.inflateRawSync(body) : body;
    if (data.length !== size) throw new Error(`${name}: size`);
    if ((zlib.crc32(data) >>> 0) !== crc) throw new Error(`${name}: CRC`);
    out.set(name, data.toString('utf8'));
    at += 46 + nameLen + extra + comment;
  }
  return out;
}

const unxml = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
const colIndex = (ref) => [...ref.replace(/\d+$/, '')].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;

/** The workbook: { name → rows (arrays; numbers as numbers, dates as Excel serials, text as text) }, in order. */
export function readXlsx(buf) {
  const files = unzip(buf);
  const book = files.get('xl/workbook.xml');
  const names = [...book.matchAll(/<sheet name="([^"]*)" sheetId="(\d+)"/g)].map((m) => unxml(m[1]));
  const sheets = new Map();
  names.forEach((name, i) => {
    const xml = files.get(`xl/worksheets/sheet${i + 1}.xml`);
    const rows = [];
    for (const r of xml.matchAll(/<row r="(\d+)">(.*?)<\/row>/gs)) {
      const row = [];
      for (const c of r[2].matchAll(/<c r="([A-Z]+\d+)"([^>]*)>(.*?)<\/c>/gs)) {
        const i = colIndex(c[1]);
        const t = /<t[^>]*>(.*?)<\/t>/s.exec(c[3]);
        const v = /<v>(.*?)<\/v>/s.exec(c[3]);
        row[i] = t ? unxml(t[1]) : v ? Number(v[1]) : null;
      }
      rows.push(Array.from(row, (x) => x ?? null));
    }
    sheets.set(name, rows);
  });
  return { files, sheets };
}

/** A sheet's rows as objects by its header row. */
export function records(rows) {
  const [head, ...rest] = rows;
  return rest.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? null])));
}
