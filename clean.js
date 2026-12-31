// Cleaning logic: raw JSON text in; yearly data and a list of issues out. No page code here.
const UNIT = { rupees: 1, lakhs: 1e5, crores: 1e7 };
const isText = v => typeof v === "string" && v.trim() !== "";
const isNum = v => typeof v === "number" && Number.isFinite(v);

function parseDate(s) {
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s), y, mo, d;
  if (m) [, y, mo, d] = m;
  else if ((m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s))) [, d, mo, y] = m;
  else return null;
  const iso = `${y}-${mo}-${d}`, t = new Date(iso);
  return !isNaN(t) && t.toISOString().startsWith(iso) ? iso : null;
}

const fyLabel = start => `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
const fyStart = fy => /^(19|20)\d\d-\d\d$/.test(fy) ? Number(fy.slice(0, 4)) : null;
const fyOfDate = iso => fyLabel(Number(iso.slice(0, 4)) - (Number(iso.slice(5, 7)) < 4 ? 1 : 0));
const idNum = f => Number(String(f.id).replace(/\D/g, ""));

function clean(text) {
  if (!isText(text)) return { error: "This file is empty." };
  let data;
  try { data = JSON.parse(text); }
  catch { return { error: "This file is not valid JSON." }; }
  if (!data || !Array.isArray(data.filings)) return { error: "No list of filings was found in this file." };
  if (!data.filings.length) return { error: "This file has no filings." };

  const issues = [];
  const flag = (type, message, ids = [], fy = null) => issues.push({ type, message, ids, fy });

  // 1. Dates and duplicates
  const seen = new Set(), seenIds = new Set(), filings = [];
  for (const raw of data.filings) {
    if (!raw || !isText(raw.id) || !isText(raw.form)) {
      flag("unreadable", "An entry without an ID or form type was skipped.");
      continue;
    }
    const filed = parseDate(raw.filed);
    if (!filed) flag("bad-date", `Filing ${raw.id} has no readable date.`, [raw.id]);
    else if (filed !== raw.filed) flag("date-format", `Date "${raw.filed}" was read as day/month/year.`, [raw.id]);
    const f = { ...raw, filed, original: raw };
    const key = JSON.stringify(Object.entries({ ...raw, filed }).sort());
    if (seen.has(key)) { flag("duplicate", `Filing ${raw.id} appears more than once. It is counted once.`, [raw.id]); continue; }
    if (seenIds.has(raw.id)) flag("id-clash", `Two different filings share the ID ${raw.id}. Both are kept.`, [raw.id]);
    seen.add(key); seenIds.add(raw.id);
    filings.push(f);
  }

  // 2. Accounts: convert to rupees, latest filing per year wins
  const byYear = new Map();
  for (const f of filings.filter(f => f.form === "Accounts")) {
    const unit = Object.hasOwn(UNIT, f.unit) ? UNIT[f.unit] : null;
    if (fyStart(f.financial_year) === null || !unit || !isNum(f.revenue) || !isNum(f.profit)) {
      flag("bad-accounts", `Accounts ${f.id} are incomplete and are left out of the charts.`, [f.id]);
      continue;
    }
    const a = { id: f.id, filed: f.filed, fy: f.financial_year, unit: f.unit,
      revenue: Math.round(f.revenue * unit), profit: Math.round(f.profit * unit) };
    if (!byYear.has(a.fy)) byYear.set(a.fy, []);
    byYear.get(a.fy).push(a);
  }
  const accounts = new Map();
  for (const [fy, list] of byYear) {
    list.sort((a, b) => String(a.filed).localeCompare(String(b.filed)));
    const used = list.at(-1);
    accounts.set(fy, used);
    if (list.length > 1) {
      used.earlier = list.slice(0, -1);
      flag("revised", `${fy} has more than one set of accounts. The latest one is used.`, list.map(a => a.id), fy);
    }
  }

  // 3. Likely wrong unit: far below both neighbouring years, but fits if read as crores
  for (const [fy, a] of accounts) {
    const prev = accounts.get(fyLabel(fyStart(fy) - 1)), next = accounts.get(fyLabel(fyStart(fy) + 1));
    if (a.unit !== "lakhs" || !prev || !next || a.revenue <= 0 || prev.revenue <= 0 || next.revenue <= 0) continue;
    const ratio = (a.revenue * 100) / Math.sqrt(prev.revenue * next.revenue);
    if (a.revenue < Math.min(prev.revenue, next.revenue) / 20 && ratio > 0.5 && ratio < 2) {
      a.asFiled = { revenue: a.revenue, profit: a.profit, unit: a.unit };
      a.revenue *= 100; a.profit *= 100; a.assumed = true;
      flag("unit", `${fy} is filed in lakhs but looks like crores. It is shown as crores. This is our assumption.`, [a.id], fy);
    }
  }
  for (const a of accounts.values()) a.margin = a.revenue > 0 ? (a.profit / a.revenue) * 100 : null;

  // 4. Loans repaid before they were registered
  const sameLoan = (a, b) => a.lender === b.lender && a.amount_inr === b.amount_inr;
  const loans = filings.filter(f => f.form === "Loan registered");
  for (const r of filings.filter(f => f.form === "Loan repaid")) {
    const matches = loans.filter(l => sameLoan(l, r));
    if (!matches.length) flag("loan", `A repayment (${r.id}) has no matching loan in this data.`, [r.id]);
    else if (r.filed && matches.every(l => l.filed && r.filed < l.filed)) {
      const n = idNum(r);
      const lowerLater = filings.some(f => f.filed && idNum(f) < n && f.filed > r.filed);
      flag("loan", `Loan repayment ${r.id} is dated before the loan was registered.` +
        (lowerLater ? " Its filing number also suggests a later date." : "") +
        " The date is left unchanged.", [r.id, matches[0].id]);
      r.suspect = true;
    }
  }

  // 5. Gaps, between the first and last year with accounts
  const starts = [...accounts.keys()].map(fyStart).sort((a, b) => a - b);
  const returns = new Set(filings.filter(f => f.form === "Annual return").map(f => f.financial_year));
  const noReturn = [];
  if (starts.length) for (let y = starts[0]; y <= starts.at(-1); y++) {
    const fy = fyLabel(y);
    if (!accounts.has(fy)) flag("missing-accounts", `No accounts for ${fy} in this data.`, [], fy);
    if (!returns.has(fy)) noReturn.push(fy);
  }
  if (noReturn.length) flag("missing-returns", `No annual return in this data for: ${noReturn.join(", ")}.`);

  // 6. Group by year
  const years = new Map();
  const yearOf = fy => {
    if (!years.has(fy)) years.set(fy, { fy, accounts: accounts.get(fy) || null, events: [] });
    return years.get(fy);
  };
  starts.length && issues.filter(i => i.type === "missing-accounts").forEach(i => yearOf(i.fy));
  accounts.forEach((_, fy) => yearOf(fy));
  for (const f of filings) {
    if (f.form === "Accounts") continue;
    const fy = fyStart(f.financial_year) !== null ? f.financial_year : f.filed && fyOfDate(f.filed);
    if (fy) yearOf(fy).events.push(f);
  }
  const list = [...years.values()].sort((a, b) => a.fy.localeCompare(b.fy));
  list.forEach(y => y.events.sort((a, b) => String(a.filed).localeCompare(String(b.filed))));

  filings.sort((a, b) => String(a.filed).localeCompare(String(b.filed)));
  return { company: isText(data.company) ? data.company.trim() : "Unnamed company", years: list, filings, issues };
}

if (typeof module !== "undefined") module.exports = { clean };
