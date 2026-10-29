import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { BillCard, Message, PersonCard, Skeletons } from "@/components/civic";
import { Shell } from "@/components/shell";
import { searchFederal, searchState } from "@/lib/civic/api";
import { STATES, parseBillQuery, type BillRow, type Official } from "@/lib/civic/model";
import { useLedger } from "@/lib/civic/store";

export const Route = createFileRoute("/search")({ component: SearchPage });

function SearchPage() {
  return (
    <Shell>
      <SearchBody />
    </Shell>
  );
}

function SearchBody() {
  const scope = useLedger((state) => state.scope);
  const place = useLedger((state) => state.place);
  const picked = useLedger((state) => state.picked);
  const setPicked = useLedger((state) => state.setPicked);
  const stateAbbr = picked ?? place?.stateAbbr ?? null;
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [people, setPeople] = useState<Official[]>([]);
  const [bills, setBills] = useState<BillRow[]>([]);
  const [tick, setTick] = useState(0);
  const request = useRef(0);
  const inflight = useRef(false);
  const queued = useRef<string | null>(null);

  useEffect(() => {
    const query = q.trim();
    setPeople([]);
    setBills([]);
    setError(null);
    if (query.length < 2) {
      setLoading(false);
      return;
    }
    setLoading(true);
    const handle = window.setTimeout(() => {
      void run(query);
    }, 300);
    return () => window.clearTimeout(handle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, scope, place, picked, tick]);

  async function run(query: string) {
    if (inflight.current) {
      queued.current = query;
      return;
    }
    const token = ++request.current;
    inflight.current = true;
    setLoading(true);
    setError(null);
    try {
      if (scope === "federal") {
        const result = await searchFederal({ data: { q: query } });
        if (token !== request.current) return;
        if (!result.ok) setError(result.message);
        else {
          setPeople(result.data.people);
          setBills(result.data.bills);
        }
      } else if (!stateAbbr) {
        if (token !== request.current) return;
        setPeople([]);
        setBills([]);
      } else {
        const result = await searchState({ data: { q: query, state: stateAbbr } });
        if (token !== request.current) return;
        if (!result.ok) setError(result.message);
        else {
          setPeople(result.data.people);
          setBills(result.data.bills);
        }
      }
    } catch (caught) {
      if (token === request.current) {
        setError(caught instanceof Error && caught.message ? caught.message : "Search could not be completed. Try again.");
      }
    } finally {
      inflight.current = false;
      setLoading(false);
      const next = queued.current;
      queued.current = null;
      if (next && next !== query) void run(next);
    }
  }

  const idle = q.trim().length < 2;

  return (
    <>
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Search</h1>
        <p className="mt-1 text-sm text-muted">
          {scope === "federal"
            ? "People and legislation in the current Congress."
            : "OpenStates people and bills for the selected state."}
        </p>
      </div>
      <label className="flex flex-col gap-1 text-sm text-muted">
        Search people and bills
        <input
          value={q}
          onChange={(event) => setQ(event.target.value)}
          placeholder="Name or a bill number, like HR 1"
          className="min-h-11 rounded-lg border border-line bg-surface px-3 text-sm text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bone"
        />
      </label>
      {scope === "state" && !stateAbbr ? (
        <label className="flex flex-col gap-1 text-sm text-muted">
          State
          <select
            value=""
            onChange={(event) => setPicked(event.target.value)}
            className="min-h-11 rounded-lg border border-line bg-surface px-2 text-sm text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bone"
          >
            <option value="">Choose a state</option>
            {STATES.map((state) => (
              <option key={state.abbr} value={state.abbr}>
                {state.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {scope === "state" && !stateAbbr && !idle ? (
        <Message title="Choose a state" body="State search needs a state. Pick one here, or on the map." />
      ) : null}
      {loading ? <Skeletons count={2} /> : null}
      {error ? (
        <div className="flex flex-col items-start gap-2">
          <Message tone="error" title="Search failed" body={error} />
          <button type="button" onClick={() => setTick((value) => value + 1)} className="min-h-11 rounded-lg border border-line px-4 text-sm">
            Retry
          </button>
        </div>
      ) : null}
      {!idle && !loading && !error ? (
        <>
          <section key={`people:${q.trim()}`} className="flex flex-col gap-2">
            <h2 className="text-xl font-semibold tracking-tight text-fg">People</h2>
            {people.length ? (
              people.map((person, index) => (
                <PersonCard key={person.id} person={person} index={index} count={people.length} />
              ))
            ) : (
              <p className="text-sm text-muted">No people matched.</p>
            )}
          </section>
          <section key={`bills:${q.trim()}`} className="flex flex-col gap-2">
            <h2 className="text-xl font-semibold tracking-tight text-fg">Legislation</h2>
            {bills.length ? (
              bills.map((bill, index) => (
                <BillCard key={bill.id} bill={bill} index={index} count={bills.length} />
              ))
            ) : (
              <p className="text-sm text-muted">
                {people.length > 0 && scope === "federal" && !parseBillQuery(q)
                  ? "No title on this page matched. Congress.gov has no keyword search — try a number like HR 1."
                  : "No legislation matched."}
              </p>
            )}
          </section>
          {people.length === 0 && bills.length === 0 ? (
            <div className="rounded-xl border border-line bg-surface px-4 py-4">
              <p className="text-sm leading-relaxed text-muted">Try a member's last name, or a bill number like HR 1.</p>
            </div>
          ) : null}
        </>
      ) : null}
    </>
  );
}
