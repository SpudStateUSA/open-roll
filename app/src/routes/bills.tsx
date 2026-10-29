import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { BillCard, Message, SelectField, Skeletons, Updated, usePullToRefresh } from "@/components/civic";
import { Shell } from "@/components/shell";
import { billList, stateBills } from "@/lib/civic/api";
import { cached } from "@/lib/civic/cache";
import { STATES, type BillRow } from "@/lib/civic/model";
import { useLedger } from "@/lib/civic/store";

export const Route = createFileRoute("/bills")({ component: BillsPage });

function BillsPage() {
  return (
    <Shell>
      <BillsBody />
    </Shell>
  );
}

function BillsBody() {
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
  const [status, setStatus] = useState("");
  const [party, setParty] = useState("");
  const [session, setSession] = useState("");
  const [sessions, setSessions] = useState<string[]>([]);
  const [offset, setOffset] = useState(0);
  const [page, setPage] = useState(1);
  const [maxPage, setMaxPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [results, setResults] = useState<BillRow[]>([]);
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
  }, [scope, query, chamber, status, party, session, stateAbbr]);

  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    async function run() {
      setLoading(true);
      setError(null);
      const fresh = tick > 0;
      if (scope === "federal") {
        const result = await cached(`bills:fed:v2:${query}:${chamber}:${status}:${party}:${offset}`, fresh, () =>
          billList({ data: { q: query, chamber, status, party, offset, fresh } }),
        );
        if (cancelled) return;
        if (!result.ok) setError(result.message);
        else {
          setResults(result.data.results);
          setHasMore(result.data.hasMore);
          setFetchedAt(result.fetchedAt);
        }
      } else if (!stateAbbr) {
        setResults([]);
      } else {
        const result = await cached(`bills:st:v2:${stateAbbr}:${query}:${chamber}:${session}:${page}`, fresh, () =>
          stateBills({ data: { state: stateAbbr, q: query, chamber, session, page } }),
        );
        if (cancelled) return;
        if (!result.ok) setError(result.message);
        else {
          setResults(result.data.results);
          setMaxPage(result.data.maxPage);
          setSessions(result.data.sessions);
          setFetchedAt(result.fetchedAt);
        }
      }
      setLoading(false);
    }
    void run();
    return () => {
      cancelled = true;
    };
  }, [ready, scope, query, chamber, status, party, session, stateAbbr, offset, page, tick]);

  const hint = usePullToRefresh(() => setTick((value) => value + 1));

  return (
    <>
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Bills</h1>
        <p className="mt-1 text-sm text-muted">
          {scope === "federal"
            ? "Bills in the current Congress."
            : "Bills in the selected state."}
        </p>
      </div>
      {hint ? <p className="text-center text-xs text-muted">{hint}</p> : null}
      <label className="flex flex-col gap-1 text-xs text-muted">
        Search
        <input
          value={q}
          onChange={(event) => setQ(event.target.value)}
          placeholder={scope === "federal" ? "HR 1 or a title word" : "Keyword"}
          className="min-h-11 rounded-lg border border-line bg-surface px-3 text-sm text-fg"
        />
      </label>
      <div className="flex flex-wrap gap-2">
        <SelectField label="Chamber" value={chamber} onChange={setChamber}>
          <option value="">All</option>
          {scope === "federal" ? (
            <>
              <option value="house">House origin</option>
              <option value="senate">Senate origin</option>
            </>
          ) : (
            <>
              <option value="upper">Upper</option>
              <option value="lower">Lower</option>
            </>
          )}
        </SelectField>
        {scope === "federal" ? (
          <>
            <SelectField label="Status" value={status} onChange={setStatus}>
              <option value="">Any</option>
              <option value="introduced">Introduced</option>
              <option value="committee">Committee</option>
              <option value="passed">Passed one chamber</option>
              <option value="law">Became law</option>
            </SelectField>
            <SelectField label="Party" value={party} onChange={setParty}>
              <option value="">Any</option>
              <option value="D">Democratic</option>
              <option value="R">Republican</option>
              <option value="I">Independent</option>
            </SelectField>
          </>
        ) : (
          <>
            <SelectField
              label="State"
              value={stateAbbr}
              onChange={(value) => {
                if (!value) clearSelection();
                else setPicked(value);
              }}
            >
              <option value="">Choose</option>
              {STATES.map((state) => (
                <option key={state.abbr} value={state.abbr}>
                  {state.name}
                </option>
              ))}
            </SelectField>
            <SelectField label="Session" value={session} onChange={setSession}>
              <option value="">Latest</option>
              {sessions.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </SelectField>
          </>
        )}
      </div>
      {q || chamber || status || party || session || stateAbbr ? (
        <button
          type="button"
          onClick={() => {
            setQ("");
            setQuery("");
            setChamber("");
            setStatus("");
            setParty("");
            setSession("");
            clearSelection();
          }}
          className="min-h-11 self-start rounded-lg border border-line px-4 text-sm"
        >
          Clear filters
        </button>
      ) : null}
      <Updated at={fetchedAt} />
      {scope === "state" && !stateAbbr ? <Message title="Pick a state" body="Choose a state to see its bills." /> : null}
      {loading ? <Skeletons /> : null}
      {!loading && error ? (
        <div className="flex flex-col items-start gap-2">
          <Message tone="error" title="Bills failed" body={error} />
          <button type="button" onClick={() => setTick((value) => value + 1)} className="min-h-11 rounded-lg border border-line px-4 text-sm">
            Retry
          </button>
        </div>
      ) : null}
      {!loading && !error && (scope === "federal" || stateAbbr) && results.length === 0 ? (
        <Message title="No bills" body={q ? "No match in this page of the feed." : "The feed returned no bills."} />
      ) : null}
      {!loading && !error ? (
        <div
          key={[scope, query, chamber, status, party, session, stateAbbr, offset, page].join("|")}
          className="flex flex-col gap-2"
        >
          {results.map((bill, index) => (
            <BillCard key={bill.id} bill={bill} index={index} count={results.length} />
          ))}
        </div>
      ) : null}
      {scope === "federal" && !error ? (
        <div className="flex items-center justify-between">
          <button
            type="button"
            className="min-h-11 rounded-lg border border-line px-4 text-sm disabled:opacity-40"
            disabled={offset === 0}
            onClick={() => setOffset(Math.max(0, offset - 50))}
          >
            Previous
          </button>
          <button
            type="button"
            className="min-h-11 rounded-lg border border-line px-4 text-sm disabled:opacity-40"
            disabled={!hasMore}
            onClick={() => setOffset(offset + 50)}
          >
            Next
          </button>
        </div>
      ) : null}
      {scope === "state" && stateAbbr && !error ? (
        <div className="flex items-center justify-between">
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
