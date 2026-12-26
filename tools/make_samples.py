"""실제 사진 없이 도구를 써 볼 수 있게 그림으로 된 샘플 '웨딩 사진'을 만든다. 결과: samples/photos/
모두 코드로 그린 그림이라 초상권·저작권 걱정 없이 화면을 공개할 수 있다.
사용: python3 tools/make_samples.py
"""
import random
import sys
from datetime import datetime, timedelta
from multiprocessing import Pool
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

sys.path.insert(0, str(Path(__file__).parent))
from common import ROOT  # noqa: E402

OUT = ROOT / "samples" / "photos"
AA = 2                               # 두 배로 그려서 줄인다(가장자리가 매끈해짐)
SKIN, HAIR, SUIT, DRESS = "#f3cdb0", "#3a2a24", "#2d3446", "#fffdf8"
# 장면: 이름, 위쪽 색, 아래쪽 색, 바닥 색, 꽃 색
SCENES = [
    ("studio", "#efe6da", "#e3d5c3", "#d3c1aa", "#d9626b"),
    ("garden", "#cfe6ef", "#e9f3e2", "#8fb57a", "#f2b84b"),
    ("window", "#d9dfe6", "#c3ccd6", "#8d97a3", "#ffffff"),
    ("red", "#7d2f33", "#5d2127", "#3d161b", "#f4d6d0"),
    ("sea", "#ffd3a8", "#f59a86", "#5e7fa3", "#f7f0c6"),
    ("night", "#1f2747", "#38406b", "#171c33", "#b9a4ff"),
]


def rgb(h):
    return tuple(int(h[i:i + 2], 16) for i in (1, 3, 5))


def backdrop(scene, W, H, seed):
    name, top, bottom, floor, _ = scene
    y = np.linspace(0, 1, H)[:, None, None]
    im = Image.fromarray(np.broadcast_to(np.array(rgb(top)) * (1 - y) + np.array(rgb(bottom)) * y, (H, W, 3)).astype("uint8").copy())
    d, r, fy = ImageDraw.Draw(im), random.Random(seed), int(H * 0.78)
    if name == "garden":
        for _ in range(26):
            x, s = r.uniform(0, W), r.uniform(.06, .16) * H
            d.ellipse([x - s, fy - s * 1.1, x + s, fy + s * .7], fill=r.choice(["#7fa86b", "#97bd80", "#6d9a5d"]))
    elif name == "window":
        for k in range(3):
            x = W * (.08 + .31 * k)
            d.rectangle([x, H * .08, x + W * .23, H * .6], fill="#f8fbff")
            d.line([x + W * .115, H * .08, x + W * .115, H * .6], fill="#aab4c0", width=W // 120)
            d.line([x, H * .33, x + W * .23, H * .33], fill="#aab4c0", width=W // 120)
    elif name == "red":
        for k in range(9):
            x = W * k / 8
            d.polygon([(x - W * .03, 0), (x + W * .03, 0), (x + W * .045, fy), (x - W * .045, fy)], fill="#6c282d")
    elif name == "sea":
        d.ellipse([W * .62, H * .2, W * .62 + H * .13, H * .33], fill="#fff1d0")
        d.rectangle([0, int(H * .62), W, fy], fill="#7c9cbd")
    elif name == "night":
        for _ in range(70):
            x, yy, s = r.uniform(0, W), r.uniform(0, H * .6), r.uniform(.001, .004) * H
            d.ellipse([x - s, yy - s, x + s, yy + s], fill="#ffe9b8")
    d.rectangle([0, fy, W, H], fill=floor)
    return im


def face(d, x, y, s, closed, smile):
    for dx in (-.32, .32):
        ex = x + dx * s
        if closed:
            d.line([ex - s * .13, y, ex + s * .13, y], fill=HAIR, width=max(2, int(s * .06)))
        else:
            d.ellipse([ex - s * .08, y - s * .1, ex + s * .08, y + s * .1], fill=HAIR)
        d.ellipse([ex - s * .14 + dx * s * .3, y + s * .2, ex + s * .14 + dx * s * .3, y + s * .38], fill="#f0ab98")
    d.arc([x - s * .28, y - s * .05, x + s * .28, y + s * (.35 + .25 * smile)], 25, 155, fill="#a9473f", width=max(2, int(s * .07)))


def flowers(d, x, y, s, color, seed):
    r = random.Random(seed)
    d.polygon([(x - s * .25, y), (x + s * .25, y), (x, y + s * 1.5)], fill="#6f9a62")
    for _ in range(16):
        a, b, q = x + r.uniform(-.75, .75) * s, y + r.uniform(-.6, .5) * s, s * r.uniform(.2, .32)
        d.ellipse([a - q, b - q, a + q, b + q], fill=r.choice([color, color, "#fff6ee", "#86ad74"]))


def draw(shot):
    W, H = [v * AA for v in ((1200, 800) if shot["wide"] else (800, 1200))]
    sc = SCENES[shot["scene"]]
    im = backdrop(sc, W, H, shot["scene"] * 100)
    d = ImageDraw.Draw(im)
    u = min(W, H) * shot["size"]                      # 얼굴 반지름
    cx, top, gap = W * shot["x"], H * shot["y"], u * shot["gap"]
    bottom = max(H * .93, top + u * 7)
    if shot["who"] != "bride":                        # 신랑
        x, y = cx - gap, top
        d.rounded_rectangle([x - u * 1.35, y + u * 1.15, x + u * 1.35, y + u * 5], u * .6, fill=SUIT)
        d.rectangle([x - u * 1.0, y + u * 4, x - u * .08, bottom], fill=SUIT)
        d.rectangle([x + u * .08, y + u * 4, x + u * 1.0, bottom], fill=SUIT)
        d.polygon([(x - u * .45, y + u * 1.1), (x + u * .45, y + u * 1.1), (x, y + u * 2.6)], fill="#ffffff")
        d.polygon([(x - u * .3, y + u * 1.2), (x + u * .3, y + u * 1.45), (x + u * .3, y + u * 1.2), (x - u * .3, y + u * 1.45)], fill="#1b1f2b")
        d.ellipse([x - u * 1.03, y - u * 1.18, x + u * 1.03, y + u * .7], fill=HAIR)
        d.ellipse([x - u * .92, y - u * .85, x + u * .92, y + u * 1.12], fill=SKIN)
        d.pieslice([x - u * .97, y - u * 1.12, x + u * .97, y + u * .45], 180, 360, fill=HAIR)
        face(d, x + u * shot["turn"], y + u * .12, u, shot["closed"] == 1, shot["smile"])
    if shot["who"] != "groom":                        # 신부
        x, y = cx + gap, top + u * .45
        d.polygon([(x - u * .9, y - u * .6), (x + u * .9, y - u * .6), (x + u * 2.3, bottom), (x - u * 1.2, bottom)], fill="#f5f0ea")
        d.ellipse([x - u * 1.08, y - u * 1.18, x + u * 1.08, y + u * 1.5], fill=HAIR)
        d.rectangle([x - u * .28, y + u * .8, x + u * .28, y + u * 1.6], fill=SKIN)
        d.ellipse([x - u * 1.0, y + u * 1.25, x + u * 1.0, y + u * 2.4], fill=SKIN)
        d.polygon([(x - u * .95, y + u * 1.75), (x + u * .95, y + u * 1.75), (x + u * .7, y + u * 3.4), (x + u * 2.3, bottom), (x - u * 2.3, bottom), (x - u * .7, y + u * 3.4)], fill=DRESS)
        d.line([(x - u * .68, y + u * 3.4), (x + u * .68, y + u * 3.4)], fill="#e2d7c8", width=max(2, int(u * .07)))
        d.ellipse([x - u * .88, y - u * .85, x + u * .88, y + u * 1.08], fill=SKIN)
        d.pieslice([x - u * .95, y - u * 1.1, x + u * .95, y + u * .35], 180, 360, fill=HAIR)
        face(d, x + u * shot["turn"], y + u * .12, u, shot["closed"] == 2, shot["smile"])
        flowers(d, x - u * .55, y + u * (3.2 - shot["lift"]), u * 1.05, sc[4], shot["scene"])
    im = im.resize((W // AA, H // AA), Image.LANCZOS)
    a = np.asarray(im).astype(np.float32)
    rng = np.random.default_rng(shot["seed"])
    if shot["film"]:                                  # 필름 느낌: 따뜻한 색, 옅은 검정, 굵은 입자
        a = a * [1.0, .95, .84] * .88 + [26, 20, 16] + rng.normal(0, 11, a.shape[:2])[:, :, None]
    else:
        a += rng.normal(0, 3, a.shape)
    if shot["shake"]:                                 # 손떨림
        a = np.mean([np.roll(a, k * 2, axis=1) for k in range(-7, 8)], axis=0)
    im = Image.fromarray(np.clip(a, 0, 255).astype("uint8"))
    ex = Image.Exif()
    ex[272] = "Sample Film Scanner" if shot["film"] else "Sample Camera"
    if not shot["film"]:
        t = shot["t"]
        ex.get_ifd(0x8769).update({36867: t.strftime("%Y:%m:%d %H:%M:%S"), 37521: f"{t.microsecond // 10000:02d}"})
    path = OUT / ("필름-jpg" if shot["film"] else "원본-jpg") / shot["file"]
    im.save(path, quality=88, exif=ex)


def plan():
    r, shots, n = random.Random(7), [], 1
    for s in range(len(SCENES)):
        t = datetime(2030, 5, 4, 10, 0) + timedelta(minutes=25 * s)
        for b in range(7):                            # 장면마다 구도 7개, 구도마다 연사 2~6장
            base = {"scene": s, "wide": r.random() < .3, "who": r.choice(["both", "both", "both", "bride", "groom"]),
                    "size": r.uniform(.07, .13), "x": r.uniform(.36, .64), "y": r.uniform(.24, .36), "gap": r.uniform(1.15, 1.6),
                    "smile": r.random(), "lift": r.uniform(0, 1.2), "turn": r.uniform(-.2, .2)}
            if base["who"] != "both":
                base["gap"] = 0
            if base["wide"]:
                base["y"] -= .05
            for _ in range(r.randint(2, 6)):
                j = {**base, "x": base["x"] + r.uniform(-.008, .008), "turn": base["turn"] + r.uniform(-.1, .1), "lift": base["lift"] + r.uniform(-.1, .1),
                     "smile": r.random(), "closed": r.choice([0, 0, 0, 0, 1, 2]), "shake": r.random() < .08, "film": False, "t": t, "seed": n, "file": f"SAMPLE_{n:04d}.jpg"}
                shots.append(j)
                n += 1
                t += timedelta(seconds=r.uniform(.3, .9))
            t += timedelta(seconds=r.uniform(20, 70))
    # 필름은 구도마다 한 장 정도 같이 찍은 것으로 친다. 2번 롤은 거꾸로 스캔된 것으로 만든다
    firsts = [x for i, x in enumerate(shots) if i == 0 or (x["t"] - shots[i - 1]["t"]).total_seconds() > 5]
    for roll, part in ((1, firsts[:21:2]), (2, firsts[21::2][::-1])):
        for k, x in enumerate(part, 1):
            shots.append({**x, "x": x["x"] + .01, "size": x["size"] * 1.04, "film": True, "shake": False, "closed": 0, "seed": roll * 1000 + k, "file": f"{roll:04d}{k:04d}.jpg"})
    return shots


def main():
    shots = plan()
    for d in ("원본-jpg", "필름-jpg", "셀렉본"):
        (OUT / d).mkdir(parents=True, exist_ok=True)
    with Pool(4) as p:
        p.map(draw, shots, chunksize=8)
    print(f"샘플 {len(shots)}장 (디지털 {sum(not s['film'] for s in shots)} · 필름 {sum(s['film'] for s in shots)}): {OUT}")


if __name__ == "__main__":
    main()
