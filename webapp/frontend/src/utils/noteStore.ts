// The note being read, kept in memory only so that it survives moving between pages
// (open a concept, come back). It is never written to disk or browser storage and is gone on reload.
import type { NoteAnalysis } from "../api/client";

export type NoteState = {
  text: string;
  allTypes: boolean;
  analysed: { text: string; result: NoteAnalysis } | null;
  inGraph: string[];
  summary: boolean;
};

let state: NoteState = { text: "", allTypes: false, analysed: null, inGraph: [], summary: true };

export const noteStore = {
  get: () => state,
  set: (patch: Partial<NoteState>) => { state = { ...state, ...patch }; },
  hasNote: () => !!state.analysed && state.analysed.result.concepts.length > 0,
};
