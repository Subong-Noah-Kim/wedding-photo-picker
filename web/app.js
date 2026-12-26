// 웨딩 셀렉 화면. 서버: tools/server.py
const $ = (s) => document.querySelector(s);
const S = {
  photos: [], byId: {}, bursts: {}, scenes: [], names: {}, total: 0, tags: [], users: [], voters: [],
  picks: {}, user: localStorage.getItem("user") || "함께",
  filter: "rec", scene: localStorage.getItem("scene") || "all",
  list: [], cur: 0, view: "grid", zoom: false, cmp: [], cmpCur: 0, undo: [],
};
const FILTERS = {
  rec: "추천만 (연사마다 1~2장)", all: "전체", undecided: "내가 아직 안 본 추천",
  mineO: "내가 O", anyO: "누구든 O", bothO: "모두 O", finalO: "최종 O",
};
// 2차부터는 앞 단계 O 만 후보로 나온다
const STAGE_FILTERS = { pool: "앞 단계 O 전부", todo: "아직 안 고른 것", mineO: "이 단계 O", mineX: "이 단계 X" };
const BOARD = { board: "용처별 모아 보기", album: "앨범 순서" };   // 최종에서만
const isBoard = () => S.user === "최종" && S.filter === "board";
const isAlbum = () => S.user === "최종" && S.filter === "album";
const isStage = (u = S.user) => WCcore.STAGES.indexOf(u) > 0;
const prevStage = (u = S.user) => { const c = WCcore.chain(S.picks); return WCcore.stageName(c[c.indexOf(u) - 1]); };
const userLabel = (u) => (u === "함께" ? `1차 (${S.voters.join("+")})` : isStage(u) ? u : `1차 · ${u}만`);
const TAGNAME = {};   // 꼬리표 단축키 → 이름. config.json 의 tags 로 채운다
const uses = () => S.tags.filter((t) => t.need);   // 채울 장수가 정해진 꼬리표(용처)
const tagHelp = () => S.tags.map((t) => `${t.key} ${t.name}`).join(" · ");

async function api(path, body) {
  const r = await fetch(path, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {});
  if (!r.ok) throw new Error(await r.text());
  return r.json();
}
function toast(msg) { const t = $("#toast"); t.textContent = msg; t.classList.add("on"); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove("on"), 1600); }
const raw = (pid, user = S.user) => (S.picks[user] || {})[pid] || {};
// '함께'는 자기 기록이 없으면 각자 고른 1차를 합친 값(한 명이라도 O → O, X만 있으면 X)을 쓴다. "-"는 '미결정으로 되돌림'.
function rec(pid, user = S.user) {
  if (isStage(user)) {   // 앞 단계에서 빠진 사진은 이 단계 기록이 있어도 없는 것으로 본다(파일에는 남음)
    return WCcore.inPool(S.picks, user, pid) ? raw(pid, user) : {};
  }
  if (user !== "함께") return raw(pid, user);
  const own = raw(pid, "함께");
  const stars = own.stars || Math.max(0, ...S.voters.map((u) => raw(pid, u).stars || 0)) || undefined;
  const r = { ...own, v: WCcore.togetherV(S.picks, pid) };
  if (stars) r.stars = stars; else delete r.stars;
  if (!r.v) delete r.v;
  return r;
}
// O/X를 취소할 때 보낼 값: '함께'에서 합친 값이 남아 있으면 "-"로 덮어야 실제로 취소된다.
const clearV = (pid, user = S.user) => (user === "함께" && WCcore.togetherV({ ...S.picks, 함께: {} }, pid) ? "-" : null);
const vOf = (pid, user) => rec(pid, user).v;
const sceneName = (id) => S.names[id] || `장면 ${id + 1} · ${S.scenes[id].label}`;

// config.json 에서 온 장수·이름·꼬리표를 화면에 채운다
function applyConfig(d) {
  WCcore.setup({ target: d.total, voters: d.voters });
  Album.setup(d.album);
  for (const t of S.tags) TAGNAME[t.key] = t.name;
  const who = S.voters.join("·");
  FILTERS.anyO += ` (${who})`; FILTERS.bothO += ` (${who})`;
  if (d.album) BOARD.album += ` (${d.album}장)`; else delete BOARD.album;
  if (!uses().length) delete BOARD.board;
  $("#wcBtn").title += `${d.total}장`;
  $("#helpTags").innerHTML = `<td>${S.tags.map((t) => `<kbd>${t.key}</kbd>`).join(" ")}</td><td>(최종만) ${S.tags.map((t) => t.name).join(" · ")} 꼬리표</td>`;
  $("#helpTags").hidden = !S.tags.length;
  $("#helpAlbum").hidden = !d.album;
  $("#expPre").textContent = `먼저 보낼 사진만 (${uses().map((t) => t.name).join("·")} 꼬리표 붙은 사진)`;
  $("#expPre").closest("label").hidden = !uses().length;
}
async function init() {
  const d = await api("/api/data");
  Object.assign(S, { photos: d.photos, scenes: d.scenes, names: d.names, total: d.total, tags: d.tags, users: d.users, voters: d.voters, film: d.film, extraCost: d.extra_cost, exportNote: d.export_note });
  applyConfig(d);
  for (const p of S.photos) { S.byId[p.id] = p; (S.bursts[p.burst] ||= []).push(p); }
  S.base = { photos: S.photos, scenes: S.scenes, sceneOf: new Map(S.photos.map((p) => [p.id, p.scene])) };
  $("#filmNear").checked = localStorage.getItem("filmNear") !== "0";
  $("#filmNear").parentElement.hidden = !Object.keys(S.film).length;
  orderFilm();
  S.picks = await api("/api/picks");
  await Album.load();
  if (!S.users.includes(S.user)) S.user = S.users[0];
  const st = S.users.filter((u) => WCcore.STAGES.includes(u)), opt = (u) => `<option value="${u}">${userLabel(u)}</option>`;
  $("#user").innerHTML = st.map(opt).join("") + `<optgroup label="1차 개인 기록">${S.users.filter((u) => !st.includes(u)).map(opt).join("")}</optgroup>`;
  $("#user").value = S.user;
  loadFilter();
  fillScenes();
  $("#user").onchange = (e) => { S.user = e.target.value; localStorage.setItem("user", S.user); e.target.blur(); switchStage(); };
  $("#filter").onchange = (e) => setFilter(e.target.value);
  $("#scene").onchange = (e) => { S.scene = e.target.value; localStorage.setItem("scene", S.scene); refresh(); };
  $("#filmNear").onchange = (e) => {
    e.target.blur(); localStorage.setItem("filmNear", e.target.checked ? "1" : "0");
    orderFilm(); fillScenes(); refresh();
    const el = S.view === "grid" && $("#grid .tile.cur"); if (el) el.scrollIntoView({ block: "center" });
  };
  $("#helpBtn").onclick = () => ($("#help").hidden = false);
  document.querySelectorAll(".modal .close").forEach((b) => (b.onclick = () => (b.closest(".modal").hidden = true)));
  $("#exportBtn").onclick = openExport;
  document.querySelectorAll('input[name=exp]').forEach((r) => (r.onchange = loadExportPlan));
  $("#expGo").onclick = doExport;
  document.addEventListener("keydown", queueKey);
  refresh();
  restorePos();
  if (!localStorage.getItem("seenHelp")) { $("#help").hidden = false; localStorage.setItem("seenHelp", "1"); }
}
// 새로고침하거나 창을 닫았다 열어도 보던 자리로 돌아온다. 창 너비나 목록이 달라질 수 있어 픽셀이 아니라 사진 기준으로 기억한다.
function savePos() {
  const cur = S.view === "compare" ? S.cmp[S.cmpCur] : S.list[S.cur];
  const top = $("header").getBoundingClientRect().bottom, tiles = [...document.querySelectorAll("#grid .tile[data-id]")];
  const n = tiles.findIndex((el) => el.getBoundingClientRect().bottom > top), el = tiles[n];
  localStorage.setItem("pos", JSON.stringify({ user: S.user, filter: S.filter, scene: S.scene, cur: cur && cur.id, open: S.view !== "grid",
    y: scrollY, n, id: el && el.dataset.id, off: el && el.getBoundingClientRect().top }));
}
function restorePos() {
  history.scrollRestoration = "manual";
  addEventListener("pagehide", savePos);
  let q = null;
  try { q = JSON.parse(localStorage.getItem("pos")); } catch { /* 없던 것으로 본다 */ }
  if (!q || q.user !== S.user || q.filter !== S.filter || q.scene !== S.scene || !S.list.length) return;
  // 그 사진이 이 보기에서 빠졌으면(예: '아직 안 고른 것'에서 고른 뒤) 바로 다음 사진으로
  const order = new Map(S.photos.map((p, i) => [p.id, i]));
  const near = (id) => {
    const i = S.list.findIndex((p) => p.id === id);
    if (i >= 0 || !order.has(id)) return i;
    const j = S.list.findIndex((p) => order.get(p.id) > order.get(id));
    return j >= 0 ? j : S.list.length - 1;
  };
  S.cur = Math.max(0, near(q.cur));
  if (q.open) return openViewer(S.cur);
  renderGrid();
  if (!q.y) return;
  const tiles = document.querySelectorAll("#grid .tile[data-id]"), a = S.list[near(q.id)];
  const same = tiles[q.n] && tiles[q.n].dataset.id === q.id ? tiles[q.n] : a && $(`#grid .tile[data-id="${CSS.escape(a.id)}"]`);
  if (same) scrollBy(0, same.getBoundingClientRect().top - q.off); else scrollTo(0, q.y);
}
// 필름은 촬영 시각이 없어 맨 뒤에 롤별로 모여 있다. 켜면 구도가 비슷한 디지털 사진(연사 묶음) 바로 뒤로 옮기고 그 장면에 넣는다.
// 화면 순서만 바꾼다. 원본 파일과 고른 기록은 그대로다.
const filmOf = (p) => ($("#filmNear").checked && p.set === "필름" && S.film[p.id] && S.byId[S.film[p.id][0]]) || null;
function orderFilm() {
  const { photos, scenes, sceneOf } = S.base, after = new Map(), pos = new Map(photos.map((p, i) => [p.id, i]));
  for (const p of photos) p.scene = sceneOf.get(p.id);
  S.scenes = scenes.map((s) => ({ ...s, photos: s.photos.slice() }));
  const film = photos.filter(filmOf).sort((a, b) => pos.get(filmOf(a).id) - pos.get(filmOf(b).id) || pos.get(a.id) - pos.get(b.id));
  for (const p of film) {
    const d = filmOf(p), last = S.bursts[d.burst].at(-1).id, from = S.scenes[p.scene], to = S.scenes[d.scene];
    from.photos.splice(from.photos.indexOf(p.id), 1); from.n--; from.n_rec -= p.rec ? 1 : 0;
    to.photos.push(p.id); to.n++; to.n_rec += p.rec ? 1 : 0;
    p.scene = d.scene;
    if (!after.has(last)) after.set(last, []);
    after.get(last).push(p);
  }
  const moved = new Set(film);
  S.photos = photos.filter((p) => !moved.has(p)).flatMap((p) => [p, ...(after.get(p.id) || [])]);
  if (S.scene !== "all" && !(S.scenes[+S.scene] || {}).n) { S.scene = "all"; localStorage.setItem("scene", "all"); }
}
function fillScenes() {
  const cur = S.scene;
  $("#scene").innerHTML = `<option value="all">전체 장면</option>` +
    S.scenes.filter((s) => s.n).map((s) => `<option value="${s.id}">${sceneName(s.id)} (${s.n}장)</option>`).join("");
  $("#scene").value = cur;
}
// 1차용 보기와 2차 이후용 보기를 따로 기억한다
const filterKey = () => (isStage() ? "stageFilter" : "filter");
function loadFilter() {
  const F = S.user === "최종" ? { ...STAGE_FILTERS, ...BOARD } : isStage() ? STAGE_FILTERS : FILTERS, saved = localStorage.getItem(filterKey());
  S.filter = F[saved] ? saved : Object.keys(F)[0];
  $("#filter").innerHTML = Object.entries(F).map(([k, v]) => `<option value="${k}">${k === "pool" ? `${prevStage()} O 전부` : v}</option>`).join("");
  $("#filter").value = S.filter;
}
function setFilter(f) { S.filter = f; $("#filter").value = f; localStorage.setItem(filterKey(), f); refresh(); }
// 단계를 바꾸면 목록으로 돌아가서, 아직 안 고른 첫 사진에 커서를 둔다
function switchStage() {
  S.view = "grid"; $("#viewer").hidden = true; $("#compare").hidden = true;
  loadFilter(); refresh();
  if (isStage()) { const i = S.list.findIndex((p) => !vOf(p.id)); S.cur = Math.max(0, i); }
  closeViewer();
}

function passes(p) {
  if (S.scene !== "all" && p.scene !== +S.scene) return false;
  const mine = vOf(p.id, S.user);
  if (isStage()) {
    if (!WCcore.inPool(S.picks, S.user, p.id)) return false;
    return S.filter === "todo" ? !mine : ["mineO", "board", "album"].includes(S.filter) ? mine === "O" : S.filter === "mineX" ? mine === "X" : true;
  }
  const vs = S.voters.map((u) => vOf(p.id, u));
  switch (S.filter) {
    case "rec": return p.rec || !!mine;
    case "all": return true;
    case "undecided": return p.rec && !mine;
    case "mineO": return mine === "O";
    case "anyO": return vs.includes("O");
    case "bothO": return vs.every((v) => v === "O");
    case "finalO": return vOf(p.id, "최종") === "O";
  }
  return true;
}
function refresh(keepId) {
  const id = keepId || (S.list[S.cur] || {}).id;
  S.list = S.photos.filter(passes);
  if (isBoard()) S.list = [...new Set(boardSections().flatMap((s) => s.ps))];   // 크게 보기에서도 용처 순서로 넘긴다
  if (isAlbum()) S.list = Album.list();
  const i = S.list.findIndex((p) => p.id === id);
  S.cur = i >= 0 ? i : Math.min(S.cur, Math.max(S.list.length - 1, 0));
  $("#exportBtn").hidden = S.user !== "최종";
  renderCount();
  if (S.view === "grid") renderGrid();
  if (S.view === "viewer") renderViewer();
}

function renderCount() {
  const all = S.photos.map((p) => rec(p.id)), O = all.filter((r) => r.v === "O");
  let h;
  if (isStage() && S.user !== "최종") {
    const pool = S.photos.filter((p) => WCcore.inPool(S.picks, S.user, p.id)).length, X = all.filter((r) => r.v === "X").length;
    h = `${prevStage()} O ${pool}장 중 → ${S.user} O <b>${O.length}</b>장 · X ${X} · 남은 것 ${pool - O.length - X}`;
  } else if (S.user === "최종") {
    const total = S.total, n = O.length;
    const cnt = (t) => O.filter((r) => (r.tags || []).includes(t)).length;
    const cls = n > total ? "over" : n === total ? "ok" : "";
    h = `<span class="${cls}">${total}컷 중 ${n}</span>`;
    for (const t of uses()) {
      const c = cnt(t.key), cl = c > t.need ? "over" : c === t.need ? "ok" : "";
      h += `<span class="q">${t.name} <b class="${cl}">${c}/${t.need}</b></span>`;
    }
    const al = Album.count();
    if (Album.NEED) h += `<span class="q">앨범 <b class="${al > Album.NEED ? "over" : al === Album.NEED ? "ok" : ""}">${al}/${Album.NEED}</b></span>`;
    for (const t of S.tags) if (!t.need && cnt(t.key)) h += `<span class="q">${t.name} <b>${cnt(t.key)}</b></span>`;
    if (n > total) h += `<span class="q over">+${n - total}컷 추가${S.extraCost ? ` (${S.extraCost})` : ""}</span>`;
  } else {
    const shown = S.list.length, decided = S.list.filter((p) => vOf(p.id, S.user)).length;
    h = `${S.user === "함께" ? "1차" : S.user} O <b>${O.length}</b>장 · 이 보기 ${decided}/${shown} 봄`;
  }
  $("#count").innerHTML = h;
  document.documentElement.style.setProperty("--bar", $("#bar").offsetHeight + "px");
}

function tileHTML(p, extra = "") {
  const r = rec(p.id);
  const cls = ["tile", r.v === "O" ? "o" : "", r.v === "X" ? "x" : "", extra].join(" ");
  const badges = [];
  const side = window.Second?.sideOf(p.id);
  if (side) badges.push(`<span class="badge ab">${side}</span>`);
  const al = S.user === "최종" && Album.num(p.id);
  if (al) badges.push(`<span class="badge album">${isAlbum() && S.view === "grid" ? al : `앨범 ${al}`}</span>`);
  if (p.set === "필름") badges.push(`<span class="badge film">필름</span>`);
  if (r.stars) badges.push(`<span class="badge star">${"★".repeat(r.stars)}</span>`);
  for (const t of r.tags || []) badges.push(`<span class="badge tag">${TAGNAME[t]}</span>`);
  for (const f of p.flags) badges.push(`<span class="badge flag">${f}</span>`);
  const votes = (S.user === "함께" ? [] : S.voters).filter((u) => u !== S.user && vOf(p.id, u)).map((u) => `<span class="vote ${vOf(p.id, u)}">${WCcore.shortName(u)} ${vOf(p.id, u)}</span>`).join("");
  const more = S.filter === "rec" && p.bsize > 1 ? `<span class="badge more">연사 ${p.bsize}장</span>` : "";
  return `<div class="${cls}" data-id="${p.id}"><img loading="lazy" src="/thumb/${encodeURI(p.id)}" alt="">
    <div class="badges">${badges.join("")}</div><div class="votes">${votes}</div><div class="br">${more}<span class="fname">${p.file.replace(/\.[^.]+$/, "")}</span></div></div>`;
}
// 최종 O 를 용처별로 나눈다. 용처가 여러 개면 각 칸에 모두 나온다. 빈칸을 다 채우면 정확히 최종 장수가 되게 나머지 칸 수를 정한다.
function boardSections() {
  const O = S.photos.filter((p) => vOf(p.id, "최종") === "O"), has = (p, t) => (rec(p.id, "최종").tags || []).includes(t);
  const secs = uses().map((t) => ({ t: t.key, name: t.name, need: t.need, ps: O.filter((p) => has(p, t.key)) }));
  const rest = O.filter((p) => !uses().some((t) => has(p, t.key)));
  const empty = secs.reduce((n, s) => n + Math.max(0, s.need - s.ps.length), 0);
  return [...secs, { t: "", name: "나머지 보정본", need: Math.max(0, S.total - (O.length - rest.length) - empty), ps: rest }];
}
function renderBoard() {
  const secs = boardSections(), multi = S.list.filter((p) => (rec(p.id).tags || []).filter((k) => uses().some((t) => t.key === k)).length > 1);
  let h = `<p class="muted">사진을 눌러 크게 연 다음 단축키로 용처를 바꿔요: ${tagHelp()}. 빈칸을 누르면 후보로 가요.</p>`;
  if (multi.length) h += `<p class="warn">용처가 2개 이상인 사진이 ${multi.length}장 있어요: ${multi.map((p) => p.file.replace(/\.[^.]+$/, "")).join(", ")}</p>`;
  for (const s of secs) {
    const d = s.need - s.ps.length;
    h += `<section><div class="scene" data-sec="${s.t || "rest"}"><h3>${s.t ? `<kbd>${s.t}</kbd> ` : ""}${s.name}</h3>
      <span class="${d < 0 ? "warn" : ""}">${s.ps.length}/${s.need}장${d > 0 ? ` · ${d}장 더 필요해요` : d < 0 ? ` · ${-d}장 넘쳤어요` : " · 다 찼어요"}</span></div>
      <div class="tiles">${s.ps.map((p) => tileHTML(p)).join("")}${`<div class="tile slot" data-t="${s.t}">+</div>`.repeat(Math.max(0, d))}</div></section>`;
  }
  return h;
}
function renderGrid() {
  const groups = new Map();
  for (const p of S.list) { if (!groups.has(p.scene)) groups.set(p.scene, []); groups.get(p.scene).push(p); }
  let h = "";
  if (!S.list.length) h = `<p style="color:#999;margin:40px">이 보기에 해당하는 사진이 없어요.</p>`;
  for (const [sid, ps] of groups) {
    const sc = S.scenes[sid];
    const myO = sc.photos.filter((id) => vOf(id, S.user) === "O").length;
    h += `<section><div class="scene"><h3 data-scene="${sid}" title="눌러서 장면 이름 바꾸기">${sceneName(sid)}</h3>
      <span>${isStage() ? `${prevStage()} O ${sc.photos.filter((id) => WCcore.inPool(S.picks, S.user, id)).length} · ${S.user} O ${myO}` : `${sc.n}장 · 추천 ${sc.n_rec} · O ${myO}`}</span></div><div class="tiles">${ps.map((p) => tileHTML(p)).join("")}</div></section>`;
  }
  $("#grid").innerHTML = isBoard() ? renderBoard() : isAlbum() ? Album.render() : h;
  $("#grid").querySelectorAll(".slot").forEach((el) => (el.onclick = () => {
    setFilter("pool");
    toast(el.dataset.t ? `사진을 크게 열고 ${el.dataset.t}를 누르면 ${TAGNAME[el.dataset.t]}에 들어가요` : "사진을 크게 열고 O를 누르면 들어가요");
  }));
  $("#grid").querySelectorAll(".tile:not(.slot)").forEach((el) => (el.onclick = () => openViewer(S.list.findIndex((p) => p.id === el.dataset.id))));
  if (isAlbum()) Album.bind();
  $("#grid").querySelectorAll("h3[data-scene]").forEach((el) => (el.onclick = () => renameScene(+el.dataset.scene)));
  const cur = S.list[S.cur];
  if (cur) { const el = $(`#grid .tile[data-id="${CSS.escape(cur.id)}"]`); if (el) el.classList.add("cur"); }
  window.Nav?.update();
  window.Second?.push();
}
async function renameScene(sid) {
  const name = prompt("장면 이름 (예: 본식 입장, 야외 스냅). 비우면 원래대로", S.names[sid] || "");
  if (name === null) return;
  await api("/api/scene-name", { scene: sid, name: name.trim() });
  if (name.trim()) S.names[sid] = name.trim(); else delete S.names[sid];
  fillScenes(); renderGrid();
}

function openViewer(i) {
  if (i < 0) return;
  S.cur = i; S.view = "viewer"; S.zoom = false;
  $("#viewer").hidden = false; $("#compare").hidden = true;
  renderViewer();
}
function closeViewer() {
  S.view = "grid"; $("#viewer").hidden = true; $("#compare").hidden = true;
  if (isBoard() || isAlbum()) refresh(); else renderGrid();   // 꼬리표가 바뀌었을 수 있으니 용처 순서를 다시 잡는다
  const cur = S.list[S.cur];
  if (cur) { const el = $(`#grid .tile[data-id="${CSS.escape(cur.id)}"]`); if (el) el.scrollIntoView({ block: "center" }); }
}
function renderViewer() {
  const p = S.list[S.cur];
  if (!p) { closeViewer(); return; }
  const r = rec(p.id);
  const img = $("#big");
  if (img.dataset.id !== p.id) { img.src = `/orig/${encodeURI(p.id)}`; img.dataset.id = p.id; }
  applyZoom(p);
  $("#stage").className = r.v === "O" ? "o" : r.v === "X" ? "x" : "";
  const others = [...S.voters, ...WCcore.chain(S.picks).slice(1)].filter((u) => u !== S.user)
    .map((u) => `${u} <span class="${vOf(p.id, u) || ""}">${vOf(p.id, u) || "–"}</span>`).join(" · ");
  const t = p.t ? new Date(p.t * 1000).toLocaleTimeString("ko-KR") : "";
  $("#info").innerHTML = `
    <div class="big ${r.v || ""}">${r.v || "아직 안 고름"} ${r.stars ? "★".repeat(r.stars) : ""}</div>
    <div>${(r.tags || []).map((x) => `<span class="badge tag">${TAGNAME[x]}</span>`).join(" ")}${S.user === "최종" && Album.num(p.id) ? ` <span class="badge album">앨범 ${Album.num(p.id)}번째</span>` : ""}</div>
    <p>${p.file}<br>${sceneName(p.scene)}<br>${filmOf(p) ? (S.film[p.id][1] < 0.5 ? "필름 · 롤 순서로 짐작한 자리" : `필름 · 비슷한 디지털 ${filmOf(p).file.replace(/\.[^.]+$/, "")}`) : t}</p>
    <p>연사 ${p.rank}/${p.bsize}번째 ${p.rec ? "(추천)" : ""}<br>${p.flags.map((f) => `<span class="badge flag">${f}</span>`).join(" ")}</p>
    <p class="muted">${others}</p>
    <p class="abBtns">${["A", "B"].map((s) => `<button data-ab="${s}" class="${window.Second?.sideOf(p.id) === s ? "on" : ""}">${s}에 담${window.Second?.sideOf(p.id) === s ? "김 ✓" : "기"} (${s === "A" ? "Q" : "W"})</button>`).join(" ")}</p>
    <p class="muted">${S.cur + 1} / ${S.list.length}<br>${p.w}×${p.h} ${p.w > p.h ? "가로" : "세로"}</p>
    <p class="muted">O 고름 · X 버림 · ← → 이동 · Space 연사 비교 · Z 얼굴 확대 · 1~5 별점${S.user === "최종" ? ` · ${tagHelp()}${Album.NEED ? " · A 앨범" : ""}` : ""} · N 다음 안 고른 사진 · U 되돌리기 · Esc 목록</p>`;
  renderCount();
  for (const k of [1, 2]) { const n = S.list[S.cur + k]; if (n) new Image().src = `/orig/${encodeURI(n.id)}`; }
  window.Second?.push();
}
function applyZoom(p) {
  const img = $("#big");
  if (S.zoom) {
    const f = p.face || [0.4, 0.3, 0.2, 0.2];
    img.style.transformOrigin = `${(f[0] + f[2] / 2) * 100}% ${(f[1] + f[3] / 2) * 100}%`;
    img.style.transform = `scale(${Math.min(4, Math.max(2, 0.35 / Math.max(f[3], 0.05)))})`;
  } else { img.style.transform = ""; }
}

function openCompare() {
  const p = S.view === "compare" ? null : S.list[S.cur];
  if (!p) return;
  const b = (filmOf(p) || p).burst;   // 필름을 옆에 두었으면 디지털 연사와 짝이 된 필름을 한 화면에서 비교한다
  S.cmp = S.photos.filter((x) => (filmOf(x) || x).burst === b).filter((x) => !isStage() || WCcore.inPool(S.picks, S.user, x.id));
  S.cmpCur = S.cmp.findIndex((x) => x.id === p.id);
  S.view = "compare"; $("#compare").hidden = false; $("#viewer").hidden = true;
  renderCompare();
}
function renderCompare() {
  const n = S.cmp.length, cols = n <= 2 ? n : n <= 4 ? 2 : n <= 9 ? 3 : 4;
  $("#cmpGrid").style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
  $("#cmpHead").textContent = `${S.cmp.some(filmOf) ? "연사 묶음 + 필름" : "연사 묶음"} ${n}장 비교 — ← → 로 고르고 O/X, Enter 크게 보기, Space/Esc 돌아가기 (★ = 자동 추천)`;
  $("#cmpGrid").innerHTML = S.cmp.map((p, i) => tileHTML(p, i === S.cmpCur ? "cur" : "").replace(`/thumb/${encodeURI(p.id)}`, `/orig/${encodeURI(p.id)}`)
    .replace('<div class="badges">', `<div class="badges">${p.rec ? '<span class="badge star">★추천</span>' : ""}`)).join("");
  $("#cmpGrid").querySelectorAll(".tile").forEach((el, i) => (el.onclick = () => { S.cmpCur = i; renderCompare(); }));
  window.Second?.push();
}
function closeCompare(openBig) {
  const p = S.cmp[S.cmpCur];
  $("#compare").hidden = true;
  let i = S.list.findIndex((x) => x.id === p.id);
  if (i < 0) { setFilter(isStage() ? "pool" : "all"); i = S.list.findIndex((x) => x.id === p.id); }
  openViewer(i);
}

async function setPick(pid, patch, user = S.user) {
  S.undo.push({ pid, user, prev: JSON.parse(JSON.stringify(raw(pid, user))) });
  if (S.undo.length > 200) S.undo.shift();
  const res = await api("/api/pick", { user, id: pid, ...patch });
  (S.picks[user] ||= {});
  if (Object.keys(res.rec).length) S.picks[user][pid] = res.rec; else delete S.picks[user][pid];
}
async function undo() {
  const u = S.undo.pop();
  if (!u) return toast("되돌릴 게 없어요");
  if (u.album) {   // 앨범 순서만 되돌린다
    if (!(await Album.save(u.album))) return;
    toast("앨범 순서를 되돌렸어요");
    return refresh(isAlbum() && S.view === "grid" ? u.pid : undefined);
  }
  await api("/api/pick", { user: u.user, id: u.pid, v: u.prev.v || null, stars: u.prev.stars || null, tags: u.prev.tags || [] });
  if (Object.keys(u.prev).length) S.picks[u.user][u.pid] = u.prev; else delete S.picks[u.user][u.pid];
  toast("되돌렸어요");
  if (u.stay) { refresh(); if (S.view === "compare") renderCompare(); return; }   // A/B 비교 창에서 고른 것: 보던 자리를 지킨다
  const i = S.list.findIndex((p) => p.id === u.pid);
  if (S.view === "viewer" && i >= 0) S.cur = i;
  refresh(u.pid);
}

// 빨리 눌러도 씹히지 않게 앞 키의 저장이 끝난 뒤 다음 키를 처리한다.
let keyQ = Promise.resolve();
function queueKey(e) {
  if (window.WC && WC.active) return onKey(e);
  const plain = !e.metaKey && !e.ctrlKey && !e.altKey && $("#help").hidden && $("#exportModal").hidden && !["SELECT", "INPUT"].includes(e.target.tagName);
  // 뒤로 미루면 브라우저 기본 동작(스크롤 등)을 막을 수 없으므로 여기서 바로 막는다
  if (plain && (S.view === "grid" ? [" ", "Enter", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"] : [" ", "Enter", "ArrowLeft", "ArrowRight"]).includes(e.key)) e.preventDefault();
  keyQ = keyQ.then(() => onKey(e)).catch((err) => { Promise.reject(err); });   // 다시 던져서 저장 실패 배너가 뜨게 한다
}
async function onKey(e) {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (window.WC && WC.active) return WC.onKey(e, e.key.length === 1 ? e.key.toUpperCase() : e.key);
  if (!$("#help").hidden || !$("#exportModal").hidden) { if (e.key === "Escape") document.querySelectorAll(".modal").forEach((m) => (m.hidden = true)); return; }
  if (e.target.tagName === "SELECT" || e.target.tagName === "INPUT") return;
  const k = e.key.length === 1 ? e.key.toUpperCase() : e.key;
  if (Book.isOpen()) return Book.key(k);
  if (k === "?") { $("#help").hidden = false; return; }
  if (k === "Q" || k === "W") return window.Second?.pin(k === "Q" ? "A" : "B");

  if (S.view === "compare") {
    const p = S.cmp[S.cmpCur];
    if (k === "ArrowRight") S.cmpCur = Math.min(S.cmp.length - 1, S.cmpCur + 1);
    else if (k === "ArrowLeft") S.cmpCur = Math.max(0, S.cmpCur - 1);
    else if (k === "O" || k === "X") { await setPick(p.id, { v: rec(p.id).v === k ? clearV(p.id) : k }); }
    else if (k === "Enter") return closeCompare(true);
    else if (k === " " || k === "Escape") { e.preventDefault(); return closeCompare(false); }
    else return;
    e.preventDefault(); renderCompare(); renderCount(); return;
  }
  if (S.view === "grid") {
    if (k === "Enter" || k === " ") { e.preventDefault(); openViewer(S.cur); }
    if (k === "U") await undo();
    if (isAlbum() && k === "B") return Book.show();
    if (isAlbum() && k === "A" && S.list[S.cur]) return Album.toggleInGrid(S.list[S.cur].id);
    if (isAlbum() && e.shiftKey && (k === "ArrowLeft" || k === "ArrowRight")) return Album.step(k === "ArrowRight" ? 1 : -1);
    if (k.startsWith("Arrow") || ["N", "[", "]"].includes(k)) window.Nav?.key(k);
    return;
  }
  // viewer
  const p = S.list[S.cur];
  if (!p) return;
  if (k === "ArrowRight") { S.cur = Math.min(S.list.length - 1, S.cur + 1); S.zoom = false; }
  else if (k === "ArrowLeft") { S.cur = Math.max(0, S.cur - 1); S.zoom = false; }
  else if (k === "Escape") return closeViewer();
  else if (k === " ") { e.preventDefault(); return openCompare(); }
  else if (k === "Z") S.zoom = !S.zoom;
  else if (k === "U") return undo();
  else if (k === "N") return window.Nav?.key(k);
  else if (k === "O" || k === "X") {
    const same = rec(p.id).v === k;
    await setPick(p.id, { v: same ? clearV(p.id) : k });
    if (!same) { const before = S.list.length; refresh(p.id); if (S.list.length === before || S.list[S.cur]?.id === p.id) S.cur = Math.min(S.list.length - 1, S.cur + 1); S.zoom = false; }
    else refresh(p.id);
  } else if (k === "A" && Album.NEED) {
    if (S.user !== "최종") return toast("앨범은 '최종'에서만 골라요");
    await Album.toggle(p.id);
  } else if ("012345".includes(k)) await setPick(p.id, { stars: +k || null });
  else if (TAGNAME[k]) {
    if (S.user !== "최종") return toast("꼬리표는 '최종'에서만 붙여요");
    const tags = new Set(rec(p.id).tags || []);
    tags.has(k) ? tags.delete(k) : tags.add(k);
    const patch = { tags: [...tags] };
    if (tags.size && rec(p.id).v !== "O") patch.v = "O";
    await setPick(p.id, patch);
    toast(`${TAGNAME[k]} ${tags.has(k) ? "붙임" : "뗌"}`);
  } else return;
  e.preventDefault();
  renderViewer();
}

async function openExport() { $("#exportModal").hidden = false; loadExportPlan(); }
async function loadExportPlan() {
  const pre = document.querySelector('input[name=exp]:checked').value === "pre";
  const d = await api(`/api/export-plan?pre=${pre ? 1 : 0}`);
  const line = (x) => "  " + x.name + (x.state === "있음" ? "   ← 이미 있음" : x.state === "이름변경" ? `   ← 이름 바꾸기 (${x.olds[0]})` : "");
  const alb = d.items.filter((x) => x.album).sort((a, b) => a.album - b.album), rest = d.items.filter((x) => !x.album), warn = [];
  if (Album.NEED && d.album !== Album.NEED) warn.push(d.album > Album.NEED ? `앨범이 ${d.album}장이라 ${Album.NEED}장보다 ${d.album - Album.NEED}장 많아요. 이대로면 ${d.album}번까지 파일명에 붙어요.` : `앨범이 ${d.album}장이라 ${Album.NEED - d.album}장 모자라요.`);
  if (d.extra.length) warn.push(`셀렉본 폴더에 최종이 아닌 파일이 ${d.extra.length}개 있어요. 지우지 않으니 직접 확인해 주세요: ${d.extra.join(", ")}`);
  let t = warn.map((w) => `⚠ ${w}\n`).join("") + (warn.length ? "\n" : "");
  t += `복사할 곳: ${d.dir}\n원본 파일명은 그대로 두고 꼬리표와 앨범 순서만 뒤에 붙여요. 원본은 건드리지 않아요.\n\n모두 ${d.items.length}장\n`;
  if (alb.length) t += `\n앨범에 들어가는 사진 ${alb.length}장 (앨범 순서대로)\n` + alb.map(line).join("\n") + "\n";
  if (rest.length) t += `\n앨범에 안 들어가는 사진 ${rest.length}장\n` + rest.map(line).join("\n");
  $("#expList").textContent = t;
  $("#expGo").disabled = !d.items.length;
}
async function doExport() {
  const pre = document.querySelector('input[name=exp]:checked').value === "pre";
  if (!confirm(`셀렉본 폴더로 복사할까요? ${S.exportNote ? ` (${S.exportNote})` : ""}`)) return;
  const r = await api("/api/export", { pre });
  $("#expList").textContent = `복사 ${r.copied.length}장, 이름 바꿈 ${r.renamed.length}장, 이미 있어서 건너뜀 ${r.skipped.length}장\n${r.dir}\n\n` + [...r.copied, ...r.renamed.map(([a, b]) => `${a} → ${b}`)].join("\n");
  toast("복사했어요");
}

window.addEventListener("unhandledrejection", (e) => {
  const b = document.getElementById("saveerr") || document.body.appendChild(Object.assign(document.createElement("div"), { id: "saveerr" }));
  b.textContent = "⚠ 방금 선택이 저장되지 않았어요. 셀렉 프로그램이 꺼졌을 수 있어요. 셀렉시작을 다시 실행하고 이 화면을 새로고침해 주세요.";
});
init().catch((e) => { document.body.innerHTML = `<pre style="padding:20px">불러오기 실패: ${e}</pre>`; });
