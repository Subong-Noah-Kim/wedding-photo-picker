// 단계 규칙과 월드컵 계산 시험. 사용: node --test tests/core.test.js
const test = require("node:test"), assert = require("node:assert");
const C = require("../web/worldcup.js");
C.setup({ target: 4, voters: ["민", "민지", "솔"] });

test("한 명이라도 O면 1차 통과, 함께에서 고친 값이 우선", () => {
  const p = { 민: { a: { v: "X" }, b: { v: "X" } }, 솔: { a: { v: "O" } }, 함께: { c: { v: "O" } } };
  assert.deepEqual(["a", "b", "c", "d"].map((id) => C.togetherV(p, id)), ["O", "X", "O", undefined]);
  p.함께.a = { v: "-" };
  assert.equal(C.togetherV(p, "a"), undefined);
});
test("앞 단계에서 빠지면 뒤 단계에서도 빠진다", () => {
  const O = { a: { v: "O" } }, p = { 솔: O, "2차": O, "3차": O, "4차": O, 최종: O };
  assert.equal(C.inStage(p, "최종", "a"), true);
  assert.equal(C.inStage({ ...p, "3차": { a: { v: "X" } } }, "최종", "a"), false);
});
test("첫 글자가 겹치는 이름은 전체를 보여 준다", () => assert.deepEqual(["민", "민지", "솔", "함께"].map(C.shortName), ["민", "민지", "솔", "함"]));
test("월드컵은 항상 정한 장수에서 끝나고, 같은 기록이면 결과도 같다", () => {
  for (const n of [5, 7, 8, 9, 16, 33]) for (const seed of [1, 42]) {
    const ids = Array.from({ length: n }, (_, i) => "p" + i), res = [];
    let b = C.bracket(ids, seed, res, {});
    while (!b.done) { res.push(b.current[res.length % 2]); b = C.bracket(ids, seed, res, {}); }
    assert.equal(b.alive.length, 4); assert.equal(res.length, n - 4);
    assert.deepEqual(C.bracket(ids, seed, res, {}).alive, b.alive);
    assert.equal(new Set([...b.alive, ...b.elim.map((e) => e.id)]).size, n);
  }
});
