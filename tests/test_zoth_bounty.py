import json
import os
import subprocess
import time
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def test_bounties_and_communications_data_invariants():
    bounties_path = os.path.join(ROOT, "data", "bounties.json")
    comms_path = os.path.join(ROOT, "data", "communications.json")
    assert os.path.exists(bounties_path)
    assert os.path.exists(comms_path)
    with open(bounties_path, "r") as f:
        bounties = json.load(f)
    assert "items" in bounties
    assert len(bounties["items"]) >= 3
    categories = {item["category"] for item in bounties["items"]}
    assert categories.issubset({"ongoing", "pending", "completed", "possible"})


def test_http_endpoints_health_status_and_state():
    env = os.environ.copy()
    env["PORT"] = "19494"
    proc = subprocess.Popen(
        ["node", os.path.join(ROOT, "server.js")],
        cwd=ROOT,
        env=env,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    try:
        for _ in range(20):
            try:
                with urllib.request.urlopen("http://127.0.0.1:19494/health", timeout=0.5) as r:
                    if r.status == 200:
                        break
            except Exception:
                time.sleep(0.1)

        with urllib.request.urlopen("http://127.0.0.1:19494/health") as r:
            health = json.loads(r.read().decode())
            assert health["ok"] is True
            assert health["tool"] == "zoth-bounty"
            assert health["open_access"] is True

        with urllib.request.urlopen("http://127.0.0.1:19494/api/state") as r:
            state = json.loads(r.read().decode())
            assert "bounties" in state
            assert "thermals" in state
            assert "hexstrike" in state
            assert state["thermals"]["cpuTempC"] > 0
    finally:
        proc.terminate()
        proc.wait(timeout=3)


def _raw_request(port, method, path, headers, body=None):
    import http.client
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
    conn.putrequest(method, path, skip_host=True)
    for k, v in headers.items():
        conn.putheader(k, v)
    conn.endheaders(body)
    resp = conn.getresponse()
    data = resp.read()
    out = (resp.status, dict(resp.getheaders()), data)
    conn.close()
    return out


def test_host_allowlist_blocks_evil_host():
    env = os.environ.copy()
    env["PORT"] = "19495"
    proc = subprocess.Popen(["node", os.path.join(ROOT, "server.js")],
                            cwd=ROOT, env=env,
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        for _ in range(30):
            try:
                with urllib.request.urlopen("http://127.0.0.1:19495/health", timeout=0.5) as r:
                    if r.status == 200:
                        break
            except Exception:
                time.sleep(0.1)
        code, _, _ = _raw_request(19495, "GET", "/health", {"Host": "evil.example.com"})
        assert code == 403
        code, _, _ = _raw_request(19495, "GET", "/api/state", {"Host": "169.254.169.254"})
        assert code == 403
        code, _, _ = _raw_request(19495, "GET", "/", {"Host": "127.0.0.1:19495"})
        assert code == 200
    finally:
        proc.terminate()
        proc.wait(timeout=3)


def test_cors_echoes_loopback_only_and_options_preflight():
    env = os.environ.copy()
    env["PORT"] = "19496"
    proc = subprocess.Popen(["node", os.path.join(ROOT, "server.js")],
                            cwd=ROOT, env=env,
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        for _ in range(30):
            try:
                with urllib.request.urlopen("http://127.0.0.1:19496/health", timeout=0.5) as r:
                    if r.status == 200:
                        break
            except Exception:
                time.sleep(0.1)
        code, headers, _ = _raw_request(19496, "GET", "/health",
                                        {"Host": "127.0.0.1", "Origin": "http://127.0.0.1:3000"})
        assert code == 200
        assert headers.get("Access-Control-Allow-Origin") == "http://127.0.0.1:3000"
        assert headers.get("Vary") == "Origin"
        _, headers, _ = _raw_request(19496, "GET", "/health",
                                     {"Host": "127.0.0.1", "Origin": "https://evil.example.com"})
        assert "Access-Control-Allow-Origin" not in headers
        code, headers, _ = _raw_request(19496, "OPTIONS", "/api/bounties",
                                        {"Host": "127.0.0.1", "Origin": "http://127.0.0.1:3000"})
        assert code == 204
        assert headers.get("Access-Control-Allow-Origin") == "http://127.0.0.1:3000"
    finally:
        proc.terminate()
        proc.wait(timeout=3)


def test_post_guards_413_400_and_scan_traversal():
    env = os.environ.copy()
    env["PORT"] = "19497"
    proc = subprocess.Popen(["node", os.path.join(ROOT, "server.js")],
                            cwd=ROOT, env=env,
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        for _ in range(30):
            try:
                with urllib.request.urlopen("http://127.0.0.1:19497/health", timeout=0.5) as r:
                    if r.status == 200:
                        break
            except Exception:
                time.sleep(0.1)
        # Oversize body refused with 413 (streamed, drained server-side).
        big = b'{"title":"' + b'x' * 2_000_000 + b'"}'
        code, _, _ = _raw_request(19497, "POST", "/api/bounties",
                                  {"Host": "127.0.0.1", "Content-Type": "application/json",
                                   "Content-Length": str(len(big))},
                                  body=big)
        assert code == 413
        # Server still healthy afterwards (no socket corruption).
        with urllib.request.urlopen("http://127.0.0.1:19497/health", timeout=5) as r:
            assert r.status == 200
        # Malformed JSON is 400, never silent {}.
        code, _, _ = _raw_request(19497, "POST", "/api/bounties",
                                  {"Host": "127.0.0.1", "Content-Type": "application/json",
                                   "Content-Length": "7"},
                                  body=b'{broken')
        assert code == 400
        # Dot-dot repo names cannot escape the repos dir.
        probe = b'{"repo":".."}'
        code, _, body = _raw_request(19497, "POST", "/api/scan-repo",
                                     {"Host": "127.0.0.1", "Content-Type": "application/json",
                                      "Content-Length": str(len(probe))},
                                     body=probe)
        assert code == 200
        assert b'not found' in body
    finally:
        proc.terminate()
        proc.wait(timeout=3)


def test_security_headers_and_statics_csp():
    env = os.environ.copy()
    env["PORT"] = "19498"
    proc = subprocess.Popen(["node", os.path.join(ROOT, "server.js")],
                            cwd=ROOT, env=env,
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        for _ in range(30):
            try:
                with urllib.request.urlopen("http://127.0.0.1:19498/health", timeout=0.5) as r:
                    if r.status == 200:
                        break
            except Exception:
                time.sleep(0.1)
        _, headers, _ = _raw_request(19498, "GET", "/health", {"Host": "127.0.0.1"})
        assert headers.get("X-Content-Type-Options") == "nosniff"
        assert headers.get("Referrer-Policy") == "no-referrer"
        _, headers, _ = _raw_request(19498, "GET", "/", {"Host": "127.0.0.1"})
        csp = headers.get("Content-Security-Policy", "")
        assert "frame-ancestors" in csp
        assert "fonts.googleapis.com" in csp
        # The Studio workspace embeds this page as its loopback iframe
        # (any loopback port: dev :3000, static previews, gate random ports)
        # plus the production site — nothing else.
        assert "http://127.0.0.1:*" in csp
        assert "http://localhost:*" in csp
        assert "https://zoth.nullai.tech" in csp
        assert "https://evil.example.com" not in csp
    finally:
        proc.terminate()
        proc.wait(timeout=3)
