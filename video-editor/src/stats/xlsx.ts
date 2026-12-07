// Minimaler XLSX-Leser (nur Zellwerte, ohne Formeln/Formate) auf Basis von fflate – keine neue Abhängigkeit
import { unzipSync, strFromU8 } from 'fflate';

export interface Sheet { name: string; rows: string[][] }

const colIndex = (ref: string) => { let n = 0; for (const ch of ref.replace(/\d+$/, '')) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };
const unxml = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, d) => String.fromCharCode(+d)).replace(/&amp;/g, '&');
const texts = (xml: string) => [...xml.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((m) => unxml(m[1])).join('');

/** Liest alle Tabellenblätter. Zellen mit Datumsformat kommen als Excel-Seriennummer (Zahl) – parseAnyDate erkennt das. */
export function readXlsx(data: Uint8Array): Sheet[] {
  const files = unzipSync(data, { filter: (f) => f.name.startsWith('xl/') && f.name.endsWith('.xml') || f.name.endsWith('.rels') });
  const get = (p: string) => (files[p] ? strFromU8(files[p]) : '');
  const shared = [...get('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => texts(m[1]));
  const wb = get('xl/workbook.xml');
  const rels = get('xl/_rels/workbook.xml.rels');
  const target = (rid: string) => { const m = new RegExp(`<Relationship[^>]*Id="${rid}"[^>]*Target="([^"]+)"`).exec(rels) || new RegExp(`<Relationship[^>]*Target="([^"]+)"[^>]*Id="${rid}"`).exec(rels); return m ? 'xl/' + m[1].replace(/^\/?xl\//, '') : ''; };
  const sheets = [...wb.matchAll(/<sheet\b[^>]*>/g)].map((m) => ({ name: unxml(/name="([^"]*)"/.exec(m[0])?.[1] ?? ''), path: target(/r:id="([^"]+)"/.exec(m[0])?.[1] ?? '') }));
  if (!sheets.length) Object.keys(files).filter((f) => /^xl\/worksheets\/sheet\d+\.xml$/.test(f)).sort().forEach((p, i) => sheets.push({ name: `Blatt ${i + 1}`, path: p }));
  return sheets.filter((s) => files[s.path]).map((s) => {
    const rows: string[][] = [];
    for (const rm of get(s.path).matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
      const row: string[] = [];
      for (const cm of rm[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const attrs = cm[1], inner = cm[2] ?? '';
        const ref = /r="([A-Z]+\d+)"/.exec(attrs)?.[1];
        const t = /t="([^"]+)"/.exec(attrs)?.[1];
        const v = /<v>([\s\S]*?)<\/v>/.exec(inner)?.[1];
        let val = '';
        if (t === 's') val = shared[+(v ?? -1)] ?? '';
        else if (t === 'inlineStr') val = texts(inner);
        else if (v != null) val = unxml(v);
        const i = ref ? colIndex(ref) : row.length;
        while (row.length < i) row.push('');
        row[i] = val;
      }
      if (row.some((x) => x.trim())) rows.push(row);
    }
    return { name: s.name, rows };
  });
}
