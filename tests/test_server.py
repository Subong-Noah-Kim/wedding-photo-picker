"""서버 시험. 임시 폴더에 가짜 사진과 설정을 만들어서 돌린다(실제 기록은 건드리지 않음).
사용: python3 -m unittest discover tests
"""
import http.client
import json
import os
import socket
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CFG = {"voters": ["가", "나", "다"], "total": 3, "album": {"total": 2, "suffix": "(책{n})"},
       "tags": [{"key": "F", "name": "액자", "suffix": "(액자)", "need": 1}, {"key": "M", "name": "메모", "suffix": "(메모)"}]}
IDS = [f"원본/IMG_{i}.jpg" for i in range(1, 6)]


class ServerTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        t = self.dir = Path(self.tmp.name)
        (t / "p" / "원본-jpg").mkdir(parents=True)
        (t / "d").mkdir()
        for i in IDS:
            (t / "p" / "원본-jpg" / i.split("/")[1]).write_bytes(i.encode())
        (t / "secret.txt").write_text("비밀", encoding="utf-8")
        (t / "d" / "photos.json").write_text("[]")
        (t / "d" / "scenes.json").write_text("[]")
        self.out = t / "p" / "셀렉본"
        self.start(CFG)

    def start(self, cfg):
        (self.dir / "c.json").write_text(json.dumps({"photo_root": str(self.dir / "p"), **cfg}), encoding="utf-8")
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            self.port = s.getsockname()[1]
        env = {**os.environ, "SELECT_CONFIG": str(self.dir / "c.json"), "SELECT_DATA": str(self.dir / "d"), "PYTHONDONTWRITEBYTECODE": "1"}
        self.proc = subprocess.Popen([sys.executable, str(ROOT / "tools/server.py"), str(self.port)], env=env, stdout=subprocess.DEVNULL)
        for _ in range(100):
            try:
                return socket.create_connection(("127.0.0.1", self.port), 1).close()
            except OSError:
                time.sleep(.05)
        self.fail("서버가 안 켜짐")

    def tearDown(self):
        self.proc.terminate()
        self.proc.wait()
        self.tmp.cleanup()

    def call(self, path, body=None, headers=None):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        c.request("POST" if body is not None else "GET", path, json.dumps(body).encode() if body is not None else None, headers or {})
        r = c.getresponse()
        data = r.read()
        c.close()
        return r.status, (json.loads(data) if "json" in r.headers["Content-Type"] else data)

    def pick(self, user, i, **kw):
        st, r = self.call("/api/pick", {"user": user, "id": IDS[i], **kw})
        self.assertEqual(st, 200, r)

    def finals(self, *idx):
        for i in idx:
            self.pick("다", i, v="O")          # 한 명만 O 여도 1차 통과
            for s in ("2차", "3차", "4차", "최종"):
                self.pick(s, i, v="O")

    def names(self):
        return sorted(p.name for p in self.out.glob("*"))

    def test_config_reaches_web(self):
        d = self.call("/api/data")[1]
        self.assertEqual((d["voters"], d["total"], d["album"], [t["key"] for t in d["tags"]]), (["가", "나", "다"], 3, 2, ["F", "M"]))

    def test_dropped_stage_is_not_final(self):
        self.finals(0, 1)
        self.pick("3차", 1, v="X")
        self.assertEqual([x["id"] for x in self.call("/api/export-plan")[1]["items"]], [IDS[0]])

    def test_export_names_and_rename(self):
        self.finals(0, 1, 2)
        self.pick("최종", 1, tags=["M", "F"])
        self.call("/api/worldcup", {"rev": 0, "state": {"album": [IDS[4], IDS[1], IDS[0]]}})   # 최종이 아닌 IMG_5 는 세지 않는다
        self.assertEqual(self.call("/api/export", {"pre": True})[1]["copied"], ["IMG_2(액자)(메모)(책1).jpg"])
        self.call("/api/export", {"pre": False})
        self.assertEqual(self.names(), ["IMG_1(책2).jpg", "IMG_2(액자)(메모)(책1).jpg", "IMG_3.jpg"])
        self.call("/api/worldcup", {"rev": 1, "state": {"album": [IDS[0], IDS[1]]}})
        r = self.call("/api/export", {"pre": False})[1]
        self.assertEqual((len(r["copied"]), len(r["renamed"]), len(r["skipped"])), (0, 2, 1))
        self.assertEqual(self.names(), ["IMG_1(책1).jpg", "IMG_2(액자)(메모)(책2).jpg", "IMG_3.jpg"])

    def test_export_keeps_edited_file(self):
        self.finals(0)
        self.out.mkdir()
        (self.out / "IMG_1(보정).jpg").write_text("다른 파일", encoding="utf-8")
        (self.out / "IMG_9.jpg").write_text("x")
        self.assertEqual(self.call("/api/export-plan")[1]["extra"], ["IMG_9.jpg"])
        self.assertEqual(self.call("/api/export", {})[1]["copied"], ["IMG_1.jpg"])
        self.assertEqual((self.out / "IMG_1(보정).jpg").read_text(encoding="utf-8"), "다른 파일")

    def test_worldcup_conflict(self):
        self.assertEqual(self.call("/api/worldcup", {"rev": 0, "state": {}})[0], 200)
        self.assertEqual(self.call("/api/worldcup", {"rev": 0, "state": {}})[0], 409)

    def test_only_this_computer_and_folder(self):
        self.assertEqual(self.call("/api/picks", headers={"Host": "evil.example"})[0], 403)
        self.assertEqual(self.call("/api/export", {}, {"Origin": "https://evil.example"})[0], 403)
        self.assertEqual(self.call("/api/export", {}, {"Origin": f"http://localhost:{self.port}"})[0], 200)
        for p in ("/web/../config.example.json", "/web/%2e%2e/tools/server.py", "/thumb/../../README.md",
                  "/orig/%EC%9B%90%EB%B3%B8/../../secret.txt", "/web//etc/hosts"):
            self.assertEqual(self.call(p)[0], 404, p)
        self.assertEqual(self.call("/orig/%EC%9B%90%EB%B3%B8/IMG_1.jpg"), (200, IDS[0].encode()))

    def test_album_off(self):
        self.finals(0)
        self.call("/api/worldcup", {"rev": 0, "state": {"album": [IDS[0]]}})
        self.proc.terminate(); self.proc.wait()
        self.start({**CFG, "album": {"total": 0, "suffix": "(책{n})"}})
        self.assertEqual(self.call("/api/export-plan")[1]["items"][0]["name"], "IMG_1.jpg")

    def test_bad_config_stops(self):
        for bad in ({"voters": ["최종"]}, {"voters": []}, {"tags": [{"key": "O", "name": "x", "suffix": "(x)"}]}, {"tags": [{"key": "C", "name": "x", "suffix": "x/y"}]}):
            (self.dir / "bad.json").write_text(json.dumps(bad), encoding="utf-8")
            r = subprocess.run([sys.executable, str(ROOT / "tools/server.py"), "0"], capture_output=True, text=True, timeout=10,
                               env={**os.environ, "SELECT_CONFIG": str(self.dir / "bad.json"), "PYTHONDONTWRITEBYTECODE": "1"})
            self.assertIn("고쳐 주세요", r.stderr, bad)


if __name__ == "__main__":
    unittest.main()
