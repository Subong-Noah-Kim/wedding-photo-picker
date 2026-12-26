"""⑤~⑧ 셀렉 화면 서버. 파이썬 기본 기능만 쓴다(맥 기본 python3로 실행 가능).
사용: python3 tools/server.py [포트]   → 브라우저로 http://localhost:8790
사진 폴더는 읽기만 하고, 내보내기 때만 셀렉본/ 에 복사한다(덮어쓰지 않음).
"""
import filecmp
import json
import mimetypes
import re
import shutil
import sys
import threading
import time
import unicodedata
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from common import CONFIG, DATA, PHOTO_ROOT, ROOT, SAMPLE, STAGES, THUMB, USES, orig_path, write_json  # noqa: E402

WEB = ROOT / "web"
VOTERS = CONFIG["voters"]
USERS = STAGES + VOTERS
LOCK = threading.Lock()


def picks_path(user):
    return DATA / f"picks-{user}.json"


def load_picks(user):
    p = picks_path(user)
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else {}


def export_name(pid, rec, album=0):
    """원본 파일명은 그대로 두고 뒤에만 붙인다: IMG_1234(선수정)(앨범5P).jpg"""
    s, f = pid.split("/", 1)
    stem, ext = f.rsplit(".", 1)
    suffix = "".join(t["suffix"] for t in CONFIG["tags"] if t["key"] in (rec.get("tags") or []))
    if album:
        suffix += CONFIG["album"]["suffix"].replace("{n}", str(album))
    return f"{stem}{suffix}.{ext}"


def final_ids(picks):
    """최종 O 중에서 1차~4차에도 모두 O 인 사진 (web/worldcup.js 의 inStage 와 같은 규칙)."""
    def v(user, pid):
        return picks[user].get(pid, {}).get("v")

    def first(pid):
        own = v("함께", pid)
        return own == "O" if own else "O" in [v(u, pid) for u in VOTERS]

    return [pid for pid in picks["최종"] if first(pid) and all(v(s, pid) == "O" for s in STAGES[1:])]


def nfc(name):
    return unicodedata.normalize("NFC", name)


def export_plan(only_pre):
    picks = {u: load_picks(u) for u in USERS}
    finals = final_ids(picks)
    # 앨범 번호는 '앨범 순서' 화면과 같게, 최종에 남은 사진만 세어서 매긴다 (web/album.js 의 shown)
    fin = set(finals)
    album = {pid: i for i, pid in enumerate([x for x in (load_wc().get("album") or [] if CONFIG["album"]["total"] else []) if x in fin], 1)}
    dst = PHOTO_ROOT / CONFIG["select_dir"]
    files = sorted(p for p in dst.glob("*") if p.is_file() and not p.name.startswith(".")) if dst.exists() else []
    items = []
    for pid in finals:
        rec = picks["최종"][pid]
        tags = rec.get("tags") or []
        if only_pre and not any(t in tags for t in USES):
            continue
        items.append({"id": pid, "name": export_name(pid, rec, album.get(pid, 0)), "tags": tags, "album": album.get(pid, 0)})
    items.sort(key=lambda x: x["name"])
    # 전에 내보낸 뒤 꼬리표나 앨범 순서가 바뀐 사진은 새로 복사하면 두 벌이 되므로, 있던 복사본의 이름을 바꾼다
    have = {nfc(f.name) for f in files}
    for it in items:
        stem, ext = it["id"].split("/", 1)[1].rsplit(".", 1)
        same = re.compile(re.escape(stem) + r"(\([^()]*\))*\." + re.escape(ext))
        olds = [f.name for f in files if same.fullmatch(nfc(f.name)) and nfc(f.name) != it["name"]]
        it["state"] = "있음" if it["name"] in have else "이름변경" if olds else "복사"
        it["olds"] = olds
    stems = {pid.split("/", 1)[1].rsplit(".", 1)[0] for pid in finals}
    extra = [f.name for f in files if re.split(r"[(.]", nfc(f.name), maxsplit=1)[0] not in stems]
    return {"items": items, "existing": [f.name for f in files], "extra": extra,
            "album": len(album), "dir": str(dst)}


class H(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def send(self, code, body, ctype="application/json; charset=utf-8", cache=False):
        if isinstance(body, (dict, list)):
            body = json.dumps(body, ensure_ascii=False).encode()
        elif isinstance(body, str):
            body = body.encode()
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "max-age=86400" if cache else "no-store")
        self.end_headers()
        self.wfile.write(body)

    def file(self, path: Path, cache=True):
        if not path.is_file():
            return self.send(404, {"error": "없음"})
        self.send(200, path.read_bytes(), mimetypes.guess_type(str(path))[0] or "application/octet-stream", cache)

    def allowed(self):
        """이 컴퓨터의 셀렉 화면에서 온 요청만 받는다. 다른 웹사이트가 이 서버를 몰래 부르는 것을 막는다."""
        port = self.server.server_address[1]
        hosts = {f"localhost:{port}", f"127.0.0.1:{port}"}
        origin = self.headers.get("Origin")
        return self.headers.get("Host") in hosts and (origin is None or origin in {"http://" + h for h in hosts})

    def inside(self, base: Path, path: Path, **kw):
        """base 폴더 밖의 파일은 내주지 않는다 (../ 로 빠져나가기 방지)."""
        try:
            path.resolve().relative_to(base.resolve())
        except ValueError:
            return self.send(404, {"error": "없음"})
        return self.file(path, **kw)

    def do_GET(self):
        if not self.allowed():
            return self.send(403, {"error": "허용되지 않은 요청"})
        u = urllib.parse.urlparse(self.path)
        p = urllib.parse.unquote(u.path)
        if p in ("/", "/index.html"):
            return self.file(WEB / "index.html", cache=False)
        if p.startswith("/web/"):
            return self.inside(WEB, WEB / p[5:], cache=False)
        if p.startswith("/thumb/"):
            return self.inside(THUMB, THUMB / p[7:])
        if p.startswith("/orig/"):
            pid = p[6:]
            if pid.split("/", 1)[0] not in CONFIG["sets"]:
                return self.send(404, {"error": "없음"})
            return self.inside(PHOTO_ROOT / CONFIG["sets"][pid.split("/", 1)[0]], orig_path(pid))
        if p == "/api/data":
            names, film = DATA / "scene-names.json", DATA / "film-match.json"
            return self.send(200, {
                "film": json.loads(film.read_text(encoding="utf-8")) if film.exists() else {},
                "photos": json.loads((DATA / "photos.json").read_text(encoding="utf-8")),
                "scenes": json.loads((DATA / "scenes.json").read_text(encoding="utf-8")),
                "names": json.loads(names.read_text(encoding="utf-8")) if names.exists() else {},
                "users": USERS, "voters": VOTERS, "total": CONFIG["total"], "tags": CONFIG["tags"], "album": CONFIG["album"]["total"],
                "extra_cost": CONFIG["extra_cost"], "export_note": CONFIG["export_note"],
            })
        if p == "/api/picks":
            return self.send(200, {u_: load_picks(u_) for u_ in USERS})
        if p == "/api/worldcup":
            return self.send(200, load_wc())
        if p == "/api/export-plan":
            q = urllib.parse.parse_qs(u.query)
            return self.send(200, export_plan(q.get("pre", ["0"])[0] == "1"))
        self.send(404, {"error": "없음"})

    def do_POST(self):
        if not self.allowed():
            return self.send(403, {"error": "허용되지 않은 요청"})
        n = int(self.headers.get("Content-Length") or 0)
        body = json.loads(self.rfile.read(n) or b"{}")
        p = urllib.parse.urlparse(self.path).path
        if p == "/api/pick":
            user, pid = body.get("user"), body.get("id")
            if user not in USERS or not pid:
                return self.send(400, {"error": "잘못된 요청"})
            with LOCK:
                picks = load_picks(user)
                rec = picks.get(pid, {})
                for k in ("v", "stars", "tags"):
                    if k in body:
                        if body[k] in (None, "", 0, []):
                            rec.pop(k, None)
                        else:
                            rec[k] = body[k]
                if rec:
                    rec["at"] = time.strftime("%Y-%m-%d %H:%M:%S")
                    picks[pid] = rec
                else:
                    picks.pop(pid, None)
                write_json(picks_path(user), picks)
                with open(DATA / "picks-log.jsonl", "a", encoding="utf-8") as f:
                    f.write(json.dumps({"t": time.time(), **body}, ensure_ascii=False) + "\n")
            return self.send(200, {"ok": True, "rec": rec})
        if p == "/api/worldcup":
            # 추리기·월드컵 진행 상태. picks 파일과 따로 data/worldcup.json 에만 쓴다.
            state = body.get("state")
            if not isinstance(state, dict):
                return self.send(400, {"error": "잘못된 요청"})
            with LOCK:
                cur = load_wc()
                if body.get("rev") != cur.get("rev", 0):
                    return self.send(409, {"error": "다른 창에서 먼저 저장했어요", "rev": cur.get("rev", 0)})
                state["rev"] = cur.get("rev", 0) + 1
                state["saved"] = time.strftime("%Y-%m-%d %H:%M:%S")
                write_json(WC_FILE, state)
            return self.send(200, {"ok": True, "rev": state["rev"]})
        if p == "/api/scene-name":
            with LOCK:
                f = DATA / "scene-names.json"
                names = json.loads(f.read_text(encoding="utf-8")) if f.exists() else {}
                if body.get("name"):
                    names[str(body["scene"])] = body["name"]
                else:
                    names.pop(str(body["scene"]), None)
                write_json(f, names)
            return self.send(200, {"ok": True})
        if p == "/api/export":
            with LOCK:
                items = export_plan(bool(body.get("pre")))["items"]
                dst = PHOTO_ROOT / CONFIG["select_dir"]
                dst.mkdir(exist_ok=True)
                copied, renamed, skipped = [], [], []
                for it in items:
                    src, target = orig_path(it["id"]), dst / it["name"]
                    if target.exists():
                        skipped.append(it["name"])
                        continue
                    # 원본과 내용이 똑같은 복사본일 때만 이름을 바꾼다. 다른 파일이면 건드리지 않고 새로 복사한다
                    old = next((o for o in it["olds"] if filecmp.cmp(src, dst / o, shallow=False)), None)
                    if old:
                        (dst / old).rename(target)
                        renamed.append([old, it["name"]])
                    else:
                        shutil.copy2(src, target)
                        copied.append(it["name"])
            lines = ["파일명,꼬리표,앨범,원본"] + [f'{it["name"]},{" ".join(it["tags"])},{it["album"] or ""},{it["id"]}' for it in items]
            stamp = time.strftime("%Y%m%d-%H%M%S")
            (DATA / f"export-{stamp}.csv").write_text("\n".join(lines), encoding="utf-8-sig")
            return self.send(200, {"copied": copied, "renamed": renamed, "skipped": skipped, "dir": str(dst)})
        self.send(404, {"error": "없음"})


WC_FILE = DATA / "worldcup.json"


def load_wc():
    return json.loads(WC_FILE.read_text(encoding="utf-8")) if WC_FILE.exists() else {"rev": 0}


def backup_picks():
    """시작할 때마다 고른 기록을 data/backup/<시각>/ 에 복사 (최근 30개 유지)."""
    import shutil, time
    files = sorted(DATA.glob("picks-*.json*")) + sorted(DATA.glob("scene-names.json")) + sorted(DATA.glob("worldcup.json"))
    if not files:
        return
    dst = DATA / "backup" / time.strftime("%Y%m%d-%H%M%S")
    dst.mkdir(parents=True, exist_ok=True)
    for f in files:
        shutil.copy2(f, dst / f.name)
    olds = sorted((DATA / "backup").iterdir())
    for d in olds[:-30]:
        shutil.rmtree(d, ignore_errors=True)


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8790
    if not (DATA / "photos.json").exists():
        raise SystemExit("아직 사진 분석을 안 했어요. python3 tools/prepare.py 를 먼저 돌려 주세요.")
    if SAMPLE:
        print("config.json 이 없어서 샘플 사진으로 켜요.")
    backup_picks()
    srv = ThreadingHTTPServer(("127.0.0.1", port), H)
    print(f"셀렉 화면: http://localhost:{port}", flush=True)
    srv.serve_forever()


if __name__ == "__main__":
    main()
