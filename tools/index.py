"""① 목록·촬영시각 + ② 미리보기(긴 변 400px) + 그림 지문(dhash)·노출.
결과: data/index.json   사용: python tools/index.py
"""
import sys
from datetime import datetime
from multiprocessing import Pool

import numpy as np
from PIL import Image, ImageOps

sys.path.insert(0, str(__import__("pathlib").Path(__file__).parent))
from common import CONFIG, DATA, PHOTO_ROOT, photo_id, thumb_path, write_json  # noqa: E402


def dhash(im: Image.Image) -> str:
    g = np.asarray(im.convert("L").resize((9, 8), Image.LANCZOS), dtype=np.int16)
    bits = (g[:, 1:] > g[:, :-1]).flatten()
    return "%016x" % int("".join("1" if b else "0" for b in bits), 2)


def one(args):
    set_name, path = args
    pid = photo_id(set_name, path.name)
    im = Image.open(path)
    exif = im.getexif()
    sub = exif.get_ifd(0x8769)
    t = None
    if sub.get(36867):
        try:
            t = datetime.strptime(sub[36867], "%Y:%m:%d %H:%M:%S").timestamp()
            ss = str(sub.get(37521) or "0").strip() or "0"
            t += float("0." + ss)
        except ValueError:
            t = None
    im = ImageOps.exif_transpose(im)
    w, h = im.size
    tp = thumb_path(pid)
    if not tp.exists():
        tp.parent.mkdir(parents=True, exist_ok=True)
        th = im.copy()
        th = th.convert("RGB")
        th.thumbnail((400, 400), Image.LANCZOS)
        th.save(tp, quality=85)
    small = im.convert("L")
    small.thumbnail((600, 600))
    a = np.asarray(small)
    return {
        "id": pid, "set": set_name, "file": path.name, "t": t,
        "cam": exif.get(272) or "", "w": w, "h": h,
        "hash": dhash(im),
        "hi": round(float((a >= 250).mean()), 4), "lo": round(float((a <= 5).mean()), 4),
        "mean": round(float(a.mean()), 1),
    }


def main():
    jobs = []
    for set_name, sub in CONFIG["sets"].items():
        for p in sorted((PHOTO_ROOT / sub).glob("*")):
            if p.suffix.lower() in (".jpg", ".jpeg") and not p.name.startswith("."):
                jobs.append((set_name, p))
    print(f"사진 {len(jobs)}장 목록·미리보기 만드는 중...", flush=True)
    out = []
    with Pool(8) as pool:
        for i, r in enumerate(pool.imap(one, jobs, chunksize=16), 1):
            out.append(r)
            if i % 500 == 0:
                print(f"  {i}/{len(jobs)}", flush=True)
    write_json(DATA / "index.json", out)
    print(f"저장: {DATA / 'index.json'} ({len(out)}장)")


if __name__ == "__main__":
    main()
