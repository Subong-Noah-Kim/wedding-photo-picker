"""사진 분석을 처음부터 끝까지 한 번에 돌린다: 목록·미리보기 → 얼굴 → 장면·연사·추천 → 필름 짝짓기.
사용: python3 tools/prepare.py   (중간에 끊겨도 다시 돌리면 미리보기와 얼굴은 이어서 한다)
"""
import json
import shutil
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import filmmatch  # noqa: E402
import index  # noqa: E402
import score  # noqa: E402
from common import CACHE, CONFIG, DATA, PHOTO_ROOT, ROOT, orig_path  # noqa: E402


def faces():
    out = DATA / "faces.jsonl"
    if not shutil.which("swiftc"):
        print("swiftc 가 없어서 얼굴 분석을 건너뛰어요. 맥에서 xcode-select --install 로 설치하면 눈 감음 표시와 필름 짝짓기도 돼요.")
        out.touch()
        return False
    exe = CACHE / "faces"
    if not exe.exists():
        subprocess.run(["swiftc", "-O", str(ROOT / "tools" / "faces.swift"), "-o", str(exe)], check=True)
    todo = DATA / "face-list.txt"
    todo.write_text("\n".join(f"{p['id']}\t{orig_path(p['id'])}" for p in json.loads((DATA / "index.json").read_text(encoding="utf-8"))), encoding="utf-8")
    subprocess.run([str(exe), str(todo), str(out)], check=True)
    return True


def main():
    if not (PHOTO_ROOT / CONFIG["sets"]["원본"]).is_dir():
        raise SystemExit(f"사진 폴더가 없어요: {PHOTO_ROOT / CONFIG['sets']['원본']}\nconfig.json 의 photo_root 와 sets 를 확인하거나, 샘플로 해 보려면 tools/make_samples.py 를 먼저 돌려 주세요.")
    index.main()
    ok = faces()
    score.main()
    if ok:
        filmmatch.main()
    print("준비가 끝났어요. 셀렉시작.command 를 열어 주세요.")


if __name__ == "__main__":
    main()
