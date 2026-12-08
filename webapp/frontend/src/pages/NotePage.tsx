// Patient note reader: find the SNOMED CT concepts a note mentions, see each one in the hierarchy,
// and see where they meet. Matching runs on the server on this computer; the note is never stored.
import { Fragment, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Eraser, FileText, PencilLine, Search } from "lucide-react";
import { api, ApiError, type NoteAnalysis, type NoteFound, type NoteMention, type Status } from "../api/client";
import HierarchyGraph, { type GraphEdge, type GraphNode } from "../components/HierarchyGraph";
import { ErrorNote, Sctid, Skeleton, TagPill } from "../components/bits";
import { FAMILY_LABEL, FAMILY_ORDER, family, familySwatch } from "../utils/colors";
import { fmtInt } from "../utils/labels";
import { useTitle } from "../utils/hooks";

const SAMPLE = `58-year-old man presenting with central chest pain radiating to the left arm for two hours, with nausea and sweating.

History of hypertension and type 2 diabetes mellitus. Ex-smoker. Family history of myocardial infarction. Denies shortness of breath. No fever.

On examination: BP 158/94, pulse 102. Lungs clear. ECG shows ST segment elevation in the anterior leads.

Assessment: acute myocardial infarction.
Plan: aspirin, clopidogrel and atorvastatin. Refer for coronary angiography.`;

const GRAPH_LIMIT = 25;

const CONTEXT_TEXT: Record<string, string> = {
  negated: "negated", history: "history", family: "family history", mixed: "mixed",
};

function famOf(c: { tag: string | null; hierarchy: { name: string } | null }) {
  const f = family(c.tag);
  return f === "other" ? family(c.hierarchy?.name) : f;
}

function Mark({ m, active, onPick }: { m: NoteMention; active: boolean; onPick: () => void }) {
  const sw = familySwatch(famOf(m.concept));
  const negated = m.context === "negated";
  return (
    <button
      type="button" onClick={onPick}
      title={`${m.concept.name}${m.concept.tag ? ` (${m.concept.tag})` : ""}${m.expanded ? `\nread as "${m.expanded}"` : ""}${m.context ? `\n${CONTEXT_TEXT[m.context]}` : ""}`}
      className={`rounded-sm px-[1px] text-left transition-[outline] ${active ? "outline outline-2 outline-ink" : "hover:outline hover:outline-1 hover:outline-ink-3"}`}
      style={{
        background: negated ? "transparent" : sw.mark,
        borderBottom: `2px ${negated ? "dashed" : m.context ? "dotted" : "solid"} ${sw.bar}`,
        color: negated ? "#646D69" : undefined,
        font: "inherit",
      }}
    >
      {m.text}
    </button>
  );
}

function AnnotatedNote({ text, analysis, selected, onPick }: {
  text: string; analysis: NoteAnalysis; selected: string | null; onPick: (id: string) => void;
}) {
  const parts: React.ReactNode[] = [];
  let at = 0;
  analysis.mentions.forEach((m, i) => {
    if (m.start > at) parts.push(<Fragment key={`t${i}`}>{text.slice(at, m.start)}</Fragment>);
    parts.push(<Mark key={`m${i}`} m={m} active={m.concept.id === selected} onPick={() => onPick(m.concept.id)} />);
    at = m.end;
  });
  if (at < text.length) parts.push(<Fragment key="end">{text.slice(at)}</Fragment>);
  return <div className="whitespace-pre-wrap break-words px-5 py-4 font-serif text-[16.5px] leading-[30px] text-ink">{parts}</div>;
}

function Legend({ analysis }: { analysis: NoteAnalysis }) {
  const present = FAMILY_ORDER.filter((f) => analysis.concepts.some((c) => famOf(c) === f));
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-rule px-5 py-2.5 text-xs text-ink-3">
      {present.map((f) => (
        <span key={f} className="flex items-center gap-1.5">
          <span className="inline-block h-3 w-4" style={{ background: familySwatch(f).mark, borderBottom: `2px solid ${familySwatch(f).bar}` }} />
          {FAMILY_LABEL[f]}
        </span>
      ))}
      <span className="flex items-center gap-1.5"><span className="inline-block h-3 w-4 border-b-2 border-dashed border-ink-3" />negated</span>
      <span className="flex items-center gap-1.5"><span className="inline-block h-3 w-4 border-b-2 border-dotted border-ink-3 bg-wash" />history or family history</span>
    </div>
  );
}

function ConceptList({ analysis, selected, onPick, inGraph, toggle }: {
  analysis: NoteAnalysis; selected: string | null; onPick: (id: string) => void;
  inGraph: Set<string>; toggle: (id: string) => void;
}) {
  const groups = FAMILY_ORDER.map((f) => ({ f, items: analysis.concepts.filter((c) => famOf(c) === f) })).filter((g) => g.items.length);
  return (
    <div className="divide-y divide-rule">
      {groups.map(({ f, items }) => (
        <section key={f} aria-label={FAMILY_LABEL[f]} className="py-2">
          <h3 className="flex items-center gap-2 px-4 pb-1 pt-1 text-xs font-semibold text-ink-2">
            <span aria-hidden className="h-2.5 w-2.5" style={{ background: familySwatch(f).bar }} />
            {FAMILY_LABEL[f]} <span className="font-normal text-ink-4 tnum">{items.length}</span>
          </h3>
          <ul>
            {items.map((c) => (
              <li key={c.id} className={`flex items-start gap-2.5 px-4 py-1.5 ${selected === c.id ? "bg-brand-tint" : "hover:bg-[#F7F8F6]"}`}>
                <input type="checkbox" checked={inGraph.has(c.id)} onChange={() => toggle(c.id)}
                  className="mt-[5px] h-3.5 w-3.5 shrink-0 accent-[#23406E]" aria-label={`Show ${c.name} in the graph`} />
                <button type="button" onClick={() => onPick(c.id)} className="min-w-0 flex-1 text-left">
                  <span className={`block text-[14.5px] leading-snug ${c.context === "negated" ? "text-ink-3 line-through decoration-ink-4" : ""} ${selected === c.id ? "font-semibold" : ""}`}>{c.name}</span>
                  <span className="mt-0.5 flex flex-wrap gap-x-2 text-xs text-ink-3">
                    <span className="tnum">{c.id}</span>
                    {c.count > 1 && <span className="tnum">{c.count} times</span>}
                    {c.context && <span className={c.context === "negated" ? "text-false" : "text-memory"}>{CONTEXT_TEXT[c.context]}</span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function Detail({ found, analysis }: { found: NoteFound; analysis: NoteAnalysis }) {
  const { data: concept } = useQuery({ queryKey: ["concept", found.id], queryFn: () => api.concept(found.id) });
  const mentions = found.mentions.map((i) => analysis.mentions[i]);
  const alternatives = new Map(mentions.flatMap((m) => m.alternatives).map((a) => [a.id, a]));
  const expanded = mentions.find((m) => m.expanded);
  return (
    <div className="px-4 py-4">
      <h3 className="font-serif text-xl font-semibold leading-tight">{found.name}</h3>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <TagPill tag={found.tag} /><Sctid id={found.id} />
      </div>
      <dl className="mt-3 space-y-2 text-sm">
        <div>
          <dt className="text-xs text-ink-3">In the note</dt>
          <dd>{mentions.map((m, i) => <span key={i}>{i > 0 && ", "}&ldquo;{m.text}&rdquo;{m.context ? <span className="text-ink-3"> ({CONTEXT_TEXT[m.context]})</span> : null}</span>)}</dd>
        </div>
        {expanded && <div><dt className="text-xs text-ink-3">Abbreviation</dt><dd>read as &ldquo;{expanded.expanded}&rdquo;</dd></div>}
        {found.hierarchy && found.hierarchy.id !== found.id && (
          <div><dt className="text-xs text-ink-3">Hierarchy</dt><dd>{found.hierarchy.name}</dd></div>
        )}
        <div>
          <dt className="text-xs text-ink-3">Parents</dt>
          <dd>
            {!concept ? <Skeleton className="mt-1 h-4 w-2/3" /> : concept.parents.length === 0 ? "None" :
              concept.parents.map((p, i) => <span key={p.id}>{i > 0 && "; "}<Link to={`/concept/${p.id}`} className="text-brand underline decoration-brand-line hover:decoration-brand">{p.name}</Link></span>)}
          </dd>
        </div>
        {concept && concept.children_count > 0 && (
          <div><dt className="text-xs text-ink-3">Subtypes</dt><dd className="tnum">{fmtInt(concept.children_count)}</dd></div>
        )}
        {alternatives.size > 0 && (
          <div>
            <dt className="text-xs text-ink-3">The same words also name</dt>
            <dd>{[...alternatives.values()].map((a, i) => <span key={a.id}>{i > 0 && "; "}<Link to={`/concept/${a.id}`} className="text-brand underline decoration-brand-line hover:decoration-brand">{a.name}</Link>{a.tag ? <span className="text-ink-3"> ({a.tag})</span> : null}</span>)}</dd>
          </div>
        )}
      </dl>
      <div className="mt-4 flex flex-wrap gap-2">
        <Link to={`/concept/${found.id}`} className="btn-quiet">Open in Explore</Link>
        <Link to={`/ask?task=T1&x=${found.id}`} className="btn-quiet">Ask about it</Link>
      </div>
    </div>
  );
}

function ConnectionGraph({ ids, selected, onPick }: { ids: string[]; selected: string | null; onPick: (id: string) => void }) {
  const navigate = useNavigate();
  const { data, isLoading, error } = useQuery({
    queryKey: ["note-graph", ids], queryFn: () => api.noteGraph(ids), enabled: ids.length > 0,
  });
  const graph = useMemo(() => {
    if (!data) return null;
    const nodes: GraphNode[] = data.nodes.map((n) => ({
      id: n.id, name: n.name, tag: n.tag,
      variant: n.role === "focus" ? (n.id === selected ? "focus" : "target") : n.role === "shared" ? "shared" : "ancestor",
      note: n.role === "shared" ? `above ${n.shared} of the note's concepts` : undefined,
    }));
    const edges: GraphEdge[] = data.edges.map((e) => ({ ...e, variant: "plain" }));
    return { nodes, edges };
  }, [data, selected]);
  if (ids.length === 0) return <p className="px-4 py-6 text-sm text-ink-3">Tick concepts in the list to draw them here.</p>;
  if (error) return <div className="p-4"><ErrorNote title="The graph could not be drawn." detail={(error as Error).message} /></div>;
  return (
    <>
      {data && data.meeting_points.length > 0 && (
        <p className="border-b border-rule px-4 py-2.5 text-sm">
          <span className="text-ink-3">Where they meet: </span>
          {data.meeting_points.slice(0, 6).map((p, i) => (
            <span key={p.id}>{i > 0 && "; "}<Link to={`/concept/${p.id}`} className="text-brand underline decoration-brand-line hover:decoration-brand">{p.name}</Link>
              <span className="text-ink-3 tnum"> ({p.shared})</span></span>
          ))}
        </p>
      )}
      <div className="chart-grid">
        {isLoading || !graph ? <Skeleton className="h-[560px] w-full rounded-none" /> : (
          <HierarchyGraph nodes={graph.nodes} edges={graph.edges} height="min(72vh, 720px)" fitKey={ids.join(",")}
            fitAll focusClickable onOpen={(id) => (ids.includes(id) ? onPick(id) : navigate(`/concept/${id}`))} />
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-rule px-4 py-2 text-xs text-ink-3">
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm border-2 border-brand bg-brand-soft" />Found in the note</span>
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-brand" />Selected</span>
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm border border-[#C9A532] bg-marker-soft" />Shared ancestor</span>
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm border border-rule-strong bg-surface" />Other ancestor</span>
        <span className="ml-auto">Click a found concept to select it, or any other box to open it.</span>
      </div>
    </>
  );
}

export default function NotePage({ status }: { status: Status }) {
  useTitle("Patient note");
  const [text, setText] = useState("");
  const [allTypes, setAllTypes] = useState(false);
  const [analysed, setAnalysed] = useState<{ text: string; result: NoteAnalysis } | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [inGraph, setInGraph] = useState<Set<string>>(new Set());
  const run = useMutation({
    mutationFn: (v: { text: string; allTypes: boolean }) => api.analyzeNote(v.text, v.allTypes),
    onSuccess: (result, v) => {
      setAnalysed({ text: v.text, result });
      setSelected(result.concepts[0]?.id ?? null);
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
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && text.trim() && ready) run.mutate({ text, allTypes });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [text, allTypes, ready, run]);

  const result = analysed?.result;
  const found = result?.concepts.find((c) => c.id === selected) ?? null;
  const graphIds = [...inGraph].slice(0, GRAPH_LIMIT);
  const toggle = (id: string) => setInGraph((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id); else if (n.size < GRAPH_LIMIT) n.add(id);
    return n;
  });
  const counts = result && {
    concepts: result.concepts.length,
    negated: result.concepts.filter((c) => c.context === "negated").length,
  };

  return (
    <div className="pb-20">
      <header className="border-b border-rule bg-surface">
        <div className="mx-auto max-w-[1440px] px-4 pb-6 pt-7 sm:px-6">
          <h1 className="font-serif text-2xl font-semibold">Patient note</h1>
          <p className="mt-1.5 max-w-[78ch] text-ink-3">
            Paste or type a clinical note. Each phrase is matched against SNOMED CT names and synonyms on this computer;
            the note is not saved and is not sent to any model or website.
          </p>
        </div>
      </header>

      <div className="mx-auto mt-6 grid max-w-[1440px] gap-6 px-4 sm:px-6 lg:grid-cols-[minmax(0,1fr)_400px]">
        <section aria-labelledby="note-h" className="panel min-w-0 overflow-hidden lg:self-start">
          <div className="panel-head">
            <h2 id="note-h" className="flex items-center gap-2 text-sm font-semibold"><FileText size={15} className="text-brand" />Note</h2>
            <div className="flex items-center gap-1">
              {!editing && (
                <button type="button" onClick={() => setAnalysed(null)} className="flex items-center gap-1.5 rounded px-2 py-1 text-sm text-ink-2 hover:bg-wash">
                  <PencilLine size={14} />Edit
                </button>
              )}
              {editing && (
                <button type="button" onClick={() => setText(SAMPLE)} className="rounded px-2 py-1 text-sm text-ink-2 hover:bg-wash">Use a sample note</button>
              )}
              <button type="button" onClick={() => { setText(""); setAnalysed(null); setSelected(null); }} disabled={!text}
                className="flex items-center gap-1.5 rounded px-2 py-1 text-sm text-ink-2 hover:bg-wash disabled:opacity-40">
                <Eraser size={14} />Clear
              </button>
            </div>
          </div>

          {editing ? (
            <>
              <label htmlFor="note-text" className="sr-only">Patient note</label>
              <textarea
                id="note-text" value={text} onChange={(e) => setText(e.target.value)} maxLength={20000} spellCheck={false}
                placeholder="e.g. 62-year-old woman with a history of asthma, presenting with a productive cough and fever for three days..."
                className="note-lines block min-h-[380px] w-full resize-y border-0 bg-transparent px-5 py-[7px] font-serif text-[16.5px] leading-[30px] text-ink outline-none placeholder:text-ink-4"
              />
              <div className="flex flex-wrap items-center gap-x-5 gap-y-3 border-t border-rule px-5 py-3">
                <button type="button" className="btn-primary" disabled={!text.trim() || !ready || run.isPending}
                  onClick={() => run.mutate({ text, allTypes })}>
                  <Search size={15} />{run.isPending ? "Reading the note" : "Find concepts"}
                </button>
                <label className="flex items-center gap-2 text-sm text-ink-2">
                  <input type="checkbox" checked={allTypes} onChange={(e) => setAllTypes(e.target.checked)} className="h-3.5 w-3.5 accent-[#23406E]" />
                  Include all concept types
                </label>
                <span className="ml-auto text-xs text-ink-4 tnum">{fmtInt(text.length)} / 20,000 characters</span>
              </div>
              {!ready && !statusQuery.data?.note_error && (
                <p className="border-t border-rule bg-marker-soft px-5 py-2 text-sm text-ink-2">Preparing the name index for notes. This takes a few seconds after the server starts.</p>
              )}
              {statusQuery.data?.note_error && <div className="p-4"><ErrorNote title="Notes are unavailable." detail={statusQuery.data.note_error} /></div>}
              {run.error && <div className="p-4"><ErrorNote title="The note could not be read." detail={(run.error as ApiError).message} /></div>}
            </>
          ) : result && (
            <>
              <AnnotatedNote text={analysed!.text} analysis={result} selected={selected} onPick={setSelected} />
              <Legend analysis={result} />
            </>
          )}
        </section>

        <aside className="min-w-0 space-y-6 lg:sticky lg:top-[72px] lg:max-h-[calc(100vh-90px)] lg:self-start lg:overflow-auto">
          {!result ? (
            <div className="panel px-4 py-5 text-sm text-ink-3">
              <p className="font-semibold text-ink">How it reads a note</p>
              <ul className="mt-2 list-disc space-y-1.5 pl-4">
                <li>The longest phrase that is a SNOMED CT name or synonym wins, so &ldquo;acute myocardial infarction&rdquo; is one concept, not two.</li>
                <li>Findings, disorders, procedures, drugs, substances, body structures and organisms are kept; tick &ldquo;all concept types&rdquo; to see the rest.</li>
                <li>Words such as &ldquo;no&rdquo;, &ldquo;denies&rdquo; or &ldquo;history of&rdquo; just before a term mark it as negated or as history.</li>
                <li>Common abbreviations (HTN, MI, SOB, COPD) are expanded when the expansion is a real SNOMED CT name.</li>
              </ul>
              <p className="mt-3">This is simple dictionary matching, so check what it finds. It is a reading aid, not a coding tool.</p>
            </div>
          ) : (
            <>
              <section className="panel overflow-hidden" aria-labelledby="found-h">
                <div className="panel-head">
                  <h2 id="found-h" className="text-sm font-semibold">Concepts in this note</h2>
                  <span className="text-xs text-ink-3 tnum">{counts!.concepts} found{counts!.negated ? `, ${counts!.negated} negated` : ""}</span>
                </div>
                {result.concepts.length === 0 ? (
                  <p className="px-4 py-5 text-sm text-ink-3">No SNOMED CT names were found. Try spelling terms out, or tick &ldquo;Include all concept types&rdquo;.</p>
                ) : (
                  <ConceptList analysis={result} selected={selected} onPick={setSelected} inGraph={inGraph} toggle={toggle} />
                )}
              </section>
              {found && (
                <section className="panel" aria-label="Selected concept"><Detail key={found.id} found={found} analysis={result} /></section>
              )}
            </>
          )}
        </aside>
      </div>

      {result && result.concepts.length > 0 && (
        <section aria-labelledby="graph-h" className="mx-auto mt-6 max-w-[1440px] px-4 sm:px-6">
          <div className="panel overflow-hidden">
            <div className="panel-head">
              <h2 id="graph-h" className="text-sm font-semibold">How these concepts connect</h2>
              <span className="text-xs text-ink-3 tnum">{graphIds.length} of {result.concepts.length} shown{inGraph.size >= GRAPH_LIMIT ? `, at most ${GRAPH_LIMIT}` : ""}</span>
            </div>
            <ConnectionGraph ids={graphIds} selected={selected} onPick={setSelected} />
          </div>
        </section>
      )}
    </div>
  );
}
