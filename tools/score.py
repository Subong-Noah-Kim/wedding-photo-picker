"""③ 장면·연사 묶기 + ④ 흔들림·눈 감음 점수 + 연사마다 추천.
입력: data/index.json, data/faces.jsonl   결과: data/photos.json, data/scenes.json
사용: python tools/score.py
"""
import json
import sys
from datetime import datetime
from multiprocessing import Pool
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).parent))
from common import CONFIG, DATA, orig_path, write_json  # noqa: E402

EYE_CLOSED = 0.13     # 눈 높이/너비 비율이 이보다 작으면 감은 눈 표시(정면 얼굴만). 0.13~0.17은 웃는 눈·내리뜬 눈이 많아서 표시 안 함
EYE_HALF = 0.13       # 반쯤 감음 표시는 끔(웃는 눈이 대부분이었음)
FRONTAL_YAW = 0.6     # 고개를 이보다 덜 돌린 얼굴만 눈을 본다(라디안)


def main_faces(faces):
    """배경 사람을 빼고 주인공 얼굴만: 가장 큰 얼굴 높이의 55% 이상."""
    if not faces:
        return []
    hmax = max(f["box"][3] for f in faces)
    return [f for f in faces if f["box"][3] >= hmax * 0.55 and f["box"][3] >= 0.025]


def sharpness(args):
    pid, boxes = args
    im = Image.open(orig_path(pid)).convert("L")
    W, H = im.size
    if boxes:
        x0 = min(b[0] for b in boxes); y0 = min(b[1] for b in boxes)
        x1 = max(b[0] + b[2] for b in boxes); y1 = max(b[1] + b[3] for b in boxes)
        mx, my = (x1 - x0) * 0.15, (y1 - y0) * 0.15
        box = (max(0, (x0 - mx) * W), max(0, (y0 - my) * H), min(W, (x1 + mx) * W), min(H, (y1 + my) * H))
    else:
        box = (W * 0.25, H * 0.25, W * 0.75, H * 0.75)
    a = np.asarray(im.crop(tuple(int(v) for v in box)), dtype=np.float32)
    if a.shape[0] < 8 or a.shape[1] < 8:
        return pid, 0.0
    lap = 4 * a[1:-1, 1:-1] - a[:-2, 1:-1] - a[2:, 1:-1] - a[1:-1, :-2] - a[1:-1, 2:]
    return pid, float(lap.var())


def ham(a, b):
    return bin(int(a, 16) ^ int(b, 16)).count("1")


def hm(t):
    return datetime.fromtimestamp(t).strftime("%H:%M") if t else ""


def main():
    idx = json.loads((DATA / "index.json").read_text(encoding="utf-8"))
    faces = {}
    for line in (DATA / "faces.jsonl").read_text(encoding="utf-8").splitlines():
        if line.strip():
            o = json.loads(line)
            faces[o["id"]] = o["faces"]
    photos = {p["id"]: p for p in idx}
    for p in idx:
        fs = faces.get(p["id"], [])
        mf = main_faces(fs)
        p["nfaces"] = len(mf)
        p["face"] = max(mf, key=lambda f: f["box"][3])["box"] if mf else None
        qs = [f["q"] for f in mf if "q" in f]
        p["fq"] = round(sum(qs) / len(qs), 3) if qs else None
        eyes = [min(f["le"], f["re"]) for f in mf if "le" in f and "re" in f and abs(f.get("yaw", 0)) < FRONTAL_YAW]
        p["eye"] = round(min(eyes), 3) if eyes else None
        p["closed"] = sum(1 for e in eyes if e < EYE_CLOSED)
        p["half"] = sum(1 for e in eyes if EYE_CLOSED <= e < EYE_HALF)
        p["_boxes"] = [f["box"] for f in mf]

    print("선명도 재는 중...", flush=True)
    with Pool(8) as pool:
        for pid, s in pool.imap_unordered(sharpness, [(p["id"], p["_boxes"]) for p in idx], chunksize=16):
            photos[pid]["sharp"] = round(s, 1)

    # 장면·연사
    scenes = []
    order = []
    orig = sorted([p for p in idx if p["set"] != "필름"], key=lambda p: (p["t"] or 0, p["file"]))
    film = sorted([p for p in idx if p["set"] == "필름"], key=lambda p: p["file"])
    burst_id = 0
    prev = None
    for p in orig:
        if prev is None or (p["t"] or 0) - (prev["t"] or 0) > CONFIG["scene_gap_sec"]:
            scenes.append({"id": len(scenes), "set": "원본", "start": p["t"], "photos": []})
        same_burst = (prev is not None and p["cam"] == prev["cam"] and p["t"] and prev["t"]
                      and p["t"] - prev["t"] <= CONFIG["burst_gap_sec"]
                      and ham(p["hash"], prev["hash"]) <= CONFIG["burst_hash_dist"]
                      and scenes[-1]["photos"])
        if not same_burst:
            burst_id += 1
        p["burst"] = burst_id
        p["scene"] = scenes[-1]["id"]
        scenes[-1]["photos"].append(p["id"])
        scenes[-1]["end"] = p["t"]
        prev = p
        order.append(p)
    prev = None
    for p in film:
        roll = p["file"][:4]   # 필름은 파일명 앞 4글자를 롤 번호로 본다
        if prev is None or prev["file"][:4] != roll:
            scenes.append({"id": len(scenes), "set": "필름", "roll": roll, "photos": []})
        if not (prev is not None and prev["file"][:4] == roll and ham(p["hash"], prev["hash"]) <= 12):
            burst_id += 1
        p["burst"] = burst_id
        p["scene"] = scenes[-1]["id"]
        scenes[-1]["photos"].append(p["id"])
        prev = p
        order.append(p)

    # 장면 안 선명도 순위 → 흔들림 표시
    for sc in scenes:
        vals = np.array([photos[i]["sharp"] for i in sc["photos"]])
        fvals = [photos[i]["sharp"] for i in sc["photos"] if photos[i]["nfaces"]]
        med = float(np.median(fvals)) if fvals else 0
        ranks = vals.argsort().argsort() / max(len(vals) - 1, 1)
        for i, r in zip(sc["photos"], ranks):
            p = photos[i]
            p["sharp_pct"] = round(float(r), 3)
            # 흔들림 표시는 얼굴 있는 사진만(디테일·아웃포커스 컷은 일부러 흐린 경우가 많음)
            p["blur"] = bool(p["nfaces"] and p["sharp"] < med * 0.25)

    # 연사 안 순위 → 추천
    bursts = {}
    for p in order:
        bursts.setdefault(p["burst"], []).append(p)
    for b in bursts.values():
        sv = np.array([p["sharp"] for p in b])
        srank = sv.argsort().argsort() / max(len(b) - 1, 1) if len(b) > 1 else np.ones(1)
        for p, sr in zip(b, srank):
            eye_ok = 1.0 if p["eye"] is None else float(np.clip((p["eye"] - 0.15) / 0.12, 0, 1))
            fq = p["fq"] if p["fq"] is not None else 0.5
            s = 0.4 * float(sr) + 0.35 * fq + 0.25 * eye_ok
            if p["blur"]:
                s -= 0.3
            if p["closed"]:
                s -= 0.25
            p["score"] = round(s, 3)
        ranked = sorted(b, key=lambda p: -p["score"])
        keep = 1 if len(b) < 6 else 2
        for k, p in enumerate(ranked):
            p["rank"] = k + 1
            p["bsize"] = len(b)
            p["rec"] = k < keep and not (len(b) == 1 and p["blur"] and p["closed"])

    out = []
    for p in order:
        p.pop("_boxes", None)
        flags = []
        if p["closed"]:
            flags.append(f"눈 감김?{'·' + str(p['closed']) + '명' if p['nfaces'] > 1 else ''}")
        elif p["half"]:
            flags.append("눈 반쯤")
        if p["blur"]:
            flags.append("흔들림")
        if p["hi"] > 0.08:
            flags.append("밝음 날아감")
        p["flags"] = flags
        out.append(p)
    for sc in scenes:
        n = len(sc["photos"])
        sc["n"] = n
        sc["n_rec"] = sum(1 for i in sc["photos"] if photos[i]["rec"])
        sc["label"] = (f"필름 롤 {sc['roll']}" if sc["set"] == "필름"
                       else f"{hm(sc['start'])}–{hm(sc['end'])}")
    write_json(DATA / "photos.json", out)
    write_json(DATA / "scenes.json", scenes)
    rec = sum(1 for p in out if p["rec"])
    print(f"사진 {len(out)}장 · 장면 {len(scenes)}개 · 연사 묶음 {len(bursts)}개 · 추천 {rec}장")
    print(f"눈 감음 {sum(1 for p in out if p['closed'])} · 반쯤 {sum(1 for p in out if p['half'] and not p['closed'])}"
          f" · 흔들림 {sum(1 for p in out if p['blur'])}")


if __name__ == "__main__":
    main()
