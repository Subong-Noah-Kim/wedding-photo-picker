// 앨범에 넣을 사진 고르기와 순서 정하기 (최종 단계의 '앨범 순서' 보기). 장수는 config.json 의 album.total.
// 순서는 data/worldcup.json 의 album 칸에 저장한다. picks 파일은 최종 O 를 줄 때만 /api/pick 으로 바뀐다.
const Album = (() => {
  let NEED = 20;
  let ids = [], drag = null, over = null;   // ids: 앨범 순서. 최종에서 빠진 사진도 자리를 기억해 두고 화면에서만 뺀다
  const isO = (id) => S.byId[id] && vOf(id, "최종") === "O";
  const shown = () => ids.filter(isO);
  const num = (id) => shown().indexOf(id) + 1;   // 앨범에 없으면 0
  const list = () => { const a = shown(), s = new Set(a); return [...a.map((id) => S.byId[id]), ...S.photos.filter((p) => isO(p.id) && !s.has(p.id))]; };

  async function load() { ids = (await api("/api/worldcup")).album || []; }
  // 월드컵 진행 상태와 같은 파일이라, 저장할 때마다 최신 것을 읽어 album 칸만 바꾼다. 저장에 성공해야 화면도 바뀐다.
  async function save(next) {
    const { rev, saved, ...state } = await api("/api/worldcup");
    if (JSON.stringify(state.album || []) !== JSON.stringify(ids)) {
      ids = state.album || []; S.undo = S.undo.filter((u) => !u.album); refresh();
      toast("다른 창에서 앨범 순서를 바꿔서 최신 순서를 불러왔어요. 다시 해 주세요"); return false;
    }
    await api("/api/worldcup", { rev: rev || 0, state: { ...state, album: next } });
    ids = next; return true;
  }
  async function change(pid, next) {
    const prev = ids;
    if (JSON.stringify(prev) === JSON.stringify(next) || !(await save(next))) return false;
    S.undo.push({ pid, user: "최종", album: prev });
    return true;
  }
  // id 를 ref 앞(after 면 뒤)에 놓는다. ref 가 없으면 맨 끝
  function placed(id, ref, after) {
    const a = ids.filter((x) => x !== id), i = ref && ref !== id ? a.indexOf(ref) : -1;
    if (ref === id) return ids;
    a.splice(i < 0 ? a.length : i + (after ? 1 : 0), 0, id);
    return a;
  }
  // 앨범에 넣거나 뺀다. 최종 O 가 아니면 O 도 같이 준다(용처 꼬리표와 같은 방식)
  async function toggle(id) {
    const n = num(id);
    if (!n && !isO(id)) {
      if (!WCcore.inPool(S.picks, "최종", id)) return toast(`${prevStage("최종")} O인 사진만 앨범에 넣을 수 있어요`);
      await setPick(id, { v: "O" }, "최종");
    }
    if (await change(id, n ? ids.filter((x) => x !== id) : placed(id))) toast(n ? "앨범에서 뺐어요" : `앨범 ${num(id)}번째에 넣었어요`);
  }
  // 목록에서 넣고 빼면 커서는 그 자리의 다음 사진으로 가서 이어서 누를 수 있다
  async function toggleInGrid(id) {
    const same = !!num(id), i = S.list.findIndex((p) => p.id === id), nb = [S.list[i + 1], S.list[i - 1]].find((p) => p && !!num(p.id) === same);
    await toggle(id);
    show(nb ? nb.id : id);
  }
  async function step(d) {
    const id = (S.list[S.cur] || {}).id, a = shown(), i = a.indexOf(id);
    if (i < 0) return toast("앨범에 넣은 사진만 옮길 수 있어요. A로 먼저 넣어 주세요");
    if (!a[i + d]) return;
    await change(id, placed(id, a[i + d], d > 0)); show(id);
  }
  function show(id) {
    refresh(id);
    const el = $("#grid .tile.cur"); if (el) el.scrollIntoView({ block: "nearest" });
  }
  // 찍은 순서. 필름은 찍은 시각이 없어서 비슷한 디지털 사진 바로 뒤로 본다
  function byTime() {
    const pos = new Map(S.base.photos.map((p, i) => [p.id, i])), at = (id) => pos.get((S.film[id] || [id])[0]) ?? pos.get(id);
    return ids.slice().sort((a, b) => at(a) - at(b) || pos.get(a) - pos.get(b));
  }
  // 두 사진의 자리를 맞바꾼다 (넘겨 보기의 '좌우 바꾸기')
  const swap = (a, b) => change(a, ids.map((x) => (x === a ? b : x === b ? a : x)));
  async function copy() {
    const t = shown().map((id, i) => `${i + 1}. ${S.byId[id].file}`).join("\n");
    try { await navigator.clipboard.writeText(t); toast("순서 목록을 복사했어요"); } catch { prompt("아래 목록을 복사해 주세요", t); }
  }
  // 되돌리기와 순서가 꼬이지 않게 마우스로 한 일도 키보드와 같은 줄에 세운다
  const run = (fn) => { keyQ = keyQ.then(fn).catch((err) => { Promise.reject(err); }); };

  function render() {
    const a = shown(), s = new Set(a), rest = S.list.filter((p) => !s.has(p.id)), d = NEED - a.length;
    const tile = (p, cls) => tileHTML(p, cls).replace("<img ", '<img draggable="false" ').replace('data-id=', 'draggable="true" data-id=')
      .replace('<div class="badges">', `<button class="albBtn" title="${s.has(p.id) ? "앨범에서 빼기" : "앨범 끝에 넣기"} (A)">${s.has(p.id) ? "✕" : "＋"}</button><div class="badges">`);
    return `<p class="muted">사진을 끌어서 순서를 바꿔요. ＋를 누르거나 파란 테두리를 두고 <kbd>A</kbd>를 누르면 앨범에 넣고 빼요. <kbd>Shift</kbd>+<kbd>←</kbd> <kbd>→</kbd>로 한 칸씩 옮기고, <kbd>U</kbd>로 되돌려요.
        <button data-alb="book" ${a.length ? "" : "disabled"}><b>책처럼 넘겨 보기 (B)</b></button> <button data-alb="time" ${a.length > 1 ? "" : "disabled"}>찍은 순서로 정렬</button> <button data-alb="copy" ${a.length ? "" : "disabled"}>순서 목록 복사</button></p>
      <section class="alb"><div class="scene"><h3>앨범 순서</h3><span class="${d < 0 ? "warn" : ""}">${a.length}/${NEED}장${d > 0 ? ` · ${d}장 더 필요해요` : d < 0 ? ` · ${-d}장 넘쳤어요` : " · 다 찼어요"}</span></div>
        <div class="tiles">${a.map((id, i) => tile(S.byId[id], i >= NEED ? "spill" : "")).join("")}${Array.from({ length: Math.max(0, d) }, (_, i) => `<div class="tile slot">${a.length + i + 1}</div>`).join("")}</div></section>
      <section class="albRest"><div class="scene"><h3>앨범에 안 넣은 최종 사진</h3><span>${rest.length}장</span></div><div class="tiles">${rest.map((p) => tile(p, "")).join("")}</div></section>`;
  }
  function bind() {
    const g = $("#grid"), box = g.querySelector(".alb .tiles"), rest = g.querySelector(".albRest");
    g.querySelector('[data-alb="time"]').onclick = () => run(async () => { if (await change(ids[0], byTime())) { refresh(); toast("찍은 순서로 정렬했어요. U로 되돌릴 수 있어요"); } });
    g.querySelector('[data-alb="copy"]').onclick = copy;
    g.querySelector('[data-alb="book"]').onclick = (e) => { e.currentTarget.blur(); Book.show(); };
    g.querySelectorAll(".albBtn").forEach((b) => (b.onclick = (e) => { e.stopPropagation(); const id = b.closest(".tile").dataset.id; run(() => toggleInGrid(id)); }));
    g.querySelectorAll(".slot").forEach((el) => (el.onclick = () => { scrollBy(0, rest.getBoundingClientRect().top - $("header").getBoundingClientRect().bottom); toast("＋를 누르면 빈칸에 들어가요"); }));
    const mark = (el, after) => { g.querySelectorAll(".dropL, .dropR").forEach((x) => x.classList.remove("dropL", "dropR")); if (el) el.classList.add(after ? "dropR" : "dropL"); };
    const end = () => { drag = over = null; mark(); g.querySelectorAll(".dragging").forEach((x) => x.classList.remove("dragging")); };
    g.querySelectorAll('.tile[draggable="true"]').forEach((el) => {
      el.ondragstart = (e) => { drag = el.dataset.id; e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", S.byId[drag].file); el.classList.add("dragging"); };
      el.ondragend = end;
    });
    box.ondragover = (e) => {
      if (!drag) return;
      e.preventDefault();
      const t = e.target.closest(".tile");
      if (!t) return;   // 사진 사이 틈에서는 바로 전 표시를 그대로 쓴다
      if (t.dataset.id) { const r = t.getBoundingClientRect(); over = { ref: t.dataset.id, after: e.clientX > r.left + r.width / 2 }; mark(t, over.after); }
      else { over = {}; mark(box.querySelector(".slot")); }
    };
    box.ondrop = (e) => {
      e.preventDefault();
      const id = drag, o = over || {}; end();
      if (id) run(async () => { await change(id, placed(id, o.ref, o.after)); show(id); });
    };
    rest.ondragover = (e) => { if (drag && num(drag)) e.preventDefault(); };
    rest.ondrop = (e) => { e.preventDefault(); const id = drag; end(); if (id && num(id)) run(async () => { await change(id, ids.filter((x) => x !== id)); show(id); }); };
  }
  return { get NEED() { return NEED; }, setup: (n) => { NEED = n; }, load, save, list, num, run, swap, shown: () => shown().map((id) => S.byId[id]), count: () => shown().length, toggle, toggleInGrid, step, render, bind };
})();
