import { useEffect, useState } from "react";
import { NavLink, Route, Routes, useLocation } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { api } from "./api/client";
import CommandSearch from "./components/CommandSearch";
import { ErrorNote } from "./components/bits";
import ExploreHome from "./pages/ExploreHome";
import ConceptPage from "./pages/ConceptPage";
import AskPage from "./pages/AskPage";
import ResultsPage from "./pages/ResultsPage";
import NotePage from "./pages/NotePage";

const NAV = [
  { to: "/", label: "Patient note", end: true, match: (p: string) => p === "/" || p.startsWith("/note") },
  { to: "/explore", label: "Explore concepts", end: false, match: (p: string) => p.startsWith("/explore") || p.startsWith("/concept") },
  { to: "/ask", label: "Ask and verify", end: true, match: (p: string) => p.startsWith("/ask") },
  { to: "/results", label: "Results", end: true, match: (p: string) => p.startsWith("/results") },
];

function Loading({ seconds }: { seconds: number }) {
  return (
    <div className="grid min-h-[70vh] place-items-center px-4">
      <div className="w-full max-w-md">
        <div className="font-serif text-xl font-semibold">Loading SNOMED CT</div>
        <p className="mt-1 text-ink-3">
          Reading 351,751 concepts and 574,430 IS_A links from snomed.db into memory. This takes about 40 seconds, once per start.
        </p>
        <div className="mt-5 h-1.5 overflow-hidden bg-wash">
          <div className="h-full bg-brand transition-[width] duration-1000 ease-out" style={{ width: `${Math.min(95, (seconds / 45) * 100)}%` }} />
        </div>
        <div className="mt-2 text-xs text-ink-3 tnum">{seconds} s</div>
      </div>
    </div>
  );
}

export default function App() {
  const [searchOpen, setSearchOpen] = useState(false);
  const { pathname } = useLocation();
  const status = useQuery({
    queryKey: ["status"], queryFn: api.status, staleTime: 0,
    refetchInterval: (q) => (q.state.data?.ready || q.state.data?.error ? false : 1000),
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && (e.target.isContentEditable || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName));
      if ((e.key === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && !typing)) {
        e.preventDefault();
        setSearchOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);

  const s = status.data;
  return (
    <div className="min-h-screen">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded focus:bg-surface focus:px-3 focus:py-2">Skip to content</a>
      <header className="sticky top-0 z-30 border-b border-rule-strong bg-surface">
        <div className="mx-auto flex h-[52px] max-w-[1440px] items-stretch gap-4 px-4 sm:gap-8 sm:px-6">
          <NavLink to="/" className="flex shrink-0 items-baseline gap-1.5 self-center rounded-sm" aria-label="SNOMED CT Explorer, home">
            <span className="text-[15px] font-bold tracking-tight text-brand">SNOMED CT</span>
            <span className="hidden text-[15px] text-ink-2 md:inline">Explorer</span>
          </NavLink>
          <nav className="flex min-w-0 items-stretch overflow-x-auto" aria-label="Main">
            {NAV.map((n) => {
              const on = n.match(pathname);
              return (
                <NavLink key={n.to} to={n.to} end={n.end} aria-current={on ? "page" : undefined}
                  className={`-mb-px flex items-center whitespace-nowrap border-b-[3px] px-3 text-sm transition-colors ${on ? "border-brand font-semibold text-ink" : "border-transparent text-ink-3 hover:text-ink"}`}>
                  {n.label}
                </NavLink>
              );
            })}
          </nav>
          <button
            type="button" onClick={() => setSearchOpen(true)} disabled={!s?.ready}
            className="ml-auto flex h-8 shrink-0 items-center gap-2 self-center rounded border border-rule-strong bg-paper px-2.5 text-sm text-ink-3 hover:border-ink-3 hover:text-ink disabled:opacity-50 sm:w-60"
            aria-label="Search concepts"
          >
            <Search size={14} />
            <span className="hidden sm:inline">Search concepts</span>
            <kbd className="ml-auto hidden font-sans text-[11px] text-ink-4 sm:inline">Ctrl K</kbd>
          </button>
        </div>
      </header>

      <main id="main">
        {status.isError && (
          <div className="mx-auto max-w-xl px-4 py-16">
            <ErrorNote title="The server is not answering." detail="Start it with: python -m webapp.server" />
          </div>
        )}
        {s?.error && (
          <div className="mx-auto max-w-xl px-4 py-16"><ErrorNote title="The database could not be loaded." detail={s.error} /></div>
        )}
        {s && !s.ready && !s.error && <Loading seconds={s.loading_seconds} />}
        {s?.ready && (
          <Routes>
            <Route path="/" element={<NotePage status={s} />} />
            <Route path="/explore" element={<ExploreHome status={s} />} />
            <Route path="/concept/:id" element={<ConceptPage />} />
            <Route path="/note" element={<NotePage status={s} />} />
            <Route path="/ask" element={<AskPage status={s} />} />
            <Route path="/results" element={<ResultsPage />} />
            <Route path="*" element={<div className="mx-auto max-w-xl px-4 py-16"><ErrorNote title="This page does not exist." detail="Use the menu above." /></div>} />
          </Routes>
        )}
      </main>
      {s?.ready && (
        <footer className="mt-16 border-t border-rule">
          <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-5 text-xs text-ink-3 sm:px-6">
            <span>Data: {s.release}, International concepts only. Runs locally on this computer.</span>
            <span>NSU CSE499 capstone project</span>
          </div>
        </footer>
      )}
      {s?.ready && <CommandSearch open={searchOpen} onOpenChange={setSearchOpen} />}
    </div>
  );
}
