// 앨범 넘겨 보기: 정한 순서대로 왼쪽·오른쪽 한 쪽에 한 장씩 채운 책을 넘기며 본다. 순서 저장은 album.js 가 한다.
const Book = (() => {
  // 흰 종이 가운데에 여백을 두고 사진을 놓는 앨범. 종이 비율과 여백은 어림값이라 실제 앨범에 맞게 고른다
  const SHAPES = { "0.8889": "세로 8:9", "0.6667": "세로 2:3 (사진 비율)", "0.8": "세로 4:5", "0.75": "세로 3:4", "1": "정사각", "1.3333": "가로 4:3" };
  const FITS = { mat: ["여백 넉넉히", 0.13], slim: ["여백 좁게", 0.05], fill: ["꽉 채우기", 0] };   // [이름, 한쪽 여백 비율]
  const TURN = 750;
  let open = false, at = 0, pages = [], finish = null, seq = 0;   // pages[n] = n쪽 사진. 책처럼 1쪽은 오른쪽에서 시작해서 0쪽은 비어 있다. at: 왼쪽 쪽 번호(0,2,4…), finish: 넘기는 중이면 바로 끝내는 함수
  let shape = localStorage.getItem("bookPaper"), fit = localStorage.getItem("bookFit");
  if (!SHAPES[shape]) shape = "0.8889";
  if (!FITS[fit]) fit = "mat";
  const imgs = new Map();   // 사진마다 <img> 하나를 옮겨 쓴다(넘길 때 깜빡이지 않게). 한 사진은 한 번에 한 쪽에만 나온다
  const box = document.body.appendChild(Object.assign(document.createElement("div"), { id: "book", hidden: true }));
  box.innerHTML = `<div class="bkHead"><span id="bkInfo"></span><span class="bkCtl">
      <label>앨범 모양 <select id="bkShape">${Object.entries(SHAPES).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select></label>
      <label>사진 배치 (V) <select id="bkFit">${Object.entries(FITS).map(([k, v]) => `<option value="${k}">${v[0]}</option>`).join("")}</select></label><button data-k="S">좌우 바꾸기 (S)</button><button data-k="F">전체 화면 (F)</button><button data-k="Escape">닫기 (Esc)</button></span></div>
    <div class="bkStage"><div class="bkBook"><div class="pg l"></div><div class="pg r"></div><div class="leaf" hidden><div class="pg f"></div><div class="pg b"></div></div></div></div>
    <div class="bkStrip"></div>`;
  const q = (s) => box.querySelector(s);
  const L = q(".pg.l"), R = q(".pg.r"), leaf = q(".leaf"), F = q(".pg.f"), B = q(".pg.b"), stage = q(".bkStage");
  const last = () => Math.max(0, Math.ceil(pages.length / 2) * 2 - 2);

  const load = () => { const a = Album.shown(); pages = a.length ? [null, ...a] : []; };
  const nums = (n) => [n, n + 1].filter((x) => pages[x]).join("–");
  function img(p) {
    if (!imgs.has(p.id)) { const i = new Image(); i.draggable = false; i.src = `/orig/${encodeURI(p.id)}`; imgs.set(p.id, i); }
    return imgs.get(p.id);
  }
  // 큰 사진이 준비될 때까지 기다리되, 느리면 그냥 넘긴다
  const ready = (ps) => Promise.race([Promise.all(ps.filter(Boolean).map((p) => img(p).decode().catch(() => {}))), new Promise((r) => setTimeout(r, 700))]);

  // 한 쪽에 사진 한 장을 놓는다. 여백 배치면 전체가 보이게 가운데에, 꽉 채우기면 넘치는 부분을 자르되 얼굴이 가운데 오게
  function put(el, n) {
    const p = pages[n], W = el.clientWidth, H = el.clientHeight;
    if (!p) { el.replaceChildren(); el.classList.add("none"); return; }   // 첫 쪽의 왼쪽, 마지막 쪽의 오른쪽은 종이가 없다
    el.classList.remove("none");
    const m = 1 - 2 * FITS[fit][1], k = (fit === "fill" ? Math.max : Math.min)((W * m) / p.w, (H * m) / p.h), w = p.w * k, h = p.h * k, f = p.face || [0.5, 0.4, 0, 0];
    const pos = (size, room, c, want) => (size <= room ? (room - size) / 2 : Math.min(0, Math.max(room - size, room * want - size * c)));
    const i = img(p);
    Object.assign(i.style, { width: w + "px", height: h + "px", left: pos(w, W, f[0] + f[2] / 2, 0.5) + "px", top: pos(h, H, f[1] + f[3] / 2, 0.4) + "px" });
    el.replaceChildren(i);
  }
  function draw() {
    if (finish) return finish();
    const r = +shape, H = stage.clientHeight - 24, W = stage.clientWidth - 48, h = Math.floor(Math.min(H, W / 2 / r)), w = Math.floor(h * r), bk = q(".bkBook");
    bk.style.width = w * 2 + "px"; bk.style.height = h + "px";
    put(L, at); put(R, at + 1); label();
    for (const d of [2, 3, -2, -1]) if (pages[at + d]) img(pages[at + d]);
  }
  function label() {
    const n = pages.length - 1, name = (p) => p.file.replace(/\.[^.]+$/, ""), a = pages[at], b = pages[at + 1];
    // 꽉 채울 때 사진의 40% 넘게 잘리는 쪽을 알려 준다 (주로 가로 사진)
    const cut = fit === "fill" ? [a, b].map((p, i) => p && Math.min(p.w / p.h / +shape, +shape / (p.w / p.h)) < 0.6 && (i ? "오른쪽" : "왼쪽")).filter(Boolean) : [];
    q("#bkInfo").innerHTML = `<b>${nums(at)}쪽</b> / ${n} <span class="muted">${[a, b].filter(Boolean).map(name).join(" | ")}${n !== Album.NEED ? ` · 앨범 ${n}/${Album.NEED}장` : ""}</span>${cut.length ? ` <span class="warn">${cut.join("·")} 사진은 많이 잘려요 (V로 여백 배치)</span>` : ""}`;
    q("#bkFit").value = fit; box.classList.toggle("mat", fit !== "fill");
    q("#bkShape").value = shape;
    q(".bkStrip").querySelectorAll("button").forEach((x) => { const on = +x.dataset.at === at; if (x.classList.toggle("now", on)) { const s = q(".bkStrip"); s.scrollLeft = x.offsetLeft - (s.clientWidth - x.offsetWidth) / 2; } });
  }
  function strip() {
    const t = (p) => (p ? `<img src="/thumb/${encodeURI(p.id)}" alt="">` : "<i></i>");
    q(".bkStrip").innerHTML = Array.from({ length: last() / 2 + 1 }, (_, i) => `<button data-at="${i * 2}">${t(pages[i * 2])}${t(pages[i * 2 + 1])}<span>${nums(i * 2)}</span></button>`).join("");
  }
  async function go(to) {
    if (finish) finish();   // 넘기는 중에 또 누르면 앞 장은 바로 끝낸다
    if (to === at) return;
    if (to < 0) return toast("첫 쪽이에요");
    if (to > last()) return toast("마지막 쪽이에요");
    const from = at, next = to > from, my = ++seq;
    await ready([pages[to], pages[to + 1]]);
    if (!open || my !== seq) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) { at = to; return draw(); }
    at = to; label();
    // 넘어가는 종이: 앞면은 지금 쪽, 뒷면은 다음에 보일 반대쪽
    leaf.hidden = false; leaf.className = `leaf ${next ? "fromR" : "fromL"}`;
    if (next) { put(F, from + 1); put(B, to); put(R, to + 1); } else { put(F, from); put(B, to + 1); put(L, to); }
    const an = leaf.animate([{ transform: "rotateY(0deg)" }, { transform: `rotateY(${next ? -180 : 180}deg)` }], { duration: TURN, easing: "cubic-bezier(.45,.05,.3,1)", fill: "forwards" });
    const h = setTimeout(() => finish && finish(), TURN + 60);
    finish = () => { finish = null; clearTimeout(h); draw(); leaf.hidden = true; an.cancel(); };
    an.onfinish = () => finish && finish();
  }

  function show() {
    load();
    if (!pages.length) return toast("앨범에 넣은 사진이 없어요. 먼저 사진을 넣어 주세요");
    const c = S.list[S.cur], i = c ? pages.findIndex((p) => p && p.id === c.id) : -1;
    at = i < 0 ? 0 : i - (i % 2);
    open = true; box.hidden = false; document.body.classList.add("bookOpen");
    strip(); draw();
  }
  function close() {
    if (finish) finish();
    open = false; seq++; box.hidden = true; document.body.classList.remove("bookOpen"); imgs.clear();
    if (document.fullscreenElement) document.exitFullscreen();
    refresh((pages[at] || pages[at + 1] || {}).id);
    const el = $("#grid .tile.cur"); if (el) el.scrollIntoView({ block: "nearest" });
  }
  function reload() { load(); if (!pages.length) return close(); at = Math.min(at, last()); strip(); draw(); }
  function setFit(f) { if (finish) finish(); fit = f; localStorage.setItem("bookFit", f); draw(); }
  async function key(k) {
    if (k === "ArrowRight" || k === " ") return go(at + 2);
    if (k === "ArrowLeft") return go(at - 2);
    if (k === "Escape" || k === "B") return close();
    if (k === "F") return document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen().catch(() => toast("전체 화면으로 바꾸지 못했어요"));
    if (finish) finish();
    if (k === "V") { const f = Object.keys(FITS); return setFit(f[(f.indexOf(fit) + 1) % f.length]); }
    if (k === "S") {
      if (!pages[at] || !pages[at + 1]) return toast("한 장만 있는 쪽이라 좌우를 바꿀 수 없어요");
      if (await Album.swap(pages[at].id, pages[at + 1].id)) toast("좌우를 바꿨어요. U로 되돌릴 수 있어요");
      return reload();
    }
    if (k === "U") {   // 여기서는 앨범 순서만 되돌린다 (O/X 까지 모르고 되돌리지 않게)
      if (!(S.undo[S.undo.length - 1] || {}).album) return toast("되돌릴 앨범 순서가 없어요");
      await undo(); return reload();
    }
  }
  const press = (k) => Album.run(() => open && key(k));
  box.onclick = (e) => {
    const b = e.target.closest("button"), pg = e.target.closest(".pg");
    if (b) { b.blur(); return b.dataset.at ? Album.run(() => open && go(+b.dataset.at)) : press(b.dataset.k); }
    if (pg) { const r = q(".bkBook").getBoundingClientRect(); press(e.clientX > r.left + r.width / 2 ? "ArrowRight" : "ArrowLeft"); }
  };
  q("#bkShape").onchange = (e) => { shape = e.target.value; localStorage.setItem("bookPaper", shape); e.target.blur(); if (finish) finish(); draw(); };
  q("#bkFit").onchange = (e) => { e.target.blur(); setFit(e.target.value); };
  new ResizeObserver(() => { if (open) draw(); }).observe(stage);
  return { show, key, isOpen: () => open };
})();
