"""Lädt ein App Bundle hoch und gibt es im internen Test frei. Nur Standardbibliothek und openssl."""
import base64, json, os, re, subprocess, sys, tempfile, time, urllib.error, urllib.parse, urllib.request

PKG = "de.hitzler.plauderwerk"
HOST = "https://androidpublisher.googleapis.com"
API = f"{HOST}/androidpublisher/v3/applications/{PKG}/edits"


class ApiError(Exception):
    pass


def call(method, url, token=None, data=None, ctype="application/json"):
    head = {"Content-Type": ctype}
    if token:
        head["Authorization"] = "Bearer " + token
    try:
        with urllib.request.urlopen(urllib.request.Request(url, data, head, method=method), timeout=180) as r:
            return json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        raise ApiError(f"HTTP {e.code}: {e.read().decode(errors='replace')[:800]}") from None


def b64(b):
    return base64.urlsafe_b64encode(b).rstrip(b"=")


def access_token(account):
    now = int(time.time())
    claim = {"iss": account["client_email"], "scope": "https://www.googleapis.com/auth/androidpublisher",
             "aud": "https://oauth2.googleapis.com/token", "iat": now, "exp": now + 900}
    msg = b64(b'{"alg":"RS256","typ":"JWT"}') + b"." + b64(json.dumps(claim).encode())
    fd, path = tempfile.mkstemp()  # nur für diesen Benutzer lesbar
    try:
        with os.fdopen(fd, "w") as f:
            f.write(account["private_key"])
        sig = subprocess.run(["openssl", "dgst", "-sha256", "-sign", path], input=msg, capture_output=True, check=True).stdout
    finally:
        os.unlink(path)
    form = urllib.parse.urlencode({"grant_type": "urn:ietf:params:oauth:grant-type:jwt-bearer", "assertion": (msg + b"." + b64(sig)).decode()})
    return call("POST", "https://oauth2.googleapis.com/token", None, form.encode(), "application/x-www-form-urlencoded")["access_token"]


def notes(version):
    js = open(os.path.join(os.path.dirname(__file__), "../app/src/main/assets/app.js"), encoding="utf-8").read()
    found = re.findall(r"\{v: '" + re.escape(version) + r"',[^}]*?p: '((?:[^'\\]|\\.)*)'", js)
    return "\n".join(x.replace("\\'", "'") for x in found)[:500]


def release(token, aab, version, status):
    edit = call("POST", API, token, b"{}")["id"]
    done = False
    try:
        code = call("POST", f"{HOST}/upload/androidpublisher/v3/applications/{PKG}/edits/{edit}/bundles?uploadType=media",
                    token, aab, "application/octet-stream")["versionCode"]
        names = [t["track"] for t in call("GET", f"{API}/{edit}/tracks", token).get("tracks", [])]
        track = "qa" if "qa" in names and "internal" not in names else "internal"
        rel = {"name": f"{code} ({version})", "versionCodes": [str(code)], "status": status}
        if notes(version):
            rel["releaseNotes"] = [{"language": "de-DE", "text": notes(version)}]
        call("PUT", f"{API}/{edit}/tracks/{track}", token, json.dumps({"track": track, "releases": [rel]}).encode())
        call("POST", f"{API}/{edit}:commit", token, b"")
        done = True
        return code
    finally:
        if not done:
            try:
                call("DELETE", f"{API}/{edit}", token)
            except ApiError:
                pass


def main(path):
    raw = os.environ.get("PLAY_SERVICE_ACCOUNT")
    if not raw:
        sys.exit("::error::Secret PLAY_SERVICE_ACCOUNT fehlt")
    version = open(os.path.join(os.path.dirname(__file__), "../version.txt")).read().strip()
    aab = open(path, "rb").read()
    token = access_token(json.loads(raw))
    try:
        code = release(token, aab, version, "completed")
        print(f"Version {version} ({code}) ist im internen Test freigegeben.")
    except ApiError as e:
        # Solange Google die App als Entwurf führt, nimmt die Schnittstelle nur Entwürfe an.
        if "draft app" not in str(e):
            sys.exit(f"::error::{e}")
        code = release(token, aab, version, "draft")
        print(f"::warning::Version {version} ({code}) ist hochgeladen, muss aber in der Play Console noch freigegeben werden.")


if __name__ == "__main__":
    main(sys.argv[1])
