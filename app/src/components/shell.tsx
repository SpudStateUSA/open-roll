import { Link, useRouterState } from "@tanstack/react-router";
import { House, Landmark, Moon, ScrollText, Search, Sun, Users, type LucideIcon } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { ATTRIBUTION, stateFromAbbrOrName, type Scope } from "@/lib/civic/model";
import { useLedger } from "@/lib/civic/store";
import { cn } from "@/lib/cn";

const NAV: { to: "/" | "/members" | "/bills" | "/money" | "/search"; label: string; icon: LucideIcon }[] = [
  { to: "/", label: "Home", icon: House },
  { to: "/members", label: "Members", icon: Users },
  { to: "/bills", label: "Bills", icon: ScrollText },
  { to: "/money", label: "Money", icon: Landmark },
  { to: "/search", label: "Search", icon: Search },
];

const LEVELS: { id: Scope; label: string }[] = [
  { id: "federal", label: "Federal" },
  { id: "state", label: "State" },
];

export function Shell({ children }: { children: ReactNode }) {
  const hydrate = useLedger((state) => state.hydrate);
  const ready = useLedger((state) => state.ready);
  const pathname = useRouterState({ select: (state) => state.location.pathname });

  useEffect(() => {
    hydrate();
  }, [hydrate]);

  return (
    <>
      <div className="min-h-dvh bg-bg text-fg">
        <aside className="fixed inset-y-0 left-0 z-20 hidden w-60 flex-col border-r border-line px-4 py-6 md:flex">
          <Wordmark />
          <nav className="mt-12 flex flex-col gap-1" aria-label="Primary">
            {NAV.map((item) => (
              <RailLink key={item.to} item={item} active={pathname === item.to} />
            ))}
          </nav>
        </aside>
        <div className="md:pl-60">
          <header className="sticky top-0 z-40 border-b border-line bg-bg/95 px-4 py-3 backdrop-blur">
            <div className="mx-auto flex max-w-[960px] flex-col gap-3">
              <div className="md:hidden">
                <Wordmark />
              </div>
              {ready ? (
                <ScopeToggle />
              ) : (
                <div className="flex items-center gap-3">
                  <div className="h-11 min-w-0 flex-1 rounded-xl bg-surface" />
                  <ThemeToggle />
                </div>
              )}
              {ready ? <SelectionChip /> : null}
            </div>
          </header>
          <main className="mx-auto flex w-full max-w-[960px] flex-col gap-4 px-4 pt-4 pb-28 md:pb-12">
            {children}
            <footer className="mt-6 flex flex-col gap-3">
              <p className="text-base leading-relaxed text-fg">{ATTRIBUTION}</p>
              <a
                href="https://x.com/SpudStateUSA"
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-11 items-center gap-2 self-start text-base text-fg"
              >
                <img src="/spud.png" alt="" width={32} height={32} className="size-8" />
                Made by @SpudStateUSA on X
              </a>
            </footer>
          </main>
        </div>
        <nav
          className="nav-safe fixed inset-x-0 bottom-0 z-40 border-t border-line bg-bg/95 backdrop-blur md:hidden"
          aria-label="Primary"
        >
          <div className="grid grid-cols-5">
            {NAV.map((item) => (
              <TabLink key={item.to} item={item} active={pathname === item.to} />
            ))}
          </div>
        </nav>
      </div>
    </>
  );
}

function ThemeToggle() {
  const [theme, setTheme] = useState<"dark" | "light">("dark");

  useEffect(() => {
    setTheme(document.documentElement.dataset.theme === "light" ? "light" : "dark");
  }, []);

  function choose(next: "dark" | "light") {
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem("civic-ledger:theme", next);
    } catch {
      /* ignore */
    }
    setTheme(next);
  }

  const dark = theme === "dark";
  return (
    <button
      type="button"
      onClick={() => choose(dark ? "light" : "dark")}
      aria-pressed={dark}
      aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
      className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl bg-surface text-fg"
    >
      {dark ? <Sun className="size-4" aria-hidden="true" /> : <Moon className="size-4" aria-hidden="true" />}
    </button>
  );
}

function Wordmark() {
  return (
    <div className="flex items-center gap-2.5">
      <svg viewBox="0 0 32 32" className="wordmark-mark size-8 shrink-0" aria-hidden="true">
        <rect width="32" height="32" rx="7" />
        <g>
          <path fillRule="evenodd" d="M9.2 6.2c-3.5 0-5.7 3.1-5.7 9.8s2.2 9.8 5.7 9.8 5.7-3.1 5.7-9.8-2.2-9.8-5.7-9.8zm0 4c1.3 0 2.1 1.9 2.1 5.8s-.8 5.8-2.1 5.8-2.1-1.9-2.1-5.8.8-5.8 2.1-5.8z" />
          <path fillRule="evenodd" d="M16.6 6.2h5.1c3.2 0 5.4 2 5.4 4.9 0 2.3-1.3 4-3.3 4.6l3.6 9.9h-4.1l-3.1-9.1h-.6v9.1h-3V6.2h0zm3 3.1v4.6h1.6c1.3 0 2.1-.8 2.1-2.3s-.8-2.3-2.1-2.3h-1.6z" />
        </g>
      </svg>
      <span className="text-2xl leading-none font-black tracking-tight">
        <span className="text-bone">Open</span>
        <span className="wordmark-gold"> Roll</span>
      </span>
    </div>
  );
}

function SelectionChip() {
  const picked = useLedger((state) => state.picked);
  const place = useLedger((state) => state.place);
  const clearSelection = useLedger((state) => state.clearSelection);
  const abbr = picked ?? place?.stateAbbr ?? null;
  if (!abbr) return null;
  const name = stateFromAbbrOrName(abbr)?.name ?? abbr;
  return (
    <button
      type="button"
      onClick={() => clearSelection()}
      className="inline-flex min-h-11 w-fit items-center gap-2 rounded-full border border-line px-3 text-sm"
    >
      {name}
      <span aria-hidden="true">×</span>
      <span className="sr-only">Clear selected state</span>
    </button>
  );
}

function ScopeToggle() {
  const scope = useLedger((state) => state.scope);
  const setScope = useLedger((state) => state.setScope);
  return (
    <div className="flex flex-col gap-1">
      <p id="level-label" className="sr-only">
        Government level
      </p>
      <div className="flex items-center gap-3">
        <div className="relative isolate min-w-0 flex-1 overflow-hidden rounded-xl bg-surface" style={{ contain: "paint" }}>
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-1 bottom-1 left-1 w-[calc(50%-0.375rem)] rounded-lg bg-bone transition-transform duration-150 ease-out motion-reduce:transition-none"
          style={{ transform: scope === "state" ? "translateX(calc(100% + 0.25rem))" : "translateX(0)" }}
        />
        <div className="relative z-10 grid grid-cols-2" role="radiogroup" aria-labelledby="level-label">
          {LEVELS.map((level) => {
            const active = scope === level.id;
            return (
              <button
                key={level.id}
                type="button"
                role="radio"
                aria-checked={active}
                className={cn(
                  "relative z-10 h-11 rounded-lg text-sm font-semibold transition-colors duration-150 motion-reduce:transition-none",
                  active ? "text-bone-ink" : "text-muted",
                )}
                onClick={() => setScope(level.id)}
              >
                {level.label}
              </button>
            );
          })}
        </div>
        </div>
        <ThemeToggle />
      </div>
    </div>
  );
}

function RailLink({
  item,
  active,
}: {
  item: (typeof NAV)[number];
  active: boolean;
}) {
  const Icon = item.icon;
  return (
    <Link
      to={item.to}
      viewTransition
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm",
        active ? "bg-surface text-fg" : "text-muted",
      )}
    >
      <Icon className="size-4" strokeWidth={1.75} aria-hidden="true" />
      {item.label}
    </Link>
  );
}

function TabLink({ item, active }: { item: (typeof NAV)[number]; active: boolean }) {
  const Icon = item.icon;
  return (
    <Link
      to={item.to}
      viewTransition
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex min-h-11 flex-col items-center justify-center gap-1 border-t-2 px-1 py-2 text-xs",
        active ? "border-bone bg-surface font-semibold text-fg" : "border-transparent text-muted",
      )}
    >
      <Icon className="size-5" strokeWidth={1.75} aria-hidden="true" />
      {item.label}
    </Link>
  );
}
