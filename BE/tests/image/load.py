"""The server under load, for the memory it needs (job "Backend image" of .github/workflows/ci.yml). Only the standard library.

  python load.py repo <folder> [commits] [files]                 makes the repository that is mined
  python load.py run <api> <workspace id> <samples> [cgroup] [together]     mines it, and converts documents all the while

`run` ends with an error when the mining job does not complete, a document is never shown, the server stops answering, or something was
ended for want of memory; with `together` also when no document was shown while mining ran, since the two then never met. The cgroup folder is that of the container; its peak is printed in MB. `anon` is the memory of the processes,
`peak` also counts files the kernel keeps in memory as long as there is room and would give back.
"""
import io, json, os, subprocess, sys, threading, time, urllib.error, urllib.request, zipfile


def make_repo(folder, commits=60, files=900):
    os.makedirs(folder)
    env = {**os.environ, "GIT_AUTHOR_NAME": "load", "GIT_AUTHOR_EMAIL": "load@test.invalid", "GIT_COMMITTER_NAME": "load", "GIT_COMMITTER_EMAIL": "load@test.invalid"}
    git = lambda *a, **k: subprocess.run(["git", "-c", "core.autocrlf=false", *a], cwd=folder, env={**env, **k}, check=True, stdout=subprocess.DEVNULL)
    body = "\n".join(f"export function work{i}(value: number): number {{ return value * {i}; }}" for i in range(40))
    def write(n, turn):
        path = os.path.join(folder, "src", f"part{n % 30}", f"file{n}.ts")
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w", newline="\n") as f:
            for to in {(n * 7 + turn) % files, (n * 13 + 5) % files, (n + 1) % files} - {n}:
                f.write(f'import {{ work1 as w{to} }} from "../part{to % 30}/file{to}";\n')
            f.write(f"// {turn}\n{body}\n")
    git("init", "-q", "-b", "main")
    for turn in range(commits):
        for n in range(files) if turn == 0 else range(turn * 11 % files, min(files, turn * 11 % files + 12)):
            write(n, turn)
        day = f"2026-{turn // 28 % 12 + 1:02d}-{turn % 28 + 1:02d}T10:00:00Z"
        git("add", ".")
        git("commit", "-q", "-m", f"change {turn}", GIT_AUTHOR_DATE=day, GIT_COMMITTER_DATE=day)


def another(data, n):
    """The same document with another title inside, so that it is converted again and not taken from what was kept."""
    out = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(data)) as old, zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as new:
        for item in old.infolist():
            content = old.read(item)
            if item.filename == "[Content_Types].xml":
                content += b"\n" * (n + 1)
            new.writestr(item, content)
    return out.getvalue()


def run(api, project, samples, cgroup=None, together=None):
    token = [None]

    def call(method, path, body=None, headers=None, timeout=300):
        request = urllib.request.Request(api + path, data=body, method=method, headers={**({"Authorization": f"Bearer {token[0]}"} if token[0] else {}), **(headers or {})})
        try:
            with urllib.request.urlopen(request, timeout=timeout) as answer:
                return answer.status, answer.read()
        except urllib.error.HTTPError as error:
            return error.code, error.read()

    def must(method, path, body=None):
        raw = body if isinstance(body, bytes) else json.dumps(body).encode() if body is not None else None
        status, answer = call(method, path, raw, {"Content-Type": "application/octet-stream" if isinstance(body, bytes) else "application/json", "X-File-Name": "sample"})
        if status >= 300:
            raise SystemExit(f"{method} {path}: {status} {answer[:300]!r}")
        return json.loads(answer)["data"]

    signed = must("POST", "/api/auth/login", {"email": "load@archtime.e2e", "password": "E2e@12345"})
    token[0] = signed.get("accessToken") or signed["tokens"]["accessToken"]
    documents = []
    for n in range(8):
        with open(os.path.join(samples, "Billing-chart.pptx" if n % 2 else "Billing-flow.docx"), "rb") as f:
            documents.append(must("POST", f"/api/projects/{project}/onboarding-materials", another(f.read(), n))["material"]["fileId"])

    over, slowest, silent, peak, beside = threading.Event(), [0.0], [0], [0], [0]
    mining = threading.Event()

    def health():
        while not over.is_set():
            began = time.time()
            try:
                urllib.request.urlopen(api + "/api/health", timeout=10).read()
            except OSError:
                silent[0] += 1
            slowest[0] = max(slowest[0], time.time() - began)
            time.sleep(0.5)

    def memory():
        while cgroup and not over.is_set():
            try:
                with open(os.path.join(cgroup, "memory.stat")) as f:
                    stat = dict(line.split() for line in f)
                peak[0] = max(peak[0], int(stat["anon"]))
            except OSError:
                pass
            time.sleep(0.1)

    watchers = [threading.Thread(target=t, daemon=True) for t in (health, memory)]
    for w in watchers:
        w.start()
    began = time.time()
    job = must("POST", f"/api/projects/{project}/mine", {"mode": "remaining"})["jobId"]

    shown, busy = [], [0]

    def convert():
        for file in documents:
            for _ in range(200):
                status, answer = call("GET", f"/api/projects/{project}/onboarding-materials/{file}/preview")
                if status == 200 and answer[:5] == b"%PDF-":
                    shown.append(file)
                    beside[0] += mining.is_set()
                    break
                if status != 503 or json.loads(answer)["error"].get("reason") != "busy":
                    raise SystemExit(f"preview: {status} {answer[:300]!r}")
                busy[0] += 1
                time.sleep(2)

    converting = threading.Thread(target=convert)
    converting.start()
    while True:
        jobs = must("GET", "/api/projects/jobs?limit=5")["jobs"]
        mine = next(j for j in jobs if (j.get("id") or j.get("_id")) == job)
        (mining.set if mine["status"] == "running" else mining.clear)()
        if mine["status"] not in ("queued", "running"):
            break
        time.sleep(0.3)
    mined = time.time() - began
    converting.join()
    over.set()
    for w in watchers:
        w.join(15)
    print(f"mining: {mine['status']} after {mined:.0f} s; documents shown: {len(shown)} of {len(documents)}, {beside[0]} of them while mining ran; told to come back: {busy[0]} times; slowest health answer {slowest[0]:.1f} s, unanswered {silent[0]}")
    killed = 0
    if cgroup:
        read = lambda name: open(os.path.join(cgroup, name)).read()
        killed = int(dict(line.split() for line in read("memory.events").splitlines())["oom_kill"])
        print(f"memory of the container: anon {peak[0] / 1048576:.0f} MB at most, peak {int(read('memory.peak')) / 1048576:.0f} MB, limit {read('memory.max').strip()}, ended for want of memory: {killed}")
    if mine["status"] != "completed" or len(shown) != len(documents) or silent[0] or killed:
        raise SystemExit("the server did not stand the load")
    if together and not beside[0]:
        raise SystemExit("mining and a conversion never ran at the same time, so this shows nothing about both")


if __name__ == "__main__":
    if sys.argv[1] == "repo":
        make_repo(sys.argv[2], *map(int, sys.argv[3:5]))
    else:
        run(*sys.argv[2:7])
