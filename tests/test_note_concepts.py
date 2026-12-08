"""Patient-note concept matching (webapp/note_concepts.py) and its API, on a small fake database."""

import sqlite3

import pytest

from knowledge_graph.snomed_db_loader import ROOT_ID, load_graph
from webapp.note_concepts import NoteMatcher, normalise, singular

FINDING, PROC, SUBST, QUAL = "404684003", "71388002", "105590001", "362981000"
CVS, RESP = "49601007", "50043002"
MI, AMI, HTN, ASTHMA, CHEST_PAIN, HEADACHE, ASPIRIN, LEFT = (
    "22298006", "57054005", "38341003", "195967001", "29857009", "25064002", "387458008", "7771000")
ECG, ECG_ECTOPICS = "29303009", "164889003"

TERMS = {
    ROOT_ID: "SNOMED CT Concept (SNOMED RT+CTV3)", FINDING: "Clinical finding (finding)",
    PROC: "Procedure (procedure)", SUBST: "Substance (substance)", QUAL: "Qualifier value (qualifier value)",
    CVS: "Disorder of cardiovascular system (disorder)", RESP: "Disorder of respiratory system (disorder)",
    MI: "Myocardial infarction (disorder)", AMI: "Acute myocardial infarction (disorder)",
    HTN: "Hypertensive disorder, systemic arterial (disorder)", ASTHMA: "Asthma (disorder)",
    CHEST_PAIN: "Chest pain (finding)", HEADACHE: "Headache (finding)", ASPIRIN: "Aspirin (substance)",
    LEFT: "Bilateral (qualifier value)", ECG: "Electrocardiographic procedure (procedure)",
    ECG_ECTOPICS: "Electrocardiographic atrial ectopics (finding)",
}
EDGES = [(ROOT_ID, FINDING), (ROOT_ID, PROC), (ROOT_ID, SUBST), (ROOT_ID, QUAL), (FINDING, CVS), (FINDING, RESP),
         (CVS, MI), (MI, AMI), (CVS, HTN), (RESP, ASTHMA), (FINDING, CHEST_PAIN), (FINDING, HEADACHE),
         (SUBST, ASPIRIN), (QUAL, LEFT), (PROC, ECG), (FINDING, ECG_ECTOPICS)]
NAMES = [(HTN, "Hypertension"), (HTN, "High blood pressure"), (MI, "Heart attack"), (ECG, "ECG"), (ECG_ECTOPICS, "ECG"),
         (CHEST_PAIN, "Chest pain")]


def _make_db(path, with_names=True):
    con = sqlite3.connect(path)
    con.execute("CREATE TABLE concepts (concept_id TEXT PRIMARY KEY, term TEXT NOT NULL, semantic_tag TEXT, "
                "synonyms TEXT, card_text TEXT, embedding BLOB)")
    con.execute("CREATE TABLE edges (parent_id TEXT NOT NULL, child_id TEXT NOT NULL, PRIMARY KEY (parent_id, child_id))")
    con.execute("CREATE VIRTUAL TABLE concepts_fts USING fts5(concept_id UNINDEXED, term, synonyms, card_text)")
    for cid, term in TERMS.items():
        synonyms = '["Hypertension", "High blood pressure"]' if cid == HTN and not with_names else "[]"
        con.execute("INSERT INTO concepts VALUES (?, ?, NULL, ?, ?, NULL)", (cid, term, synonyms, f"Term: {term}"))
        con.execute("INSERT INTO concepts_fts VALUES (?, ?, ?, ?)", (cid, term, synonyms, f"Term: {term}"))
    con.executemany("INSERT INTO edges VALUES (?, ?)", EDGES)
    if with_names:
        con.execute("CREATE TABLE concept_names (concept_id TEXT, name TEXT, norm TEXT, stem TEXT)")
        con.executemany("INSERT INTO concept_names VALUES (?, ?, NULL, NULL)", NAMES)
    con.commit()
    con.close()
    return path


@pytest.fixture
def note_db(tmp_path):
    return _make_db(tmp_path / "snomed.db")


@pytest.fixture
def matcher(note_db):
    return NoteMatcher(load_graph(note_db, view="international"), note_db)


def _found(matcher, text, **kw):
    return [(m["text"], m["concept_ids"][0], m["context"]) for m in matcher.find(text, **kw)]


def test_normalise_and_singular():
    assert normalise("Crohn's disease (disorder)") == "crohn s disease disorder"
    assert singular("headaches")[0] == "headache" and singular("arteries")[0] == "artery" and singular("abscess") == []


def test_longest_match_synonyms_and_plurals(matcher):
    found = _found(matcher, "Acute myocardial infarction with high blood pressure and headaches.")
    assert found == [("Acute myocardial infarction", AMI, None), ("high blood pressure", HTN, None),
                     ("headaches", HEADACHE, None)]
    assert _found(matcher, "Possible heart attack.") == [("heart attack", MI, None)]


def test_abbreviations_are_expanded_only_to_real_names(matcher):
    mentions = matcher.find("Known HTN, on aspirin. SOB on exertion.")
    assert [(m["text"], m["concept_ids"][0], m["expanded"]) for m in mentions] == [
        ("HTN", HTN, "hypertension"), ("aspirin", ASPIRIN, None)]          # SOB has no name in this database


def test_negation_history_and_scope(matcher):
    assert _found(matcher, "Denies chest pain. No asthma.") == [
        ("chest pain", CHEST_PAIN, "negated"), ("asthma", ASTHMA, "negated")]
    assert _found(matcher, "No headache but chest pain today.") == [
        ("headache", HEADACHE, "negated"), ("chest pain", CHEST_PAIN, None)]
    assert _found(matcher, "History of myocardial infarction. Family history of asthma.") == [
        ("myocardial infarction", MI, "history"), ("asthma", ASTHMA, "family")]
    assert _found(matcher, "Asthma was ruled out.") == [("Asthma", ASTHMA, "negated")]


def test_types_and_stop_words(matcher):
    assert _found(matcher, "Left chest pain, bilateral, ECG done.") == [("chest pain", CHEST_PAIN, None), ("ECG", ECG, None)]
    assert _found(matcher, "Left chest pain, bilateral.", all_types=True) == [
        ("chest pain", CHEST_PAIN, None), ("bilateral", LEFT, None)]          # 'left' is a stop word


def test_sentences_bound_matches(matcher):
    assert _found(matcher, "Chest. Pain.") == []


def test_synonyms_column_when_concept_names_is_missing(tmp_path):
    db = _make_db(tmp_path / "old.db", with_names=False)
    m = NoteMatcher(load_graph(db, view="international"), db)
    assert _found(m, "high blood pressure") == [("high blood pressure", HTN, None)]


# ----------------------------------------------------------------------
# API
# ----------------------------------------------------------------------

@pytest.fixture
def client(note_db, monkeypatch, tmp_path):
    pytest.importorskip("fastapi")
    from fastapi.testclient import TestClient
    from webapp import server
    monkeypatch.setattr(server, "DB", note_db)
    monkeypatch.setattr(server, "DENSE", tmp_path / "no-dense")
    monkeypatch.setattr(server, "RESULTS", tmp_path / "results")
    monkeypatch.setattr(server, "state", server.State())
    server.state.load()
    assert server.state.error is None and server.state.note is not None
    return TestClient(server.app)


def test_note_analyze_api(client):
    assert client.get("/api/status").json()["note_ready"] is True
    body = client.post("/api/note/analyze", json={"text": "Denies chest pain. HTN. Chest pain on exertion."}).json()
    assert [m["concept"]["id"] for m in body["mentions"]] == [CHEST_PAIN, HTN, CHEST_PAIN]
    assert body["mentions"][0]["context"] == "negated" and body["mentions"][1]["expanded"] == "hypertension"
    assert body["mentions"][0]["concept"]["hierarchy"]["id"] == FINDING
    pain = next(c for c in body["concepts"] if c["id"] == CHEST_PAIN)
    assert pain["count"] == 2 and pain["context"] == "mixed" and pain["mentions"] == [0, 2]
    assert client.post("/api/note/analyze", json={"text": "x" * 20001}).status_code == 422


def test_note_graph_api(client):
    body = client.post("/api/note/graph", json={"ids": [AMI, HTN, ASTHMA]}).json()
    roles = {n["id"]: n["role"] for n in body["nodes"]}
    assert roles[AMI] == roles[HTN] == roles[ASTHMA] == "focus"
    assert roles[CVS] == "shared" and roles[FINDING] == "shared" and roles[MI] == "ancestor" and ROOT_ID not in roles
    assert {"child": AMI, "parent": MI, "steps": 1} in body["edges"]
    assert [p["id"] for p in body["meeting_points"]][:2] == [FINDING, CVS]
    assert client.post("/api/note/graph", json={"ids": ["1"]}).status_code == 404


def test_synonym_shared_by_two_concepts_prefers_the_general_one(matcher):
    m = matcher.find("ECG done.")[0]
    assert m["concept_ids"] == [ECG, ECG_ECTOPICS]       # the finding stays as an alternative


def test_note_graph_summary_keeps_shared_ancestors_and_counts_steps(client):
    body = client.post("/api/note/graph", json={"ids": [AMI, HTN, ASTHMA], "summary": True}).json()
    ids = {n["id"] for n in body["nodes"]}
    assert {AMI, HTN, ASTHMA, CVS, FINDING} <= ids and MI not in ids and RESP not in ids
    assert {"child": AMI, "parent": CVS, "steps": 2} in body["edges"]
    assert {"child": ASTHMA, "parent": FINDING, "steps": 2} in body["edges"]


def test_analyze_lists_parents(client):
    body = client.post("/api/note/analyze", json={"text": "Acute myocardial infarction."}).json()
    assert [p["id"] for p in body["concepts"][0]["parents"]] == [MI]
