"""셀렉 도구 공통 설정. 사진 폴더는 읽기만 한다.
config.json 이 있으면 그 설정으로 실제 사진을, 없으면 samples/ 의 샘플 사진을 쓴다.
"""
import json
import os
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CFG_FILE = Path(os.environ.get("SELECT_CONFIG") or (ROOT / "config.json"))
SAMPLE = not CFG_FILE.exists()
HOME = ROOT / "samples" if SAMPLE else ROOT                 # 샘플 기록이 실제 기록과 섞이지 않게 따로 둔다
DATA = Path(os.environ.get("SELECT_DATA") or (HOME / "data"))   # 테스트 때만 다른 폴더를 지정
CACHE = HOME / "cache"
THUMB = CACHE / "thumb"

STAGES = ["함께", "2차", "3차", "4차", "최종"]   # 함께 = 1차(고르는 사람들의 합집합). 각 단계는 앞 단계 O 중에서만 고른다
RESERVED_KEYS = "OXZUNAQW"                       # 크게 보기에서 이미 쓰는 단축키

CONFIG = {
    "photo_root": str(ROOT / "samples" / "photos"),
    "sets": {"원본": "원본-jpg", "필름": "필름-jpg"},      # 셀렉 대상 폴더. 필름은 없어도 된다
    "select_dir": "셀렉본",                               # 최종 복사 위치(사진 폴더 안)
    "scene_gap_sec": 300,                                 # 촬영 간격이 이보다 벌어지면 새 장면
    "burst_gap_sec": 3.0,                                 # 연사로 볼 최대 간격
    "burst_hash_dist": 16,                                # 연사로 볼 최대 그림 차이(64비트 dhash)
    "voters": ["신랑", "신부"],                            # 1차를 따로 고르는 사람
    "total": 30,                                          # 최종으로 고를 장수
    # need 가 있으면 '용처'(그 장수만큼 채울 칸), 없으면 메모용 꼬리표. suffix 는 내보낼 때 파일명 뒤에 붙는다
    "tags": [
        {"key": "C", "name": "청첩장", "suffix": "(선수정)", "need": 6},
        {"key": "L", "name": "20인치 액자", "suffix": "(20인치)", "need": 1},
        {"key": "S", "name": "8인치 액자", "suffix": "(8인치)", "need": 2},
        {"key": "B", "name": "컬러변환", "suffix": "(컬러변환요청)"},
    ],
    "album": {"total": 20, "suffix": "(앨범{n}P)"},        # total 을 0 으로 하면 앨범 기능을 끈다
    "extra_cost": "",                                     # total 을 넘겼을 때 옆에 보여 줄 추가 비용 안내
    "export_note": "업체에 보내는 것은 직접 해 주세요",
}


def check(cfg):
    """설정이 잘못되면 고른 기록이 엉키기 전에 멈춘다."""
    bad = []
    voters = cfg["voters"]
    if not voters or len(set(voters)) != len(voters):
        bad.append("voters 에는 서로 다른 이름을 1명 이상 적어 주세요")
    if any(not isinstance(v, str) or not v.strip() or v in STAGES or re.search(r'[/\\<>&"\']', v) for v in voters):
        bad.append(f"voters 에는 단계 이름({', '.join(STAGES)})이나 / \\ < > & 따옴표를 쓸 수 없어요")
    keys = [t.get("key", "") for t in cfg["tags"]]
    if len(set(keys)) != len(keys) or any(not re.fullmatch("[A-Z]", k) or k in RESERVED_KEYS for k in keys):
        bad.append(f"tags 의 key 는 서로 다른 영어 대문자 한 글자여야 하고 {' '.join(RESERVED_KEYS)} 는 쓸 수 없어요")
    for s in [t.get("suffix", "") for t in cfg["tags"]] + [cfg["album"]["suffix"].replace("{n}", "1")]:
        if not re.fullmatch(r"\([^()/]+\)", s):
            bad.append(f"suffix 는 (이런 모양)이어야 해요: {s!r}")
    if set(cfg["sets"]) - {"원본", "필름"} or "원본" not in cfg["sets"]:
        bad.append("sets 에는 '원본'(필수)과 '필름'만 쓸 수 있어요")
    if bad:
        raise SystemExit("설정(config.json)을 고쳐 주세요:\n- " + "\n- ".join(bad))


if not SAMPLE:
    CONFIG.update(json.loads(CFG_FILE.read_text(encoding="utf-8")))
check(CONFIG)
PHOTO_ROOT = Path(CONFIG["photo_root"]).expanduser()
USES = [t["key"] for t in CONFIG["tags"] if t.get("need")]   # 채울 장수가 정해진 꼬리표


def photo_id(set_name: str, file: str) -> str:
    return f"{set_name}/{file}"


def thumb_path(pid: str) -> Path:
    s, f = pid.split("/", 1)
    return THUMB / s / f


def orig_path(pid: str) -> Path:
    s, f = pid.split("/", 1)
    return PHOTO_ROOT / CONFIG["sets"][s] / f


def write_json(path: Path, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(obj, ensure_ascii=False, indent=1), encoding="utf-8")
    os.replace(tmp, path)
