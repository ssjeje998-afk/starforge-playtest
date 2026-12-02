#!/usr/bin/env python3
"""Replace the SUNSPROUT playtest copy in ssjeje998-afk/starforge-playtest
under sunsprout/ with the OpenGame-structure rebuild, via the Git Data API.
Deletes the old sunsprout/ subtree (round-4 copy) and uploads the rebuild
from ~/workspace/makefun-gardening-game/rebuild/.

Does NOT touch STARFORGE files at the repo root, does NOT touch the
sunsprout-garden submission repo, does NOT run makefun submit.
HEAD and base tree are fetched live (no hardcoded SHAs).
"""
import base64
import json
import os
import sys
import urllib.request

sys.path.insert(0, "/opt/muse/skills/custom-connector-setup/bin")
from dynamic_credentials import add_surrogate_to_request

BASE = "https://api.github.com"
CONNECTION = "custom.github"
ALLOWED = ["api.github.com"]
OWNER = "ssjeje998-afk"
REPO = "starforge-playtest"
SRC_DIR = "/home/hatch/workspace/makefun-gardening-game/rebuild"
AUTHOR_NAME = "Muse"
AUTHOR_EMAIL = "ssjeje998-afk@users.noreply.github.com"


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        raise RuntimeError("redirect refused, verify the endpoint")


def api(method, path, payload=None):
    url = BASE + "/" + path.lstrip("/")
    body = None
    if payload is not None:
        body = json.dumps(payload).encode("utf-8")
    request = urllib.request.Request(url, data=body, method=method)
    request.add_header("Accept", "application/vnd.github+json")
    request.add_header("X-GitHub-Api-Version", "2022-11-28")
    if body is not None:
        request.add_header("Content-Type", "application/json")
    add_surrogate_to_request(request, CONNECTION, allowed_hosts=ALLOWED)
    try:
        with urllib.request.build_opener(NoRedirect()).open(request, timeout=60) as resp:
            raw = resp.read()
            if not raw:
                return resp.status, {}
            return resp.status, json.loads(raw.decode("utf-8"))
    except urllib.error.HTTPError as e:
        try:
            detail = e.read().decode("utf-8", errors="replace")
        except Exception:
            detail = ""
        return e.code, {"_error": detail}


def collect_files():
    pairs = []
    for root, _dirs, names in os.walk(SRC_DIR):
        for n in sorted(names):
            full = os.path.join(root, n)
            rel = os.path.relpath(full, SRC_DIR)
            pairs.append(("sunsprout/" + rel, full))
    return sorted(pairs)


def main():
    # 0. Live HEAD + base tree.
    status, commits = api("GET", f"repos/{OWNER}/{REPO}/commits?per_page=1")
    if status != 200 or not commits:
        print("HEAD unreadable:", status, json.dumps(commits)[:300], file=sys.stderr)
        sys.exit(1)
    parent_sha = commits[0]["sha"]
    base_tree = commits[0]["commit"]["tree"]["sha"]
    print("HEAD:", parent_sha)
    print("base tree:", base_tree)

    # 0b. Confirm old sunsprout/ exists (sanity) and root STARFORGE intact.
    status, tree0 = api("GET", f"repos/{OWNER}/{REPO}/git/trees/{parent_sha}?recursive=1")
    paths0 = [e["path"] for e in tree0.get("tree", [])]
    print("old sunsprout entries:", sum(1 for p in paths0 if p.startswith("sunsprout/")))
    print("starforge root intact:", "index.html" in paths0 and "src/main.js" in paths0)

    # 1. Create blobs for the rebuild.
    files = collect_files()
    print("files:", len(files))
    blobs = []
    for rel, path in files:
        with open(path, "rb") as f:
            content = f.read()
        status, data = api("POST", f"repos/{OWNER}/{REPO}/git/blobs", {
            "content": base64.b64encode(content).decode("ascii"),
            "encoding": "base64",
        })
        if status != 201:
            print("blob failed for", rel, status, json.dumps(data)[:300], file=sys.stderr)
            sys.exit(1)
        blobs.append({"path": rel, "mode": "100644", "type": "blob", "sha": data["sha"]})
        print("blob", rel, len(content), "bytes ->", data["sha"][:12])

    # 2. New tree: delete old sunsprout/ subtree, add rebuild blobs.
    tree_entries = [{"path": "sunsprout", "mode": "040000", "type": "tree", "sha": None}] + blobs
    status, tree = api("POST", f"repos/{OWNER}/{REPO}/git/trees", {
        "base_tree": base_tree,
        "tree": tree_entries,
    })
    if status != 201:
        print("tree failed:", status, json.dumps(tree)[:500], file=sys.stderr)
        sys.exit(1)
    print("tree:", tree["sha"][:12])

    # 3. Create commit.
    status, commit = api("POST", f"repos/{OWNER}/{REPO}/git/commits", {
        "message": "Rebuild SUNSPROUT from scratch on OpenGame structure (index.html + logic.js + DESIGN.md + game.json + i18n + render); replaces round-4 copy under sunsprout/; STARFORGE root untouched; playtest only, NOT submitted",
        "tree": tree["sha"],
        "parents": [parent_sha],
        "author": {"name": AUTHOR_NAME, "email": AUTHOR_EMAIL},
        "committer": {"name": AUTHOR_NAME, "email": AUTHOR_EMAIL},
    })
    if status != 201:
        print("commit failed:", status, json.dumps(commit)[:300], file=sys.stderr)
        sys.exit(1)
    print("commit:", commit["sha"])

    # 4. Update main ref.
    status, ref = api("PATCH", f"repos/{OWNER}/{REPO}/git/refs/heads/main", {
        "sha": commit["sha"], "force": False,
    })
    if status != 200:
        print("ref update failed:", status, json.dumps(ref)[:300], file=sys.stderr)
        sys.exit(1)
    print("ref main ->", commit["sha"][:12])

    # 4b. Mirror on the playtest branch.
    status, ref = api("PATCH", f"repos/{OWNER}/{REPO}/git/refs/heads/playtest", {
        "sha": commit["sha"], "force": False,
    })
    if status == 422:
        status, ref = api("POST", f"repos/{OWNER}/{REPO}/git/refs", {
            "ref": "refs/heads/playtest", "sha": commit["sha"],
        })
    if status not in (200, 201):
        print("playtest ref failed (non-fatal):", status, json.dumps(ref)[:300], file=sys.stderr)
    else:
        print("ref playtest ->", commit["sha"][:12])

    # 5. Verify HEAD and tree.
    status, commits = api("GET", f"repos/{OWNER}/{REPO}/commits?per_page=1")
    if status == 200 and commits:
        print("HEAD commit:", commits[0]["sha"])
    status, tree2 = api("GET", f"repos/{OWNER}/{REPO}/git/trees/{commit['sha']}?recursive=1")
    paths = [e["path"] for e in tree2.get("tree", [])]
    print("tree entries:", len(paths))
    print("sunsprout entries:", sum(1 for p in paths if p.startswith("sunsprout/")))
    print("old files gone:", not any(p in paths for p in ("sunsprout/src/main.js", "sunsprout/src/i18n.js", "sunsprout/sprites/bee.png")))
    print("new files present:", all(p in paths for p in ("sunsprout/index.html", "sunsprout/logic.js", "sunsprout/render.js", "sunsprout/i18n.js", "sunsprout/main.js", "sunsprout/DESIGN.md", "sunsprout/game.json", "sunsprout/assets/cover.webp")))
    print("starforge root intact:", "index.html" in paths and "src/main.js" in paths)
    print("REPO_URL=https://github.com/%s/%s" % (OWNER, REPO))
    print("COMMIT_SHA=" + commit["sha"])
    print("PAGES_URL=https://%s.github.io/%s/sunsprout/" % (OWNER, REPO))


if __name__ == "__main__":
    main()
