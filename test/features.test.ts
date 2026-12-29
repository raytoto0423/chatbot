import { test } from "node:test";
import assert from "node:assert/strict";
import { handleMessage } from "../src/bot.ts";
import { MemoryStore } from "../src/store.ts";
import { SqliteStore } from "../src/sqlite-store.ts";
import questions from "../src/questions.json" with { type: "json" };
import type { Store } from "../src/types.ts";

const N = questions.length;
async function finish(store: Store, u: string, pick: (i: number) => string) {
  await handleMessage(store, u, "시작");
  let r = await handleMessage(store, u, pick(0));
  for (let i = 1; i < N; i++) r = await handleMessage(store, u, pick(i));
  return r.text;
}

test("질문 16개 이상 + 축별 균등", () => {
  assert.equal(N, 16);
  for (const ax of ["EI", "SN", "TF", "JP"]) assert.equal(questions.filter((q) => q.axis === ax).length, 4);
});

test("결과에 '오늘의 상태' 포함", async () => {
  assert.match(await finish(new MemoryStore(), "u", () => "A"), /\[오늘의 상태\]\n오늘은 에너지가 넘치는 날/);
});

test("다시 하기: 진행 중·완료 후 모두 Q1부터", async () => {
  const s = new MemoryStore();
  await handleMessage(s, "u", "시작");
  await handleMessage(s, "u", "A");
  assert.match((await handleMessage(s, "u", "다시 하기")).text, /Q1\//);
  await finish(s, "u", () => "B");
  assert.match((await handleMessage(s, "u", "다시 하기")).text, /Q1\//);
  assert.equal((await s.get("u"))!.answers.length, 0);
});

for (const [name, make] of [["Memory", () => new MemoryStore()], ["Sqlite", () => new SqliteStore(":memory:")]] as [string, () => Store][]) {
  test(`궁합 모드(${name}): 코드 공유→비교`, async () => {
    const s = make();
    await finish(s, "a", () => "A");
    await finish(s, "b", () => "B");
    const code = (await handleMessage(s, "a", "공유")).text.match(/공유 코드: (\w{6})/)![1];
    assert.equal((await handleMessage(s, "a", "공유")).text.includes(code), true); // 같은 코드 유지
    const m = (await handleMessage(s, "b", `궁합 ${code.toLowerCase()}`)).text;
    assert.match(m, /궁합 지수: 0%/);
    assert.match(m, /INFP × ESTJ/);
    assert.match(m, /재미용/);
    assert.ok(!m.includes('"a"'));
  });
  test(`궁합 모드(${name}): 예외 경로`, async () => {
    const s = make();
    assert.match((await handleMessage(s, "x", "공유")).text, /끝낸 뒤/);
    assert.match((await handleMessage(s, "x", "궁합 ABC123")).text, /먼저 검사/);
    await finish(s, "x", () => "A");
    assert.match((await handleMessage(s, "x", "궁합 ZZZZZZ")).text, /찾지 못/);
    assert.match((await handleMessage(s, "x", "궁합")).text, /형식/);
    const code = (await handleMessage(s, "x", "공유")).text.match(/공유 코드: (\w{6})/)![1];
    assert.match((await handleMessage(s, "x", `궁합 ${code}`)).text, /내 코드/);
    await finish(s, "y", () => "A");
    assert.match((await handleMessage(s, "y", `궁합 ${code}`)).text, /궁합 지수: 100%/);
  });
}
