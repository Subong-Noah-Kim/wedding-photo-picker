// 보조 화면(확장 디스플레이) 보내는 쪽. 받는 쪽: second.html
// 같은 브라우저 안의 두 창이 BroadcastChannel 로만 통신한다. 저장은 전부 본 화면이 한다.
window.Second = (() => {
  let token = sessionStorage.getItem("secondToken");
  if (!token) { token = Math.random().toString(36).slice(2); sessionStorage.setItem("secondToken", token); }
  const ch = new BroadcastChannel("wedding-second-" + token);
  const info = (p, mark) => p && { id: p.id, file: p.file, w: p.w, h: p.h, face: p.face || null, mark: mark || "" };
  const near = (list, i) => [i + 1, i + 2, i - 1].map((k) => list[k]).filter(Boolean).map((p) => p.id);

  // 6장 보기용: 지금 사진이 든 6장짜리 쪽
  function page(list, i, mark) {
    const a = Math.floor(i / 6) * 6;
    return { at: a, cur: i - a, total: list.length, photos: list.slice(a, a + 6).map((p) => info(p, mark(p))), next: list.slice(a + 6, a + 12).map((p) => p.id) };
  }

  function state() {
    if (!S.photos.length) return { mode: "none", label: "불러오는 중이에요" };
    if (window.WC && WC.active) {
      if (WC.view === "cull" && WC.groups[WC.gi]) {
        const ps = WC.groups[WC.gi].photos, p = ps[WC.ci];
        const keep = (x) => (WC.edit.has(x.id) ? "K" : "");
        return { mode: "one", zoom: WC.zoom, photos: [info(p, keep(p))], six: page(ps, WC.ci, keep), next: near(ps, WC.ci), label: `묶음 ${WC.gi + 1}/${WC.groups.length} · ${WC.ci + 1}/${ps.length}` };
      }
      if (WC.view === "match") {
        const ps = ["#wcImgL", "#wcImgR"].map((s) => S.byId[$(s).dataset.id]);
        if (ps.every(Boolean)) return { mode: "pair", zoom: WC.zoom, photos: ps.map((p) => info(p)), next: [], label: $("#wcMatchHead").innerText };
      }
      return { mode: "none", label: "추리기·월드컵 — 본 화면에서 골라 주세요" };
    }
    const cmp = S.view === "compare", list = cmp ? S.cmp : S.list, i = cmp ? S.cmpCur : S.cur, p = list[i];
    if (!p) return { mode: "none", label: "이 보기에 해당하는 사진이 없어요" };
    return { mode: "one", zoom: S.view === "viewer" && S.zoom, photos: [info(p, vOf(p.id))], six: page(list, i, (x) => vOf(x.id)), next: near(list, i), label: `${cmp ? "연사 " : ""}${i + 1}/${list.length}` };
  }

  // ── A/B 비교: 멀리 떨어진 두 사진을 담아 두고 나란히 본다. 고른 기록이 아니라서 브라우저에만 기억한다.
  let pins = {};
  try { pins = JSON.parse(localStorage.getItem("ab")) || {}; } catch {}
  const other = (s) => (s === "A" ? "B" : "A");
  const sideOf = (id) => (pins.A === id ? "A" : pins.B === id ? "B" : "");
  function current() {
    if (window.WC && WC.active) return WC.view === "cull" && WC.groups[WC.gi] ? WC.groups[WC.gi].photos[WC.ci] : null;
    return (S.view === "compare" ? S.cmp[S.cmpCur] : S.list[S.cur]) || null;
  }
  // 한 자리만 담았으면 빈자리에는 지금 보는 사진(live)이 나온다
  function abState() {
    const c = current(), has = { A: S.byId[pins.A], B: S.byId[pins.B] };
    const cell = (s) => {
      const live = !has[s] && has[other(s)] && c && c.id !== has[other(s)].id, p = has[s] || (live ? c : null);
      return p && { ...info(p, vOf(p.id)), side: s, live: !!live, can: !isStage() || WCcore.inPool(S.picks, S.user, p.id) };
    };
    return { photos: [cell("A"), cell("B")].filter(Boolean), user: S.user === "함께" ? "1차" : S.user };
  }
  function savePins() {
    localStorage.setItem("ab", JSON.stringify(pins));
    document.querySelectorAll(".badge.ab").forEach((el) => el.remove());
    document.querySelectorAll("#grid .tile[data-id], #cmpGrid .tile[data-id]").forEach((t) => {
      const s = sideOf(t.dataset.id);
      if (s) t.querySelector(".badges").prepend(Object.assign(document.createElement("span"), { className: "badge ab", textContent: s }));
    });
    if (S.view === "viewer" && !(window.WC && WC.active)) renderViewer(); else push();
  }
  function pin(side, id = (current() || {}).id) {
    if (!id) return toast("담을 사진이 없어요");
    if (pins[side] === id) { delete pins[side]; toast(`${side}에서 뺐어요`); return savePins(); }
    if (pins[other(side)] === id) delete pins[other(side)];
    pins[side] = id;
    const seen = [...alive.values()].includes("ab");
    toast(`${side}에 담았어요${seen ? "" : alive.size ? " · 보조 화면에서 T를 누르면 나란히 보여요" : " · [보조 화면]을 열고 T를 누르면 나란히 보여요"}`);
    savePins();
  }
  const note = (text) => { toast(text); ch.postMessage({ type: "note", text }); };
  // A/B 비교 창에서 누른 O·X. 본 화면이 보던 자리는 옮기지 않는다.
  async function abPick({ id, v }) {
    if (window.WC && WC.active) return note("추리기·월드컵을 닫고 골라 주세요");
    if (!S.byId[id]) return;
    if (isStage() && !WCcore.inPool(S.picks, S.user, id)) return note(`${prevStage()}에서 O가 아니라서 ${S.user}에서는 고를 수 없어요`);
    await setPick(id, { v: rec(id).v === v ? clearV(id) : v });
    S.undo[S.undo.length - 1].stay = true;
    refresh();
    if (S.view === "compare") { renderCompare(); renderCount(); }
    push();
  }
  async function abUndo() {
    if (window.WC && WC.active) return note("추리기·월드컵을 닫고 되돌려 주세요");
    await undo(); push();
  }

  function push() {
    const err = document.getElementById("saveerr");
    ch.postMessage({ type: "show", ...state(), ab: S.photos.length ? abState() : null, err: err ? err.textContent : "" });
  }
  // 6장 보기에서 사진을 눌렀거나(id) ↑ ↓ 로 줄을 옮겼을 때(d) 본 화면의 지금 사진을 바꾼다
  function jump({ id, d }) {
    const wc = window.WC && WC.active, cull = wc && WC.view === "cull" && WC.groups[WC.gi];
    const cmp = !wc && S.view === "compare" && (!id || S.cmp.some((p) => p.id === id));
    const list = wc ? (cull ? cull.photos : []) : cmp ? S.cmp : S.list, i = wc ? WC.ci : cmp ? S.cmpCur : S.cur;
    const j = id ? list.findIndex((p) => p.id === id) : i + d;
    if (id && j < 0) return note(wc ? "추리기·월드컵을 닫고 눌러 주세요" : "지금 보기에 없는 사진이에요. 셀렉 화면의 보기나 장면을 바꿔 주세요");
    if (!list[j]) return;
    if (wc) WC.goPhoto(j); else if (cmp) { S.cmpCur = j; renderCompare(); } else openViewer(j);
  }
  // 보조 화면은 2개까지. 창이 열리고 닫힐 때 자기 번호(n)를 알려 온다. 본 화면을 새로고침해도 ping 으로 다시 안다.
  const MAX = 2, alive = new Map(), wins = {};   // alive: 창 번호 → 보기 방식(one·six·ab)
  function mark(n, on, mode) {
    on ? alive.set(n, mode) : alive.delete(n);
    $("#secondBtn").textContent = alive.size ? `보조 화면 ${alive.size}/${MAX}` : "보조 화면";
  }
  ch.onmessage = (e) => {
    if (e.data.type === "hello") { mark(e.data.n || 1, true, e.data.mode); push(); }
    if (e.data.type === "bye") mark(e.data.n || 1, false);
    const act = { jump, abPick, abUndo, pin: (d) => pin(d.side, d.id) }[e.data.type];
    if (act) keyQ = keyQ.then(() => act(e.data)).catch((err) => { Promise.reject(err); });   // 앞 키의 저장이 끝난 뒤에. 실패는 배너로
    if (e.data.type === "key") document.dispatchEvent(new KeyboardEvent("keydown", { key: e.data.key, bubbles: true, cancelable: true }));
  };
  // 저장 실패 배너도 보조 화면에 같이 띄운다
  new MutationObserver(() => { if (document.getElementById("saveerr")) push(); }).observe(document.body, { childList: true });
  function open() {
    for (const n of [...alive.keys()]) if (wins[n] && wins[n].closed) mark(n, false);
    let n = 1;
    while (alive.has(n)) n++;
    if (n > MAX) return toast(`보조 화면은 ${MAX}개까지 띄울 수 있어요. 이미 ${MAX}개가 떠 있어요`);
    const w = wins[n] = window.open(`/web/second.html?ch=${token}&n=${n}`, n > 1 ? "wedding-second-" + n : "wedding-second", `popup,width=600,height=960,left=${60 * n},top=${40 * n}`);
    if (!w) return toast("브라우저가 새 창을 막았어요. 주소창 옆에서 팝업을 허용해 주세요");
    w.focus();
  }
  $("#secondBtn").onclick = (e) => { e.currentTarget.blur(); open(); };
  $("#info").addEventListener("click", (e) => { const b = e.target.closest("[data-ab]"); if (b) { b.blur(); pin(b.dataset.ab); } });
  ch.postMessage({ type: "ping" });
  return { push, pin, sideOf };
})();
