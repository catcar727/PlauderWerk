"""Prüft dev/play_upload.py gegen ein nachgebautes Google Play."""
import contextlib, io, json, os, subprocess, sys, tempfile
sys.path.insert(0, os.path.dirname(__file__))
import play_upload as p

pem = subprocess.run(["openssl", "genpkey", "-algorithm", "RSA", "-pkeyopt", "rsa_keygen_bits:2048"], capture_output=True, text=True, check=True).stdout
os.environ["PLAY_SERVICE_ACCOUNT"] = json.dumps({"client_email": "test@example.com", "private_key": pem})
log, mode = [], ""


def fake(method, url, token=None, data=None, ctype=""):
    log.append((method, url, data))
    if "oauth2" in url:
        return {"access_token": "t"}
    assert token == "t"
    if url.endswith("/edits"):
        return {"id": "e"}
    if "/bundles" in url:
        if mode == "doppelt":
            raise p.ApiError("HTTP 403: Version code 1000 has already been used.")
        return {"versionCode": 1000}
    if url.endswith("/tracks"):
        return {"tracks": [{"track": "production"}, {"track": "internal"}]}
    if url.endswith(":commit") and mode == "entwurf" and b'"status": "completed"' in [x[2] for x in log if x[0] == "PUT"][-1]:
        raise p.ApiError("HTTP 400: Only releases with status draft may be created on draft app.")
    return {}


p.call = fake
echt = p.main


def still(path):  # sonst zeigt GitHub die Testausgabe als Warnung an
    with contextlib.redirect_stdout(io.StringIO()):
        echt(path)


p.main = still
f = tempfile.NamedTemporaryFile(suffix=".aab"); f.write(b"x"); f.flush()


def puts():
    return [(u, json.loads(d)) for m, u, d in log if m == "PUT"]


p.main(f.name)
assert len(puts()) == 1 and puts()[0][0].endswith("/tracks/internal")
rel = puts()[0][1]["releases"][0]
assert rel["status"] == "completed" and rel["versionCodes"] == ["1000"] and rel["releaseNotes"][0]["text"], rel
assert log[-1][1].endswith(":commit")

log.clear(); mode = "entwurf"; p.main(f.name)
assert [x[1]["releases"][0]["status"] for x in puts()] == ["completed", "draft"]
assert any(m == "DELETE" for m, *_ in log)

log.clear(); mode = "doppelt"
try:
    p.main(f.name); raise AssertionError("Fehler erwartet")
except SystemExit as e:
    assert "already been used" in str(e)
assert not puts() and log[-1][0] == "DELETE"
assert not any("production" in u for _, u, _ in log)
print("play_upload: alles in Ordnung")
