// The home page: read a patient note, find the SNOMED CT concepts it mentions, open any of them,
// and see where they sit in the hierarchy. Matching runs on the server on this computer; the note is
// kept in memory only (utils/noteStore) so it survives opening a concept and coming back.
import { Fragment, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Eraser, PencilLine, Search } from "lucide-react";
import { api, ApiError, type NoteAnalysis, type NoteFound, type NoteMention, type Status } from "../api/client";
import HierarchyGraph, { type GraphEdge, type GraphNode } from "../components/HierarchyGraph";
import { ErrorNote, Skeleton } from "../components/bits";
import { FAMILY_LABEL, FAMILY_ORDER, family, familySwatch } from "../utils/colors";
import { fmtInt } from "../utils/labels";
import { useTitle } from "../utils/hooks";
import { noteStore } from "../utils/noteStore";

const SAMPLE = `58-year-old man presenting with central chest pain radiating to the left arm for two hours, with nausea and sweating.

History of hypertension and type 2 diabetes mellitus. Ex-smoker. Family history of myocardial infarction. Denies shortness of breath. No fever.

On examination: BP 158/94, pulse 102. Lungs clear. ECG shows ST segment elevation in the anterior leads.

Assessment: acute myocardial infarction.
Plan: aspirin, clopidogrel and atorvastatin. Refer for coronary angiography.`;

const GRAPH_LIMIT = 25;

const CONTEXT_TEXT: Record<string, string> = {
  negated: "said to be absent", history: "past history", family: "family history", mixed: "mentioned more than one way",
};

function famOf(c: { tag: string | null; hierarchy: { name: string } | null }) {
  const f = family(c.tag);
  return f === "other" ? family(c.hierarchy?.name) : f;
}

const typeWord = (tag: string | null) => (tag ? tag.charAt(0).toUpperCase() + tag.slice(1) : "Concept");

function Mark({ m, hot, onHover }: { m: NoteMention; hot: boolean; onHover: (id: string | null) => void }) {
  const sw = familySwatch(famOf(m.concept));
  const negated = m.context === "negated";
  // an inline link (not a button), so the highlight never changes the line height of the ruled paper
  return (
    <Link
      to={`/concept/${m.concept.id}`} onMouseEnter={() => onHover(m.concept.id)} onMouseLeave={() => onHover(null)}
      onFocus={() => onHover(m.concept.id)} onBlur={() => onHover(null)}
      title={`${m.concept.name} (${m.concept.tag ?? "concept"})${m.expanded ? `, read as "${m.expanded}"` : ""}${m.context ? `, ${CONTEXT_TEXT[m.context]}` : ""}\nClick to open it in SNOMED CT`}
      className={`rounded-sm px-[2px] py-[3px] no-underline [box-decoration-break:clone] ${hot ? "outline outline-2 outline-ink" : "hover:outline hover:outline-1 hover:outline-ink-3"}`}
      style={{
        background: negated ? "rgba(255,255,255,.55)" : sw.mark,
        borderBottom: `2px ${negated ? "dashed" : m.context ? "dotted" : "solid"} ${sw.bar}`,
        color: negated ? "#646D69" : "#1D2321",
      }}
    >
      {m.text}
    </Link>
  );
}

function AnnotatedNote({ text, analysis, hovered, onHover }: {
  text: string; analysis: NoteAnalysis; hovered: string | null; onHover: (id: string | null) => void;
}) {
  const parts: React.ReactNode[] = [];
  let at = 0;
  analysis.mentions.forEach((m, i) => {
    if (m.start > at) parts.push(<Fragment key={`t${i}`}>{text.slice(at, m.start)}</Fragment>);
    parts.push(<Mark key={`m${i}`} m={m} hot={m.concept.id === hovered} onHover={onHover} />);
    at = m.end;
  });
  if (at < text.length) parts.push(<Fragment key="end">{text.slice(at)}</Fragment>);
  return <div className="legal-pad min-h-[380px] whitespace-pre-wrap break-words px-6 py-[7px] font-serif text-[16.5px] leading-[30px] text-ink">{parts}</div>;
}

function Legend({ analysis }: { analysis: NoteAnalysis }) {
  const present = FAMILY_ORDER.filter((f) => analysis.concepts.some((c) => famOf(c) === f));
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-[#E6DBB0] bg-[#FBF3CF] px-6 py-2.5 text-xs text-ink-2">
      {present.map((f) => (
        <span key={f} className="flex items-center gap-1.5">
          <span className="inline-block h-3 w-4" style={{ background: familySwatch(f).mark, borderBottom: `2px solid ${familySwatch(f).bar}` }} />
          {FAMILY_LABEL[f]}
        </span>
      ))}
      <span className="flex items-center gap-1.5"><span className="inline-block h-3 w-4 border-b-2 border-dashed border-ink-3 bg-white/60" />said to be absent</span>
      <span className="flex items-center gap-1.5"><span className="inline-block h-3 w-4 border-b-2 border-dotted border-ink-3" />past or family history</span>
      <span className="ml-auto text-ink-3">Click any marked term to open it.</span>
    </div>
  );
}

function ConceptRow({ c, analysis, hot, inGraph, toggle, onHover }: {
  c: NoteFound; analysis: NoteAnalysis; hot: boolean; inGraph: boolean; toggle: () => void; onHover: (id: string | null) => void;
}) {
  const sw = familySwatch(famOf(c));
  const written = [...new Set(c.mentions.map((i) => analysis.mentions[i])
    .filter((m) => m.text.toLowerCase() !== c.name.toLowerCase()).map((m) => m.text))];
  const expanded = c.mentions.map((i) => analysis.mentions[i]).find((m) => m.expanded);
  return (
    <li onMouseEnter={() => onHover(c.id)} onMouseLeave={() => onHover(null)}
      className={`flex items-start gap-2.5 border-l-[3px] px-4 py-2 ${hot ? "bg-[#FBF3CF]" : ""}`} style={{ borderLeftColor: hot ? sw.bar : "transparent" }}>
      <input type="checkbox" checked={inGraph} onChange={toggle}
        className="mt-[5px] h-3.5 w-3.5 shrink-0 accent-[#23406E]" aria-label={`Show ${c.name} in the graph`} title="Show in the graph" />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <Link to={`/concept/${c.id}`} className={`text-[14.5px] font-medium leading-snug underline decoration-brand-line hover:decoration-brand ${c.context === "negated" ? "text-ink-3" : "text-brand"}`}>
            {c.name}
          </Link>
          <span className="sctid shrink-0">{c.id}</span>
        </div>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs">
          <span className="flex items-center gap-1" style={{ color: sw.fg }}><span aria-hidden className="h-2 w-2" style={{ background: sw.bar }} />{typeWord(c.tag)}</span>
          {c.context && <span className={c.context === "negated" ? "font-medium text-false" : "font-medium text-memory"}>{CONTEXT_TEXT[c.context]}</span>}
          {c.count > 1 && <span className="text-ink-3 tnum">{c.count} mentions</span>}
        </div>
        {(c.parents ?? []).length > 0 && (
          <p className="mt-0.5 text-xs text-ink-3">A kind of {(c.parents ?? []).map((p) => p.name).join("; ")}</p>
        )}
        {expanded ? (
          <p className="mt-0.5 text-xs text-ink-3">Written as &ldquo;{expanded.text}&rdquo;, an abbreviation of {expanded.expanded}</p>
        ) : written.length > 0 && (
          <p className="mt-0.5 text-xs text-ink-3">Written as {written.map((w) => `“${w}”`).join(", ")}</p>
        )}
      </div>
    </li>
  );
}

function ConceptList({ analysis, hovered, onHover, inGraph, toggle }: {
  analysis: NoteAnalysis; hovered: string | null; onHover: (id: string | null) => void; inGraph: Set<string>; toggle: (id: string) => void;
}) {
  const groups = FAMILY_ORDER.map((f) => ({ f, items: analysis.concepts.filter((c) => famOf(c) === f) })).filter((g) => g.items.length);
  return (
    <div className="divide-y divide-rule">
      {groups.map(({ f, items }) => (
        <section key={f} aria-label={FAMILY_LABEL[f]} className="py-1.5">
          <h3 className="flex items-center gap-2 px-4 pb-0.5 pt-1.5 text-xs font-semibold text-ink-2">
            <span aria-hidden className="h-2.5 w-2.5" style={{ background: familySwatch(f).bar }} />
            {FAMILY_LABEL[f]} <span className="font-normal text-ink-4 tnum">{items.length}</span>
          </h3>
          <ul>
            {items.map((c) => (
              <ConceptRow key={c.id} c={c} analysis={analysis} hot={hovered === c.id} inGraph={inGraph.has(c.id)}
                toggle={() => toggle(c.id)} onHover={onHover} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function ConnectionGraph({ ids, summary, hovered }: { ids: string[]; summary: boolean; hovered: string | null }) {
  const navigate = useNavigate();
  const { data, isLoading, error } = useQuery({
    queryKey: ["note-graph", ids, summary], queryFn: () => api.noteGraph(ids, summary), enabled: ids.length > 0,
  });
  const graph = useMemo(() => {
    if (!data) return null;
    const nodes: GraphNode[] = data.nodes.map((n) => ({
      id: n.id, name: n.name, tag: n.tag,
      variant: n.role === "focus" ? (n.id === hovered ? "target" : "focus") : n.role === "shared" ? "shared" : "ancestor",
      note: n.role === "shared" ? `A broader category of ${n.shared} concepts from the note` : undefined,
    }));
    const edges: GraphEdge[] = data.edges.map((e) => (e.steps && e.steps > 1
      ? { child: e.child, parent: e.parent, variant: "skip", label: `${e.steps} levels` }
      : { child: e.child, parent: e.parent, variant: "plain" }));
    return { nodes, edges };
  }, [data, hovered]);
  if (ids.length === 0) return <p className="px-4 py-6 text-sm text-ink-3">Tick concepts in the list, or pick a group above, to draw them here.</p>;
  if (error) return <div className="p-4"><ErrorNote title="The graph could not be drawn." detail={(error as Error).message} /></div>;
  return (
    <>
      {data && data.meeting_points.length > 0 && (
        <p className="border-b border-rule px-4 py-2.5 text-sm">
          <span className="text-ink-3">They meet at </span>
          {data.meeting_points.slice(0, 5).map((p, i) => (
            <span key={p.id}>{i > 0 && "; "}<Link to={`/concept/${p.id}`} className="text-brand underline decoration-brand-line hover:decoration-brand">{p.name}</Link>
              <span className="text-ink-3 tnum"> ({p.shared} concepts)</span></span>
          ))}
        </p>
      )}
      <div className="chart-grid">
        {isLoading || !graph ? <Skeleton className="h-[520px] w-full rounded-none" /> : (
          <HierarchyGraph nodes={graph.nodes} edges={graph.edges} height={summary ? "min(62vh, 600px)" : "min(74vh, 740px)"}
            fitKey={`${ids.join(",")}-${summary}`} fitAll focusClickable onOpen={(id) => navigate(`/concept/${id}`)} />
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-rule px-4 py-2 text-xs text-ink-3">
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-brand" />From the note</span>
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm border border-[#C9A532] bg-marker-soft" />Broader category they share</span>
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm border border-rule-strong bg-surface" />Top-level hierarchy or other ancestor</span>
        {summary && <span className="flex items-center gap-1.5"><span className="inline-block w-5 border-t-2 border-dashed border-[#9AA6B8]" />skips levels in between</span>}
        <span className="ml-auto">Click any box to open that concept.</span>
      </div>
    </>
  );
}

export default function NotePage({ status }: { status: Status }) {
  useTitle("");
  const saved = noteStore.get();
  const [text, setText] = useState(saved.text);
  const [allTypes, setAllTypes] = useState(saved.allTypes);
  const [analysed, setAnalysed] = useState(saved.analysed);
  const [inGraph, setInGraph] = useState<Set<string>>(new Set(saved.inGraph));
  const [summary, setSummary] = useState(saved.summary);
  const [hovered, setHovered] = useState<string | null>(null);
  useEffect(() => { noteStore.set({ text, allTypes, analysed, inGraph: [...inGraph], summary }); }, [text, allTypes, analysed, inGraph, summary]);

  const run = useMutation({
    mutationFn: (v: { text: string; allTypes: boolean }) => api.analyzeNote(v.text, v.allTypes),
    onSuccess: (result, v) => {
      setAnalysed({ text: v.text, result });
      setInGraph(new Set(result.concepts.filter((c) => c.context !== "negated").slice(0, GRAPH_LIMIT).map((c) => c.id)));
    },
  });
  const statusQuery = useQuery({
    queryKey: ["status"], queryFn: api.status, initialData: status,
    refetchInterval: (q) => (q.state.data?.note_ready || q.state.data?.note_error ? false : 1500),
  });
  const ready = !!statusQuery.data?.note_ready;
  const editing = !analysed || analysed.text !== text;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && editing && text.trim() && ready) run.mutate({ text, allTypes });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [text, allTypes, ready, run, editing]);

  const result = analysed?.result;
  const graphIds = [...inGraph].slice(0, GRAPH_LIMIT);
  const toggle = (id: string) => setInGraph((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id); else if (n.size < GRAPH_LIMIT) n.add(id);
    return n;
  });
  const families = result ? FAMILY_ORDER.filter((f) => result.concepts.some((c) => famOf(c) === f)) : [];
  const pickGroup = (f: string | null) => result && setInGraph(new Set(
    result.concepts.filter((c) => c.context !== "negated" && (f === null || famOf(c) === f)).slice(0, GRAPH_LIMIT).map((c) => c.id)));
  const negatedCount = result?.concepts.filter((c) => c.context === "negated").length ?? 0;

  return (
    <div className="pb-20">
      <header className="border-b border-rule bg-surface">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-end justify-between gap-4 px-4 pb-6 pt-7 sm:px-6">
          <div>
            <h1 className="font-serif text-2xl font-semibold sm:text-[34px] sm:leading-[40px]">Find SNOMED CT concepts in a patient note</h1>
            <p className="mt-2 max-w-[80ch] text-ink-3">
              Paste or type a clinical note. Every term that is a SNOMED CT concept is highlighted; click it to open that concept and its place in the hierarchy.
              The note is read on this computer and is not saved or sent anywhere.
            </p>
          </div>
          <p className="text-sm text-ink-3">{statusQuery.data.release}, <span className="tnum">{fmtInt(statusQuery.data.concepts)}</span> concepts</p>
        </div>
      </header>

      <div className="mx-auto mt-6 grid max-w-[1440px] gap-6 px-4 sm:px-6 lg:grid-cols-[minmax(0,1fr)_420px]">
        <section aria-labelledby="note-h" className="min-w-0 self-start overflow-hidden rounded border border-[#E2D6A8] bg-[#FEF8DD] shadow-[0_1px_0_#E2D6A8]">
          <div className="flex items-center justify-between gap-3 border-b border-[#E6DBB0] bg-[#FBF3CF] px-5 py-2">
            <h2 id="note-h" className="text-sm font-semibold">{editing ? "Patient note" : "Patient note, with the concepts found"}</h2>
            <div className="flex items-center gap-1">
              {!editing && (
                <button type="button" onClick={() => setAnalysed(null)} className="flex items-center gap-1.5 rounded px-2 py-1 text-sm text-ink-2 hover:bg-[#F3E8B8]">
                  <PencilLine size={14} />Edit the note
                </button>
              )}
              {editing && (
                <button type="button" onClick={() => setText(SAMPLE)} className="rounded px-2 py-1 text-sm text-ink-2 hover:bg-[#F3E8B8]">Use a sample note</button>
              )}
              <button type="button" onClick={() => { setText(""); setAnalysed(null); setInGraph(new Set()); }} disabled={!text}
                className="flex items-center gap-1.5 rounded px-2 py-1 text-sm text-ink-2 hover:bg-[#F3E8B8] disabled:opacity-40">
                <Eraser size={14} />Clear
              </button>
            </div>
          </div>

          {editing ? (
            <>
              <label htmlFor="note-text" className="sr-only">Patient note</label>
              <textarea
                id="note-text" value={text} onChange={(e) => setText(e.target.value)} maxLength={20000} spellCheck={false} autoFocus
                placeholder="e.g. 62-year-old woman with a history of asthma, presenting with a productive cough and fever for three days..."
                className="legal-pad block min-h-[380px] w-full resize-y border-0 px-6 py-[7px] font-serif text-[16.5px] leading-[30px] text-ink outline-none placeholder:text-[#A79F84]"
              />
              <div className="flex flex-wrap items-center gap-x-5 gap-y-3 border-t border-[#E6DBB0] bg-[#FBF3CF] px-5 py-3">
                <button type="button" className="btn-primary" disabled={!text.trim() || !ready || run.isPending}
                  onClick={() => run.mutate({ text, allTypes })}>
                  <Search size={15} />{run.isPending ? "Reading the note" : "Find concepts"}
                </button>
                <label className="flex items-center gap-2 text-sm text-ink-2">
                  <input type="checkbox" checked={allTypes} onChange={(e) => setAllTypes(e.target.checked)} className="h-3.5 w-3.5 accent-[#23406E]" />
                  Include all concept types
                </label>
                <span className="ml-auto text-xs text-ink-3 tnum">{fmtInt(text.length)} / 20,000 characters</span>
              </div>
              {!ready && !statusQuery.data?.note_error && (
                <p className="border-t border-[#E6DBB0] px-5 py-2 text-sm text-ink-2">Preparing the name index. This takes a few seconds after the server starts.</p>
              )}
              {statusQuery.data?.note_error && <div className="p-4"><ErrorNote title="Notes are unavailable." detail={statusQuery.data.note_error} /></div>}
              {run.error && <div className="p-4"><ErrorNote title="The note could not be read." detail={(run.error as ApiError).message} /></div>}
            </>
          ) : result && (
            <>
              <AnnotatedNote text={analysed!.text} analysis={result} hovered={hovered} onHover={setHovered} />
              <Legend analysis={result} />
            </>
          )}
        </section>

        <aside className="min-w-0 lg:sticky lg:top-[72px] lg:max-h-[calc(100vh-90px)] lg:self-start lg:overflow-auto">
          {!result ? (
            <div className="panel px-5 py-5 text-sm text-ink-2">
              <p className="font-semibold text-ink">How the note is read</p>
              <ol className="mt-2 list-decimal space-y-1.5 pl-4">
                <li>Each phrase is compared with the names and synonyms of SNOMED CT concepts. The longest match wins, so &ldquo;acute myocardial infarction&rdquo; is one concept, not two.</li>
                <li>Findings, disorders, procedures, drugs, substances, body structures and organisms are kept. Tick &ldquo;Include all concept types&rdquo; to see the rest.</li>
                <li>&ldquo;No&rdquo;, &ldquo;denies&rdquo; or &ldquo;without&rdquo; just before a term marks it as absent; &ldquo;history of&rdquo; marks it as past or family history.</li>
                <li>Common abbreviations such as HTN, MI, SOB and COPD are expanded when the full name is a SNOMED CT concept.</li>
              </ol>
              <p className="mt-3 text-ink-3">This is simple dictionary matching: a reading aid, not an automatic coding tool. Check what it finds.</p>
            </div>
          ) : (
            <section className="panel overflow-hidden" aria-labelledby="found-h">
              <div className="panel-head">
                <h2 id="found-h" className="text-sm font-semibold">Concepts in this note</h2>
                <span className="text-xs text-ink-3 tnum">{result.concepts.length} found{negatedCount ? `, ${negatedCount} said to be absent` : ""}</span>
              </div>
              {result.concepts.length === 0 ? (
                <p className="px-4 py-5 text-sm text-ink-3">No SNOMED CT names were found. Try spelling terms out, or tick &ldquo;Include all concept types&rdquo;.</p>
              ) : (
                <ConceptList analysis={result} hovered={hovered} onHover={setHovered} inGraph={inGraph} toggle={toggle} />
              )}
            </section>
          )}
        </aside>
      </div>

      {result && result.concepts.length > 0 && (
        <section aria-labelledby="graph-h" className="mx-auto mt-6 max-w-[1440px] px-4 sm:px-6">
          <div className="panel overflow-hidden">
            <div className="panel-head flex-wrap">
              <h2 id="graph-h" className="text-sm font-semibold">Where these concepts sit in SNOMED CT</h2>
              <label className="flex items-center gap-2 text-xs text-ink-2">
                <input type="checkbox" checked={!summary} onChange={(e) => setSummary(!e.target.checked)} className="h-3.5 w-3.5 accent-[#23406E]" />
                Show every level
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-rule px-4 py-2.5">
              <div role="group" aria-label="Which concepts to draw" className="flex flex-wrap overflow-hidden rounded border border-rule-strong text-sm">
                <button type="button" onClick={() => pickGroup(null)} className="border-r border-rule px-3 py-1 hover:bg-wash">All</button>
                {families.map((f) => (
                  <button key={f} type="button" onClick={() => pickGroup(f)} className="flex items-center gap-1.5 border-r border-rule px-3 py-1 last:border-r-0 hover:bg-wash">
                    <span aria-hidden className="h-2 w-2" style={{ background: familySwatch(f).bar }} />{FAMILY_LABEL[f]}
                  </button>
                ))}
              </div>
              <p className="text-xs text-ink-3">
                General at the top, specific at the bottom. {graphIds.length} of {result.concepts.length} concepts drawn; tick or untick them in the list.
              </p>
            </div>
            <ConnectionGraph ids={graphIds} summary={summary} hovered={hovered} />
          </div>
        </section>
      )}
    </div>
  );
}
