// src/lib/sheets.ts

const PUB_ID = import.meta.env.PUBLIC_SHEETS_ID;

// Toggle test mode (set PUBLIC_USE_TEST_DATA=true in .env / Netlify)
const USE_TEST = import.meta.env.PUBLIC_USE_TEST_DATA === "true";

const GIDS: Record<string, string | undefined> = {
  issues: USE_TEST ? import.meta.env.PUBLIC_GID_ISSUES_TEST : import.meta.env.PUBLIC_GID_ISSUES,
  signals: USE_TEST ? import.meta.env.PUBLIC_GID_SIGNALS_TEST : import.meta.env.PUBLIC_GID_SIGNALS,
  sections: USE_TEST ? import.meta.env.PUBLIC_GID_SECTIONS_TEST : import.meta.env.PUBLIC_GID_SECTIONS,
  issue_index: USE_TEST
    ? import.meta.env.PUBLIC_GID_ISSUE_INDEX_TEST
    : import.meta.env.PUBLIC_GID_ISSUE_INDEX,
};

function sheetCsvUrl(sheetName: string) {
  const gid = GIDS[sheetName];
  if (!gid) {
    const which = USE_TEST ? "_TEST" : "";
    throw new Error(
      `Missing PUBLIC_GID${which}_* for "${sheetName}". Add it to Netlify env vars (copy from #gid=... in the sheet URL).`
    );
  }

  return `https://docs.google.com/spreadsheets/d/${encodeURIComponent(
    PUB_ID
  )}/gviz/tq?tqx=out:csv&gid=${encodeURIComponent(gid)}`;
}

function parseCsv(csv: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < csv.length; i++) {
    const ch = csv[i];
    const next = csv[i + 1];

    if (ch === '"' && inQuotes && next === '"') {
      cell += '"';
      i++;
      continue;
    }
    if (ch === '"') {
      inQuotes = !inQuotes;
      continue;
    }
    if (ch === "," && !inQuotes) {
      row.push(cell);
      cell = "";
      continue;
    }
    if ((ch === "\n" || ch === "\r") && !inQuotes) {
      if (ch === "\r" && next === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
      continue;
    }
    cell += ch;
  }

  if (cell.length || row.length) {
    row.push(cell);
    rows.push(row);
  }

  while (rows.length && rows[rows.length - 1].every((v) => (v ?? "").trim() === "")) {
    rows.pop();
  }
  if (!rows.length) return [];

  const headers = rows[0].map((h) => (h ?? "").trim());
  const data = rows.slice(1);

  return data
    .filter((r) => r.some((v) => (v ?? "").trim() !== ""))
    .map((r) => {
      const obj: Record<string, string> = {};
      headers.forEach((h, idx) => {
        if (!h) return;
        obj[h] = (r[idx] ?? "").trim();
      });
      return obj;
    });
}

export async function fetchSheet<T extends Record<string, string>>(sheetName: string): Promise<T[]> {
  if (!PUB_ID) {
    throw new Error("Missing PUBLIC_SHEETS_ID in .env / Netlify env vars");
  }

  const url = sheetCsvUrl(sheetName);
  const res = await fetch(url);

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(
      `Failed to fetch sheet "${sheetName}" - ${res.status} ${res.statusText}\n` +
        `URL: ${url}\n\n` +
        text
    );
  }

  const csv = await res.text();

  if (csv.trim().startsWith("<!DOCTYPE html")) {
    throw new Error(
      `Google returned HTML for "${sheetName}". This usually means:\n` +
        `- Sheet is not published to the web, OR\n` +
        `- It is restricted / requires login, OR\n` +
        `- You published only one tab instead of the whole document\n\n` +
        `URL: ${url}`
    );
  }

  return parseCsv(csv) as T[];
}

export type IssueSection = {
  h: string;
  html: string;
  tone?: string;
};

export type Issue = {
  slug: string;
  issue_id?: string;
  number?: string;
  date?: string;
  readTime?: string;
  read_time?: string;
  title?: string;
  dek?: string;

  city_slug?: string;
  city_name?: string;

  marketScore?: string;
  market_score?: string;
  marketLean?: string;
  market_lean?: string;

  takeaway?: string;
  oneMinuteTakeaway?: string;
  one_minute_takeaway?: string;

  signalOfWeekTitle?: string;
  signal_of_week_title?: string;
  signalOfWeekBody?: string;
  signal_of_week_body?: string;

  dataNotes?: string;
  data_notes?: string;

  watchlist?: string[];
  watch_list?: string[];
  watchlistText?: string;
  watchlist_text?: string;

  signals: string[];
  sections: IssueSection[];
};

export async function fetchIssuesJoined(): Promise<Issue[]> {
  const [issuesRes, signalsRes, sectionsRes, indexRes] = await Promise.allSettled([
    fetchSheet<any>("issues"),
    fetchSheet<any>("signals"),
    fetchSheet<any>("sections"),
    fetchSheet<any>("issue_index"),
  ]);

  if (issuesRes.status === "rejected") throw issuesRes.reason;
  if (signalsRes.status === "rejected") throw signalsRes.reason;
  if (sectionsRes.status === "rejected") throw sectionsRes.reason;

  const issuesRaw = issuesRes.value;
  const signalsRaw = signalsRes.value;
  const sectionsRaw = sectionsRes.value;

  const issueIndexRaw = indexRes.status === "fulfilled" ? indexRes.value : [];
  if (indexRes.status === "rejected") {
    console.warn(
      `[sheets] issue_index fetch failed - falling back to sorting by issue number.\n${String(
        indexRes.reason?.message ?? indexRes.reason
      )}`
    );
  }

  const signalsById = new Map<string, { order: number; text: string }[]>();
  for (const s of signalsRaw) {
    const id = String(s.issue_id || s.slug || "").trim();
    const text = String(s.text || "").trim();
    if (!id || !text) continue;

    const order = Number(s.order || s.sort || 0);
    const list = signalsById.get(id) ?? [];
    list.push({ order, text });
    signalsById.set(id, list);
  }
  for (const [, list] of signalsById) {
    list.sort((a, b) => (a.order || 0) - (b.order || 0));
  }

  const sectionsById = new Map<string, { order: number; h: string; html: string; tone?: string }[]>();
  for (const s of sectionsRaw) {
    const id = String(s.issue_id || s.slug || "").trim();
    if (!id) continue;

    const h = String(s.heading || s.h || "").trim();
    const html = String(s.html || "").trim();
    const tone = String(s.tone || "").trim() || undefined;
    if (!h && !html) continue;

    const order = Number(s.order || s.sort || 0);
    const list = sectionsById.get(id) ?? [];
    list.push({ order, h, html, tone });
    sectionsById.set(id, list);
  }
  for (const [, list] of sectionsById) {
    list.sort((a, b) => (a.order || 0) - (b.order || 0));
  }

  const orderBySlug = new Map<string, number>();
  for (const r of issueIndexRaw) {
    const slug = String(r.slug || "").trim();
    if (!slug) continue;
    orderBySlug.set(slug, Number(r.order || r.sort || 9999));
  }

  const issues: (Issue & { _order: number | null })[] = issuesRaw
    .map((i: any) => {
      const slug = String(i.slug || i.issue_id || "").trim();
      if (!slug) return null;

      const issueId = String(i.issue_id || slug).trim();

      const watchlistArray =
        String(i.watchlist || i.watch_list || "")
          .split(/\r?\n|•/g)
          .map((v) => String(v || "").trim())
          .filter(Boolean);

      return {
        slug,
        issue_id: issueId,
        number: String(i.number || slug).trim(),
        date: String(i.date || "").trim(),
        readTime: String(i.readTime || i.read_time || "").trim(),
        read_time: String(i.read_time || i.readTime || "").trim(),
        title: String(i.title || "").trim(),
        dek: String(i.dek || "").trim(),

        city_slug: String(i.city_slug || i.city || "fernie").trim().toLowerCase(),
        city_name: String(i.city_name || "").trim(),

        marketScore: String(i.marketScore || "").trim(),
        market_score: String(i.market_score || "").trim(),
        marketLean: String(i.marketLean || "").trim(),
        market_lean: String(i.market_lean || "").trim(),

        takeaway: String(i.takeaway || "").trim(),
        oneMinuteTakeaway: String(i.oneMinuteTakeaway || "").trim(),
        one_minute_takeaway: String(i.one_minute_takeaway || "").trim(),

        signalOfWeekTitle: String(i.signalOfWeekTitle || "").trim(),
        signal_of_week_title: String(i.signal_of_week_title || "").trim(),
        signalOfWeekBody: String(i.signalOfWeekBody || "").trim(),
        signal_of_week_body: String(i.signal_of_week_body || "").trim(),

        dataNotes: String(i.dataNotes || "").trim(),
        data_notes: String(i.data_notes || "").trim(),

        watchlist: watchlistArray,
        watch_list: watchlistArray,
        watchlistText: String(i.watchlistText || i.watchlist || "").trim(),
        watchlist_text: String(i.watchlist_text || i.watch_list || "").trim(),

        signals: (signalsById.get(issueId) ?? signalsById.get(slug) ?? []).map((x) => x.text),
        sections: (sectionsById.get(issueId) ?? sectionsById.get(slug) ?? []).map((x) => ({
          h: x.h,
          html: x.html,
          tone: x.tone,
        })),

        _order: orderBySlug.has(slug) ? (orderBySlug.get(slug) as number) : null,
      };
    })
    .filter(Boolean) as (Issue & { _order: number | null })[];

  const hasIndex = issues.some((x) => x._order !== null);
  if (hasIndex) {
    issues.sort((a, b) => (a._order ?? 9999) - (b._order ?? 9999));
  } else {
    issues.sort((a, b) => Number(b.number || 0) - Number(a.number || 0));
  }

  return issues.map(({ _order, ...rest }) => rest);
}