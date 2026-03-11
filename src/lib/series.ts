// src/lib/series.ts
// Fetch simple 2-col time series from Google Sheets tabs via gviz CSV export.
//
// Sheet tab format:
// date,value
// 2025-01-03,118
// 2025-01-10,121
//
// Env required:
// PUBLIC_SHEETS_ID = normal /d/<ID>/ sheet id

const SHEET_ID = import.meta.env.PUBLIC_SHEETS_ID;

function csvUrlForTab(tabName: string) {
  if (!SHEET_ID) throw new Error("Missing PUBLIC_SHEETS_ID env var");
  return `https://docs.google.com/spreadsheets/d/${encodeURIComponent(
    SHEET_ID
  )}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(tabName)}`;
}

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQ = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];

    if (ch === '"' && line[i + 1] === '"') {
      cur += '"';
      i++;
      continue;
    }

    if (ch === '"') {
      inQ = !inQ;
      continue;
    }

    if (ch === "," && !inQ) {
      out.push(cur.trim());
      cur = "";
      continue;
    }

    cur += ch;
  }

  out.push(cur.trim());
  return out;
}

function parseCsv(text: string): string[][] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map(parseCsvLine);
}

function toYMD(value: string | Date): string {
  if (value instanceof Date) {
    const y = value.getFullYear();
    const m = String(value.getMonth() + 1).padStart(2, "0");
    const d = String(value.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  const s = String(value ?? "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;

  const dt = new Date(s);
  if (Number.isNaN(dt.getTime())) return "";
  return toYMD(dt);
}

export type Series = {
  labels: string[];
  values: number[];
};

export async function fetchSeriesFromTab(
  tabName: string,
  options?: { cutoffDate?: string | Date }
): Promise<Series> {
  const res = await fetch(csvUrlForTab(tabName));
  if (!res.ok) throw new Error(`Failed to fetch series tab "${tabName}"`);
  const csv = await res.text();

  const rows = parseCsv(csv);
  if (rows.length < 2) return { labels: [], values: [] };

  const cutoffYMD = options?.cutoffDate ? toYMD(options.cutoffDate) : "";

  const data = rows.slice(1);

  const labels: string[] = [];
  const values: number[] = [];

  for (const r of data) {
    const label = (r[0] ?? "").replace(/^"|"$/g, "");
    const vRaw = (r[1] ?? "").replace(/^"|"$/g, "");
    const v = Number(vRaw);

    if (!label || !Number.isFinite(v)) continue;

    const labelYMD = toYMD(label);
    if (cutoffYMD && labelYMD && labelYMD > cutoffYMD) continue;

    labels.push(label);
    values.push(v);
  }

  return { labels, values };
}