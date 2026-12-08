import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { FileText, Search } from "lucide-react";
import { Command } from "cmdk";
import { api, type Status } from "../api/client";
import { fmtInt } from "../utils/labels";
import { useDebounced, useTitle } from "../utils/hooks";
import { hierarchySwatch } from "../utils/colors";
import { TagPill } from "../components/bits";

const STARTERS = [
  { id: "22298006", name: "Myocardial infarction" },
  { id: "74400008", name: "Appendicitis" },
  { id: "44054006", name: "Diabetes mellitus type 2" },
  { id: "195967001", name: "Asthma" },
];

const QUESTIONS = [
  { text: "What are the direct parents of myocardial infarction?", q: "task=T1&x=22298006" },
  { text: "Is appendicitis a kind of clinical finding?", q: "task=T3&x=74400008&y=404684003" },
  { text: "What do myocardial infarction and asthma have in common?", q: "task=T6&x=22298006&y=195967001" },
];

function HeroSearch() {
  const [text, setText] = useState("");
  const q = useDebounced(text.trim(), 150);
  const navigate = useNavigate();
  const { data = [], isFetching } = useQuery({ queryKey: ["search", q, 7], queryFn: () => api.search(q, 7), enabled: q.length > 1 });
  const showList = q.length > 1;
  return (
    <Command shouldFilter={false} loop label="Search concepts" className="relative">
      <div className="flex h-12 items-center gap-3 rounded border border-ink-4 bg-surface px-3.5 focus-within:border-brand focus-within:outline focus-within:outline-2 focus-within:outline-brand/20">
        <Search size={18} className="shrink-0 text-ink-3" />
        <Command.Input
          value={text} onValueChange={setText} autoFocus aria-label="Search concepts"
          placeholder="Search by name, synonym or concept ID"
          className="h-full w-full bg-transparent text-md outline-none placeholder:text-ink-4"
        />
        {isFetching && <span className="h-1.5 w-1.5 animate-pulseline rounded-full bg-ink-3" aria-hidden />}
      </div>
      {showList && (
        <Command.List className="absolute left-0 right-0 top-[calc(100%+4px)] z-20 max-h-96 overflow-auto rounded border border-rule-strong bg-surface py-1 shadow-pop">
          {!isFetching && data.length === 0 && <Command.Empty className="px-3 py-4 text-sm text-ink-3">No concept matches “{q}”.</Command.Empty>}
          {data.map((h) => (
            <Command.Item key={h.id} value={h.id} onSelect={() => navigate(`/concept/${h.id}`)}
              className="flex cursor-pointer items-center justify-between gap-3 px-3.5 py-2">
              <span className="min-w-0">
                <span className="block truncate font-medium">{h.name}</span>
                <span className="mt-0.5 flex items-center gap-2 truncate text-xs text-ink-3"><TagPill tag={h.tag} />{h.hierarchy && h.hierarchy.id !== h.id ? `in ${h.hierarchy.name}` : ""}</span>
              </span>
              <span className="sctid shrink-0">{h.id}</span>
            </Command.Item>
          ))}
        </Command.List>
      )}
    </Command>
  );
}

export default function ExploreHome({ status }: { status: Status }) {
  useTitle("Explore concepts");
  const hierarchies = [...(status.hierarchies ?? [])].sort((a, b) => (b.size ?? 0) - (a.size ?? 0));
  const max = Math.max(1, ...hierarchies.map((h) => h.size ?? 0));
  return (
    <div className="pb-24">
      <section className="border-b border-rule bg-surface">
        <div className="mx-auto grid max-w-[1180px] gap-8 px-4 pb-9 pt-10 sm:px-6 lg:grid-cols-[minmax(0,1fr)_280px] lg:gap-14">
          <div className="max-w-[660px]">
            <h1 className="font-serif text-2xl font-semibold">Find a concept</h1>
            <p className="mt-2 text-ink-3">
              Search the International Edition by name, synonym or concept ID, then follow its IS_A links up to the root and down to its subtypes.
            </p>
            <div className="mt-5"><HeroSearch /></div>
            <p className="mt-3 text-sm text-ink-3">
              For example:{" "}
              {STARTERS.map((s, i) => (
                <span key={s.id}>{i > 0 && ", "}<Link to={`/concept/${s.id}`} className="text-brand underline decoration-brand-line hover:decoration-brand">{s.name}</Link></span>
              ))}
            </p>
          </div>
          <dl className="self-end border-l-[3px] border-brand pl-4 text-sm">
            <dt className="text-ink-3">Release</dt><dd className="font-medium">International Edition, 1 February 2026</dd>
            <dt className="mt-2.5 text-ink-3">View</dt><dd className="font-medium">International concepts only</dd>
            <dt className="mt-2.5 text-ink-3">Size</dt>
            <dd className="font-medium tnum">{fmtInt(status.concepts)} concepts, {fmtInt(status.edges)} IS_A links</dd>
          </dl>
        </div>
      </section>

      <div className="mx-auto mt-10 grid max-w-[1180px] gap-10 px-4 sm:px-6 lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-14">
        <section aria-labelledby="hier">
          <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2 border-b-2 border-ink pb-1.5">
            <h2 id="hier" className="font-semibold">Top-level hierarchies</h2>
            <span className="text-xs text-ink-3">concepts below each</span>
          </div>
          <table className="w-full text-[14.5px]">
            <tbody>
              {hierarchies.map((h) => (
                <tr key={h.id} className="group border-b border-rule">
                  <td className="py-2 pr-3">
                    <Link to={`/concept/${h.id}`} className="flex items-center gap-2.5 group-hover:text-brand group-hover:underline">
                      <span aria-hidden className="h-2.5 w-2.5 shrink-0" style={{ background: hierarchySwatch(h.name).bar }} />
                      {h.name}
                    </Link>
                  </td>
                  <td className="w-[38%] py-2 pr-3">
                    <span className="block h-1.5 bg-wash">
                      <span className="block h-full" style={{ width: `${Math.max(0.8, ((h.size ?? 0) / max) * 100)}%`, background: hierarchySwatch(h.name).bar }} />
                    </span>
                  </td>
                  <td className="w-20 py-2 text-right text-ink-3 tnum">{fmtInt(h.size)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <aside className="space-y-8">
          <section aria-labelledby="note-h" className="border border-rule bg-surface p-5">
            <h2 id="note-h" className="flex items-center gap-2 font-semibold"><FileText size={16} className="text-brand" />Start from a patient note</h2>
            <p className="mt-2 text-sm text-ink-3">
              Paste a clinical note and see which SNOMED CT concepts it mentions, where each one sits in the hierarchy, and where they meet.
              The note stays on this computer.
            </p>
            <Link to="/" className="btn-primary mt-4">Open the note reader</Link>
          </section>

          <section aria-labelledby="try">
            <h2 id="try" className="border-b-2 border-ink pb-1.5 font-semibold">Ask and verify</h2>
            <p className="mt-2 text-sm text-ink-3">Each claim in the model's answer is checked against the release.</p>
            <ul className="mt-2">
              {QUESTIONS.map((q) => (
                <li key={q.q} className="border-b border-rule py-2.5">
                  <Link to={`/ask?${q.q}`} className="text-[14.5px] text-brand underline decoration-brand-line hover:decoration-brand">{q.text}</Link>
                </li>
              ))}
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}
