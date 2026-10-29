export type Scope = "federal" | "state" | "local";

export type PartyCode = "D" | "R" | "I" | "O";

export type Official = {
  id: string;
  scope: Scope;
  source: "congress" | "openstates" | "label" | "office";
  name: string;
  office: string;
  party: string;
  partyCode: PartyCode;
  jurisdiction: string;
  district: string | null;
  photo: string | null;
  url: string | null;
  phone: string | null;
  email: string | null;
  badge: string | null;
  unnamed: boolean;
  searchUrl: string | null;
};

export type PlaceInput = {
  oneline: string;
  street: string;
  city: string;
  state: string;
  zip: string;
  lat: number | null;
  lng: number | null;
};

export type ResolvedPlace = {
  input: PlaceInput;
  queryLabel: string;
  precise: boolean;
  lat: number | null;
  lng: number | null;
  stateAbbr: string | null;
  stateName: string | null;
  cd: string | null;
  cdName: string | null;
  cdCrosses: boolean;
  sldu: string | null;
  slduName: string | null;
  slduCrosses: boolean;
  sldl: string | null;
  sldlName: string | null;
  sldlCrosses: boolean;
  county: string | null;
  placeName: string | null;
  needsStreet: boolean;
  crossNote: string | null;
  resolvedAt: number;
};

export type ApiFailure = {
  ok: false;
  code: "missing_key" | "rate_limit" | "network" | "bad_key" | "api_error" | "not_found" | "bad_input";
  source: string;
  message: string;
};

export type ApiSuccess<T> = { ok: true; data: T; fetchedAt: number };
export type ApiResult<T> = ApiSuccess<T> | ApiFailure;

export type BillRow = {
  id: string;
  scope: "federal" | "state";
  numberLabel: string;
  title: string;
  latestAction: string;
  latestActionDate: string | null;
  origin: string | null;
  sponsorParty: PartyCode | null;
  congress?: number;
  billType?: string;
  billNumber?: string;
  summary?: string | null;
};

export type BillDetail = BillRow & {
  officialTitle: string;
  sponsors: Sponsor[];
  actions: BillAction[];
  summary: string | null;
  url: string | null;
};

export type Sponsor = {
  id: string | null;
  scope: "federal" | "state";
  title: string | null;
  name: string;
  party: string | null;
  state: string | null;
};

export type BillAction = { date: string | null; text: string };

export type VoteRow = {
  id: string;
  question: string;
  result: string | null;
  date: string | null;
  position: "Yea" | "Nay" | "Not voting" | "Present";
  billLabel: string | null;
};

export type MoneyTotals = {
  candidateId: string;
  name: string;
  office: string;
  party: string;
  state: string | null;
  cycle: number;
  raised: number | null;
  spent: number | null;
  cash: number | null;
  coverageEnd: string | null;
};

export type ReceiptRow = {
  name: string;
  amount: number | null;
  date: string | null;
  employer: string | null;
  occupation: string | null;
};

export type SpendRow = {
  name: string;
  amount: number | null;
  purpose: string | null;
  count: number;
};

export type StateShare = {
  state: string;
  total: number;
  share: number;
};

/** One candidate's FEC totals per two-year cycle, oldest first. */
export type MoneyHistory = {
  candidateId: string;
  cycles: { cycle: number; raised: number | null; spent: number | null; cash: number | null }[];
  updatedAt: number | null;
};

/** Money raised by House and Senate candidates running in each state, one FEC cycle. */
export type StateMoney = {
  cycle: number;
  states: { state: string; raised: number }[];
  updatedAt: number | null;
};

export type PacGift = {
  committeeId: string;
  name: string;
  total: number;
  gifts: number;
};

export type OutsideSpend = {
  committeeId: string;
  name: string;
  amount: number;
  support: "for" | "against";
};

export type PacProfile = {
  committeeId: string;
  name: string;
  treasurer: string | null;
  agent: string | null;
  committeeType: string | null;
  designation: string | null;
  city: string | null;
  state: string | null;
  website: string | null;
  fecUrl: string;
};

export const STATES: { abbr: string; name: string; fips: string; openstates: boolean }[] = [
  { abbr: "AL", name: "Alabama", fips: "01", openstates: true },
  { abbr: "AK", name: "Alaska", fips: "02", openstates: true },
  { abbr: "AZ", name: "Arizona", fips: "04", openstates: true },
  { abbr: "AR", name: "Arkansas", fips: "05", openstates: true },
  { abbr: "CA", name: "California", fips: "06", openstates: true },
  { abbr: "CO", name: "Colorado", fips: "08", openstates: true },
  { abbr: "CT", name: "Connecticut", fips: "09", openstates: true },
  { abbr: "DE", name: "Delaware", fips: "10", openstates: true },
  { abbr: "DC", name: "District of Columbia", fips: "11", openstates: true },
  { abbr: "FL", name: "Florida", fips: "12", openstates: true },
  { abbr: "GA", name: "Georgia", fips: "13", openstates: true },
  { abbr: "HI", name: "Hawaii", fips: "15", openstates: true },
  { abbr: "ID", name: "Idaho", fips: "16", openstates: true },
  { abbr: "IL", name: "Illinois", fips: "17", openstates: true },
  { abbr: "IN", name: "Indiana", fips: "18", openstates: true },
  { abbr: "IA", name: "Iowa", fips: "19", openstates: true },
  { abbr: "KS", name: "Kansas", fips: "20", openstates: true },
  { abbr: "KY", name: "Kentucky", fips: "21", openstates: true },
  { abbr: "LA", name: "Louisiana", fips: "22", openstates: true },
  { abbr: "ME", name: "Maine", fips: "23", openstates: true },
  { abbr: "MD", name: "Maryland", fips: "24", openstates: true },
  { abbr: "MA", name: "Massachusetts", fips: "25", openstates: true },
  { abbr: "MI", name: "Michigan", fips: "26", openstates: true },
  { abbr: "MN", name: "Minnesota", fips: "27", openstates: true },
  { abbr: "MS", name: "Mississippi", fips: "28", openstates: true },
  { abbr: "MO", name: "Missouri", fips: "29", openstates: true },
  { abbr: "MT", name: "Montana", fips: "30", openstates: true },
  { abbr: "NE", name: "Nebraska", fips: "31", openstates: true },
  { abbr: "NV", name: "Nevada", fips: "32", openstates: true },
  { abbr: "NH", name: "New Hampshire", fips: "33", openstates: true },
  { abbr: "NJ", name: "New Jersey", fips: "34", openstates: true },
  { abbr: "NM", name: "New Mexico", fips: "35", openstates: true },
  { abbr: "NY", name: "New York", fips: "36", openstates: true },
  { abbr: "NC", name: "North Carolina", fips: "37", openstates: true },
  { abbr: "ND", name: "North Dakota", fips: "38", openstates: true },
  { abbr: "OH", name: "Ohio", fips: "39", openstates: true },
  { abbr: "OK", name: "Oklahoma", fips: "40", openstates: true },
  { abbr: "OR", name: "Oregon", fips: "41", openstates: true },
  { abbr: "PA", name: "Pennsylvania", fips: "42", openstates: true },
  { abbr: "PR", name: "Puerto Rico", fips: "72", openstates: true },
  { abbr: "RI", name: "Rhode Island", fips: "44", openstates: true },
  { abbr: "SC", name: "South Carolina", fips: "45", openstates: true },
  { abbr: "SD", name: "South Dakota", fips: "46", openstates: true },
  { abbr: "TN", name: "Tennessee", fips: "47", openstates: true },
  { abbr: "TX", name: "Texas", fips: "48", openstates: true },
  { abbr: "UT", name: "Utah", fips: "49", openstates: true },
  { abbr: "VT", name: "Vermont", fips: "50", openstates: true },
  { abbr: "VA", name: "Virginia", fips: "51", openstates: true },
  { abbr: "VI", name: "U.S. Virgin Islands", fips: "78", openstates: false },
  { abbr: "WA", name: "Washington", fips: "53", openstates: true },
  { abbr: "WV", name: "West Virginia", fips: "54", openstates: true },
  { abbr: "WI", name: "Wisconsin", fips: "55", openstates: true },
  { abbr: "WY", name: "Wyoming", fips: "56", openstates: true },
  { abbr: "AS", name: "American Samoa", fips: "60", openstates: false },
  { abbr: "GU", name: "Guam", fips: "66", openstates: false },
  { abbr: "MP", name: "Northern Mariana Islands", fips: "69", openstates: false },
];

const FIPS = new Map(STATES.map((s) => [s.fips, s]));
const BY_ABBR = new Map(STATES.map((s) => [s.abbr, s]));
const BY_NAME = new Map(STATES.map((s) => [s.name.toLowerCase(), s]));

export function stateFromAbbrOrName(value: string | null | undefined) {
  if (!value) return null;
  const v = value.trim();
  if (!v) return null;
  return BY_ABBR.get(v.toUpperCase()) ?? BY_NAME.get(v.toLowerCase()) ?? null;
}

export function stateFromFips(fips: string | number | null | undefined) {
  if (fips == null || fips === "") return null;
  return FIPS.get(String(fips).padStart(2, "0")) ?? null;
}

export function currentCongress(date = new Date()): number {
  const year = date.getFullYear();
  const month = date.getMonth();
  const day = date.getDate();
  let startYear: number;
  if (year % 2 === 0) startYear = year - 1;
  else if (month === 0 && day < 3) startYear = year - 2;
  else startYear = year;
  return Math.floor((startYear - 1789) / 2) + 1;
}

export function fecCycle(date = new Date()): number {
  const year = date.getFullYear();
  return year % 2 === 0 ? year : year + 1;
}

export function houseSession(date = new Date()): number {
  const congress = currentCongress(date);
  const startYear = 1789 + (congress - 1) * 2;
  return date.getFullYear() <= startYear ? 1 : 2;
}

export function partyCode(raw: string | null | undefined): PartyCode {
  const s = (raw ?? "").trim().toLowerCase();
  if (!s) return "O";
  if (s === "d" || s === "dem" || s.startsWith("democrat")) return "D";
  if (s === "r" || s === "rep" || s.startsWith("republic")) return "R";
  if (s === "i" || s === "ind" || s.startsWith("independ")) return "I";
  return "O";
}

export function partyLetter(code: PartyCode, raw: string): string {
  if (code === "D" || code === "R" || code === "I") return code;
  const letter = raw.trim().charAt(0).toUpperCase();
  return letter || "?";
}

export function displayName(name: string): string {
  const cleaned = name.replace(/\s*\[[^\]]+\]/g, "").replace(/\s+/g, " ").trim();
  const match = cleaned.match(/^([^,]+),\s*(.+)$/);
  if (!match) return cleaned;
  return `${match[2].trim()} ${match[1].trim()}`;
}

export function initials(name: string): string {
  const shown = displayName(name)
    .replace(/\b(jr|sr|ii|iii|iv)\b\.?/gi, "")
    .replace(/[^A-Za-z\s'-]/g, "")
    .trim();
  const parts = shown.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

const BILL_TYPES = ["hjres", "sjres", "hconres", "sconres", "hres", "sres", "hr", "s"] as const;
export type BillType = (typeof BILL_TYPES)[number];

const BILL_LABEL: Record<BillType, string> = {
  hr: "H.R.",
  s: "S.",
  hjres: "H.J.Res.",
  sjres: "S.J.Res.",
  hconres: "H.Con.Res.",
  sconres: "S.Con.Res.",
  hres: "H.Res.",
  sres: "S.Res.",
};

export function isBillType(value: string): value is BillType {
  return (BILL_TYPES as readonly string[]).includes(value);
}

export function formatBillNumber(type: string, number: string | number): string {
  const key = type.toLowerCase();
  const label = isBillType(key) ? BILL_LABEL[key] : type.toUpperCase();
  return `${label} ${number}`;
}

export function parseBillQuery(query: string): { type: BillType; number: string } | null {
  const compact = query.trim().toLowerCase().replace(/\./g, "").replace(/\s+/g, "");
  for (const type of BILL_TYPES) {
    if (compact.startsWith(type)) {
      const rest = compact.slice(type.length);
      if (/^\d+$/.test(rest) && rest !== "0") return { type, number: String(Number(rest)) };
    }
  }
  return null;
}

export function billOrigin(type: string): "House" | "Senate" | null {
  const key = type.toLowerCase();
  if (key.startsWith("h")) return "House";
  if (key.startsWith("s")) return "Senate";
  return null;
}

export function statusBucket(text: string, becameLaw = false): "introduced" | "committee" | "passed" | "law" {
  if (becameLaw) return "law";
  const t = text.toLowerCase();
  if (/became public law|public law no|signed by president|enacted/.test(t)) return "law";
  if (/passed house|passed senate|agreed to in house|agreed to in senate/.test(t)) return "passed";
  if (/referred to|committee|ordered to be reported|reported by/.test(t)) return "committee";
  return "introduced";
}

export function formatMoney(value: number | null | undefined): string {
  if (value == null || Number.isNaN(value)) return "—";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: value % 1 === 0 ? 0 : 2,
  }).format(value);
}

export function formatDate(value: string | null | undefined): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value.slice(0, 10);
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export function formatClock(ms: number): string {
  return new Date(ms).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

export function jurisdictionId(stateAbbr: string): string {
  return `ocd-jurisdiction/country:us/state:${stateAbbr.toLowerCase()}/government`;
}

export function searchLink(query: string): string {
  return `https://www.google.com/search?q=${encodeURIComponent(query)}`;
}

export function localOffices(place: ResolvedPlace): Official[] {
  const rows: Official[] = [];
  const placeName = place.placeName;
  const county = place.county;
  const state = place.stateName ?? place.stateAbbr ?? "";

  if (placeName) {
    rows.push(officeRow("mayor", "Mayor", placeName, state));
    rows.push(officeRow("council", "City Council", placeName, state));
  }
  if (county) {
    rows.push(officeRow("county", "County Commission", county, state));
  }
  const schoolOf = placeName || county;
  if (schoolOf) {
    rows.push(officeRow("school", "School Board", schoolOf, state));
  }
  return rows;
}

function officeRow(key: string, office: string, jurisdiction: string, state: string): Official {
  const query = `${office} of ${jurisdiction}${state ? `, ${state}` : ""} official site`;
  return {
    id: `local:${key}`,
    scope: "local",
    source: "office",
    name: office,
    office,
    party: "",
    partyCode: "O",
    jurisdiction,
    district: null,
    photo: null,
    url: null,
    phone: null,
    email: null,
    badge: "Roster not in national feed",
    unnamed: true,
    searchUrl: searchLink(query),
  };
}

export function stripHtml(value: string): string {
  return value
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .replace(/\(\s+/g, "(")
    .replace(/\s+([),.;:])/g, "$1")
    .trim();
}

export function sponsorLabel(sponsor: Sponsor): string {
  const name = sponsor.title ? `${sponsor.title} ${sponsor.name}` : sponsor.name;
  const tag = [sponsor.party, sponsor.state].filter(Boolean).join("-");
  return tag ? `${name} (${tag})` : name;
}

export function partyName(code: PartyCode, raw: string): string {
  if (code === "D") return "Democrat";
  if (code === "R") return "Republican";
  if (code === "I") return "Independent";
  return raw.trim();
}

export function cleanSummary(summary: string, titles: string[]): string {
  const lower = summary.toLowerCase();
  const lead = titles.find(
    (title) => title && lower.startsWith(title.toLowerCase()) && !/[a-z0-9]/i.test(summary.charAt(title.length)),
  );
  return (lead ? summary.slice(lead.length) : summary).replace(/^[\s.:,-]+/, "");
}

export function summaryText(html: string, titles: string[]): string {
  const lead = html.match(/^\s*<p>\s*<(strong|b)>([^<]{1,150})<\/\1>\s*<\/p>/i);
  const body = lead && !/[.!?]\s*$/.test(lead[2]) ? html.slice(lead[0].length) : html;
  return cleanSummary(stripHtml(body), titles);
}

export function dedupeActions(actions: BillAction[]): BillAction[] {
  const seen = new Set<string>();
  return actions.filter((action) => {
    const key = `${action.date ?? ""}|${action.text}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export const PAGE_SIZE = 20;
export const CACHE_TTL_MS = 30 * 60 * 1000;

export const ATTRIBUTION = "Data from Congress.gov and the FEC's openFEC API (federal) and OpenStates (state).";

export const FEC_NOTICE = "Contributor information from FEC reports may not be sold or used to solicit contributions or for commercial purposes.";
