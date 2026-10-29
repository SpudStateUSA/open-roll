import { createFileRoute, Link } from "@tanstack/react-router";
import { ChevronDown, ChevronRight, LocateFixed } from "lucide-react";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Field, Geography, Message, PersonCard, Skeletons, Updated, usePullToRefresh } from "@/components/civic";
import { Shell } from "@/components/shell";
import { UsMap } from "@/components/us-map";
import { federalRoster, resolvePlace, stateAtPoint, stateMoney } from "@/lib/civic/api";
import { cached } from "@/lib/civic/cache";
import { STATES, fecCycle, stateFromAbbrOrName, type Official, type PlaceInput, type ResolvedPlace, type StateMoney } from "@/lib/civic/model";
import { useLedger } from "@/lib/civic/store";

export const Route = createFileRoute("/")({ component: Home });

const EMPTY_INPUT: PlaceInput = {
  oneline: "",
  street: "",
  city: "",
  state: "",
  zip: "",
  lat: null,
  lng: null,
};

function Home() {
  return (
    <Shell>
      <HomeBody />
    </Shell>
  );
}

function HomeBody() {
  const ready = useLedger((state) => state.ready);
  const scope = useLedger((state) => state.scope);
  const place = useLedger((state) => state.place);
  const picked = useLedger((state) => state.picked);
  const setPlace = useLedger((state) => state.setPlace);
  const setPicked = useLedger((state) => state.setPicked);
  const clearSelection = useLedger((state) => state.clearSelection);
  const [form, setForm] = useState<PlaceInput>(EMPTY_INPUT);
  const [formError, setFormError] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [fetchedAt, setFetchedAt] = useState<number | null>(null);
  const [panelError, setPanelError] = useState<string | null>(null);
  const [senators, setSenators] = useState<Official[]>([]);
  const [representative, setRepresentative] = useState<Official | null>(null);
  const [house, setHouse] = useState<Official[]>([]);
  const [governor, setGovernor] = useState<Official | null>(null);
  const [legislators, setLegislators] = useState<Official[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [manual, setManual] = useState(false);
  const [heat, setHeat] = useState<StateMoney | null>(null);

  useEffect(() => {
    let cancelled = false;
    const cycle = fecCycle();
    void cached(`state-money:v1:${cycle}`, false, () => stateMoney({ data: { cycle } })).then((result) => {
      // The map works without heat; a failed lookup just leaves it unshaded.
      if (!cancelled && result.ok) setHeat(result.data);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    async function run() {
      setLoading(true);
      setPanelError(null);
      setNote(null);
      setSenators([]);
      setRepresentative(null);
      setHouse([]);
      setGovernor(null);
      setLegislators([]);
      const active = picked ?? place?.stateAbbr ?? null;
      const precise = place && place.stateAbbr === active ? place : null;
      if (!active) {
        setLoading(false);
        setFetchedAt(null);
        return;
      }
      const fresh = tick > 0;
      if (scope === "federal") {
        const district = precise && !precise.cdCrosses && precise.cd ? precise.cd : null;
        const result = await cached(`home:fed:v3:${active}:${district ?? "all"}`, fresh, () =>
          federalRoster({ data: { state: active, district, fresh } }),
        );
        if (cancelled) return;
        if (!result.ok) setPanelError(result.message);
        else {
          setSenators(result.data.senators);
          setRepresentative(result.data.representative);
          setHouse(result.data.house);
          setFetchedAt(result.fetchedAt);
          if (!result.data.senators.length && !result.data.house.length) {
            setNote("Congress.gov returned no current members for this state.");
          }
        }
      } else {
        const legislatorsOk = Boolean(precise) && !(precise?.slduCrosses || precise?.sldlCrosses);
        const result = await cached(`home:state:v3:${active}:${precise?.lat ?? "x"}:${precise?.lng ?? "x"}:${legislatorsOk}`, fresh, () =>
          stateAtPoint({
            data: {
              lat: legislatorsOk ? precise?.lat ?? null : null,
              lng: legislatorsOk ? precise?.lng ?? null : null,
              state: active,
              legislators: legislatorsOk,
            },
          }),
        );
        if (cancelled) return;
        if (!result.ok) setPanelError(result.message);
        else {
          setGovernor(result.data.governor);
          setLegislators(result.data.legislators);
          setNote(result.data.note);
          setFetchedAt(result.fetchedAt);
        }
      }
      setLoading(false);
    }
    void run();
    return () => {
      cancelled = true;
    };
  }, [ready, scope, place, picked, tick]);

  const hint = usePullToRefresh(() => setTick((value) => value + 1));

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setFormError(null);
    const result = await resolvePlace({
      data: { ...form, lat: null, lng: null },
    });
    setBusy(false);
    if (!result.ok) {
      setFormError(result.message);
      return;
    }
    setPlace(result.data);
    setTick(0);
  }

  function onLocate() {
    if (!navigator.geolocation) {
      setFormError("This browser has no location service.");
      return;
    }
    setLocating(true);
    setFormError(null);
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const result = await resolvePlace({
          data: {
            ...EMPTY_INPUT,
            lat: position.coords.latitude,
            lng: position.coords.longitude,
          },
        });
        setLocating(false);
        if (!result.ok) {
          setFormError(result.message);
          return;
        }
        setPlace(result.data);
        setForm(result.data.input);
        setTick(0);
      },
      (error) => {
        setLocating(false);
        setFormError(error.code === 1 ? "Location permission denied." : "Couldn't read your location.");
      },
      { enableHighAccuracy: false, timeout: 12000, maximumAge: 60000 },
    );
  }

  const active = picked;
  const precise = place && place.stateAbbr === active ? place : null;
  const activeName = stateFromAbbrOrName(active)?.name ?? active;

  return (
    <>
      {hint ? <p className="text-center text-xs text-muted">{hint}</p> : null}
      <h1 className="text-[28px] font-semibold leading-tight text-fg">Find your elected officials</h1>
      <UsMap
        heat={heat}
        selected={active}
        onSelect={(abbr) => {
          if (!abbr) clearSelection();
          else setPicked(abbr);
        }}
      />
      <form onSubmit={onSubmit} className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4">
        <h2 className="text-xl font-semibold tracking-tight">Search by address</h2>
        <Field
          label="Address"
          optional
          value={form.oneline}
          onChange={(oneline) => setForm({ ...form, oneline })}
          placeholder="123 Main St, Springfield, IL 62704"
          autoComplete="street-address"
        />
        <button
          type="button"
          aria-expanded={manual}
          onClick={() => setManual((open) => !open)}
          className="inline-flex min-h-11 items-center gap-1 self-start text-sm font-medium text-fg underline decoration-bone underline-offset-4"
        >
          {manual ? "Hide manual fields" : "Enter manually instead"}
          <ChevronDown className={`size-4 shrink-0 ${manual ? "rotate-180" : ""}`} aria-hidden="true" />
        </button>
        {manual ? (
          <div className="flex flex-col gap-3">
            <Field
              label="Street"
              optional
              value={form.street}
              onChange={(street) => setForm({ ...form, street })}
              autoComplete="address-line1"
            />
            <div className="grid grid-cols-2 gap-3">
              <Field label="City" optional value={form.city} onChange={(city) => setForm({ ...form, city })} autoComplete="address-level2" />
              <label className="flex flex-col gap-1 text-sm text-muted">
                State (optional)
                <select
                  value={form.state}
                  onChange={(event) => setForm({ ...form, state: event.target.value })}
                  autoComplete="address-level1"
                  className="min-h-11 rounded-lg border border-line bg-bg px-2 text-sm text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bone"
                >
                  <option value="">Select a state</option>
                  {STATES.map((state) => (
                    <option key={state.abbr} value={state.abbr}>
                      {state.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <Field
              label="ZIP"
              optional
              value={form.zip}
              onChange={(zip) => setForm({ ...form, zip })}
              placeholder="ZIP"
              inputMode="numeric"
              autoComplete="postal-code"
            />
          </div>
        ) : null}
        <p className="break-words text-sm leading-relaxed text-muted">
          A ZIP finds your senators. Add a street to pin your House district.
        </p>
        {formError ? <Message tone="error" title="Address lookup failed" body={formError} /> : null}
        <div className="grid grid-cols-2 gap-2">
          <button type="submit" disabled={busy} className="min-h-11 rounded-lg bg-bone text-sm font-semibold text-bone-ink disabled:opacity-50">
            {busy ? "Looking up…" : "Search"}
          </button>
          <button
            type="button"
            onClick={onLocate}
            disabled={locating}
            className="flex min-h-11 items-center justify-center gap-2 rounded-lg border border-line text-sm disabled:opacity-50"
          >
            <LocateFixed className="size-4" aria-hidden="true" />
            {locating ? "Locating…" : "Use location"}
          </button>
        </div>
      </form>

      {precise?.crossNote ? <Message title="Add a street" body={precise.crossNote} /> : null}
      {place && active && place.stateAbbr && place.stateAbbr !== active ? (
        <p className="text-sm text-muted">
          Showing {activeName}. Saved address is in {place.stateName ?? place.stateAbbr}.
        </p>
      ) : null}
      {precise ? (
        <>
          <p className="text-sm text-muted">{precise.queryLabel}</p>
          <Geography place={precise} />
        </>
      ) : null}

      <Updated at={fetchedAt} />
      {panelError ? (
        <div className="flex flex-col items-start gap-2">
          <Message tone="error" title="Couldn't load officials" body={panelError} />
          <button type="button" onClick={() => setTick((value) => value + 1)} className="min-h-11 rounded-lg border border-line px-4 text-sm">
            Retry
          </button>
        </div>
      ) : null}
      {loading ? <Skeletons /> : null}
      {!loading && !panelError ? (
        <Results
          scope={scope}
          active={active}
          activeName={activeName}
          precise={precise}
          senators={senators}
          representative={representative}
          house={house}
          governor={governor}
          legislators={legislators}
          note={note}
          panelError={panelError}
        />
      ) : null}
    </>
  );
}

function Results({
  scope,
  active,
  activeName,
  precise,
  senators,
  representative,
  house,
  governor,
  legislators,
  note,
  panelError,
}: {
  scope: string;
  active: string | null;
  activeName: string | null;
  precise: ResolvedPlace | null;
  senators: Official[];
  representative: Official | null;
  house: Official[];
  governor: Official | null;
  legislators: Official[];
  note: string | null;
  panelError: string | null;
}) {
  if (!active) return null;
  if (scope === "federal") {
    const pinned = Boolean(precise && !precise.cdCrosses && precise.cd);
    return (
      <div className="flex flex-col gap-3">
        <Section title="Senators">
          {panelError ? (
            <p className="text-sm text-muted">{panelError}</p>
          ) : senators.length ? (
            senators.map((person) => <PersonCard key={person.id} person={person} />)
          ) : (
            <p className="text-sm text-muted">No senators found.</p>
          )}
        </Section>
        <Section title={pinned ? "House" : `House · ${activeName ?? active}`}>
          {precise?.cdCrosses ? (
            <p className="text-sm text-muted">This ZIP crosses districts — add a street.</p>
          ) : panelError ? (
            <p className="text-sm text-muted">House lookup did not run.</p>
          ) : pinned && representative ? (
            <PersonCard person={representative} />
          ) : house.length ? (
            house.map((person) => <PersonCard key={person.id} person={person} />)
          ) : (
            <p className="text-sm text-muted">No House members found.</p>
          )}
        </Section>
        {!pinned && !precise?.cdCrosses ? (
          <p className="text-sm text-muted">Whole House delegation. Add a street to pin one district.</p>
        ) : null}
        {note ? <p className="text-sm text-muted">{note}</p> : null}
      </div>
    );
  }
  const upper = legislators.filter((person) => /senator|senate|\bupper\b/i.test(person.office));
  const lower = legislators.filter((person) => !upper.includes(person));
  const crossed = Boolean(precise && (precise.slduCrosses || precise.sldlCrosses));
  return (
    <div className="flex flex-col gap-3">
      <Section title="Governor">
        {governor ? (
          <PersonCard person={governor} />
        ) : (
          <p className="text-sm text-muted">No governor record in OpenStates for {activeName ?? "this state"}.</p>
        )}
      </Section>
      {!precise ? (
        <Message
          title="State legislators"
          body={`Add a street in ${activeName ?? "this state"} to pin your state senator and representative.`}
        />
      ) : crossed ? (
        <Message title="State legislators" body="This ZIP crosses districts — add a street." />
      ) : (
        <>
          <Section title="State senate">
            {upper.length ? (
              upper.map((person) => <PersonCard key={person.id} person={person} />)
            ) : (
              <p className="text-sm text-muted">{note ?? "No state senator found."}</p>
            )}
          </Section>
          <Section title="State house">
            {lower.length ? (
              lower.map((person) => <PersonCard key={person.id} person={person} />)
            ) : (
              <p className="text-sm text-muted">No state representative found.</p>
            )}
          </Section>
        </>
      )}
      <Link
        to="/members"
        viewTransition
        className="row-hover flex min-h-16 items-center gap-3 rounded-xl border border-line bg-surface px-3 py-3 text-sm font-semibold"
      >
        <span className="min-w-0 flex-1">Browse {activeName ?? active} legislators</span>
        <ChevronRight className="size-4 shrink-0 text-faint" aria-hidden="true" />
      </Link>
      <Link
        to="/bills"
        viewTransition
        className="row-hover flex min-h-16 items-center gap-3 rounded-xl border border-line bg-surface px-3 py-3 text-sm font-semibold"
      >
        <span className="min-w-0 flex-1">Browse {activeName ?? active} bills</span>
        <ChevronRight className="size-4 shrink-0 text-faint" aria-hidden="true" />
      </Link>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-lg font-semibold tracking-tight text-fg">{title}</h2>
      {children}
    </section>
  );
}
