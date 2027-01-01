import io
import time

import pandas as pd
import pytest
from fastapi.testclient import TestClient

from noiselab.api import _safe_cell, app
from tests.test_engine import table

H = {"X-NoiseLab": "1"}
PASSWORD = "a-long-test-password"
SETUP = {"target": "won", "time": "day", "leave": ["amount", "class"], "size": "quick"}


@pytest.fixture()
def client():
    with TestClient(app, headers=H) as c:
        yield c


def send(c, url, d, name="my table.csv"):
    return c.post(url, files={"file": (name, io.BytesIO(d.to_csv(index=False).encode()))})


def start(c, **change):
    d = send(c, "/api/datasets", table()).json()
    return c.post("/api/studies", json={"dataset_id": d["id"], "name": " My study ", **SETUP, **change})


def finish(c, study_id):
    for _ in range(3000):
        r = c.get(f"/api/studies/{study_id}").json()
        if r["status"] != "running":
            return r
        time.sleep(0.1)
    raise AssertionError("not finished")


@pytest.fixture(scope="module")
def ready():
    with TestClient(app, headers=H) as c:
        c.post("/api/auth/guest")
        r = start(c)
        assert r.status_code == 201, r.text
        i, seen = r.json()["id"], []
        while True:
            v = c.get(f"/api/studies/{i}/live", params={"after": len(seen)}).json()
            seen += v["cells"]
            if v["status"] != "running":
                break
            time.sleep(0.1)
        r = finish(c, i)
        assert r["status"] == "done", r["step"]
        yield c, r, seen


def account(c, email):
    r = c.post("/api/auth/register", json={"name": "Test", "email": email, "password": PASSWORD})
    assert r.status_code == 201, r.text


def test_accounts(client):
    account(client, "A@Example.com")
    assert client.post("/api/auth/register", json={"name": "B", "email": "a@example.com", "password": PASSWORD}).status_code == 409
    client.post("/api/auth/logout")
    assert client.get("/api/me").json()["user"] is None and client.get("/api/overview").status_code == 401
    assert client.post("/api/auth/login", json={"email": "a@example.com", "password": "wrong"}).status_code == 401
    assert client.post("/api/auth/login", json={"email": "a@example.com", "password": PASSWORD}).status_code == 200
    assert client.post("/api/me/password", json={"current": PASSWORD, "new": PASSWORD + "2"}).status_code == 204
    assert client.patch("/api/me", json={"name": " Saad "}).json()["user"]["name"] == "Saad"
    assert client.post("/api/me/delete", json={"password": "no"}).status_code == 422
    assert client.post("/api/me/delete", json={"password": PASSWORD + "2"}).status_code == 204


def test_sign_in_is_slowed_down(client):
    codes = [client.post("/api/auth/login", json={"email": "x@example.com", "password": "n"}).status_code for _ in range(10)]
    assert codes[:8] == [401] * 8 and codes[-1] == 429


def test_other_websites_cannot_send_changes(client):
    assert client.post("/api/auth/guest", headers={"X-NoiseLab": ""}).status_code == 403


def test_bad_setup_is_refused_at_once(client):
    client.post("/api/auth/guest")
    for change in ({"target": "nothing"}, {"target": "day"}, {"size": "huge"}, {"leave": ["a", "b", "c", "colour", "amount", "class"]}):
        r = start(client, **change)
        assert r.status_code == 422 or finish(client, r.json()["id"])["status"] == "failed"
    assert send(client, "/api/datasets", table().head(50)).status_code == 422


def test_the_live_page_and_the_result(ready):
    c, r, seen = ready
    assert r["name"] == "My study" and len(seen) > 100 and {q["part"] for q in seen} == {"inputs", "labels"}
    s = r["summary"]
    assert set(s["kept"]) == {"linear", "forest", "boost", "net"} and s["kept"]["linear"][0] == 1 and 0.5 < s["at20"] < 1
    n = c.get("/api/notices").json()
    assert n[-1]["kind"] == "done" and not n[-1]["seen"]
    c.post("/api/notices/seen")
    assert all(x["seen"] for x in c.get("/api/notices").json())


def test_dirty_rows_are_noticed(ready):
    c, r, _ = ready
    u = f"/api/studies/{r['id']}"
    clean = c.post(f"{u}/example", json={"kind": "missing", "level": 0}).json()
    dirty = c.post(f"{u}/example", json={"kind": "missing", "level": 0.6}).json()
    assert clean["rows"] == 225 and clean["info"]["guard"]["state"] == "good" and dirty["info"]["guard"]["state"] == "stop"
    assert dirty["info"]["real"] < clean["info"]["real"] and dirty["info"]["guard"]["expected"] == pytest.approx(dirty["info"]["real"], abs=0.12)
    assert c.post(f"{u}/example", json={"kind": "fire", "level": 0}).status_code == 422 and c.post(f"{u}/example", json={"level": 2}).status_code == 422
    d = table(60, seed=5).drop(columns=["won", "amount", "class", "day"])
    d.loc[:20, "colour"] = "purple"
    b = send(c, f"{u}/check", d).json()
    top = b["info"]["guard"]["columns"]
    colour = next(q for q in top if q["name"] == "colour")
    assert colour["odd"] == pytest.approx(0.35, abs=0.01) and colour["example"] == "purple" and "real" not in b["info"]
    page = c.get(f"/api/checks/{b['id']}", params={"skip": 50}).json()
    assert len(page["rows_shown"]) == 10 and page["columns"][:2] == ["prediction", "chance of Yes"]
    t = pd.read_csv(io.StringIO(c.get(f"/api/checks/{b['id']}/rows.csv").text))
    assert len(t) == 60 and t["a"].to_numpy() == pytest.approx(d["a"].to_numpy(), abs=1e-5)
    assert send(c, f"{u}/check", d.drop(columns="a")).status_code == 422
    assert c.get("/api/studies").json()[0]["used"] >= 510
    assert c.delete(f"/api/checks/{b['id']}").status_code == 204


def test_form_program_and_files(ready):
    c, r, _ = ready
    u = f"/api/studies/{r['id']}"
    values = {f["name"]: f["value"] for f in c.get(f"{u}/form").json()}
    assert set(values) == {"a", "b", "c", "colour"}
    low, high = (c.post(f"{u}/one", json={"values": {**values, "a": v}}).json()["chance of Yes"] for v in (-2, 2))
    assert low < high
    key = c.post("/api/me/key").json()["key"]
    with TestClient(app) as program:
        url = f"/api/v1/studies/{r['id']}/check"
        assert program.post(url, json={"rows": [values]}).status_code == 401
        found = program.post(url, json={"rows": [values, values]}, headers={"Authorization": f"Bearer {key}"}).json()
        assert len(found["results"]) == 2 and found["state"] in ("good", "careful", "stop")
        c.delete("/api/me/key")
        assert program.post(url, json={"rows": [values]}, headers={"Authorization": f"Bearer {key}"}).status_code == 401
    compile(c.get(f"{u}/protected_model.py").text, "protected_model.py", "exec")
    t = pd.read_csv(io.StringIO(c.get(f"{u}/measurements.csv").text))
    assert len(t) == 4 * 4 * 4 * 6 + 4 * 3 * 2 * 6 and {"AUC", "Log loss", "skill_kept"} <= set(t.columns)
    assert len(pd.read_csv(io.StringIO(c.get(f"{u}/suspects.csv").text))) == len(r["result"]["suspects"]["listed"])
    assert c.get(f"{u}/data.csv").status_code == 200


def test_formulas_are_made_harmless():
    assert _safe_cell("=1+1") == "'=1+1" and _safe_cell("-3.5") == "-3.5" and _safe_cell("-x") == "'-x" and _safe_cell(2.0) == 2.0


def test_stop_rename_and_delete(client):
    client.post("/api/auth/guest")
    i = start(client, size="thorough").json()["id"]
    assert client.get(f"/api/studies/{i}/protected_model.py").status_code == 409 and client.post(f"/api/studies/{i}/rerun").status_code == 409
    client.post(f"/api/studies/{i}/stop")
    r = finish(client, i)
    assert r["status"] == "failed" and "stopped" in r["step"] and client.get("/api/notices").json() == []
    assert client.patch(f"/api/studies/{i}", json={"name": "New"}).json()["name"] == "New"
    account(client, "keep@example.com")
    assert len(client.get("/api/studies").json()) == 1
    assert client.delete(f"/api/studies/{i}").status_code == 204 and client.get("/api/studies").json() == []


def test_people_only_see_their_own_work(ready, client):
    c, r, _ = ready
    b = c.post(f"/api/studies/{r['id']}/example", json={}).json()["id"]
    client.post("/api/auth/guest")
    for path in ("", "/live", "/form", "/protected_model.py", "/data.csv", "/measurements.csv", "/suspects.csv"):
        assert client.get(f"/api/studies/{r['id']}{path}").status_code == 404
    assert client.get(f"/api/checks/{b}").status_code == 404 and client.get(f"/api/checks/{b}/rows.csv").status_code == 404 and client.delete(f"/api/checks/{b}").status_code == 404
    assert client.post(f"/api/studies/{r['id']}/stop").status_code == 404 and client.delete(f"/api/studies/{r['id']}").status_code == 404
    assert client.get("/api/checks").json() == [] and client.get("/api/overview").json()["studies"] == [] and client.get("/api/nothing").status_code == 404
