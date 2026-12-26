// 추리기 · 이상형 월드컵. 설계: docs/design.md
// 진행 상태는 서버의 data/worldcup.json 에만 저장한다 (picks 파일은 읽기만, '최종에 반영'만 /api/pick 사용).

// ───────── 순수 계산 (node 테스트 가능) ─────────
const WCcore = (() => {
  // 최종 장수와 1차를 고르는 사람. config.json 값이 /api/data 로 와서 setup 으로 들어온다.
  let TARGET = 30, VOTERS = ["신랑", "신부"];
  const setup = (o) => { TARGET = o.target ?? TARGET; VOTERS = o.voters ?? VOTERS; };
  // 사진 위 작은 표시용 짧은 이름: 첫 글자가 서로 다르면 첫 글자만, 겹치면 이름 전체
  const shortName = (u) => (VOTERS.includes(u) && VOTERS.some((x) => x !== u && x[0] === u[0]) ? u : u[0]);

  // 씨앗이 같으면 늘 같은 순서가 나오는 난수. Tommy Ettinger 의 mulberry32 (퍼블릭 도메인)
  // https://gist.github.com/tommyettinger/46a874533244883189143505d203312c
  function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function shuffle(arr, rng) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  const v = (picks, u, id) => ((picks[u] || {})[id] || {}).v;
  // 각자 고른 1차를 합친 '함께'의 O/X. 함께에 직접 고른 값이 있으면 그게 우선("-" = 미결정).
  function togetherV(picks, id) {
    const own = v(picks, "함께", id);
    if (own) return own === "-" ? undefined : own;
    const vs = VOTERS.map((u) => v(picks, u, id));
    return vs.includes("O") ? "O" : vs.includes("X") ? "X" : undefined;
  }
  // 단계: 함께(=1차) → 2차 → 3차 → 4차 → 최종. 각 단계는 앞 단계 O 중에서만 고를 수 있다.
  // 서버가 아직 모르는 단계(예전 서버)는 건너뛴다.
  const STAGES = ["함께", "2차", "3차", "4차", "최종"];
  const chain = (picks) => STAGES.filter((s) => s === "함께" || picks[s]);
  const stageName = (s) => (s === "함께" ? "1차" : s);
  // 그 단계에서 O 이고, 앞 단계에서도 모두 O 인가. 앞 단계에서 빼면 뒤 단계에서도 빠진다(기록은 남음).
  function inStage(picks, s, id) {
    if (s === "함께") return togetherV(picks, id) === "O";
    return v(picks, s, id) === "O" && inPool(picks, s, id);
  }
  // 그 단계에서 고를 수 있는 사진인가 (앞 단계 O)
  function inPool(picks, s, id) {
    const c = chain(picks), i = c.indexOf(s);
    return i <= 0 || inStage(picks, c[i - 1], id);
  }
  // 누가 O를 줬나 (표시·우선순위용): 각자, 그리고 '함께'로 직접 O
  const votesOf = (picks, id) => VOTERS.filter((u) => v(picks, u, id) === "O").concat(v(picks, "함께", id) === "O" ? ["함께"] : []);

  // 월드컵 후보: pool = 단계 이름(그 단계 O) | "both"(1차 중 모두 O)
  function candidates(photos, picks, pool) {
    if (pool === "both") return photos.filter((p) => inStage(picks, "함께", p.id) && VOTERS.every((u) => v(picks, u, p.id) === "O"));
    return photos.filter((p) => inStage(picks, pool, p.id));
  }
  // 후보로 고를 수 있는 단계들. 기본은 최종 바로 앞 단계.
  const poolStages = (picks) => chain(picks).filter((s) => s !== "최종");
  function poolOf(picks, pool) {
    const ps = poolStages(picks);
    return pool === "both" || ps.includes(pool) ? pool : ps[ps.length - 1];
  }
  // 결과를 넣을 단계들: 후보 단계 다음부터 최종까지
  function targetsOf(picks, pool) {
    const c = chain(picks);
    return c.slice(c.indexOf(pool === "both" ? "함께" : pool) + 1);
  }
  // 우선순위: O 준 사람 수 → 별점 → 자동 추천 → 점수
  function prio(p, picks) {
    const stars = Math.max(0, ...VOTERS.concat(["함께"]).map((u) => ((picks[u] || {})[p.id] || {}).stars || 0));
    return votesOf(picks, p.id).length * 1000 + stars * 10 + (p.rec ? 5 : 0) + (p.score || 0);
  }
  const byPrio = (picks) => (a, b) => prio(b, picks) - prio(a, picks) || (a.id < b.id ? -1 : 1);

  // 연사 묶음으로 묶기. mergeSec>0 이면 같은 장면에서 앞 묶음 끝과 N초 안이면 합친다.
  function buildGroups(cands, mergeSec) {
    const bursts = new Map();
    for (const p of cands) { if (!bursts.has(p.burst)) bursts.set(p.burst, []); bursts.get(p.burst).push(p); }
    const tOf = (p) => (p.t == null ? Infinity : p.t);
    const list = [...bursts.entries()].map(([b, ps]) => ({ b, ps: ps.sort((x, y) => tOf(x) - tOf(y) || (x.id < y.id ? -1 : 1)) }));
    list.sort((x, y) => tOf(x.ps[0]) - tOf(y.ps[0]) || (x.ps[0].id < y.ps[0].id ? -1 : 1));
    const groups = [];
    for (const it of list) {
      const g = groups[groups.length - 1];
      const first = it.ps[0];
      if (mergeSec > 0 && g && first.t != null && g.last != null && g.scene === first.scene && first.t - g.last <= mergeSec) {
        g.bursts.push(it.b); g.photos.push(...it.ps);
      } else {
        groups.push({ bursts: [it.b], photos: it.ps.slice(), scene: first.scene });
      }
      const cur = groups[groups.length - 1];
      const lt = it.ps[it.ps.length - 1].t;
      if (lt != null) cur.last = Math.max(cur.last == null ? -Infinity : cur.last, lt);
    }
    for (const g of groups) { g.key = g.bursts.join("+"); delete g.last; }
    return groups;
  }

  // 묶음의 추리기 상태: done(모든 연사에 기록이 있고 새 후보 없음), keep(현재 남길 사진 id 목록), touched(기록이 하나라도 있음)
  function groupState(g, cull, picks) {
    const ids = new Set(g.photos.map((p) => p.id));
    if (g.photos.length === 1) return { done: true, auto: true, touched: false, keep: [g.photos[0].id] };
    let done = true, touched = false;
    const keep = [];
    for (const b of g.bursts) {
      const c = cull[b];
      const inB = g.photos.filter((p) => p.burst === b).map((p) => p.id);
      if (!c) { done = false; continue; }
      touched = true;
      const seen = new Set(c.seen || []);
      if (inB.some((id) => !seen.has(id))) done = false;
      for (const id of c.keep || []) if (ids.has(id)) keep.push(id);
    }
    if (!touched) return { done: false, touched: false, keep: defaultKeep(g, picks) };
    return { done, touched, keep };
  }
  function defaultKeep(g, picks) {
    return [g.photos.slice().sort(byPrio(picks))[0].id];
  }
  // 추리기를 끝낸(또는 기본값) 결과로 월드컵 참가자 목록. 촬영 순서.
  function entrantsOf(groups, cull, picks) {
    const out = [];
    let pending = 0;
    for (const g of groups) {
      const st = groupState(g, cull, picks);
      if (!st.done) pending++;
      const order = new Map(g.photos.map((p, i) => [p.id, i]));
      out.push(...st.keep.slice().sort((a, b) => order.get(a) - order.get(b)));
    }
    return { ids: out, pending };
  }

  // 한 번 지면 탈락 토너먼트를 씨앗+승자 기록으로 다시 계산한다.
  // opts: { target, min, sceneKey(id), prio(id) }
  function bracket(entrants, seed, results, opts) {
    const target = opts.target ?? TARGET, min = opts.min || 0;
    const sceneKey = opts.sceneKey || (() => "all"), pr = opts.prio || (() => 0);
    let alive = entrants.slice();
    const elim = [];          // {id, round, by, size}
    const rounds = [];        // {round, size, pairs}
    let ri = 0, round = 0;
    const desc = (a, b) => pr(b) - pr(a) || (a < b ? -1 : 1);
    while (alive.length > target) {
      round++;
      const size = alive.length;
      const rng = mulberry32((seed + round * 7919) >>> 0);
      // 장면별 최소 보장: 장면마다 (남은 수 − 최소)장까지만 이번 판에 나설 수 있다. 우선순위 낮은 사진부터 나선다.
      let fighters = [];
      if (min > 0) {
        const byScene = new Map();
        for (const id of alive) { const k = sceneKey(id); if (!byScene.has(k)) byScene.set(k, []); byScene.get(k).push(id); }
        for (const ids of byScene.values()) {
          const can = Math.max(0, ids.length - min);
          fighters.push(...ids.slice().sort(desc).slice(ids.length - can));
        }
      } else fighters = alive.slice();
      let m = Math.min(Math.floor(fighters.length / 2), alive.length - target);
      if (m <= 0) return finish(true);
      fighters.sort(desc);
      // 마지막 판처럼 다 못 붙으면 우선순위 낮은 2m장만 붙는다. 홀수면 가장 높은 1장이 부전승.
      const chosen = fighters.slice(fighters.length - 2 * m);
      const order = shuffle(chosen, rng);
      const pairs = [];
      for (let i = 0; i < order.length; i += 2) pairs.push([order[i], order[i + 1]]);
      rounds.push({ round, size, pairs });
      const losers = new Set();
      for (let i = 0; i < pairs.length; i++) {
        const [a, b] = pairs[i];
        if (ri >= results.length || (results[ri] !== a && results[ri] !== b)) {
          return { round, size, idx: i, nMatches: pairs.length, current: [a, b], alive, elim, done: false, played: ri, total: entrants.length - target };
        }
        const w = results[ri++], l = w === a ? b : a;
        losers.add(l); elim.push({ id: l, round, by: w, size });
      }
      alive = alive.filter((id) => !losers.has(id));
    }
    return finish(false);
    function finish(stuck) {
      return { round, size: alive.length, idx: 0, nMatches: 0, current: null, alive, elim, done: true, stuck, played: ri, total: entrants.length - target, extra: results.length - ri };
    }
  }

  // 바꿔 넣기 적용: [[들어올 id, 나갈 id], ...]
  function applySwaps(alive, swaps) {
    const out = alive.slice();
    for (const [inId, outId] of swaps || []) {
      const i = out.indexOf(outId);
      if (i >= 0 && !out.includes(inId)) out[i] = inId;
    }
    return out;
  }

  return { setup, shortName, get TARGET() { return TARGET; }, get VOTERS() { return VOTERS; }, mulberry32, shuffle, togetherV, STAGES, chain, stageName, inStage, inPool, poolStages, poolOf, targetsOf, votesOf, candidates, prio, buildGroups, groupState, defaultKeep, entrantsOf, bracket, applySwaps };
})();
if (typeof module !== "undefined") module.exports = WCcore;

// ───────── 화면 ─────────
if (typeof document !== "undefined") {
  const WC = (window.WC = {
    active: false, view: "home", state: null, rev: 0, saving: Promise.resolve(), ok: true,
    groups: [], gi: 0, edit: null, ci: 0, zoom: false, sel: null,
  });
  const C = WCcore;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const pOf = (id) => S.byId[id];
  const sceneLabel = (p) => (p.set === "필름" ? `필름 · ${sceneName(p.scene)}` : sceneName(p.scene));
  const timeOf = (p) => (p.t ? new Date(p.t * 1000).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" }) : "");
  const votesHTML = (id) => C.votesOf(S.picks, id).map((u) => `<span class="vote O">${C.shortName(u)} O</span>`).join("");
  const sceneKey = (id) => { const p = pOf(id); return p.set === "필름" ? "필름" : "s" + p.scene; };
  const prioId = (id) => C.prio(pOf(id), S.picks);
  const now = () => new Date().toLocaleString("sv-SE").replace("T", " ");

  function defaults() { return { settings: { pool: "", mergeSec: 0, minPerScene: 0 }, cull: {}, wc: null }; }
  const st = () => WC.state;

  async function load() {
    const r = await fetch("/api/worldcup");
    if (!r.ok) throw new Error("no-api");
    const d = await r.json();
    WC.rev = d.rev || 0;
    WC.state = Object.assign(defaults(), d);
    WC.state.settings = Object.assign(defaults().settings, d.settings || {});
    delete WC.state.rev; delete WC.state.saved;
  }
  // 저장은 한 줄로 세워서 순서대로 보낸다 (rev 충돌 방지).
  function save() {
    const snap = JSON.parse(JSON.stringify(WC.state));
    WC.saving = WC.saving.then(async () => {
      if (!WC.ok) return;
      const r = await fetch("/api/worldcup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rev: WC.rev, state: snap }) })
        .catch(() => null);
      if (r && r.ok) { WC.rev = (await r.json()).rev; return; }
      WC.ok = false;
      banner(r && r.status === 409
        ? "⚠ 다른 창에서 추리기·월드컵을 먼저 저장했어요. 이 창의 마지막 선택은 저장되지 않았어요. 새로고침해 주세요."
        : "⚠ 추리기·월드컵 진행이 저장되지 않았어요. 셀렉 프로그램이 꺼졌을 수 있어요. 셀렉시작을 다시 실행하고 새로고침해 주세요.");
    });
    return WC.saving;
  }
  function banner(msg) {
    const b = document.getElementById("saveerr") || document.body.appendChild(Object.assign(document.createElement("div"), { id: "saveerr" }));
    b.textContent = msg;
  }

  // ── 계산 묶음
  const poolNow = () => C.poolOf(S.picks, (st().wc && st().wc.pool) || st().settings.pool);
  const poolName = (p) => (p === "both" ? "1차 중 모두 O" : `${C.stageName(p)} O`);
  const finalO = () => S.photos.filter((p) => C.inStage(S.picks, "최종", p.id)).map((p) => p.id);
  function compute() {
    const s = st().settings;
    const cands = C.candidates(S.photos, S.picks, poolNow());
    const groups = C.buildGroups(cands, +s.mergeSec || 0);
    const multi = groups.filter((g) => g.photos.length > 1);
    const ent = C.entrantsOf(groups, st().cull, S.picks);
    const doneMulti = multi.filter((g) => C.groupState(g, st().cull, S.picks).done).length;
    return { cands, groups, multi, ent, doneMulti };
  }
  function bracketNow() {
    const w = st().wc;
    if (!w) return null;
    return C.bracket(w.entrants, w.seed, w.results, { target: C.TARGET, min: w.min || 0, sceneKey, prio: prioId });
  }
  function finalIds() {
    const w = st().wc;
    if (w) { const b = bracketNow(); return b.done ? C.applySwaps(b.alive, w.swaps) : null; }
    const { ent } = compute();
    return ent.ids.length && ent.ids.length <= C.TARGET ? ent.ids : null;
  }

  // ── 열기 / 닫기
  WC.open = async function () {
    try { await load(); } catch (e) {
      return toast("셀렉시작을 다시 실행해야 이 기능이 켜져요 (서버가 예전 버전이에요)");
    }
    WC.active = true; $("#wc").hidden = false;
    show("home");
  };
  function close() {
    WC.active = false; $("#wc").hidden = true;
    refresh();
  }
  function show(view) {
    WC.view = view; WC.zoom = false;
    for (const v of ["home", "cull", "match", "result"]) $(`#wc-${v}`).hidden = v !== view;
    ({ home: renderHome, cull: renderCull, match: renderMatch, result: renderResult })[view]();
    window.Second?.push();
  }

  // ── 진행 화면
  function renderHome() {
    const s = st().settings, c = compute(), w = st().wc;
    const b = bracketNow();
    const nEnt = w ? w.entrants.length : c.ent.ids.length;
    const need = Math.max(0, nEnt - C.TARGET);
    let wcLine, wcBtn;
    if (!w && !nEnt) {
      wcLine = `아직 ${poolName(poolNow())} 사진이 없어요. 셀렉 화면에서 먼저 고르거나, 위의 '후보'를 앞 단계로 바꿔 주세요.`;
      wcBtn = "";
    } else if (!w) {
      wcLine = nEnt <= C.TARGET ? `참가 ${nEnt}장 — ${C.TARGET}장 이하라 월드컵 없이 바로 결과로 가요` : `참가 ${nEnt}장 → ${C.TARGET}장 · 대결 ${need}번`;
      wcBtn = nEnt <= C.TARGET ? `<button data-go="result">결과 보기</button>` : `<button data-act="start">월드컵 시작</button>`;
    } else if (b.done) {
      wcLine = b.stuck ? `장면별 최소 설정 때문에 ${b.alive.length}장에서 더 줄일 수 없어요. 최소 장수를 낮추고 다시 시작해 주세요.` : `끝났어요 · ${w.entrants.length}장 → ${C.TARGET}장`;
      wcBtn = `<button data-go="result">결과 보기</button> <button data-act="restart" class="ghost">다시 시작</button>`;
    } else {
      wcLine = `${b.size}강 진행 중 · 대결 ${b.played}/${b.total}번 끝`;
      wcBtn = `<button data-go="match">이어서 하기</button> <button data-act="restart" class="ghost">다시 시작</button>`;
    }
    let note = "";
    if (w) {
      const now_ = new Set(c.ent.ids), was = new Set(w.entrants);
      const added = c.ent.ids.filter((id) => !was.has(id)).length, gone = w.entrants.filter((id) => !now_.has(id)).length;
      if (added || gone) note = `<p class="warn">월드컵을 시작한 뒤에 후보가 바뀌었어요 (새로 ${added}장, 빠짐 ${gone}장). 반영하려면 '다시 시작'을 눌러요.</p>`;
    } else if (c.ent.pending && nEnt > C.TARGET) note = `<p class="muted">추리기를 안 끝낸 묶음 ${c.ent.pending}개는 미리 찍힌 1장으로 참가해요.</p>`;
    const locked = w ? "disabled" : "";
    const fin = finalIds();
    const applied = w && w.applied ? ` · 최종에 반영함 (${w.applied})` : "";
    $("#wc-home").innerHTML = `
      <div class="wcSet">
        <label>후보 <select data-set="pool" ${locked}>${C.poolStages(S.picks).slice().reverse().concat("both").map((x) => `<option value="${x}">${poolName(x)}</option>`).join("")}</select></label>
        <label>가까운 묶음 합치기 <select data-set="mergeSec" ${locked}>${[0, 10, 30, 60, 120].map((x) => `<option value="${x}">${x ? `같은 장면 ${x}초 안` : "끔"}</option>`).join("")}</select></label>
        <label>장면별 최소 <select data-set="minPerScene" ${locked}>${[0, 1, 2, 3].map((x) => `<option value="${x}">${x ? `${x}장` : "없음"}</option>`).join("")}</select></label>
        ${w ? `<span class="muted">월드컵 중에는 설정이 잠겨요</span>` : ""}
      </div>
      <div class="wcCard"><h3>① 추리기</h3>
        <p>후보 ${c.cands.length}장 · 겹치는 묶음 ${c.multi.length}개 중 <b>${c.doneMulti}개</b> 끝 · 1장뿐인 묶음 ${c.groups.length - c.multi.length}개는 자동으로 남김</p>
        <p>지금 남은 사진 <b>${c.ent.ids.length}장</b></p>
        <button data-go="cull" ${c.multi.length ? "" : "disabled"}>${c.doneMulti ? "이어서 추리기" : "추리기 시작"}</button></div>
      <div class="wcCard"><h3>② 이상형 월드컵</h3><p>${wcLine}</p>${note}${wcBtn}</div>
      <div class="wcCard"><h3>③ 결과</h3><p>${fin ? `${fin.length}장 확인${st().wc ? " · 바꿔 넣기" : ""} · 최종에 반영${applied}` : "월드컵이 끝나면 열려요"}</p>
        <button data-go="result" ${fin ? "" : "disabled"}>결과 보기</button></div>
      <p class="muted">Esc 셀렉 화면으로 돌아가기 · 진행은 고를 때마다 data/worldcup.json 에 저장돼요</p>`;
    for (const el of $("#wc-home").querySelectorAll("select[data-set]")) {
      el.value = el.dataset.set === "pool" ? poolNow() : String(s[el.dataset.set]);
      el.onchange = () => { s[el.dataset.set] = el.dataset.set === "pool" ? el.value : +el.value; save(); renderHome(); };
    }
    for (const el of $("#wc-home").querySelectorAll("[data-go]")) el.onclick = () => (el.dataset.go === "cull" ? openCull() : show(el.dataset.go));
    for (const el of $("#wc-home").querySelectorAll("[data-act]")) el.onclick = () => (el.dataset.act === "start" ? startWC() : restartWC());
  }

  // ── ① 추리기
  function openCull(startKey) {
    const c = compute();
    WC.groups = c.multi;
    if (!WC.groups.length) return toast("겹치는 묶음이 없어요");
    let i = startKey ? WC.groups.findIndex((g) => g.key === startKey) : -1;
    if (i < 0) i = WC.groups.findIndex((g) => !C.groupState(g, st().cull, S.picks).done);
    loadGroup(i < 0 ? 0 : i);
    show("cull");
  }
  function loadGroup(i) {
    WC.gi = i;
    const g = WC.groups[i];
    const gs = C.groupState(g, st().cull, S.picks);
    WC.edit = new Set(gs.keep);
    WC.ci = Math.max(0, g.photos.findIndex((p) => WC.edit.has(p.id)));
    for (const p of g.photos) new Image().src = `/orig/${encodeURI(p.id)}`;
  }
  function renderCull() {
    const g = WC.groups[WC.gi];
    if (!g) return show("home");
    const p = g.photos[WC.ci];
    const gs = C.groupState(g, st().cull, S.picks);
    const done = WC.groups.filter((x) => C.groupState(x, st().cull, S.picks).done).length;
    const img = $("#wcBig");
    if (img.dataset.id !== p.id) { img.src = `/orig/${encodeURI(p.id)}`; img.dataset.id = p.id; }
    zoomImg(img, p);
    $("#wcBigWrap").className = WC.edit.has(p.id) ? "keep" : "";
    $("#wcCullHead").innerHTML = `<b>묶음 ${WC.gi + 1}/${WC.groups.length}</b> · ${esc(sceneLabel(p))} ${timeOf(g.photos[0])}
      · 이 묶음 ${g.photos.length}장${g.bursts.length > 1 ? ` (연사 ${g.bursts.length}개 합침)` : ""} · 남김 <b>${WC.edit.size}</b>
      ${gs.done ? '<span class="pill ok">끝낸 묶음</span>' : gs.touched ? '<span class="pill warn">새 후보 있음</span>' : ""}
      <span class="muted">· 전체 ${done}/${WC.groups.length} 끝</span>`;
    $("#wcCullInfo").innerHTML = `<div class="big ${WC.edit.has(p.id) ? "O" : ""}">${WC.edit.has(p.id) ? "★ 남김" : "–"}</div>
      <p>${WC.ci + 1} / ${g.photos.length}<br>${esc(p.file)}</p><p>${votesHTML(p.id) || '<span class="muted">O 없음</span>'}</p>
      <p>${p.rec ? '<span class="badge star">★추천</span> ' : ""}${p.flags.map((f) => `<span class="badge flag">${esc(f)}</span>`).join(" ")}</p>`;
    $("#wcStrip").innerHTML = g.photos.map((q, i) => `<div class="st ${i === WC.ci ? "cur" : ""} ${WC.edit.has(q.id) ? "keep" : ""}" data-i="${i}">
      <img src="/thumb/${encodeURI(q.id)}" alt="">${WC.edit.has(q.id) ? '<span class="k">★</span>' : ""}<div class="votes">${votesHTML(q.id)}</div></div>`).join("");
    $("#wcStrip").querySelectorAll(".st").forEach((el) => (el.onclick = () => { WC.ci = +el.dataset.i; renderCull(); }));
    const cur = $("#wcStrip .st.cur"); if (cur) cur.scrollIntoView({ block: "nearest", inline: "nearest" });
    window.Second?.push();
  }
  function confirmGroup() {
    const g = WC.groups[WC.gi];
    for (const b of g.bursts) {
      const inB = g.photos.filter((p) => p.burst === b).map((p) => p.id);
      st().cull[b] = { keep: inB.filter((id) => WC.edit.has(id)), seen: inB, at: now() };
    }
    save();
    const next = WC.groups.findIndex((x, i) => i > WC.gi && !C.groupState(x, st().cull, S.picks).done);
    const any = next >= 0 ? next : WC.groups.findIndex((x) => !C.groupState(x, st().cull, S.picks).done);
    if (any < 0) { toast("추리기를 다 끝냈어요"); return show("home"); }
    loadGroup(any); renderCull();
  }

  // ── ② 월드컵
  function startWC() {
    const { ent } = compute();
    if (ent.ids.length <= C.TARGET) return show("result");
    if (ent.pending && !confirm(`추리기를 안 끝낸 묶음 ${ent.pending}개는 미리 찍힌 1장으로 참가해요. 시작할까요?`)) return;
    st().wc = { entrants: ent.ids, seed: Math.floor(Math.random() * 2 ** 31), min: st().settings.minPerScene || 0, pool: poolNow(), results: [], swaps: [], started: now() };
    save(); show("match");
  }
  function restartWC() {
    if (!confirm("월드컵 진행을 처음부터 다시 할까요? (추리기 기록은 그대로 남아요)")) return;
    st().wc = null; save(); show("home");
  }
  function renderMatch() {
    const b = bracketNow();
    if (!b) return show("home");
    if (b.done) { toast(`${C.TARGET}장이 정해졌어요`); return show("result"); }
    const [a, c] = b.current;
    const sides = [[a, "L"], [c, "R"]];
    $("#wcMatchHead").innerHTML = `<b>${b.size}강</b> · ${b.idx + 1}/${b.nMatches}번째 대결 · 남은 대결 ${b.total - b.played}`;
    for (const [id, s] of sides) {
      const p = pOf(id), img = $(`#wcImg${s}`);
      if (img.dataset.id !== id) { img.src = `/orig/${encodeURI(id)}`; img.dataset.id = id; }
      zoomImg(img, p);
      $(`#wcMeta${s}`).innerHTML = `${esc(sceneLabel(p))} ${timeOf(p)} · ${votesHTML(id)} ${p.flags.map((f) => `<span class="badge flag">${esc(f)}</span>`).join(" ")}`;
    }
    // 다음 대결 미리 불러오기
    const w = st().wc;
    const nb = C.bracket(w.entrants, w.seed, w.results.concat([a]), { target: C.TARGET, min: w.min || 0, sceneKey, prio: prioId });
    if (nb.current) for (const id of nb.current) new Image().src = `/orig/${encodeURI(id)}`;
    window.Second?.push();
  }
  function pick(side) {
    const b = bracketNow();
    if (!b || b.done) return;
    st().wc.results.push(b.current[side]);
    save(); WC.zoom = false;
    const el = $(side ? "#wcR" : "#wcL"); el.classList.add("win"); setTimeout(() => el.classList.remove("win"), 160);
    renderMatch();
  }
  function undoMatch() {
    const w = st().wc;
    if (!w || !w.results.length) return toast("되돌릴 대결이 없어요");
    w.results.pop(); save(); toast("직전 대결을 되돌렸어요");
    show("match");
  }

  // ── ③ 결과
  function renderResult() {
    const fin = finalIds();
    if (!fin) return show("home");
    const w = st().wc, b = bracketNow();
    const inSet = new Set(fin);
    const losers = b ? b.elim.slice().reverse().filter((e) => !inSet.has(e.id)) : [];
    const tile = (id, extra, note) => `<div class="tile ${extra} ${WC.sel === id ? "cur" : ""}" data-id="${esc(id)}"><img loading="lazy" src="/thumb/${encodeURI(id)}" alt="">
      <div class="votes">${votesHTML(id)}</div>${note ? `<span class="badge more">${note}</span>` : ""}</div>`;
    const fO = finalO();
    const missing = fin.filter((id) => !fO.includes(id)).length, extra = fO.filter((id) => !inSet.has(id)).length;
    $("#wc-result").innerHTML = `
      <div class="wcResHead"><b>최종 후보 ${fin.length}장</b>
        <span class="muted">떨어진 사진을 누르고 → 바꿀 사진을 누르면 서로 바꿔요 · 더블클릭 크게 보기</span>
        ${w && (w.swaps || []).length ? `<button data-act="unswap" class="ghost">바꿔 넣기 되돌리기 (${w.swaps.length})</button>` : ""}
        <button data-act="apply">최종에 반영</button>
        <span class="muted">${missing || extra ? `최종 O와 차이: 넣을 ${missing}장 · 이 ${fin.length}장 밖 ${extra}장` : "최종 O와 같아요"}</span></div>
      <div class="tiles">${fin.map((id) => tile(id, "o", "")).join("")}</div>
      ${losers.length ? `<h3>아깝게 떨어진 사진 <span class="muted">늦게 떨어진 순서</span></h3>
      <div class="tiles">${losers.slice(0, 60).map((e) => tile(e.id, "", `${e.size}강 탈락`)).join("")}</div>` : ""}
      <p class="muted">Esc 진행 화면</p>`;
    const root = $("#wc-result");
    root.querySelectorAll(".tile").forEach((el) => {
      el.onclick = () => onResultClick(el.dataset.id, inSet);
      el.ondblclick = () => lightbox(el.dataset.id);
    });
    root.querySelectorAll("[data-act]").forEach((el) => (el.onclick = () => (el.dataset.act === "apply" ? openApply() : unswap())));
  }
  function onResultClick(id, inSet) {
    if (!st().wc) return toast("월드컵 없이 정해진 결과라 바꿔 넣기는 셀렉 화면에서 해 주세요");
    if (!WC.sel || inSet.has(WC.sel) === inSet.has(id)) { WC.sel = WC.sel === id ? null : id; return renderResult(); }
    const [inId, outId] = inSet.has(id) ? [WC.sel, id] : [id, WC.sel];
    st().wc.swaps.push([inId, outId]); WC.sel = null; save();
    toast("바꿔 넣었어요"); renderResult();
  }
  function unswap() { st().wc.swaps.pop(); save(); renderResult(); }
  function lightbox(id) {
    const lb = $("#wcLight"); lb.hidden = false;
    lb.innerHTML = `<img src="/orig/${encodeURI(id)}" alt=""><p>${esc(pOf(id).file)} · ${esc(sceneLabel(pOf(id)))} · 아무 곳이나 누르거나 Esc</p>`;
    lb.onclick = () => (lb.hidden = true);
  }
  function openApply() {
    const fin = finalIds();
    const fO = finalO();
    const extra = fO.filter((id) => !fin.includes(id));
    const m = $("#wcApply"); m.hidden = false;
    const targets = C.targetsOf(S.picks, poolNow());
    $("#wcApplyText").innerHTML = `${fin.length}장을 <b>${targets.join(" · ")}</b> O로 넣어요. 앞 단계 기록은 그대로예요.` +
      (extra.length ? `<br><br>최종에 이 ${fin.length}장이 아닌 O가 <b>${extra.length}장</b> 있어요. 어떻게 할까요?` : "");
    $("#wcApplyBtns").innerHTML = extra.length
      ? `<button data-m="keep">그대로 두고 넣기</button> <button data-m="trim">${fin.length}장에 맞추기 (나머지 최종 O·꼬리표 지우기)</button> <button class="close">취소</button>`
      : `<button data-m="keep">넣기</button> <button class="close">취소</button>`;
    m.querySelectorAll("[data-m]").forEach((el) => (el.onclick = () => doApply(fin, el.dataset.m === "trim" ? extra : [])));
    m.querySelector(".close").onclick = () => (m.hidden = true);
  }
  async function doApply(fin, clear) {
    $("#wcApplyBtns").innerHTML = "반영하는 중…";
    // 후보 단계 다음부터 최종까지 모두 O 로 이어 준다 (최종은 앞 단계 O 중에서만 고를 수 있으므로)
    for (const s of C.targetsOf(S.picks, poolNow())) for (const id of fin) if (raw(id, s).v !== "O") await setPick(id, { v: "O" }, s);
    for (const id of clear) await setPick(id, { v: null, tags: [] }, "최종");
    st().wc && (st().wc.applied = now()); save();
    $("#wcApply").hidden = true;
    toast(`최종 O에 ${fin.length}장 반영했어요`);
    renderResult();
  }

  // ── 공통
  function zoomImg(img, p) {
    if (WC.zoom) {
      const f = p.face || [0.4, 0.3, 0.2, 0.2];
      img.style.transformOrigin = `${(f[0] + f[2] / 2) * 100}% ${(f[1] + f[3] / 2) * 100}%`;
      img.style.transform = `scale(${Math.min(4, Math.max(2, 0.35 / Math.max(f[3], 0.05)))})`;
    } else img.style.transform = "";
  }

  WC.onKey = function (e, k) {
    if (!$("#wcLight").hidden) { if (k === "Escape" || k === " " || k === "Enter") { e.preventDefault(); $("#wcLight").hidden = true; } return; }
    if (!$("#wcApply").hidden) { if (k === "Escape") $("#wcApply").hidden = true; return; }
    if (e.target.tagName === "SELECT" || e.target.tagName === "INPUT") return;
    const v = WC.view;
    if (k === "Escape") { e.preventDefault(); return v === "home" ? close() : show("home"); }
    if (v === "cull") {
      const g = WC.groups[WC.gi];
      if (k === "ArrowRight") WC.ci = Math.min(g.photos.length - 1, WC.ci + 1);
      else if (k === "ArrowLeft") WC.ci = Math.max(0, WC.ci - 1);
      else if (k === "K" || k === "O") { const id = g.photos[WC.ci].id; WC.edit.has(id) ? WC.edit.delete(id) : WC.edit.add(id); }
      else if (k === "Enter") { e.preventDefault(); return confirmGroup(); }
      else if (k === "Backspace") { if (WC.gi > 0) loadGroup(WC.gi - 1); }
      else if (k === "Z") WC.zoom = !WC.zoom;
      else if (k === "Q" || k === "W") window.Second?.pin(k === "Q" ? "A" : "B");
      else return;
      e.preventDefault(); return renderCull();
    }
    if (v === "match") {
      if (k === "ArrowLeft") { e.preventDefault(); return pick(0); }
      if (k === "ArrowRight") { e.preventDefault(); return pick(1); }
      if (k === "U") return undoMatch();
      if (k === "Z") { WC.zoom = !WC.zoom; return renderMatch(); }
    }
  };

  WC.goPhoto = (i) => { WC.ci = i; renderCull(); };   // 보조 화면에서 사진을 눌렀을 때
  document.addEventListener("DOMContentLoaded", () => {});
  $("#wcBtn").onclick = () => WC.open();
  $("#wcL").onclick = () => pick(0);
  $("#wcR").onclick = () => pick(1);
}
