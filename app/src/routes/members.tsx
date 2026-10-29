import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Message, PersonCard, SelectField, Skeletons, Updated, usePullToRefresh } from "@/components/civic";
import { Shell } from "@/components/shell";
import { memberList, statePeople } from "@/lib/civic/api";
import { cached } from "@/lib/civic/cache";
import { PAGE_SIZE, STATES, type Official } from "@/lib/civic/model";
import { useLedger } from "@/lib/civic/store";

export const Route = createFileRoute("/members")({ component: MembersPage });

function MembersPage() {
  return (
    <Shell>
      <MembersBody />
    </Shell>
  );
}

function MembersBody() {
  const ready = useLedger((state) => state.ready);
  const scope = useLedger((state) => state.scope);
  const picked = useLedger((state) => state.picked);
  const placeState = useLedger((state) => state.place?.stateAbbr ?? null);
  const setPicked = useLedger((state) => state.setPicked);
  const clearSelection = useLedger((state) => state.clearSelection);
  const stateAbbr = picked ?? placeState ?? "";
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [chamber, setChamber] = useState("");
  const [party, setParty] = useState("");
  const [district, setDistrict] = useState("");
  const [sort, setSort] = useState("name");
  const [offset, setOffset] = useState(0);
  const [page, setPage] = useState(1);
  const [results, setResults] = useState<Official[]>([]);
  const [total, setTotal] = useState(0);
  const [maxPage, setMaxPage] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [fetchedAt, setFetchedAt] = useState<number | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const id = window.setTimeout(() => setQuery(q.trim()), 250);
    return () => window.clearTimeout(id);
  }, [q]);

  useEffect(() => {
    setOffset(0);
    setPage(1);
  }, [scope, query, chamber, party, stateAbbr, district, sort]);

  useEffect(() => {
    if (!ready || scope === "local") return;
    let cancelled = false;
    async function run() {
      setLoading(true);
      setError(null);
      const fresh = tick > 0;
      if (scope === "federal") {
        const key = `members:fed:${query}:${chamber}:${party}:${stateAbbr}:${sort}:${offset}`;
        const result = await cached(key, fresh, () =>
          memberList({ data: { q: query, chamber, party, state: stateAbbr, sort, offset, fresh } }),
        );
        if (cancelled) return;
        if (!result.ok) setError(result.message);
        else {
          setResults(result.data.results);
          setTotal(result.data.total);
          setFetchedAt(result.fetchedAt);
        }
      } else {
        if (!stateAbbr) {
          setResults([]);
          setLoading(false);
          setError(null);
          return;
        }
        const key = `members:st:${stateAbbr}:${query}:${chamber}:${party}:${district}:${page}`;
        const result = await cached(key, fresh, () =>
          statePeople({ data: { state: stateAbbr, q: query, chamber, party, district, page } }),
        );
        if (cancelled) return;
        if (!result.ok) setError(result.message);
        else {
          setResults(result.data.results);
          setMaxPage(result.data.maxPage);
          setFetchedAt(result.fetchedAt);
        }
      }
      setLoading(false);
    }
    void run();
    return () => {
      cancelled = true;
    };
  }, [ready, scope, query, chamber, party, stateAbbr, district, sort, offset, page, tick]);

  const hint = usePullToRefresh(() => setTick((value) => value + 1));
  const filtered = Boolean(q || chamber || party || stateAbbr || district || sort !== "name");

  function clearFilters() {
    setQ("");
    setQuery("");
    setChamber("");
    setParty("");
    setDistrict("");
    setSort("name");
    clearSelection();
  }

  return (
    <>
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Members</h1>
        <p className="mt-1 text-sm text-muted">
          {scope === "federal"
            ? "Members of the current House and Senate."
            : "Legislators in the selected state."}
        </p>
      </div>
      {hint ? <p className="text-center text-xs text-muted">{hint}</p> : null}
      <div className="flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-xs text-muted">
            Search
            <input
              value={q}
              onChange={(event) => setQ(event.target.value)}
              placeholder="Name"
              className="min-h-11 rounded-lg border border-line bg-surface px-3 text-sm text-fg"
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <SelectField label="Chamber" value={chamber} onChange={setChamber}>
              <option value="">All</option>
              {scope === "federal" ? (
                <>
                  <option value="senate">Senate</option>
                  <option value="house">House</option>
                </>
              ) : (
                <>
                  <option value="upper">Upper</option>
                  <option value="lower">Lower</option>
                </>
              )}
            </SelectField>
            <SelectField label="Party" value={party} onChange={setParty}>
              <option value="">All</option>
              <option value="D">Democratic</option>
              <option value="R">Republican</option>
              <option value="I">Independent</option>
            </SelectField>
            <SelectField
              label="State"
              value={stateAbbr}
              onChange={(value) => {
                if (!value) clearSelection();
                else setPicked(value);
              }}
            >
              <option value="">{scope === "federal" ? "All states" : "Choose"}</option>
              {STATES.map((state) => (
                <option key={state.abbr} value={state.abbr}>
                  {state.name}
                </option>
              ))}
            </SelectField>
            {scope === "federal" ? (
              <SelectField label="Sort" value={sort} onChange={setSort}>
                <option value="name">Name</option>
                <option value="state">State</option>
              </SelectField>
            ) : (
              <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs text-muted">
                District
                <input
                  value={district}
                  onChange={(event) => setDistrict(event.target.value)}
                  className="min-h-11 rounded-lg border border-line bg-bg px-3 text-sm text-fg"
                />
              </label>
            )}
          </div>
          {filtered ? (
            <button type="button" onClick={clearFilters} className="min-h-11 self-start rounded-lg border border-line px-4 text-sm">
              Clear filters
            </button>
          ) : null}
        </div>
      <Updated at={fetchedAt} />
      {loading ? <Skeletons /> : null}
      {!loading && error ? (
        <div className="flex flex-col items-start gap-2">
          <Message tone="error" title="Members failed" body={error} />
          <button type="button" onClick={() => setTick((value) => value + 1)} className="min-h-11 rounded-lg border border-line px-4 text-sm">
            Retry
          </button>
        </div>
      ) : null}
      {scope === "state" && !stateAbbr && !loading ? (
        <Message title="Pick a state" body="Choose a state to see its legislators." />
      ) : null}
      {!loading && !error && (scope === "federal" || stateAbbr) ? (
        results.length ? (
          <div
            key={[scope, query, chamber, party, stateAbbr, district, sort, offset, page].join("|")}
            className="flex flex-col gap-2"
          >
            {results.map((person, index) => (
              <PersonCard key={person.id} person={person} index={index} count={results.length} />
            ))}
          </div>
        ) : (
          <div className="flex flex-col items-start gap-2">
            <Message
              title="No legislators"
              body={
                scope === "state" && !query && !party && !district && !chamber
                  ? "OpenStates returned no legislators for this state."
                  : "Nothing in this feed matched those filters."
              }
            />
            {scope === "state" && !query && !party && !district && !chamber ? (
              <button
                type="button"
                onClick={() => setTick((value) => value + 1)}
                className="min-h-11 rounded-lg border border-line px-4 text-sm"
              >
                Retry
              </button>
            ) : null}
          </div>
        )
      ) : null}
      {scope === "federal" && !loading && !error ? (
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            className="min-h-11 rounded-lg border border-line px-4 text-sm disabled:opacity-40"
            disabled={offset === 0}
            onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
          >
            Previous
          </button>
          <span className="text-xs tabular-nums text-muted">
            {total ? `${offset + 1}–${Math.min(offset + PAGE_SIZE, total)} of ${total}` : ""}
          </span>
          <button
            type="button"
            className="min-h-11 rounded-lg border border-line px-4 text-sm disabled:opacity-40"
            disabled={offset + PAGE_SIZE >= total}
            onClick={() => setOffset(offset + PAGE_SIZE)}
          >
            Next
          </button>
        </div>
      ) : null}
      {scope === "state" && !loading && !error && stateAbbr ? (
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            className="min-h-11 rounded-lg border border-line px-4 text-sm disabled:opacity-40"
            disabled={page <= 1}
            onClick={() => setPage(page - 1)}
          >
            Previous
          </button>
          <span className="text-xs tabular-nums text-muted">
            Page {page} of {maxPage}
          </span>
          <button
            type="button"
            className="min-h-11 rounded-lg border border-line px-4 text-sm disabled:opacity-40"
            disabled={page >= maxPage}
            onClick={() => setPage(page + 1)}
          >
            Next
          </button>
        </div>
      ) : null}
    </>
  );
}

