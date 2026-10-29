import { serverKey } from "./keys.server";
import {
  PAGE_SIZE,
  billOrigin,
  cleanSummary,
  currentCongress,
  dedupeActions,
  displayName,
  fecCycle,
  formatBillNumber,
  houseSession,
  isBillType,
  jurisdictionId,
  parseBillQuery,
  partyCode,
  stateFromAbbrOrName,
  statusBucket,
  stripHtml,
  summaryText,
  type ApiFailure,
  type ApiResult,
  type BillDetail,
  type BillRow,
  type MoneyTotals,
  type Official,
  type PacGift,
  type PacProfile,
  type PartyCode,
  type ReceiptRow,
  type Sponsor,
  type SpendRow,
  type StateShare,
  type StateMoney,
  type MoneyHistory,
  type VoteRow,
  type OutsideSpend,
} from "./model";
import { countUpstream } from "../../../server/lib/upstream-meter";

type Rec = Record<string, unknown>;

const mem = new Map<string, { at: number; data: unknown }>();
const MEM_TTL = 30 * 60 * 1000;

function memGet<T>(key: string): T | null {
  const hit = mem.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > MEM_TTL) {
    mem.delete(key);
    return null;
  }
  return hit.data as T;
}

// A client "fresh" (pull-to-refresh) only bypasses an entry once it is this old, so it can't force upstream calls on every request.
const FRESH_MIN_AGE = 5 * 60 * 1000;

/** memGet, but a client `fresh` request skips the entry only once it is older than FRESH_MIN_AGE. */
function memGetCapped<T>(key: string, fresh: boolean): T | null {
  const hit = mem.get(key);
  if (fresh && hit && Date.now() - hit.at >= FRESH_MIN_AGE) return null;
  return memGet<T>(key);
}

function memSet(key: string, data: unknown) {
  if (mem.size > 200) {
    const first = mem.keys().next().value;
    if (first) mem.delete(first);
  }
  mem.set(key, { at: Date.now(), data });
}

function fail(code: ApiFailure["code"], source: string, message: string): ApiFailure {
  return { ok: false, code, source, message };
}

function ok<T>(data: T): ApiResult<T> {
  return { ok: true, data, fetchedAt: Date.now() };
}

function rec(value: unknown): Rec | null {
  if (value && typeof value === "object" && !Array.isArray(value)) return value as Rec;
  return null;
}

function arr(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  const row = rec(value);
  if (!row) return [];
  if (Array.isArray(row.item)) return row.item;
  if (Array.isArray(row.items)) return row.items;
  return [];
}

function str(value: unknown): string | null {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

function num(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Number(value);
  return null;
}

function nestedString(value: unknown, key: string): string | null {
  return str(rec(value)?.[key]);
}

async function readBody(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text.slice(0, 200) };
  }
}

async function requestJson(
  url: string,
  source: string,
  init?: RequestInit,
  timeout = 12000,
): Promise<{ ok: true; data: unknown } | ApiFailure> {
  countUpstream();
  try {
    const response = await fetch(url, {
      ...init,
      signal: AbortSignal.timeout(timeout),
      headers: {
        Accept: "application/json",
        ...(init?.headers ?? {}),
      },
    });
    if (response.status === 429) {
      return fail("rate_limit", source, `Rate limit from ${source}. Try again shortly.`);
    }
    if (response.status === 401 || response.status === 403) {
      return fail("bad_key", source, `${source} rejected the API key.`);
    }
    if (response.status === 404) {
      return fail("not_found", source, `${source} has no record for that request.`);
    }
    const data = await readBody(response);
    if (!response.ok) {
      return fail("api_error", source, `${source} returned ${response.status}.`);
    }
    return { ok: true, data };
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    if (source === "OpenStates") {
      return fail("network", source, "State data is temporarily unavailable. Try again, or switch to Federal.");
    }
    if (timedOut) return fail("network", source, `${source} timed out.`);
    return fail("network", source, `${source} could not be reached.`);
  }
}


async function congressGet(path: string, params: Record<string, string | number | undefined> = {}) {
  const key = serverKey("CONGRESS_API_KEY");
  if (!key) return fail("missing_key", "Congress.gov", "Congressional records are temporarily unavailable.");
  const url = new URL(`https://api.congress.gov/v3${path}`);
  url.searchParams.set("format", "json");
  url.searchParams.set("api_key", key);
  for (const [name, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") url.searchParams.set(name, String(value));
  }
  return requestJson(url.toString(), "Congress.gov");
}

async function fecGet(path: string, params: Record<string, string | number | string[] | undefined> = {}) {
  const key = serverKey("FEC_API_KEY");
  if (!key) {
    console.error(`[fec] ${new Date().toISOString()} kind=missing_key path=${path} code=missing_key FEC_API_KEY was empty`);
    return fail("missing_key", "FEC", "Campaign finance records are temporarily unavailable.");
  }
  const url = new URL(`https://api.open.fec.gov/v1${path}`);
  url.searchParams.set("api_key", key);
  for (const [name, value] of Object.entries(params)) {
    if (Array.isArray(value)) {
      for (const item of value) if (item) url.searchParams.append(name, item);
    } else if (value !== undefined && value !== "") {
      url.searchParams.set(name, String(value));
    }
  }
  const result = await requestJson(url.toString(), "FEC");
  if (!result.ok) {
    const kind =
      result.code === "rate_limit"
        ? "429"
        : result.code === "missing_key"
          ? "missing_key"
          : /timed out/.test(result.message)
            ? "timeout"
            : result.code === "network"
              ? "network"
              : /\b5\d\d\b/.test(result.message)
                ? "5xx"
                : "backend";
    console.error(`[fec] ${new Date().toISOString()} kind=${kind} path=${path} code=${result.code} ${result.message}`);
  }
  return result;
}

function isTransientFec(result: ApiFailure): boolean {
  if (result.code === "rate_limit" || result.code === "network") return true;
  return result.code === "api_error" && /\b5\d\d\b/.test(result.message);
}

const FEC_CACHE_TTL_S = 24 * 60 * 60;

// Last good FEC answer, served when FEC is rate-limited or down. Cloudflare's per-colo
// Cache API; absent under `vite dev`, where this is a no-op.
const edgeCache = (): Cache | null => (typeof caches === "undefined" ? null : (caches as unknown as { default: Cache }).default);
const fecCacheUrl = (key: string) => `https://open-roll.cache/fec/${encodeURIComponent(key)}`;

async function readFecCache<T>(key: string): Promise<{ at: number; data: T } | null> {
  try {
    const hit = await edgeCache()?.match(fecCacheUrl(key));
    if (!hit) return null;
    const parsed = (await hit.json()) as { at?: number; data?: T };
    return typeof parsed.at === "number" && parsed.data != null ? { at: parsed.at, data: parsed.data } : null;
  } catch {
    return null;
  }
}

async function writeFecCache(key: string, data: unknown): Promise<void> {
  const cache = edgeCache();
  if (!cache) return;
  const body = JSON.stringify({ at: Date.now(), data });
  await cache
    .put(fecCacheUrl(key), new Response(body, { headers: { "content-type": "application/json", "cache-control": `max-age=${FEC_CACHE_TTL_S}` } }))
    .catch(() => {});
}

async function fecPac(path: string, params: Record<string, string | number | string[] | undefined> = {}) {
  const delays = [0, 450, 1200];
  let result = await fecGet(path, params);
  for (let attempt = 1; attempt < delays.length; attempt += 1) {
    if (result.ok || !isTransientFec(result)) return result;
    await new Promise((resolve) => setTimeout(resolve, delays[attempt]));
    result = await fecGet(path, params);
  }
  return result;
}

async function statesGet(path: string, params: Record<string, string | number | string[] | undefined> = {}) {
  const key = serverKey("OPENSTATES_API_KEY");
  if (!key) return fail("missing_key", "OpenStates", "State legislature records are temporarily unavailable.");
  const url = new URL(`https://v3.openstates.org${path}`);
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(params)) {
    if (Array.isArray(value)) {
      for (const item of value) if (item) query.append(name, item);
    } else if (value !== undefined && value !== "") {
      query.append(name, String(value));
    }
  }
  url.search = query.toString();
  return requestJson(url.toString(), "OpenStates", { headers: { "X-API-KEY": key } }, 8000);
}

type IndexMember = {
  bioguideId: string;
  name: string;
  party: string;
  state: string;
  chamber: "house" | "senate" | "other";
  district: string | null;
  photo: string | null;
};

function chamberOf(member: Rec): IndexMember["chamber"] {
  const direct = str(member.chamber)?.toLowerCase() ?? "";
  if (direct.includes("senate")) return "senate";
  if (direct.includes("house")) return "house";
  const terms = arr(member.terms);
  const latest = rec(terms[terms.length - 1]) ?? rec(terms[0]);
  const chamber = str(latest?.chamber)?.toLowerCase() ?? "";
  if (chamber.includes("senate")) return "senate";
  if (chamber.includes("house")) return "house";
  const memberType = str(latest?.memberType)?.toLowerCase() ?? "";
  if (memberType.includes("senator")) return "senate";
  if (memberType.includes("representative") || memberType.includes("delegate")) return "house";
  return "other";
}

function districtOf(member: Rec): string | null {
  const terms = arr(member.terms);
  const latest = rec(terms[terms.length - 1]);
  const raw = member.district ?? latest?.district ?? latest?.districtCode;
  if (raw == null || raw === "") return null;
  const value = String(raw).trim();
  if (/at large|delegate/i.test(value) || value === "0" || value === "00") return "0";
  if (/^\d+$/.test(value)) return String(Number(value));
  return null;
}

function stateAbbrOf(member: Rec): string {
  const direct = str(member.state) ?? str(member.stateCode) ?? "";
  const known = stateFromAbbrOrName(direct);
  if (known) return known.abbr;
  const terms = arr(member.terms);
  const latest = rec(terms[terms.length - 1]);
  const fromTerm = stateFromAbbrOrName(str(latest?.stateCode) ?? str(latest?.state));
  return fromTerm?.abbr ?? direct;
}

function photoOf(member: Rec): string | null {
  const depiction = rec(member.depiction);
  return str(depiction?.imageUrl) ?? str(member.imageUrl) ?? null;
}

function indexRow(member: Rec): IndexMember | null {
  const bioguideId = str(member.bioguideId);
  const name = str(member.name) ?? str(member.directOrderName) ?? str(member.invertedOrderName);
  if (!bioguideId || !name) return null;
  return {
    bioguideId,
    name,
    party: str(member.partyName) ?? str(member.party) ?? "",
    state: stateAbbrOf(member),
    chamber: chamberOf(member),
    district: districtOf(member),
    photo: photoOf(member),
  };
}

function membersFromPayload(data: unknown): Rec[] {
  const root = rec(data) ?? {};
  return arr(root.members).map(rec).filter((row): row is Rec => Boolean(row));
}

async function memberIndex(fresh: boolean): Promise<ApiResult<IndexMember[]>> {
  const cached = memGetCapped<IndexMember[]>("congress:index", fresh);
  if (cached) return ok(cached);
  const rows: IndexMember[] = [];
  for (let offset = 0; offset < 800; offset += 250) {
    const page = await congressGet("/member", { currentMember: "true", limit: 250, offset });
    if (!page.ok) {
      if (rows.length) break;
      return page;
    }
    const batch = membersFromPayload(page.data).map(indexRow).filter((row): row is IndexMember => Boolean(row));
    rows.push(...batch);
    if (batch.length < 250) break;
  }
  memSet("congress:index", rows);
  return ok(rows);
}

function toOfficial(member: IndexMember, office: string, jurisdiction: string): Official {
  const state = stateFromAbbrOrName(member.state);
  return {
    id: member.bioguideId,
    scope: "federal",
    source: "congress",
    name: displayName(member.name),
    office,
    party: member.party,
    partyCode: partyCode(member.party),
    jurisdiction: jurisdiction || state?.name || member.state,
    district: member.district,
    photo: member.photo,
    url: null,
    phone: null,
    email: null,
    badge: null,
    unnamed: false,
    searchUrl: null,
  };
}

export async function federalRosterImpl(input: {
  state: string | null;
  district: string | null;
  fresh?: boolean;
}): Promise<ApiResult<{ senators: Official[]; representative: Official | null; house: Official[] }>> {
  const state = stateFromAbbrOrName(input.state);
  if (!state) return fail("bad_input", "Congress.gov", "A state is required to look up members.");
  const congress = currentCongress();
  const statePage = await congressGet(`/member/congress/${congress}/${state.abbr}`, {
    currentMember: "true",
    limit: 250,
  });
  const fallback = statePage.ok
    ? statePage
    : await congressGet(`/member/${state.abbr}`, { currentMember: "true", limit: 80 });
  if (!fallback.ok) return fallback;
  let rows = membersFromPayload(fallback.data).map(indexRow).filter((row): row is IndexMember => Boolean(row));
  if (!rows.some((row) => row.chamber === "house" || row.chamber === "senate")) {
    const indexed = await memberIndex(Boolean(input.fresh));
    if (indexed.ok) rows = indexed.data.filter((row) => row.state === state.abbr);
  }
  const senators = rows
    .filter((row) => row.chamber === "senate")
    .slice(0, 4)
    .map((row) => toOfficial(row, "U.S. Senator", state.name));
  let representative: Official | null = null;
  if (input.district) {
    const match = rows.find((row) => row.chamber === "house" && row.district === input.district);
    if (match) {
      representative = toOfficial(
        match,
        input.district === "0" ? "U.S. Representative at large" : `U.S. Representative · District ${input.district}`,
        state.name,
      );
    } else {
      const districtPage = await congressGet(
        `/member/congress/${congress}/${state.abbr}/${input.district}`,
        { currentMember: "true", limit: 5 },
      );
      if (districtPage.ok) {
        const found = membersFromPayload(districtPage.data).map(indexRow).find((row) => row?.chamber !== "senate");
        if (found) {
          representative = toOfficial(
            found,
            input.district === "0" ? "U.S. Representative at large" : `U.S. Representative · District ${input.district}`,
            state.name,
          );
        }
      }
    }
  }
  const house = rows
    .filter((row) => row.chamber === "house")
    .sort((a, b) => Number(a.district ?? 999) - Number(b.district ?? 999))
    .map((row) =>
      toOfficial(
        row,
        row.district === "0"
          ? "U.S. Representative at large"
          : row.district
            ? `U.S. Representative · District ${row.district}`
            : "U.S. Representative",
        state.name,
      ),
    );
  return ok({ senators, representative, house });
}

export async function memberListImpl(input: {
  q?: string;
  chamber?: string;
  party?: string;
  state?: string;
  sort?: string;
  offset?: number;
  fresh?: boolean;
}): Promise<ApiResult<{ results: Official[]; total: number; offset: number }>> {
  const indexed = await memberIndex(Boolean(input.fresh));
  if (!indexed.ok) return indexed;
  const q = (input.q ?? "").trim().toLowerCase();
  const chamber = input.chamber === "house" || input.chamber === "senate" ? input.chamber : "";
  const party = input.party === "D" || input.party === "R" || input.party === "I" ? input.party : "";
  const state = stateFromAbbrOrName(input.state)?.abbr ?? "";
  const rows = indexed.data.filter((row) => {
    if (chamber && row.chamber !== chamber) return false;
    if (party && partyCode(row.party) !== party) return false;
    if (state && row.state !== state) return false;
    if (!q) return true;
    const hay = `${row.name} ${displayName(row.name)} ${row.state}`.toLowerCase();
    return hay.includes(q);
  });
  rows.sort((a, b) => {
    if (input.sort === "state") {
      const byState = a.state.localeCompare(b.state);
      if (byState) return byState;
    }
    return displayName(a.name).localeCompare(displayName(b.name));
  });
  const offset = Math.max(0, input.offset ?? 0);
  const slice = rows.slice(offset, offset + PAGE_SIZE).map((row) => {
    const stateName = stateFromAbbrOrName(row.state)?.name ?? row.state;
    const office =
      row.chamber === "senate"
        ? "U.S. Senator"
        : row.district === "0"
          ? "U.S. Representative at large"
          : row.district
            ? `U.S. Representative · District ${row.district}`
            : "U.S. Representative";
    return toOfficial(row, office, stateName);
  });
  return ok({ results: slice, total: rows.length, offset });
}

function websiteOf(member: Rec): string | null {
  return (
    str(member.officialWebsiteUrl) ??
    str(member.officialUrl) ??
    nestedString(member.addressInformation, "officialWebsiteUrl") ??
    null
  );
}

function phoneOf(member: Rec): string | null {
  const address = rec(member.addressInformation);
  return str(address?.phoneNumber) ?? str(address?.officePhone) ?? str(member.phoneNumber) ?? null;
}

function committeesOf(member: Rec): string[] {
  const rows = arr(member.committees ?? member.committeeAssignments);
  return rows
    .map((row) => str(rec(row)?.name) ?? str(rec(row)?.committeeName))
    .filter((name): name is string => Boolean(name))
    .slice(0, 12);
}

export type MemberProfile = Official & {
  term: string | null;
  committees: string[];
  leadership: string[];
  birthYear: string | null;
};

export async function memberProfileImpl(bioguideId: string): Promise<ApiResult<MemberProfile>> {
  if (!/^[A-Za-z]\d{6}$/.test(bioguideId)) {
    return fail("bad_input", "Congress.gov", "That member id is not a bioguide id.");
  }
  const response = await congressGet(`/member/${bioguideId.toUpperCase()}`);
  if (!response.ok) return response;
  const root = rec(response.data) ?? {};
  const member = rec(root.member) ?? membersFromPayload(response.data)[0] ?? root;
  const row = indexRow(member);
  if (!row) return fail("not_found", "Congress.gov", "Congress.gov returned a member record without a name.");
  if (!row.party) {
    const history = arr(member.partyHistory).map(rec).filter((item): item is Rec => Boolean(item));
    const latest = history[history.length - 1];
    row.party = str(latest?.partyName) ?? str(latest?.party) ?? "";
  }
  const stateName = stateFromAbbrOrName(row.state)?.name ?? row.state;
  const office =
    row.chamber === "senate"
      ? "U.S. Senator"
      : row.district === "0"
        ? "U.S. Representative at large"
        : row.district
          ? `U.S. Representative · District ${row.district}`
          : "Member of Congress";
  const base = toOfficial(row, office, stateName);
  const terms = arr(member.terms).map(rec).filter((term): term is Rec => Boolean(term));
  const current = [...terms].reverse().find((term) => {
    const end = num(term.endYear);
    return end == null || end >= new Date().getFullYear();
  }) ?? terms[terms.length - 1];
  const term = current
    ? `${str(current.chamber) ?? office}, ${str(current.startYear) ?? "?"}–${str(current.endYear) ?? "present"}`
    : null;
  const leadership = arr(member.leadership)
    .map((item) => str(rec(item)?.type) ?? str(rec(item)?.title))
    .filter((item): item is string => Boolean(item));
  return ok({
    ...base,
    url: websiteOf(member),
    phone: phoneOf(member),
    photo: photoOf(member) ?? base.photo,
    term,
    committees: committeesOf(member),
    leadership,
    birthYear: str(member.birthYear),
  });
}

function billFromCongress(item: Rec, congressFallback: number): BillRow | null {
  const type = (str(item.type) ?? "").toLowerCase();
  const number = str(item.number);
  const congress = num(item.congress) ?? congressFallback;
  if (!isBillType(type) || !number) return null;
  const latest = rec(item.latestAction);
  const title = str(item.title) ?? "Untitled bill";
  const action = str(latest?.text) ?? "";
  const laws = arr(item.laws);
  return {
    id: `${congress}/${type}/${number}`,
    scope: "federal",
    numberLabel: formatBillNumber(type, number),
    title,
    latestAction: action,
    latestActionDate: str(latest?.actionDate),
    origin: str(item.originChamber) ?? billOrigin(type),
    sponsorParty: partyFromSponsors(item.sponsors),
    congress,
    billType: type,
    billNumber: number,
  };
}

function partyFromSponsors(value: unknown): PartyCode | null {
  const sponsor = rec(arr(value)[0]);
  if (!sponsor) return null;
  const party = str(sponsor.party) ?? str(sponsor.partyName);
  if (!party) return null;
  return partyCode(party);
}

function congressBillUrl(congress: number, type: string, number: string): string {
  const slug: Record<string, string> = {
    hr: "house-bill",
    s: "senate-bill",
    hjres: "house-joint-resolution",
    sjres: "senate-joint-resolution",
    hconres: "house-concurrent-resolution",
    sconres: "senate-concurrent-resolution",
    hres: "house-resolution",
    sres: "senate-resolution",
  };
  return `https://www.congress.gov/bill/${congress}th-congress/${slug[type] ?? type}/${number}`;
}

async function billListPayload(path: string, offset: number, fresh: boolean) {
  const key = `bill:${path}:${offset}`;
  const cached = memGetCapped<unknown>(key, fresh);
  if (cached) return ok(cached);
  const response = await congressGet(path, { limit: 50, offset });
  if (!response.ok) return response;
  memSet(key, response.data);
  return ok(response.data);
}

function contextSummary(summary: string | null | undefined, title: string): string | null {
  if (!summary) return null;
  let body = summary.replace(/\s+/g, " ").trim();
  const heading = title.replace(/\s+/g, " ").trim();
  if (heading && body.toLowerCase().startsWith(heading.toLowerCase())) {
    body = body.slice(heading.length).trim();
  }
  return body || null;
}

async function withBillSummary(bill: BillRow): Promise<BillRow> {
  if (!bill.congress || !bill.billType || !bill.billNumber) return bill;
  const key = `summary:${bill.congress}:${bill.billType}:${bill.billNumber}`;
  const cached = memGet<{ text: string | null }>(key);
  if (cached) return cached.text ? { ...bill, summary: cached.text } : bill;
  const response = await congressGet(`/bill/${bill.congress}/${bill.billType}/${bill.billNumber}/summaries`, { limit: 5 });
  if (!response.ok) return bill;
  const items = arr(rec(response.data)?.summaries)
    .map(rec)
    .filter((item): item is Rec => Boolean(item));
  const latest = [...items].sort((a, b) => {
    const left = str(a.updateDate) ?? str(a.actionDate) ?? "";
    const right = str(b.updateDate) ?? str(b.actionDate) ?? "";
    return right.localeCompare(left);
  })[0];
  const text = contextSummary(stripHtml(str(latest?.text) ?? ""), bill.title);
  memSet(key, { text });
  return text ? { ...bill, summary: text } : bill;
}

export async function billListImpl(input: {
  q?: string;
  chamber?: string;
  status?: string;
  party?: string;
  offset?: number;
  fresh?: boolean;
}): Promise<ApiResult<{ results: BillRow[]; offset: number; hasMore: boolean }>> {
  const congress = currentCongress();
  const query = (input.q ?? "").trim();
  const parsed = query ? parseBillQuery(query) : null;
  if (parsed) {
    const one = await billDetailImpl({ congress, type: parsed.type, number: parsed.number });
    if (!one.ok) return one;
    return ok({ results: [{ ...one.data, summary: contextSummary(one.data.summary, one.data.title) }], offset: 0, hasMore: false });
  }
  const chamber = input.chamber === "house" ? "hr" : input.chamber === "senate" ? "s" : "";
  const path = chamber ? `/bill/${congress}/${chamber}` : `/bill/${congress}`;
  const offset = Math.max(0, input.offset ?? 0);
  const response = await billListPayload(path, offset, Boolean(input.fresh));
  if (!response.ok) return response;
  const root = rec(response.data) ?? {};
  let rows = arr(root.bills).map(rec).filter((row): row is Rec => Boolean(row));
  if (query) {
    const needle = query.toLowerCase();
    rows = rows.filter((row) => (str(row.title) ?? "").toLowerCase().includes(needle));
  }
  let bills = rows.map((row) => billFromCongress(row, congress)).filter((row): row is BillRow => Boolean(row));
  if (input.status === "introduced" || input.status === "committee" || input.status === "passed" || input.status === "law") {
    const wanted = input.status === "passed" ? "passed" : input.status;
    bills = bills.filter((bill) => statusBucket(bill.latestAction) === wanted);
  }
  if (input.party === "D" || input.party === "R" || input.party === "I") {
    const wanted = input.party;
    const hydrated = await Promise.all(
      bills.slice(0, 12).map(async (bill) => {
        if (bill.sponsorParty) return bill;
        const detail = await congressGet(`/bill/${bill.congress}/${bill.billType}/${bill.billNumber}`);
        if (!detail.ok) return bill;
        const item = rec(rec(detail.data)?.bill) ?? rec(detail.data) ?? {};
        return { ...bill, sponsorParty: partyFromSponsors(item.sponsors) };
      }),
    );
    bills = hydrated.filter((bill) => bill.sponsorParty === wanted);
  }
  const page = bills.slice(0, PAGE_SIZE);
  const results = await pool(page, 5, (bill) => withBillSummary(bill));
  return ok({ results, offset, hasMore: arr(root.bills).length >= 50 });
}

export async function billDetailImpl(input: {
  congress?: number;
  type?: string;
  number?: string;
}): Promise<ApiResult<BillDetail>> {
  const congress = input.congress ?? currentCongress();
  const type = (input.type ?? "").toLowerCase();
  const number = String(input.number ?? "").replace(/\D/g, "");
  if (!isBillType(type) || !number) return fail("bad_input", "Congress.gov", "Bill number could not be read.");
  const [detail, actions, summaries] = await Promise.all([
    congressGet(`/bill/${congress}/${type}/${number}`),
    congressGet(`/bill/${congress}/${type}/${number}/actions`, { limit: 50 }),
    congressGet(`/bill/${congress}/${type}/${number}/summaries`, { limit: 5 }),
  ]);
  if (!detail.ok) return detail;
  const item = rec(rec(detail.data)?.bill) ?? rec(detail.data);
  if (!item) return fail("not_found", "Congress.gov", "Congress.gov returned an empty bill.");
  const row = billFromCongress(item, congress);
  if (!row) return fail("not_found", "Congress.gov", "Congress.gov returned a bill without a number.");
  const sponsors = arr(item.sponsors)
    .map(rec)
    .filter((sponsor): sponsor is Rec => Boolean(sponsor))
    .map((sponsor): Sponsor => {
      const fullName = str(sponsor.fullName) ?? "";
      const title = fullName.match(/^(Rep|Sen|Del|Resident Commissioner)\.?\s/)?.[0].trim() ?? null;
      const name = [str(sponsor.firstName), str(sponsor.lastName)].filter(Boolean).join(" ") ||
        displayName(title ? fullName.slice(title.length) : fullName);
      return {
        id: str(sponsor.bioguideId),
        scope: "federal",
        title,
        name,
        party: str(sponsor.party),
        state: str(sponsor.state),
      };
    })
    .filter((sponsor) => sponsor.name);
  const actionRows = (actions.ok ? arr(rec(actions.data)?.actions) : [])
    .map(rec)
    .filter((action): action is Rec => Boolean(action))
    .map((action) => ({ date: str(action.actionDate), text: str(action.text) ?? "" }))
    .filter((action) => action.text);
  const summaryItem = summaries.ok ? rec(arr(rec(summaries.data)?.summaries)[0]) : null;
  const officialTitle = str(item.title) ?? row.title;
  const summary = summaryItem ? summaryText(str(summaryItem.text) ?? "", [row.title, officialTitle]) : "";
  const becameLaw = arr(item.laws).length > 0;
  return ok({
    ...row,
    latestAction: row.latestAction,
    sponsorParty: partyFromSponsors(item.sponsors),
    officialTitle,
    sponsors,
    actions: dedupeActions(actionRows.reverse()),
    summary: summary || null,
    url: str(item.legislationUrl) ?? congressBillUrl(congress, type, number),
    latestActionDate: row.latestActionDate,
    title: statusBucket(row.latestAction, becameLaw) === "law" && !/public law/i.test(row.latestAction)
      ? row.title
      : row.title,
  });
}

function legislationRows(data: unknown): Rec[] {
  const root = rec(data) ?? {};
  return arr(root.sponsoredLegislation ?? root.cosponsoredLegislation ?? root.bills)
    .map(rec)
    .filter((row): row is Rec => Boolean(row));
}

export async function memberBillsImpl(input: {
  bioguideId: string;
  role?: string;
  offset?: number;
}): Promise<ApiResult<{ results: BillRow[]; offset: number; hasMore: boolean }>> {
  if (!/^[A-Za-z]\d{6}$/.test(input.bioguideId)) {
    return fail("bad_input", "Congress.gov", "That member id is not a bioguide id.");
  }
  const role = input.role === "cosponsor" ? "cosponsored-legislation" : "sponsored-legislation";
  const offset = Math.max(0, input.offset ?? 0);
  const response = await congressGet(`/member/${input.bioguideId.toUpperCase()}/${role}`, {
    limit: PAGE_SIZE,
    offset,
  });
  if (!response.ok) return response;
  const congress = currentCongress();
  const rows = legislationRows(response.data)
    .map((item) => billFromCongress(item, congress))
    .filter((row): row is BillRow => Boolean(row));
  return ok({ results: rows, offset, hasMore: rows.length >= PAGE_SIZE });
}

function positionOf(raw: string | null): VoteRow["position"] {
  const value = (raw ?? "").toLowerCase();
  if (value.startsWith("yea") || value === "yes" || value === "aye") return "Yea";
  if (value.startsWith("nay") || value === "no") return "Nay";
  if (value.startsWith("present")) return "Present";
  return "Not voting";
}

function collectObjects(data: unknown, predicate: (row: Rec) => boolean): Rec[] {
  const found: Rec[] = [];
  const walk = (node: unknown, depth: number) => {
    if (depth > 5 || node == null) return;
    if (Array.isArray(node)) {
      if (node.some((item) => predicate(rec(item) ?? {}))) {
        for (const item of node) {
          const row = rec(item);
          if (row && predicate(row)) found.push(row);
        }
      }
      return;
    }
    const row = rec(node);
    if (!row) return;
    for (const value of Object.values(row)) walk(value, depth + 1);
  };
  walk(data, 0);
  return found;
}

// Roll-call lists and each roll's member positions are the same for every member, so they are cached
// on their own (in-isolate, then the edge cache); a member's vote list is cached on top of that.
const VOTES_TTL_MS = 30 * 60 * 1000;

async function edgeFirst<T>(key: string, maxAgeMs: number): Promise<T | null> {
  const memo = memGet<T>(key);
  if (memo) return memo;
  const hit = await readFecCache<T>(key);
  if (hit && Date.now() - hit.at < maxAgeMs) {
    memSet(key, hit.data);
    return hit.data;
  }
  return null;
}

async function remember(key: string, data: unknown) {
  memSet(key, data);
  await writeFecCache(key, data);
}

async function houseVoteList(congress: number, session: number): Promise<ApiResult<Rec[]>> {
  const key = `house-votes:v1:${congress}:${session}`;
  const cached = await edgeFirst<Rec[]>(key, VOTES_TTL_MS);
  if (cached) return ok(cached);
  let list = await congressGet(`/house-vote/${congress}/${session}`, { limit: 20 });
  if (list.ok && collectObjects(list.data, (row) => "rollCallNumber" in row || "voteQuestion" in row).length === 0) {
    list = await congressGet(`/house-vote/${congress}/${session === 2 ? 1 : 2}`, { limit: 20 });
  }
  if (!list.ok) return list;
  const votes = collectObjects(list.data, (row) => Boolean(str(row.rollCallNumber) || str(row.voteQuestion)))
    .slice(0, 8)
    .map((vote) => ({
      rollCallNumber: vote.rollCallNumber,
      identifier: vote.identifier,
      sessionNumber: vote.sessionNumber,
      voteQuestion: vote.voteQuestion,
      voteType: vote.voteType,
      result: vote.result,
      startDate: vote.startDate,
      date: vote.date,
      legislationType: vote.legislationType,
      legislationNumber: vote.legislationNumber,
    }));
  await remember(key, votes);
  return ok(votes);
}

/** bioguide id -> how they voted, for one roll call. Final once the roll closes, so cache it a day. */
async function rollPositions(congress: number, session: string, roll: string): Promise<Record<string, string> | null> {
  const key = `house-roll:v1:${congress}:${session}:${roll}`;
  const cached = await edgeFirst<Record<string, string>>(key, FEC_CACHE_TTL_S * 1000);
  if (cached) return cached;
  const members = await congressGet(`/house-vote/${congress}/${session}/${roll}/members`);
  if (!members.ok) return null;
  const positions: Record<string, string> = {};
  for (const row of collectObjects(members.data, (item) => Boolean(str(item.bioguideID) || str(item.bioguideId)))) {
    const who = (str(row.bioguideID) ?? str(row.bioguideId) ?? "").toUpperCase();
    const cast = str(row.voteCast) ?? str(row.vote);
    if (who && cast) positions[who] = cast;
  }
  await remember(key, positions);
  return positions;
}

export async function memberVotesImpl(bioguideId: string): Promise<
  ApiResult<{ votes: VoteRow[]; note: string | null }>
> {
  if (!/^[A-Za-z]\d{6}$/.test(bioguideId)) {
    return fail("bad_input", "Congress.gov", "That member id is not a bioguide id.");
  }
  const id = bioguideId.toUpperCase();
  const congress = currentCongress();
  const session = houseSession();
  const resultKey = `member-votes:v1:${id}:${congress}:${session}`;
  const cachedResult = await edgeFirst<{ votes: VoteRow[]; note: string | null }>(resultKey, VOTES_TTL_MS);
  if (cachedResult) return ok(cachedResult);
  const profile = await memberProfileImpl(id);
  if (!profile.ok) return profile;
  if (!/representative|delegate/i.test(profile.data.office)) {
    const senate = { votes: [], note: "The Congress.gov API publishes House roll calls, not Senate roll calls." };
    await remember(resultKey, senate);
    return ok(senate);
  }
  const list = await houseVoteList(congress, session);
  if (!list.ok) return list;
  const detailed = await pool(list.data, 3, async (vote) => {
    const roll = str(vote.rollCallNumber) ?? str(vote.identifier);
    const voteSession = str(vote.sessionNumber) ?? String(session);
    if (!roll) return null;
    const positions = await rollPositions(congress, voteSession, roll);
    const cast = positions?.[id];
    if (!cast) return null;
    const legType = (str(vote.legislationType) ?? "").toLowerCase();
    const legNo = str(vote.legislationNumber);
    return {
      id: `${congress}-${voteSession}-${roll}`,
      question: str(vote.voteQuestion) ?? str(vote.voteType) ?? "Roll call",
      result: str(vote.result),
      date: str(vote.startDate) ?? str(vote.date),
      position: positionOf(cast),
      billLabel: legType && legNo && isBillType(legType) ? formatBillNumber(legType, legNo) : null,
    } satisfies VoteRow;
  });
  const data = { votes: detailed.filter((vote): vote is VoteRow => Boolean(vote)), note: null };
  if (data.votes.length) await remember(resultKey, data);
  return ok(data);
}

async function pool<T, R>(items: T[], size: number, task: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;
  async function worker() {
    while (cursor < items.length) {
      const index = cursor++;
      results[index] = await task(items[index]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, () => worker()));
  return results;
}

function moneyFrom(row: Rec, cycle: number, fallbackName?: string): MoneyTotals | null {
  const candidateId = str(row.candidate_id);
  const name = str(row.name) ?? str(row.candidate_name) ?? fallbackName ?? null;
  if (!candidateId || !name) return null;
  const officeCode = (str(row.office) ?? str(row.office_full) ?? "").toUpperCase();
  const office =
    officeCode === "H" || /house/i.test(officeCode)
      ? "House"
      : officeCode === "S" || /senate/i.test(officeCode)
        ? "Senate"
        : officeCode === "P" || /president/i.test(officeCode)
          ? "President"
          : officeCode || "Federal candidate";
  return {
    candidateId,
    name: personName(name),
    office,
    party: filingName(str(row.party_full) ?? str(row.party) ?? ""),
    state: str(row.state),
    cycle: num(row.cycle) ?? cycle,
    raised: num(row.receipts),
    spent: num(row.disbursements),
    cash: num(row.cash_on_hand_end_period) ?? num(row.last_cash_on_hand_end_period),
    coverageEnd: str(row.coverage_end_date),
  };
}

export async function moneySearchImpl(input: {
  q?: string;
  page?: number;
}): Promise<ApiResult<{ results: MoneyTotals[]; page: number; hasMore: boolean }>> {
  const cycle = fecCycle();
  const page = Math.max(1, input.page ?? 1);
  const q = (input.q ?? "").trim().slice(0, 80);
  const response = await fecGet("/candidates/totals/", {
    q: q || undefined,
    cycle,
    per_page: PAGE_SIZE,
    page,
    sort: "-receipts",
    election_full: "false",
  });
  if (!response.ok) return response;
  const root = rec(response.data) ?? {};
  let results = totalsFrom(response.data, cycle);
  let pages = num(rec(root.pagination)?.pages) ?? page;
  if (q && results.length === 0) {
    const last = lastName(q);
    const fallbackQuery = last.toLowerCase() !== q.toLowerCase() ? last : q;
    const found = await fecGet("/candidates/search/", { q: fallbackQuery, per_page: PAGE_SIZE });
    if (!found.ok) return found;
    const ids = arr(rec(found.data)?.results)
      .map(rec)
      .map((row) => (row ? str(row.candidate_id) : null))
      .filter((id): id is string => Boolean(id))
      .slice(0, PAGE_SIZE);
    if (ids.length) {
      const totals = await fecGet("/candidates/totals/", {
        candidate_id: ids,
        cycle,
        election_full: "false",
        per_page: ids.length,
        sort: "-receipts",
      });
      if (!totals.ok) return totals;
      results = totalsFrom(totals.data, cycle);
      pages = page;
    }
  }
  return ok({ results, page, hasMore: page < pages });
}

function lastName(name: string): string {
  const shown = displayName(name)
    .replace(/\b(jr|sr|ii|iii|iv|mr|mrs|ms)\b\.?/gi, "")
    .replace(/[^A-Za-z\s'-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const parts = shown.split(" ").filter(Boolean);
  return parts[parts.length - 1] ?? name.trim();
}

function fecOffice(chamber: string | null): string {
  const text = chamber ?? "";
  if (/senator|\bsenate\b/i.test(text)) return "S";
  if (/representative|\bhouse\b/i.test(text)) return "H";
  if (/president/i.test(text)) return "P";
  return "";
}

function totalsFrom(data: unknown, cycle: number, fallbackName?: string): MoneyTotals[] {
  return arr(rec(data)?.results)
    .map(rec)
    .filter((row): row is Rec => Boolean(row))
    .map((row) => moneyFrom(row, cycle, fallbackName))
    .filter((row): row is MoneyTotals => Boolean(row));
}

function pickNamed(options: MoneyTotals[], name: string): MoneyTotals | null {
  const needle = lastName(name).toLowerCase();
  if (!needle) return null;
  return (
    options.find((row) => lastName(row.name).toLowerCase() === needle) ??
    options.find((row) => row.name.toLowerCase().includes(needle)) ??
    null
  );
}

async function totalsQuery(
  params: Record<string, string | number | undefined>,
): Promise<ApiResult<MoneyTotals[]>> {
  const response = await fecGet("/candidates/totals/", {
    ...params,
    election_full: "false",
    per_page: params.per_page ?? 20,
    sort: "-receipts",
  });
  if (!response.ok) return response;
  return ok(totalsFrom(response.data, Number(params.cycle) || fecCycle()));
}

async function findMemberTotals(
  input: { name: string; state: string | null; chamber: string | null; candidateId?: string | null },
  cycle: number,
): Promise<ApiResult<MoneyTotals | null>> {
  if (input.candidateId) {
    const direct = await fecGet(`/candidate/${encodeURIComponent(input.candidateId)}/totals/`, {
      cycle,
      election_full: "false",
    });
    if (!direct.ok) return direct;
    return ok(totalsFrom(direct.data, cycle, input.name)[0] ?? null);
  }
  const state = stateFromAbbrOrName(input.state)?.abbr;
  const office = fecOffice(input.chamber);
  const q = lastName(input.name);
  const attempts: Array<Record<string, string | number | undefined>> = [
    { q, state: state ?? undefined, office: office || undefined, cycle },
  ];
  if (office) attempts.push({ q, state: state ?? undefined, cycle });
  if (state) attempts.push({ q, cycle });
  for (const attempt of attempts) {
    const result = await totalsQuery(attempt);
    if (!result.ok) return result;
    const hit = pickNamed(result.data, input.name);
    if (hit) return ok(hit);
  }
  return ok(null);
}

export async function memberMoneyImpl(input: {
  name: string;
  state: string | null;
  chamber: string | null;
  candidateId?: string | null;
}): Promise<ApiResult<{ totals: MoneyTotals | null; receipts: ReceiptRow[]; spending: SpendRow[]; byState: StateShare[]; note: string | null; updatedAt: number | null }>> {
  const cycle = fecCycle();
  const cacheKey = `money:${input.candidateId ?? ""}:${input.name}:${input.state ?? ""}:${input.chamber ?? ""}`;
  const current = await findMemberTotals(input, cycle);
  if (!current.ok) return finishMoney(cacheKey, current);
  let totals = current.data;
  let note: string | null = null;
  if (!totals) {
    const earlier = await findMemberTotals(input, cycle - 2);
    if (!earlier.ok) return finishMoney(cacheKey, earlier);
    totals = earlier.data;
    if (totals) note = `No ${cycle} totals. Showing the ${cycle - 2} cycle.`;
  }
  if (!totals) {
    return ok({ totals: null, receipts: [], spending: [], byState: [], note: `No FEC candidate match for the ${cycle} cycle.`, updatedAt: null });
  }
  const filingCycle = totals.cycle || cycle;
  const committee = await fecGet(`/candidate/${encodeURIComponent(totals.candidateId)}/committees/`, {
    cycle: filingCycle,
  });
  const committees = committee.ok
    ? arr(rec(committee.data)?.results)
        .map(rec)
        .filter((row): row is Rec => Boolean(row))
    : [];
  const principal =
    committees.find((row) => str(row.designation) === "P") ?? committees[0] ?? null;
  const committeeId = principal ? str(principal.committee_id) : null;
  if (!committeeId) {
    return ok({
      totals,
      receipts: [],
      spending: [],
      byState: [],
      note: committee.ok ? "No committee id for itemized receipts." : committee.message,
      updatedAt: null,
    });
  }
  const [receiptsResponse, spendingResponse, stateResponse] = await Promise.all([
    fecGet("/schedules/schedule_a/", {
      committee_id: committeeId,
      two_year_transaction_period: filingCycle,
      sort: "-contribution_receipt_amount",
      per_page: 15,
      is_individual: "true",
    }),
    fecGet("/schedules/schedule_b/", {
      committee_id: committeeId,
      two_year_transaction_period: filingCycle,
      sort: "-disbursement_amount",
      per_page: 100,
    }),
    fecGet("/schedules/schedule_a/by_state/", {
      committee_id: committeeId,
      cycle: filingCycle,
      sort: "-total",
      per_page: 60,
    }),
  ]);
  if (!receiptsResponse.ok) {
    return ok({ totals, receipts: [], spending: [], byState: [], note: receiptsResponse.message, updatedAt: null });
  }
  const receipts = arr(rec(receiptsResponse.data)?.results)
    .map(rec)
    .filter((row): row is Rec => Boolean(row))
    .map((row) => ({
      name: personName(str(row.contributor_name) ?? "Contributor"),
      amount: num(row.contribution_receipt_amount),
      date: str(row.contribution_receipt_date),
      employer: str(row.contributor_employer) ? filingName(str(row.contributor_employer) ?? "") : null,
      occupation: str(row.contributor_occupation) ? roleLabel(str(row.contributor_occupation) ?? "") : null,
    }));
  const spending = spendingResponse.ok ? spendingRows(spendingResponse.data) : [];
  const byState = stateResponse.ok ? stateShares(stateResponse.data) : [];
  return finishMoney(cacheKey, ok({ totals, receipts, spending, byState, note }));
}

async function finishMoney(
  key: string,
  result: ApiResult<{ totals: MoneyTotals | null; receipts: ReceiptRow[]; spending: SpendRow[]; byState: StateShare[]; note: string | null }>,
): Promise<ApiResult<{ totals: MoneyTotals | null; receipts: ReceiptRow[]; spending: SpendRow[]; byState: StateShare[]; note: string | null; updatedAt: number | null }>> {
  if (result.ok) {
    if (result.data.totals) await writeFecCache(key, result.data);
    return ok({ ...result.data, updatedAt: null });
  }
  if (isTransientFec(result) || result.code === "missing_key") {
    const hit = await readFecCache<{ totals: MoneyTotals | null; receipts: ReceiptRow[]; spending: SpendRow[]; byState: StateShare[]; note: string | null }>(key);
    if (hit?.data?.totals) {
      console.error(`[fec] ${new Date().toISOString()} kind=cache path=${key} ageMin=${Math.round((Date.now() - hit.at) / 60000)} after=${result.code}`);
      return ok({ ...hit.data, updatedAt: hit.at });
    }
  }
  return result;
}

function stateShares(data: unknown): StateShare[] {
  const rows = arr(rec(data)?.results)
    .map(rec)
    .filter((row): row is Rec => Boolean(row))
    .map((row) => ({ state: (str(row.state) ?? "").toUpperCase(), total: num(row.total) ?? 0 }))
    .filter((row) => /^[A-Z]{2}$/.test(row.state) && row.total > 0)
    .sort((a, b) => b.total - a.total);
  const sum = rows.reduce((total, row) => total + row.total, 0);
  if (!sum) return [];
  return rows.slice(0, 5).map((row) => ({
    state: row.state,
    total: Math.round(row.total),
    share: Math.round((row.total / sum) * 100),
  }));
}

function spendingRows(data: unknown): SpendRow[] {
  const groups = new Map<string, { name: string; amount: number; count: number; purposes: Map<string, number> }>();
  for (const row of arr(rec(data)?.results)
    .map(rec)
    .filter((item): item is Rec => Boolean(item))) {
    if (str(row.memo_code) === "X" || row.memoed_subtotal === true) continue;
    const amount = num(row.disbursement_amount);
    if (amount == null || amount <= 0) continue;
    const name = personName(str(row.recipient_name) ?? "");
    const key = name.toLowerCase();
    const purpose = str(row.disbursement_description) ?? str(row.disbursement_purpose_category);
    const current = groups.get(key) ?? { name, amount: 0, count: 0, purposes: new Map<string, number>() };
    current.amount += amount;
    current.count += 1;
    if (purpose) {
      const label = purposeLabel(purpose);
      current.purposes.set(label, (current.purposes.get(label) ?? 0) + amount);
    }
    groups.set(key, current);
  }
  return [...groups.values()]
    .map((row) => ({
      name: row.name,
      amount: Math.round(row.amount * 100) / 100,
      count: row.count,
      purpose: [...row.purposes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null,
    }))
    .sort((a, b) => (b.amount ?? 0) - (a.amount ?? 0))
    .slice(0, 15);
}

const ROLE_ACRONYMS = new Set([
  "CEO", "COO", "CFO", "CTO", "CIO", "CMO", "VP", "SVP", "EVP",
  "LLC", "LLP", "LP", "PAC", "USA", "US", "MD", "CPA", "JD", "RN", "PHD", "ESQ", "IT", "HR", "PR",
]);
const ROLE_WORDS = new Set(
  `retired homemaker attorney lawyer physician doctor consultant executive president owner founder manager director engineer investor realtor farmer teacher professor student self employed none information requested not unemployed partner principal broker banker accountant nurse dentist surgeon scientist analyst developer designer writer author contractor builder rancher sales marketing entrepreneur business real estate software healthcare finance senator senate representative congress congressman congresswoman governor mayor judge officer chief operating financial technology general counsel member chair chairman chairwoman vice senior junior associate assistant specialist coordinator administrator advisor adviser intern fellow proprietor operator dealer agent appraiser auditor treasurer secretary clerk chef farmer rancher pilot architect artist musician photographer journalist editor producer lobbyist strategist supervisor veteran volunteer trustee investor trader banker economist bookkeeper controller salesperson communications public relations affairs government military army navy air force marine colonel captain lieutenant sergeant major private soldier caregiver landlord property construction manufacturing retail restaurant hotel hospital clinic medical dental legal law firm group company companies corporation labs lab studio studios international national american association foundation fund trust bank capital partners holdings ventures industries industry services service solutions systems technologies energy oil gas insurance investment investments management consulting advisors advisers of the and for at a an to in on or by with from new de la los san santa north south east west first global federal state county city town office department division bureau agency commission committee council board`.split(
    /\s+/,
  ),
);
const ROLE_PARTICLES = new Set(["of", "the", "and", "for", "at", "a", "an", "to", "in", "on", "or", "by", "with", "from", "de", "la"]);

function titleCaseWord(upper: string): string {
  const lower = upper.toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

function isTitleable(upper: string): boolean {
  if (ROLE_WORDS.has(upper.toLowerCase())) return true;
  return upper.length >= 6 && /[AEIOU]/.test(upper);
}

function roleToken(token: string): string {
  if (token.includes("/")) return token.split("/").map((part) => roleToken(part)).join("/");
  const letters = lettersOf(token);
  if (!letters) return token;
  const upper = token.toUpperCase();
  const upperLetters = letters.toUpperCase();
  if (letters === letters.toUpperCase() && SUFFIX_CASE.has(upperLetters) && upperLetters !== "CO" && upperLetters !== "COMPANY") {
    return SUFFIX_CASE.get(upperLetters) ?? token;
  }
  if (!upper.includes("-") && ROLE_ACRONYMS.has(upperLetters)) return upperLetters;
  const co = upper.match(/^CO-([A-Z]+)$/);
  if (co && (ROLE_ACRONYMS.has(co[1]) || isTitleable(co[1]))) {
    const rest = ROLE_ACRONYMS.has(co[1]) ? co[1] : co[1].toLowerCase();
    return `Co-${rest}`;
  }
  if (upper.includes("-")) {
    const parts = upper.split("-").map((part) => lettersOf(part)).filter(Boolean);
    if (parts.length && parts.every((part) => ROLE_ACRONYMS.has(part) || isTitleable(part))) {
      return parts.map((part) => (ROLE_ACRONYMS.has(part) ? part : titleCaseWord(part))).join("-");
    }
    return token;
  }
  if (isTitleable(letters.toUpperCase())) return titleCaseWord(letters.toUpperCase());
  return token;
}

function roleLabel(raw: string): string {
  const text = raw.replace(/\s+/g, " ").trim();
  if (!text) return text;
  const tokens = text.split(" ").filter((token) => {
    const bare = lettersOf(token).toUpperCase();
    return !bare || !HONORIFICS.has(bare);
  });
  if (!tokens.length) return text;
  return tokens
    .map((token, index) => {
      const labeled = roleToken(token);
      const bare = lettersOf(labeled).toLowerCase();
      if (index > 0 && ROLE_PARTICLES.has(bare)) return bare;
      return labeled;
    })
    .join(" ");
}
const NAME_ACRONYMS = new Set([
  "PAC", "LLC", "LLP", "USA", "US", "LP", "FBI", "IRS", "DLGA", "UDP", "PC", "PLLC",
  "CEO", "COO", "CFO", "CTO", "CIO", "CMO",
]);
const BRAND_CASE = new Map<string, string>([
  ["WINRED", "WinRed"],
  ["ACTBLUE", "ActBlue"],
  ["EBAY", "eBay"],
  ["EXXONMOBIL", "ExxonMobil"],
  ["HOLLYFRONTIER", "HollyFrontier"],
  ["BB&T", "BB&T"],
  ["AT&T", "AT&T"],
  ["H&R", "H&R"],
  ["M&T", "M&T"],
  ["S&P", "S&P"],
  ["P&G", "P&G"],
  ["A&P", "A&P"],
]);
const SUFFIX_CASE = new Map<string, string>([
  ["INC", "Inc"],
  ["INCORPORATED", "Inc"],
  ["LLC", "LLC"],
  ["LLP", "LLP"],
  ["CORP", "Corp"],
  ["CORPORATION", "Corporation"],
  ["CO", "Co"],
  ["COMPANY", "Company"],
  ["LTD", "Ltd"],
  ["LP", "LP"],
  ["PC", "PC"],
  ["PLLC", "PLLC"],
  ["PAC", "PAC"],
]);
const STATE_CODES = new Set(
  "AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY".split(" "),
);
const MAC_WORDS = new Set(["MACHINE", "MACHINERY", "MACRO", "MACE", "MACK", "MACY", "MACAW", "MACRAME"]);
const CORP_SUFFIX = new Set(["INC", "INCORPORATED", "LLC", "LLP", "CORP", "CORPORATION", "LTD", "CO", "COMPANY", "LP", "PC", "PLLC"]);
const HONORIFICS = new Set(["MR", "MRS", "MS", "DR", "MISS"]);
const NAME_PLACEHOLDER = "Name not reported";

function lettersOf(token: string): string {
  return token.replace(/[^A-Za-z]/g, "");
}

function pronounceable(upper: string): boolean {
  return /[AEIOU]{2}|[BCDFGHJKLMNPQRSTVWXYZ][AEIOU][BCDFGHJKLMNPQRSTVWXYZ]/.test(upper);
}

function macCase(upper: string): string | null {
  if (MAC_WORDS.has(upper)) return null;
  const mc = upper.match(/^MC([A-Z]{2,})$/);
  if (mc) return `Mc${titleCaseWord(mc[1])}`;
  const mac = upper.match(/^MAC([A-Z]{3,})$/);
  if (mac) return `Mac${titleCaseWord(mac[1])}`;
  return null;
}

function pacCase(upper: string): string | null {
  if (upper === "PAC") return "PAC";
  if (!upper.endsWith("PAC") || upper.length < 5) return null;
  const stem = upper.slice(0, -3);
  const vowels = stem.match(/[AEIOU]/g)?.length ?? 0;
  if ((stem.length <= 3 && vowels >= 2) || vowels === 0) return `${stem}PAC`;
  return `${titleCaseWord(stem)}PAC`;
}

function styleWord(word: string, index: number, isLast: boolean): string {
  if (word.includes("'")) {
    if (word !== word.toUpperCase()) return word;
    return word
      .split("'")
      .map((part, partIndex) => {
        if (!part) return part;
        if (partIndex > 0 && part.length === 1) return part.toLowerCase();
        const styled = styleWord(part, index, isLast);
        return partIndex === 0 ? styled : styled.charAt(0).toUpperCase() + styled.slice(1);
      })
      .join("'");
  }
  if (word.includes("&")) return BRAND_CASE.get(word.toUpperCase()) ?? word;
  const letters = lettersOf(word);
  if (!letters) return word;
  const upper = letters.toUpperCase();
  if (letters !== letters.toUpperCase()) return word;
  const brand = BRAND_CASE.get(upper);
  if (brand) return brand;
  if (upper.endsWith("PAC")) {
    const pac = pacCase(upper);
    if (pac) return pac;
  }
  if (upper === "CO" || upper === "COMPANY") {
    if (isLast) return SUFFIX_CASE.get(upper) ?? word;
  } else if (SUFFIX_CASE.has(upper)) {
    return SUFFIX_CASE.get(upper) ?? word;
  }
  const prefixed = macCase(upper);
  if (prefixed) return prefixed;
  const particle = upper.toLowerCase();
  if (letters.length > 1 && ROLE_PARTICLES.has(particle) && !(index === 0 && STATE_CODES.has(upper))) {
    return index === 0 ? titleCaseWord(upper) : particle;
  }
  if (upper.length === 2 && STATE_CODES.has(upper)) return upper;
  if (NAME_ACRONYMS.has(upper)) return upper;
  if (upper.length <= 4 && !pronounceable(upper)) return upper;
  return titleCaseWord(upper);
}

function filingName(name: string): string {
  const cleaned = name.replace(/\s+/g, " ").trim();
  if (!cleaned) return cleaned;
  const tokens = cleaned.split(" ");
  return tokens
    .map((token, index) =>
      token.replace(/[A-Za-z][A-Za-z'&]*/g, (word) => styleWord(word, index, index === tokens.length - 1)),
    )
    .join(" ");
}

function personName(name: string): string {
  let text = name.replace(/\s*\[[^\]]+\]/g, "").replace(/\s+/g, " ").trim();
  if (!text) return NAME_PLACEHOLDER;
  const comma = text.match(/^([^,]+),\s*(.+)$/);
  if (comma) {
    const suffix = lettersOf(comma[2]).toUpperCase();
    text = CORP_SUFFIX.has(suffix) ? `${comma[1].trim()} ${comma[2].trim()}` : `${comma[2].trim()} ${comma[1].trim()}`;
  }
  const tokens = text.split(/\s+/).filter((token) => {
    const bare = lettersOf(token).toUpperCase();
    return !bare || !HONORIFICS.has(bare);
  });
  const joined = tokens.join(" ").trim();
  if (!joined) return NAME_PLACEHOLDER;
  return filingName(joined);
}

function purposeLabel(raw: string): string {
  const titled = filingName(raw);
  if (!titled) return titled;
  return titled
    .split(/\s+/)
    .map((word, index) => {
      const upper = lettersOf(word).toUpperCase();
      if (NAME_ACRONYMS.has(upper)) return upper;
      if (index === 0) return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
      return word.toLowerCase();
    })
    .join(" ");
}

function websiteUrl(raw: string | null): string | null {
  if (!raw) return null;
  const cleaned = raw.trim();
  if (!cleaned || /^(n\/?a|none|null|-)$/i.test(cleaned)) return null;
  const withProtocol = /^https?:\/\//i.test(cleaned) ? cleaned : `https://${cleaned}`;
  try {
    const url = new URL(withProtocol);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return url.toString();
  } catch {
    return null;
  }
}

async function principalCommittee(candidateId: string, cycle: number): Promise<ApiResult<{ id: string; name: string | null } | null>> {
  const committee = await fecPac(`/candidate/${encodeURIComponent(candidateId)}/committees/`, { cycle });
  if (!committee.ok) return committee;
  const rows = arr(rec(committee.data)?.results)
    .map(rec)
    .filter((row): row is Rec => Boolean(row));
  const principal = rows.find((row) => str(row.designation) === "P") ?? rows[0] ?? null;
  const id = principal ? str(principal.committee_id) : null;
  if (!id) return ok(null);
  return ok({ id, name: str(principal?.name) });
}

// Free Workers allow 50 outbound fetches per request and fecPac retries up to 3 times a page,
// so page caps keep a big filing inside that budget.
const RECEIPT_PAGE_CAP = 3;
const SCHEDULE_E_PAGE_CAP = 4;

async function committeeReceiptPages(committeeId: string, cycle: number, minAmount?: number) {
  const rows: Rec[] = [];
  let cursor: Record<string, string | number | undefined> = {};
  let pages = 1;
  const floored = minAmount != null;
  const cap = RECEIPT_PAGE_CAP;
  for (let page = 0; page < cap; page += 1) {
    const response = await fecPac("/schedules/schedule_a/", {
      committee_id: committeeId,
      two_year_transaction_period: cycle,
      contributor_type: "committee",
      per_page: 100,
      sort: "-contribution_receipt_amount",
      min_amount: minAmount,
      ...cursor,
    });
    if (!response.ok) {
      if (rows.length) return ok({ rows, pages, floor: floored ? minAmount ?? null : null });
      return response;
    }
    const root = rec(response.data) ?? {};
    const batch = arr(root.results)
      .map(rec)
      .filter((row): row is Rec => Boolean(row));
    pages = num(rec(root.pagination)?.pages) ?? page + 1;
    if (page === 0 && minAmount == null && pages > cap) {
      return committeeReceiptPages(committeeId, cycle, 1000);
    }
    rows.push(...batch);
    const last = rec(rec(root.pagination)?.last_indexes);
    const lastIndex = last ? str(last.last_index) : null;
    const lastAmount = last ? num(last.last_contribution_receipt_amount) : null;
    if (page + 1 >= pages || batch.length < 100 || !lastIndex) break;
    cursor = { last_index: lastIndex, last_contribution_receipt_amount: lastAmount ?? undefined };
  }
  return ok({ rows, pages, floor: floored ? minAmount ?? null : null });
}

async function rememberedPacs(key: string): Promise<ApiResult<{ pacs: PacGift[]; note: string | null; updatedAt: number }> | null> {
  const hit = await readFecCache<{ pacs: PacGift[]; note: string | null }>(`pacs:${key}`);
  if (!hit || !Array.isArray(hit.data.pacs)) return null;
  console.error(`[fec] ${new Date().toISOString()} kind=cache path=pacs:${key} ageMin=${Math.round((Date.now() - hit.at) / 60000)}`);
  return ok({ pacs: hit.data.pacs, note: hit.data.note, updatedAt: hit.at });
}

export async function pacGiftsImpl(input: {
  candidateId: string;
  cycle: number;
}): Promise<ApiResult<{ pacs: PacGift[]; note: string | null; updatedAt: number | null }>> {
  const candidateId = input.candidateId.trim();
  const cycle = Math.round(input.cycle);
  if (!/^[A-Z][A-Z0-9]{8}$/.test(candidateId) || cycle < 1990 || cycle > 2100) {
    return fail("bad_input", "FEC", "That filing could not be looked up.");
  }
  const memoryKey = `${candidateId}:${cycle}`;
  const committee = await principalCommittee(candidateId, cycle);
  if (!committee.ok) return isTransientFec(committee) || committee.code === "missing_key" ? ((await rememberedPacs(memoryKey)) ?? committee) : committee;
  if (!committee.data) {
    return ok({ pacs: [], note: "No principal committee on this FEC candidate.", updatedAt: null });
  }
  const pulled = await committeeReceiptPages(committee.data.id, cycle);
  if (!pulled.ok) return isTransientFec(pulled) || pulled.code === "missing_key" ? ((await rememberedPacs(memoryKey)) ?? pulled) : pulled;
  const floor = pulled.data.floor;
  const totals = new Map<string, PacGift>();
  for (const row of pulled.data.rows) {
    if (str(row.entity_type) !== "PAC") continue;
    if (str(row.memo_code) === "X") continue;
    const committeeId = str(row.contributor_id);
    const name = str(row.contributor_name);
    if (!committeeId || !name) continue;
    const amount = num(row.contribution_receipt_amount);
    if (amount == null) continue;
    const current = totals.get(committeeId) ?? { committeeId, name: filingName(name), total: 0, gifts: 0 };
    current.total += amount;
    current.gifts += 1;
    totals.set(committeeId, current);
  }
  const pacs = [...totals.values()]
    .map((row) => ({ ...row, total: Math.round(row.total * 100) / 100 }))
    .filter((row) => row.total > 0)
    .sort((a, b) => b.total - a.total)
    .slice(0, 40);
  const note = floor
    ? `Itemized PAC gifts of $${floor.toLocaleString("en-US")} or more in the ${cycle} cycle, totaled by committee. Smaller gifts are not in this list.`
    : pulled.data.pages > RECEIPT_PAGE_CAP
      ? `PAC totals from the first ${pulled.data.rows.length} committee receipts in the ${cycle} cycle. This filing has more.`
      : pacs.length
        ? `Itemized PAC contributions in the ${cycle} cycle, totaled by committee.`
        : "No itemized PAC contributions in this filing.";
  await writeFecCache(`pacs:${memoryKey}`, { pacs, note });
  return ok({ pacs, note, updatedAt: null });
}

async function scheduleEPages(candidateId: string, cycle: number) {
  const rows: Rec[] = [];
  let cursor: Record<string, string | number | undefined> = {};
  let pages = 1;
  const cap = SCHEDULE_E_PAGE_CAP;
  for (let page = 0; page < cap; page += 1) {
    const response = await fecGet("/schedules/schedule_e/", {
      candidate_id: candidateId,
      cycle,
      per_page: 100,
      sort: "-expenditure_amount",
      most_recent: "true",
      ...cursor,
    });
    if (!response.ok) {
      if (rows.length) return ok({ rows, pages, partial: true });
      return response;
    }
    const root = rec(response.data) ?? {};
    const batch = arr(root.results)
      .map(rec)
      .filter((row): row is Rec => Boolean(row));
    rows.push(...batch);
    pages = num(rec(root.pagination)?.pages) ?? page + 1;
    const last = rec(rec(root.pagination)?.last_indexes);
    const lastIndex = last ? str(last.last_index) : null;
    const lastAmount = last ? num(last.last_expenditure_amount) : null;
    if (page + 1 >= pages || batch.length < 100 || !lastIndex) break;
    cursor = { last_index: lastIndex, last_expenditure_amount: lastAmount ?? undefined };
  }
  return ok({ rows, pages, partial: pages > cap });
}

function inThisCycle(electionType: string | null, cycle: number): boolean {
  const match = (electionType ?? "").match(/(?:19|20)\d{2}/);
  if (!match) return true;
  return Number(match[0]) >= cycle;
}

export async function outsideSpendingImpl(input: {
  candidateId: string;
  cycle: number;
}): Promise<
  ApiResult<{ rows: OutsideSpend[]; spentFor: number; spentAgainst: number; note: string | null; unavailable: boolean }>
> {
  const empty = { rows: [] as OutsideSpend[], spentFor: 0, spentAgainst: 0, note: null, unavailable: false };
  const candidateId = input.candidateId.trim().toUpperCase();
  const cycle = Math.round(input.cycle);
  if (!/^[A-Z][A-Z0-9]{8}$/.test(candidateId) || cycle < 1990 || cycle > 2100) return ok(empty);
  const pulled = await scheduleEPages(candidateId, cycle);
  if (!pulled.ok) return ok({ ...empty, unavailable: true });
  const seen = new Set<string>();
  const totals = new Map<string, OutsideSpend>();
  for (const row of pulled.data.rows) {
    if (row.memoed_subtotal === true || str(row.memo_code) === "X") continue;
    if (!inThisCycle(str(row.election_type), cycle)) continue;
    const indicator = str(row.support_oppose_indicator);
    if (indicator !== "S" && indicator !== "O") continue;
    const amount = num(row.expenditure_amount);
    if (amount == null || amount <= 0) continue;
    const committee = rec(row.committee);
    const committeeId = str(row.committee_id) ?? str(committee?.committee_id) ?? "unknown";
    const rawName = str(committee?.name) ?? "Committee";
    const date = str(row.expenditure_date) ?? "";
    const fingerprint = `${committeeId}|${date}|${amount}|${indicator}`;
    if (seen.has(fingerprint)) continue;
    seen.add(fingerprint);
    const support = indicator === "S" ? "for" : "against";
    const key = `${committeeId}|${support}`;
    const current = totals.get(key) ?? { committeeId, name: filingName(rawName), amount: 0, support };
    current.amount += amount;
    totals.set(key, current);
  }
  const rows = [...totals.values()]
    .map((row) => ({ ...row, amount: Math.round(row.amount * 100) / 100 }))
    .sort((a, b) => b.amount - a.amount);
  const spentFor = Math.round(rows.filter((row) => row.support === "for").reduce((sum, row) => sum + row.amount, 0) * 100) / 100;
  const spentAgainst = Math.round(rows.filter((row) => row.support === "against").reduce((sum, row) => sum + row.amount, 0) * 100) / 100;
  const note = pulled.data.partial
    ? `Largest itemized independent expenditures in the ${cycle} cycle. This candidate has more Schedule E filings.`
    : null;
  return ok({ rows, spentFor, spentAgainst, note, unavailable: false });
}

export async function pacProfileImpl(input: { committeeId: string }): Promise<ApiResult<PacProfile>> {
  const committeeId = input.committeeId.trim().toUpperCase();
  if (!/^C\d{8}$/.test(committeeId)) return fail("bad_input", "FEC", "That committee id is not valid.");
  const response = await fecGet(`/committee/${committeeId}/`);
  if (!response.ok) return response;
  const row = arr(rec(response.data)?.results)
    .map(rec)
    .find((item): item is Rec => Boolean(item));
  if (!row) return fail("not_found", "FEC", "OpenFEC has no committee record for that id.");
  const treasurer = str(row.treasurer_name);
  const agent = str(row.designated_agent_name);
  return ok({
    committeeId,
    name: filingName(str(row.name) ?? committeeId),
    treasurer: treasurer ? personName(treasurer) : null,
    agent: agent && agent !== treasurer ? personName(agent) : null,
    committeeType: str(row.committee_type_full),
    designation: str(row.designation_full),
    city: str(row.city) ? filingName(str(row.city) ?? "") : null,
    state: str(row.state),
    website: websiteUrl(str(row.website)),
    fecUrl: `https://www.fec.gov/data/committee/${committeeId}/`,
  });
}

function linkOf(person: Rec): string | null {
  const links = arr(person.links).map(rec).filter((row): row is Rec => Boolean(row));
  const site = links.find((link) => /website|homepage|official/i.test(str(link.note) ?? ""));
  return str(site?.url) ?? str(links[0]?.url) ?? null;
}

function voiceOf(person: Rec): string | null {
  const offices = arr(person.offices).map(rec).filter((row): row is Rec => Boolean(row));
  return str(offices.find((office) => str(office.voice))?.voice) ?? null;
}

export function officialFromOpenStates(person: Rec, scope: "state" | "local"): Official | null {
  const id = str(person.id);
  const name = str(person.name);
  if (!id || !name) return null;
  const role = rec(person.current_role);
  const jurisdiction = rec(person.jurisdiction);
  const title = str(role?.title) ?? (scope === "local" ? "Local official" : "State official");
  const district = str(role?.district);
  const party = str(person.party) ?? "";
  return {
    id,
    scope,
    source: "openstates",
    name,
    office: district ? `${title} · District ${district}` : title,
    party,
    partyCode: partyCode(party),
    jurisdiction: str(jurisdiction?.name) ?? "",
    district,
    photo: str(person.image),
    url: linkOf(person),
    phone: voiceOf(person),
    email: str(person.email),
    badge: null,
    unnamed: false,
    searchUrl: null,
  };
}

function isGovernor(person: Rec): boolean {
  const title = str(rec(person.current_role)?.title) ?? "";
  return /^governor\b/i.test(title) && !/lieutenant/i.test(title);
}

function isFederalPerson(person: Rec): boolean {
  const name = str(rec(person.jurisdiction)?.name) ?? "";
  return /^united states$/i.test(name);
}

function isStateLegislator(person: Rec): boolean {
  if (isFederalPerson(person)) return false;
  const role = rec(person.current_role);
  const org = str(role?.org_classification) ?? "";
  if (org === "upper" || org === "lower" || org === "legislature") return true;
  if (org === "executive") return false;
  const title = str(role?.title) ?? "";
  if (/governor|lieutenant|attorney general|secretary|treasurer|comptroller/i.test(title)) return false;
  return true;
}

export async function stateAtPointImpl(input: {
  lat: number | null;
  lng: number | null;
  state: string | null;
  legislators?: boolean;
}): Promise<ApiResult<{ governor: Official | null; legislators: Official[]; note: string | null }>> {
  const wantLegislators = input.legislators !== false;
  const state = stateFromAbbrOrName(input.state);
  let legislators: Official[] = [];
  let governor: Official | null = null;
  let note: string | null = null;

  if (wantLegislators) {
    if (input.lat == null || input.lng == null || !Number.isFinite(input.lat) || !Number.isFinite(input.lng)) {
      return fail("bad_input", "OpenStates", "A map point is required.");
    }
    const geo = await statesGet("/people.geo", {
      lat: input.lat,
      lng: input.lng,
      include: ["offices", "links"],
    });
    if (!geo.ok) return geo;
    const people = arr(rec(geo.data)?.results).map(rec).filter((row): row is Rec => Boolean(row));
    legislators = people
      .filter(isStateLegislator)
      .map((person) => officialFromOpenStates(person, "state"))
      .filter((person): person is Official => Boolean(person));
    governor =
      people
        .filter(isGovernor)
        .map((person) => officialFromOpenStates(person, "state"))
        .find((person): person is Official => Boolean(person)) ?? null;
    if (legislators.length === 0) note = "OpenStates returned no state legislators for this point.";
  }

  if (!governor && state) {
    const exec = await statesGet("/people", {
      jurisdiction: state.name,
      org_classification: "executive",
      per_page: 20,
      include: ["offices", "links"],
    });
    if (!exec.ok && !wantLegislators) return exec;
    if (exec.ok) {
      governor =
        arr(rec(exec.data)?.results)
          .map(rec)
          .filter((row): row is Rec => Boolean(row))
          .filter(isGovernor)
          .map((person) => officialFromOpenStates(person, "state"))
          .find((person): person is Official => Boolean(person)) ?? null;
    }
  }
  return ok({ governor, legislators, note });
}

export async function statePeopleImpl(input: {
  state: string;
  q?: string;
  chamber?: string;
  party?: string;
  district?: string;
  page?: number;
}): Promise<ApiResult<{ results: Official[]; page: number; maxPage: number }>> {
  const state = stateFromAbbrOrName(input.state);
  if (!state?.openstates) return fail("bad_input", "OpenStates", "Pick a state OpenStates covers.");
  const chamber = input.chamber === "upper" || input.chamber === "lower" ? input.chamber : "";
  const page = Math.max(1, input.page ?? 1);
  const query = (input.q ?? "").trim();
  const district = (input.district ?? "").trim();
  const params = {
    jurisdiction: state.name,
    org_classification: chamber || undefined,
    name: query || undefined,
    district: district || undefined,
    page,
    per_page: PAGE_SIZE,
    include: "offices" as const,
  };
  let response = await statesGet("/people", params);
  if (!response.ok) return response;
  const readRows = (data: unknown) => {
    let rows = arr(rec(data)?.results)
      .map(rec)
      .filter((row): row is Rec => Boolean(row));
    if (!chamber) rows = rows.filter(isStateLegislator);
    return rows;
  };
  let rows = readRows(response.data);
  if (rows.length === 0 && page === 1 && !query && !district) {
    const retry = await statesGet("/people", { ...params, include: undefined });
    if (retry.ok) {
      response = retry;
      rows = readRows(retry.data);
    }
  }
  let results = rows
    .map((person) => officialFromOpenStates(person, "state"))
    .filter((person): person is Official => Boolean(person));
  if (input.party === "D" || input.party === "R" || input.party === "I") {
    const wanted = input.party;
    results = results.filter((person) => person.partyCode === wanted);
  }
  const maxPage = num(rec(rec(response.data)?.pagination)?.max_page) ?? page;
  return ok({ results, page, maxPage });
}

export async function statePersonImpl(id: string): Promise<ApiResult<Official & { term: string | null }>> {
  if (!/^ocd-person\/[A-Za-z0-9-]+$/.test(id)) {
    return fail("bad_input", "OpenStates", "That is not an OpenStates person id.");
  }
  const response = await statesGet("/people", { id, per_page: 1, include: "offices" });
  if (!response.ok) return response;
  const person = rec(arr(rec(response.data)?.results)[0]);
  if (!person) return fail("not_found", "OpenStates", "OpenStates has no person with that id.");
  const official = officialFromOpenStates(person, "state");
  if (!official) return fail("not_found", "OpenStates", "OpenStates returned a person without a name.");
  const role = rec(person.current_role);
  return ok({ ...official, term: str(role?.title) });
}

function titleCaseBill(title: string): string {
  const small = new Set(["a", "an", "and", "as", "at", "but", "by", "for", "from", "in", "of", "on", "or", "the", "to", "with"]);
  const keep = new Set(["US", "USA", "FBI", "IRS", "PAC", "LLC", "INC"]);
  let index = 0;
  return title.replace(/[A-Za-z][A-Za-z'&.]*/g, (word) => {
    const first = index === 0;
    index += 1;
    const letters = word.replace(/[^A-Za-z]/g, "");
    if (!letters || letters !== letters.toUpperCase() || keep.has(letters)) return word;
    const lower = word.toLowerCase();
    if (!first && small.has(lower)) return lower;
    return lower.charAt(0).toUpperCase() + lower.slice(1);
  });
}

function billFromState(item: Rec): BillRow | null {
  const id = str(item.id);
  const title = str(item.title);
  const identifier = str(item.identifier);
  if (!id || !title || !identifier) return null;
  const org = rec(item.from_organization);
  return {
    id,
    scope: "state",
    numberLabel: identifier,
    title: titleCaseBill(title),
    latestAction: str(item.latest_action_description) ?? "",
    latestActionDate: str(item.latest_action_date),
    origin: str(org?.name) ?? str(org?.classification),
    sponsorParty: null,
  };
}

export async function stateBillsImpl(input: {
  state: string;
  q?: string;
  chamber?: string;
  session?: string;
  sponsor?: string;
  page?: number;
}): Promise<ApiResult<{ results: BillRow[]; page: number; maxPage: number; sessions: string[] }>> {
  const state = stateFromAbbrOrName(input.state);
  if (!state?.openstates) return fail("bad_input", "OpenStates", "Pick a state OpenStates covers.");
  const page = Math.max(1, input.page ?? 1);
  const [bills, jurisdiction] = await Promise.all([
    statesGet("/bills", {
      jurisdiction: state.name,
      q: (input.q ?? "").trim() || undefined,
      chamber: input.chamber === "upper" || input.chamber === "lower" ? input.chamber : undefined,
      session: (input.session ?? "").trim() || undefined,
      sponsor: (input.sponsor ?? "").trim() || undefined,
      sort: "latest_action_desc",
      page,
      per_page: PAGE_SIZE,
    }),
    statesGet(`/jurisdictions/${jurisdictionId(state.abbr)}`, {
      include: ["legislative_sessions"],
    }),
  ]);
  if (!bills.ok) return bills;
  const root = rec(bills.data) ?? {};
  const results = arr(root.results)
    .map(rec)
    .filter((row): row is Rec => Boolean(row))
    .map(billFromState)
    .filter((row): row is BillRow => Boolean(row));
  const sessions = jurisdiction.ok
    ? arr(rec(jurisdiction.data)?.legislative_sessions)
        .map((session) => str(rec(session)?.identifier))
        .filter((session): session is string => Boolean(session))
        .slice(0, 8)
    : [];
  return ok({
    results,
    page,
    maxPage: num(rec(root.pagination)?.max_page) ?? page,
    sessions,
  });
}

export async function stateBillImpl(id: string): Promise<ApiResult<BillDetail>> {
  const match = id.match(/^ocd-bill\/([A-Za-z0-9-]+)$/);
  if (!match) return fail("bad_input", "OpenStates", "That is not an OpenStates bill id.");
  const response = await statesGet(`/bills/ocd-bill/${match[1]}`, {
    include: ["sponsorships", "abstracts", "actions"],
  });
  if (!response.ok) return response;
  let item = rec(response.data);
  if (item && arr(item.results).length) item = rec(arr(item.results)[0]);
  if (!item?.title && !item?.identifier) {
    return fail("not_found", "OpenStates", "OpenStates returned an empty bill.");
  }
  const row = billFromState(item);
  if (!row) return fail("not_found", "OpenStates", "OpenStates returned a bill without a title.");
  const sponsors = arr(item.sponsorships)
    .map(rec)
    .filter((sponsor): sponsor is Rec => Boolean(sponsor))
    .map((sponsor): Sponsor => ({
      id: str(rec(sponsor.person)?.id),
      scope: "state",
      title: null,
      name: str(sponsor.name) ?? str(rec(sponsor.person)?.name) ?? "",
      party: null,
      state: null,
    }))
    .filter((sponsor) => sponsor.name);
  const summary = cleanSummary(stripHtml(str(rec(arr(item.abstracts)[0])?.abstract) ?? ""), [row.title]);
  const actions = arr(item.actions)
    .map(rec)
    .filter((action): action is Rec => Boolean(action))
    .map((action) => ({ date: str(action.date), text: str(action.description) ?? "" }))
    .filter((action) => action.text);
  return ok({
    ...row,
    officialTitle: row.title,
    sponsors,
    actions: dedupeActions(actions),
    summary: summary || null,
    url: str(item.openstates_url),
  });
}

export async function stateVotesImpl(personId: string, state: string | null): Promise<
  ApiResult<{ votes: VoteRow[]; available: boolean }>
> {
  if (!/^ocd-person\/[A-Za-z0-9-]+$/.test(personId)) {
    return fail("bad_input", "OpenStates", "That is not an OpenStates person id.");
  }
  const jurisdiction = stateFromAbbrOrName(state);
  if (!jurisdiction) return ok({ votes: [], available: false });
  const response = await statesGet("/bills", {
    jurisdiction: jurisdiction.name,
    sort: "latest_action_desc",
    per_page: 8,
    include: ["votes"],
  });
  if (!response.ok) return response;
  const votes: VoteRow[] = [];
  for (const bill of arr(rec(response.data)?.results).map(rec)) {
    if (!bill) continue;
    const label = str(bill.identifier);
    for (const event of arr(bill.votes).map(rec)) {
      if (!event) continue;
      const cast = arr(event.votes)
        .map(rec)
        .find((vote) => {
          const voter = rec(vote?.voter);
          return str(voter?.id) === personId || str(vote?.voter) === personId;
        });
      if (!cast) continue;
      votes.push({
        id: str(event.id) ?? `${label}-${votes.length}`,
        question: str(event.motion_text) ?? "Vote",
        result: str(event.result),
        date: str(event.start_date),
        position: positionOf(str(cast.option)),
        billLabel: label,
      });
    }
  }
  return ok({ votes: votes.slice(0, 15), available: votes.length > 0 });
}

export async function localPeopleImpl(input: {
  lat: number;
  lng: number;
}): Promise<ApiResult<{ people: Official[] }>> {
  const geo = await statesGet("/people.geo", { lat: input.lat, lng: input.lng, include: "offices" });
  if (!geo.ok) return geo;
  const people = arr(rec(geo.data)?.results)
    .map(rec)
    .filter((row): row is Rec => Boolean(row))
    .filter((person) => !isFederalPerson(person) && !isStateLegislator(person) && !isGovernor(person))
    .map((person) => officialFromOpenStates(person, "local"))
    .filter((person): person is Official => Boolean(person));
  return ok({ people });
}

export async function searchFederalImpl(query: string): Promise<
  ApiResult<{ people: Official[]; bills: BillRow[] }>
> {
  const q = query.trim().slice(0, 80);
  const [people, bills] = await Promise.all([
    memberListImpl({ q, offset: 0 }),
    billListImpl({ q, offset: 0 }),
  ]);
  if (!people.ok) return people;
  if (!bills.ok) return bills;
  return ok({ people: people.data.results, bills: bills.data.results });
}

export async function searchStateImpl(input: {
  query: string;
  state: string | null;
}): Promise<ApiResult<{ people: Official[]; bills: BillRow[] }>> {
  const state = stateFromAbbrOrName(input.state);
  if (!state) return fail("bad_input", "OpenStates", "Save an address or pick a state before searching.");
  const [people, bills] = await Promise.all([
    statePeopleImpl({ state: state.abbr, q: input.query, page: 1 }),
    stateBillsImpl({ state: state.abbr, q: input.query, page: 1 }),
  ]);
  if (!people.ok) return people;
  if (!bills.ok) return bills;
  return ok({ people: people.data.results, bills: bills.data.results });
}

// Map heat: one openFEC call for every state's House + Senate candidate receipts this cycle.
// Same shape for every visitor, so it rides the in-isolate cache and the edge fallback cache.
export async function stateMoneyImpl(input: { cycle?: number }): Promise<ApiResult<StateMoney>> {
  const cycle = input.cycle ?? fecCycle();
  const key = `state-money:v1:${cycle}`;
  const memo = memGet<StateMoney>(key);
  if (memo) return ok(memo);
  const response = await fecPac("/candidates/totals/aggregates/", {
    election_year: cycle,
    aggregate_by: "office-state",
    per_page: 100,
  });
  if (!response.ok) {
    if (isTransientFec(response) || response.code === "missing_key") {
      const hit = await readFecCache<StateMoney>(key);
      if (hit?.data?.states?.length) {
        console.error(`[fec] ${new Date().toISOString()} kind=cache path=${key} ageMin=${Math.round((Date.now() - hit.at) / 60000)} after=${response.code}`);
        return ok({ ...hit.data, updatedAt: hit.at });
      }
    }
    return response;
  }
  const totals = new Map<string, number>();
  for (const row of arr(rec(response.data)?.results).map(rec)) {
    const state = (str(row?.state) ?? "").toUpperCase();
    const office = str(row?.office);
    const raised = num(row?.total_receipts);
    if (!stateFromAbbrOrName(state) || (office !== "H" && office !== "S") || raised == null || raised <= 0) continue;
    totals.set(state, (totals.get(state) ?? 0) + raised);
  }
  const data: StateMoney = {
    cycle,
    states: [...totals].map(([state, raised]) => ({ state, raised: Math.round(raised) })).sort((a, b) => b.raised - a.raised),
    updatedAt: null,
  };
  if (data.states.length) {
    memSet(key, data);
    await writeFecCache(key, data);
  }
  return ok(data);
}

// Money over time: one openFEC call for a candidate's totals in every two-year cycle on file.
export async function moneyHistoryImpl(input: { candidateId: string }): Promise<ApiResult<MoneyHistory>> {
  const { candidateId } = input;
  const key = `money-history:v1:${candidateId}`;
  const memo = memGet<MoneyHistory>(key);
  if (memo) return ok(memo);
  const response = await fecPac(`/candidate/${encodeURIComponent(candidateId)}/totals/`, {
    full_election: "false",
    sort: "-cycle",
    per_page: 30,
  });
  if (!response.ok) {
    if (isTransientFec(response) || response.code === "missing_key") {
      const hit = await readFecCache<MoneyHistory>(key);
      if (hit?.data?.cycles?.length) {
        console.error(`[fec] ${new Date().toISOString()} kind=cache path=${key} ageMin=${Math.round((Date.now() - hit.at) / 60000)} after=${response.code}`);
        return ok({ ...hit.data, updatedAt: hit.at });
      }
    }
    return response;
  }
  const byCycle = new Map<number, MoneyHistory["cycles"][number]>();
  for (const row of arr(rec(response.data)?.results).map(rec)) {
    // Rows without a cycle are whole-election roll-ups; keep only the two-year periods.
    const cycle = num(row?.cycle);
    if (cycle == null || byCycle.has(cycle)) continue;
    byCycle.set(cycle, {
      cycle,
      raised: num(row?.receipts),
      spent: num(row?.disbursements),
      cash: num(row?.last_cash_on_hand_end_period),
    });
  }
  const data: MoneyHistory = { candidateId, cycles: [...byCycle.values()].sort((a, b) => a.cycle - b.cycle), updatedAt: null };
  if (data.cycles.length) {
    memSet(key, data);
    await writeFecCache(key, data);
  }
  return ok(data);
}
