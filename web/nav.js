// 목록에서 빨리 움직이기: 오른쪽 장면 목록, 지금 위치, 방향키·[ ]·N 이동
window.Nav = (() => {
  const box = document.body.appendChild(Object.assign(document.createElement("nav"), { id: "nav" }));
  box.innerHTML = `<button id="navToggle"></button><div id="navList"></div>
    <div id="navFoot"><div id="navPos"></div>
      <button data-go="todo" title="N">다음 안 고른 사진</button>
      <div class="row"><button data-go="top">↑ 맨 위</button><button data-go="end">↓ 맨 아래</button></div></div>`;
  let secs = [], tiles = [], ticking = false;
  const bar = () => $("header").getBoundingClientRect().bottom;
  const line = () => bar() + (secs[0] ? secs[0].head.offsetHeight : 0) + 4;   // 고정된 장면 제목 바로 아래
  const curEl = () => $("#grid .tile.cur");

  function fold(off) {
    document.body.classList.toggle("navoff", off);
    $("#navToggle").textContent = off ? "◂ 장면" : "장면 목록 접기 ▸";
  }
  const saved = localStorage.getItem("navoff");
  fold(saved === null ? innerWidth < 900 : saved === "1");

  // 목록을 다시 그릴 때마다 부른다
  function update() {
    tiles = [...document.querySelectorAll("#grid .tile[data-id]")];
    secs = [...document.querySelectorAll("#grid .scene")].map((head) => ({ head, body: head.nextElementSibling }));
    const progress = ["pool", "rec", "all"].includes(S.filter);
    $("#navList").innerHTML = secs.map((s, i) => {
      const ids = [...s.body.querySelectorAll(".tile[data-id]")].map((t) => t.dataset.id), n = ids.length;
      const done = progress ? ids.filter((id) => vOf(id)).length : 0;
      const name = document.createElement("i"); name.textContent = s.head.querySelector("h3").textContent;
      return `<button data-sec="${i}"><b>${name.innerHTML}</b><span>${progress ? `${done}/${n}장 봄` : `${n}장`}</span>
        ${progress ? `<u class="${n && done === n ? "full" : ""}"><i style="width:${n ? (done / n) * 100 : 0}%"></i></u>` : ""}</button>`;
    }).join("");
    mark();
  }
  // 화면 맨 위에 보이는 사진 번호 (사진이 수천 장이라 이진 탐색)
  function firstVisible() {
    const y = line();
    let a = 0, b = tiles.length;
    while (a < b) { const m = (a + b) >> 1; if (tiles[m].getBoundingClientRect().bottom > y) b = m; else a = m + 1; }
    return Math.min(a, tiles.length - 1);
  }
  function secNow() {
    const y = line(), n = secs.findIndex((s) => s.body.getBoundingClientRect().bottom > y);
    return n < 0 ? secs.length - 1 : n;
  }
  function mark() {
    ticking = false;
    if (S.view !== "grid") return;
    $("#navPos").textContent = tiles.length ? `${firstVisible() + 1} / ${tiles.length}번째` : "";
    const now = secNow();
    $("#navList").querySelectorAll("button").forEach((b, i) => {
      if (b.classList.toggle("now", i === now)) {
        const l = $("#navList"), t = b.offsetTop - l.offsetTop;
        if (t < l.scrollTop) l.scrollTop = t; else if (t + b.offsetHeight > l.scrollTop + l.clientHeight) l.scrollTop = t + b.offsetHeight - l.clientHeight;
      }
    });
  }
  const later = () => { if (!ticking) { ticking = true; requestAnimationFrame(mark); } };
  addEventListener("scroll", later, { passive: true });
  addEventListener("resize", later);

  function select(el, block) {
    const old = curEl(); if (old) old.classList.remove("cur");
    el.classList.add("cur");
    S.cur = S.list.findIndex((p) => p.id === el.dataset.id);
    if (block) el.scrollIntoView({ block });
    window.Second?.push();
  }
  function goSec(i) {
    const s = secs[i]; if (!s) return;
    const first = s.body.querySelector(".tile[data-id]");
    if (first) select(first);
    scrollBy(0, s.body.getBoundingClientRect().top - line());
  }
  const seen = (el) => { const r = el.getBoundingClientRect(); return r.bottom > line() && r.top < innerHeight; };
  function move(k) {
    if (!tiles.length) return;
    const el = curEl();
    if (!el || !seen(el)) return select(tiles[firstVisible()], "nearest");   // 스크롤로 멀리 왔으면 지금 보이는 사진부터
    const i = tiles.indexOf(el), r = el.getBoundingClientRect();
    if (k === "ArrowLeft" || k === "ArrowRight") return select(tiles[Math.min(tiles.length - 1, Math.max(0, i + (k === "ArrowRight" ? 1 : -1)))], "nearest");
    // 위아래: 바로 다음 줄에서 가로 위치가 가장 가까운 사진
    const d = k === "ArrowDown" ? 1 : -1;
    let row = null, best = null, gap = Infinity;
    for (let j = i + d; tiles[j]; j += d) {
      const q = tiles[j].getBoundingClientRect();
      if (Math.abs(q.top - r.top) < 5) continue;
      if (row === null) row = q.top;
      if (Math.abs(q.top - row) > 5) break;
      if (Math.abs(q.left - r.left) < gap) { gap = Math.abs(q.left - r.left); best = tiles[j]; }
    }
    if (best) select(best, "nearest");
  }
  // i 부터 끝까지, 없으면 처음부터 찾은 안 고른 사진 번호. 없으면 -1
  function todoFrom(i) {
    for (let k = 0; k < S.list.length; k++) { const j = (i + k) % S.list.length; if (!vOf(S.list[j].id)) return j; }
    return -1;
  }
  function next() {
    const viewer = S.view === "viewer", el = curEl();
    const from = viewer || (el && seen(el)) || !tiles.length ? S.cur + 1 : S.list.findIndex((p) => p.id === tiles[firstVisible()].dataset.id);
    const j = todoFrom(from);
    if (j < 0) return toast("이 보기에는 안 고른 사진이 없어요");
    if (j < from && from < S.list.length) toast("끝까지 다 봐서 앞쪽의 안 고른 사진으로 왔어요");
    if (viewer) { S.cur = j; S.zoom = false; return renderViewer(); }
    select(tiles.find((t) => t.dataset.id === S.list[j].id), "center");
  }
  function key(k) {
    if (k.startsWith("Arrow")) move(k);
    else if (k === "N") next();
    else if (k === "]") goSec(Math.min(secs.length - 1, secNow() + 1));
    else if (k === "[") { const n = secNow(); goSec(secs[n] && secs[n].body.getBoundingClientRect().top < line() - 8 ? n : Math.max(0, n - 1)); }
  }
  box.onclick = (e) => {
    const b = e.target.closest("button"); if (!b) return;
    b.blur();
    if (b.id === "navToggle") { const off = !document.body.classList.contains("navoff"); localStorage.setItem("navoff", off ? "1" : "0"); fold(off); later(); }
    else if (b.dataset.sec) goSec(+b.dataset.sec);
    else if (b.dataset.go === "todo") next();
    else scrollTo(0, b.dataset.go === "top" ? 0 : document.documentElement.scrollHeight);
  };
  if (S.photos.length) update();
  return { update, key };
})();
