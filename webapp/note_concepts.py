"""
Find SNOMED CT concepts in a free-text patient note.

Everything runs on this computer: the note is matched against the names and
synonyms already in snomed.db (the ``concept_names`` table when it exists,
otherwise each concept's term and synonym list). Nothing is sent to a model
provider, and the note is not stored or logged.

The method is deliberately simple and explainable:

* the note is split into sentences and word tokens;
* at each position the longest run of tokens (up to ``MAX_TOKENS``) that
  equals a normalised SNOMED CT name is taken, then matching continues after it;
* a plural final word is also tried in the singular ("headaches" -> "headache");
* a short list of common clinical abbreviations is expanded ("HTN" ->
  "hypertension"), and the expansion is used only if it is a real name;
* matches are kept only for clinically useful concept types (findings,
  disorders, procedures, substances, products, body structures, organisms and a
  few more), and single common words ("plan", "left", "history") are skipped;
* a mention is marked as negated or as history when a trigger such as "no",
  "denies", "without" or "history of" comes shortly before it in the same
  sentence (a reduced NegEx rule set).

When one name belongs to several concepts, the concept whose preferred term
matches is chosen first, ordered by concept type (disorder, finding,
procedure, ...); when the name is only a synonym, the concept with the
shortest preferred term is chosen. The others are returned as alternatives.
"""

import json
import re
import sqlite3
from collections import defaultdict

from crawler.local_client import split_fsn

MAX_TOKENS = 10
MAX_NOTE_CHARS = 20000
MAX_ALTERNATIVES = 5

_TOKEN = re.compile(r"[A-Za-z0-9]+")
_SENTENCE_BREAK = re.compile(r"[.;:!?\n]+|\s-\s")

# concept types shown by default, in the order used to choose between concepts sharing a name
TYPE_PRIORITY = [
    "disorder", "finding", "situation", "procedure", "regime/therapy", "clinical drug", "medicinal product",
    "medicinal product form", "product", "substance", "observable entity", "body structure",
    "morphologic abnormality", "cell structure", "organism", "physical object", "event",
]
CLINICAL_TYPES = frozenset(TYPE_PRIORITY)

# single words that are SNOMED CT names but are almost never the clinical concept in a note
STOP_WORDS = frozenset("""
a an and or the of to for with without in on at by as is was were be been has had have he she they his her
patient pt history plan assessment exam examination present presenting illness complaint chief medications
medication meds allergies allergy vitals vital impression note notes day days week weeks month months year years
old left right normal abnormal male female man woman boy girl mr mrs ms dr also well good fair poor stable
today yesterday time times daily twice once mild moderate severe acute chronic new known recent recently
current currently since about after before review system systems general family social status test tests
level levels result results unit units dose doses po iv im bid tid qid prn mg ml kg cm mm hr hrs min mins
""".split())

# common abbreviations -> expansions tried in order; an expansion is used only if it is a SNOMED CT name
ABBREVIATIONS = {
    "HTN": ["hypertension"], "DM": ["diabetes mellitus"], "T2DM": ["type 2 diabetes mellitus"],
    "T1DM": ["type 1 diabetes mellitus"], "MI": ["myocardial infarction"], "CHF": ["congestive heart failure"],
    "HF": ["heart failure"], "CAD": ["coronary arteriosclerosis", "coronary artery disease"],
    "COPD": ["chronic obstructive lung disease", "chronic obstructive pulmonary disease"],
    "CKD": ["chronic kidney disease"], "AF": ["atrial fibrillation"], "AFIB": ["atrial fibrillation"],
    "SOB": ["dyspnea", "shortness of breath"], "CP": ["chest pain"], "UTI": ["urinary tract infectious disease",
    "urinary tract infection"], "URTI": ["upper respiratory infection", "upper respiratory tract infection"],
    "GERD": ["gastroesophageal reflux disease", "gastro esophageal reflux disease"], "TB": ["tuberculosis"],
    "DVT": ["deep venous thrombosis", "deep vein thrombosis"], "PE": ["pulmonary embolism"],
    "CVA": ["cerebrovascular accident"], "TIA": ["transient ischemic attack"], "OA": ["osteoarthritis"],
    "RA": ["rheumatoid arthritis"], "BPH": ["benign prostatic hyperplasia"], "IHD": ["ischemic heart disease"],
    "N/V": ["nausea and vomiting"], "LBP": ["low back pain"], "HA": ["headache"],
}

# reduced NegEx triggers (Chapman et al., 2001): matched as token sequences before the mention
NEGATION_BEFORE = [("no",), ("not",), ("denies",), ("denied",), ("deny",), ("without",), ("negative", "for"),
                   ("absence", "of"), ("free", "of"), ("ruled", "out"), ("rules", "out"), ("rule", "out"),
                   ("no", "evidence", "of"), ("no", "signs", "of"), ("no", "history", "of")]
NEGATION_AFTER = [("ruled", "out"), ("was", "ruled", "out"), ("is", "absent"), ("absent",), ("not", "present"),
                  ("unlikely",), ("negative",)]
FAMILY_BEFORE = [("family", "history", "of"), ("family", "history"), ("fh",), ("mother",), ("father",),
                 ("sister",), ("brother",)]
HISTORY_BEFORE = [("history", "of"), ("h", "o"), ("past", "medical", "history"), ("pmh",), ("previous",),
                  ("prior",), ("status", "post"), ("s", "p")]
SCOPE_END = frozenset({"but", "however", "except", "although", "though", "which", "who"})
TRIGGER_WINDOW = 6


def normalise(text):
    """'Crohn's disease (disorder)' -> 'crohn s disease disorder': lower case, word tokens joined by spaces."""
    return " ".join(t.lower() for t in _TOKEN.findall(text or ""))


def singular(word):
    """Singular forms to try for a plural word, most likely first ('headaches' -> ['headache', 'headach'])."""
    forms = []
    if len(word) > 4 and word.endswith("ies"):
        forms.append(word[:-3] + "y")
    if len(word) > 3 and word.endswith("s") and not word.endswith(("ss", "us", "is")):
        forms.append(word[:-1])
    if len(word) > 4 and word.endswith(("ses", "xes", "ches", "shes")):
        forms.append(word[:-2])
    return forms


class NoteMatcher:
    """A name index over the concepts of one SnomedGraph, and the note matcher that uses it."""

    def __init__(self, graph, db_path):
        self.graph = graph
        self.index = defaultdict(set)          # normalised name -> concept IDs
        self.preferred = {}                     # concept ID -> normalised preferred term
        self.tags = {}
        for concept_id, fsn in graph.names.items():
            term, tag = split_fsn(fsn) if fsn else (None, None)
            self.tags[concept_id] = tag
            if term:
                key = normalise(term)
                self.preferred[concept_id] = key
                self.index[key].add(concept_id)
        self._add_names(db_path)
        self.index = {k: tuple(sorted(v)) for k, v in self.index.items() if k}

    def _add_names(self, db_path):
        con = sqlite3.connect(f"file:{db_path.as_posix()}?mode=ro", uri=True)
        try:
            tables = {r[0] for r in con.execute("SELECT name FROM sqlite_master WHERE type='table'")}
            if "concept_names" in tables:
                rows = con.execute("SELECT concept_id, name FROM concept_names")
                for concept_id, name in rows:
                    if concept_id in self.graph.names:
                        self.index[normalise(name)].add(concept_id)
            elif "synonyms" in {r[1] for r in con.execute("PRAGMA table_info(concepts)")}:
                for concept_id, synonyms in con.execute("SELECT concept_id, synonyms FROM concepts"):
                    if concept_id not in self.graph.names or not synonyms:
                        continue
                    try:
                        names = json.loads(synonyms)
                    except ValueError:
                        continue
                    for name in names if isinstance(names, list) else []:
                        self.index[normalise(str(name))].add(concept_id)
        finally:
            con.close()

    def __len__(self):
        return len(self.index)

    # ------------------------------------------------------------------

    def _rank(self, concept_id, key):
        """Preferred-term matches first, ordered by concept type; for synonym-only matches the concept with the
        shortest (most general) preferred term comes first ("ECG": the procedure, not "... atrial ectopics")."""
        tag = self.tags.get(concept_id)
        priority = TYPE_PRIORITY.index(tag) if tag in TYPE_PRIORITY else len(TYPE_PRIORITY)
        preferred = self.preferred.get(concept_id) == key
        length = len(self.preferred.get(concept_id) or "")
        return (not preferred, priority if preferred else length, length if preferred else priority,
                int(concept_id) if concept_id.isdigit() else 0)

    def _lookup(self, key, all_types):
        head, last = key.rsplit(" ", 1) if " " in key else ("", key)
        for candidate in [key] + [f"{head} {f}".strip() for f in singular(last)]:
            ids = [c for c in self.index.get(candidate, ()) if all_types or self.tags.get(c) in CLINICAL_TYPES]
            if ids:
                return candidate, sorted(ids, key=lambda c: self._rank(c, candidate))
        return None, []

    @staticmethod
    def _tokens(text):
        """Word tokens with character offsets and a sentence number."""
        breaks = [m.start() for m in _SENTENCE_BREAK.finditer(text)]
        tokens, sentence, b = [], 0, 0
        for m in _TOKEN.finditer(text):
            while b < len(breaks) and breaks[b] < m.start():
                sentence += 1
                b += 1
            tokens.append((m.group(0), m.start(), m.end(), sentence))
        return tokens

    @staticmethod
    def _ends_with(words, pattern):
        n = len(pattern)
        return any(tuple(words[i:i + n]) == pattern for i in range(len(words) - n + 1))

    def _context(self, tokens, start, end):
        """'negated', 'family', 'history' or None from triggers around tokens[start:end]."""
        sentence = tokens[start][3]
        before = []
        for word, _, _, s in reversed(tokens[max(0, start - TRIGGER_WINDOW):start]):
            if s != sentence or word.lower() in SCOPE_END:
                break
            before.insert(0, word.lower())
        after = [w.lower() for w, _, _, s in tokens[end:end + 3] if s == sentence]
        if any(self._ends_with(before, p) for p in NEGATION_BEFORE) or \
                any(tuple(after[:len(p)]) == p for p in NEGATION_AFTER):
            return "negated"
        if any(self._ends_with(before, p) for p in FAMILY_BEFORE):
            return "family"
        if any(self._ends_with(before, p) for p in HISTORY_BEFORE):
            return "history"
        return None

    def find(self, text, all_types=False):
        """Mentions in ``text``: dicts with start, end, text, key, concept_ids (best first), expanded, context."""
        tokens = self._tokens(text)
        lower = [t[0].lower() for t in tokens]
        mentions, i = [], 0
        while i < len(tokens):
            found = None
            for n in range(min(MAX_TOKENS, len(tokens) - i), 0, -1):
                if tokens[i + n - 1][3] != tokens[i][3]:
                    continue
                words = lower[i:i + n]
                if n == 1 and (words[0] in STOP_WORDS or len(words[0]) < 3 or words[0].isdigit()):
                    continue
                key, ids = self._lookup(" ".join(words), all_types)
                if ids:
                    found = (n, key, ids, None)
                    break
            if found is None:
                raw = tokens[i][0]
                joined = text[tokens[i][1]:tokens[i + 1][2]] if i + 1 < len(tokens) else raw
                for abbr, width in ((joined.upper(), 2), (raw.upper(), 1)):
                    if abbr in ABBREVIATIONS and (width == 1 or re.fullmatch(r"[A-Za-z]/[A-Za-z]", joined)):
                        for expansion in ABBREVIATIONS[abbr]:
                            key, ids = self._lookup(normalise(expansion), all_types)
                            if ids:
                                found = (width, key, ids, expansion)
                                break
                    if found:
                        break
            if found is None:
                i += 1
                continue
            n, key, ids, expansion = found
            start, end = tokens[i][1], tokens[i + n - 1][2]
            mentions.append({"start": start, "end": end, "text": text[start:end], "key": key,
                             "concept_ids": ids, "expanded": expansion, "context": self._context(tokens, i, i + n)})
            i += n
        return mentions
