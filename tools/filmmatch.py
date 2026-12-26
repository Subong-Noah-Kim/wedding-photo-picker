"""필름 사진마다 구도가 가장 비슷한 디지털 사진을 찾는다. 결과: data/film-match.json  {필름 id: [디지털 id, 비슷한 정도]}
필름에는 촬영 시각이 없어서, 맥 내장 이미지 인식 특징값 + '한 롤은 찍은 순서대로(또는 거꾸로) 스캔된다'는 조건으로 정한다.
사용: python3 tools/filmmatch.py   (numpy 필요. 사진과 고른 기록은 읽기도 고치기도 하지 않고 미리보기만 읽는다)
"""
import json
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).parent))
from common import CACHE, DATA, ROOT, thumb_path, write_json  # noqa: E402

BACK = 0.04   # 순서를 거슬러 가면 1분마다 깎는 점수. 카메라를 번갈아 써서 조금씩 오가는 건 허용한다

FIX_FILE = DATA / "film-fix.json"   # 눈으로 보고 바로잡을 짝 {"필름/0001.jpg": "원본/IMG_0001.jpg"}. 없어도 된다


def features(photos):
    exe = CACHE / "filmprint"
    if not exe.exists():
        subprocess.run(["swiftc", "-O", str(ROOT / "tools" / "filmprint.swift"), "-o", str(exe)], check=True)
    with tempfile.TemporaryDirectory() as d:
        (Path(d) / "list.txt").write_text("\n".join(str(thumb_path(p["id"])) for p in photos))
        subprocess.run([str(exe), f"{d}/list.txt", f"{d}/out.f32"], check=True)
        return np.fromfile(f"{d}/out.f32", "<f4").reshape(len(photos), -1).astype(float)


def unit(a):   # 필름·디지털의 평균 색감 차이를 빼고 길이를 1로
    a = a - a.mean(0)
    return a / np.linalg.norm(a, axis=1, keepdims=True)


def in_order(m):
    """시간이 절대 거꾸로 가지 않는 짝 중 점수 합이 가장 큰 것."""
    n, k = m.shape
    best, arg = m[0], []
    for r in range(1, n):
        c = np.maximum.accumulate(best)
        arg.append(np.maximum.accumulate(np.where(best >= c, np.arange(k), 0)))
        best = c + m[r]
    path = [int(best.argmax())]
    for a in reversed(arg):
        path.append(int(a[path[-1]]))
    return best.max(), path[::-1]


def relaxed(m, guide, t):
    cand = [np.unique(np.r_[np.argsort(-m[r])[:200], np.where(np.abs(t - t[guide[r]]) <= 240)[0]]) for r in range(len(m))]
    best, arg = m[0][cand[0]], []
    for r in range(1, len(m)):
        back = np.maximum(0, t[cand[r - 1]][:, None] - t[cand[r]][None, :]) / 60
        sc = best[:, None] - BACK * back
        q = sc.argmax(0)
        arg.append(q)
        best = sc[q, np.arange(len(cand[r]))] + m[r][cand[r]]
    j = int(best.argmax())
    path = [int(cand[-1][j])]
    for r in range(len(m) - 1, 0, -1):
        j = arg[r - 1][j]
        path.append(int(cand[r - 1][j]))
    return path[::-1]


def main():
    photos = json.loads((DATA / "photos.json").read_text(encoding="utf-8"))
    film = [i for i, p in enumerate(photos) if p["set"] == "필름"]
    digi = sorted((i for i, p in enumerate(photos) if p["set"] != "필름" and p["t"]), key=lambda i: photos[i]["t"])
    if not film or not digi:
        write_json(DATA / "film-match.json", {})
        return print("필름 사진이나 촬영 시각이 있는 디지털 사진이 없어서 짝짓기를 건너뛰어요")
    x = features(photos)
    t = np.array([photos[i]["t"] for i in digi])
    with np.errstate(all="ignore"):   # 맥 numpy 가 곱셈에서 내는 헛경고
        m = unit(x[film]) @ unit(x[digi]).T
    assert np.isfinite(m).all()
    out, rolls = {}, {}
    for r, i in enumerate(film):
        rolls.setdefault(photos[i]["scene"], []).append(r)
    for rs in rolls.values():
        (s1, p1), (s2, p2) = in_order(m[rs]), in_order(m[rs[::-1]])
        path = relaxed(m[rs[::-1]], p2, t)[::-1] if s2 > s1 else relaxed(m[rs], p1, t)
        for r, j in zip(rs, path):
            out[photos[film[r]]["id"]] = [photos[digi[j]]["id"], round(float(m[r, j]), 3)]
    row, col = {photos[i]["id"]: r for r, i in enumerate(film)}, {photos[i]["id"]: c for c, i in enumerate(digi)}
    fix = json.loads(FIX_FILE.read_text(encoding="utf-8")) if FIX_FILE.exists() else {}
    for f, d in fix.items():
        if f in row and d in col:
            out[f] = [d, round(float(m[row[f], col[d]]), 3)]
    write_json(DATA / "film-match.json", out)
    print(f"필름 {len(out)}장 짝지음 (비슷한 정도 0.5 미만 {sum(s < 0.5 for _, s in out.values())}장)")


if __name__ == "__main__":
    main()
