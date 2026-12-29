import { test } from "node:test";
import assert from "node:assert/strict";
import { MemoryChatStore } from "../src/chat-store.ts";
import { SqliteStore } from "../src/sqlite-store.ts";
import { createChatHandler, parseProfileJson } from "../src/chat.ts";
import { QuotaError, type Llm } from "../src/llm.ts";

const profileJson = JSON.stringify({ summary: "활발해요", traits: ["외향"], interests: ["영화"], tone: "반말 섞음", emotions: "솔직", decisions: "직관" });
const fake: Llm = async (system) => (system.includes("프로필") ? profileJson : "그렇군요! 더 말해줄래요?");

for (const [name, make] of [["Memory", () => new MemoryChatStore()], ["Sqlite", () => new SqliteStore(":memory:")]] as const) {
  test(`${name}: 동의 → 대화 → 분석 → 삭제`, async () => {
    const store = make();
    const jobs: Promise<void>[] = [];
    const h = createChatHandler(store, fake, { onBackground: (p) => jobs.push(p) });
    let r = await h("u1", "안녕");
    assert.match(r.text, /동의/);
    assert.equal((await store.recentMessages("u1", 5)).length, 0); // 동의 전 저장 안 함
    assert.match(r.text, /Google/);
    assert.match(r.text, /만 18세 이상/);
    assert.match((await h("u1", "동의합니다")).text, /만 18세/); // 나이 확인 없는 동의는 받지 않음
    await h("u1", "18세 이상이고 동의해요");
    r = await h("u1", "오늘 영화 봤어");
    assert.match(r.text, /그렇군요/);
    r = await h("u1", "내 성격 알려줘");
    assert.match(r.text, /부족해요 \(1\/10\)/);
    for (let i = 0; i < 9; i++) await h("u1", `얘기 ${i}`);
    await Promise.all(jobs);
    r = await h("u1", "내 성격 알려줘");
    assert.match(r.text, /외향/);
    assert.match(r.text, /영화/);
    r = await h("u1", "내 데이터 지워줘");
    assert.match(r.text, /삭제/);
    assert.equal(await store.getProfile("u1"), undefined);
    assert.equal((await store.recentMessages("u1", 5)).length, 0);
  });
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
test("LLM 실패 시 안내 문구, 사용자별 격리", async () => {
  const store = new MemoryChatStore();
  const h = createChatHandler(store, async () => { throw new Error("x"); });
  await h("a", "18세 이상이고 동의해요");
  const r = await h("a", "안녕");
  assert.match(r.text, /다시 보내/);
  assert.equal(await store.getProfile("b"), undefined);
});
test("키 없으면 준비 중 안내", async () => {
  const store = new MemoryChatStore();
  const h = createChatHandler(store, undefined);
  await h("a", "18세 이상이고 동의해요");
  assert.match((await h("a", "안녕")).text, /준비 중/);
});
test("프로필 JSON 파싱 방어", () => {
  assert.equal(parseProfileJson("not json"), undefined);
  assert.deepEqual(parseProfileJson('x {"traits":["a"],"summary":5} y')?.traits, ["a"]);
});
test("무료 한도 초과 안내: 하루 한도와 잠깐 몰림을 구분", async () => {
  for (const [daily, re] of [[true, /내일/], [false, /1분/]] as const) {
    const h = createChatHandler(new MemoryChatStore(), async () => { throw new QuotaError(daily); });
    await h("a", "18세 이상이고 동의해요");
    assert.match((await h("a", "안녕")).text, re);
  }
});
test("늦은 답변: '답변 보기'로 받고, 삭제하면 버린다", async () => {
  const store = new MemoryChatStore();
  const h = createChatHandler(store, async () => { await wait(60); return "늦은 답이에요"; }, { llmTimeoutMs: 20 });
  await h("a", "18세 이상이고 동의해요");
  const r = await h("a", "안녕");
  assert.match(r.text, /답변 보기/);
  assert.equal((await store.recentMessages("a", 5)).length, 1);
  await wait(80);
  assert.equal((await h("a", "답변 보기")).text, "늦은 답이에요");
  assert.equal((await store.recentMessages("a", 5)).length, 2);
  assert.match((await h("a", "답변 보기")).text, /기다리는 답변은 없/);
  await h("a", "또 안녕");
  await h("a", "내 데이터 지워줘");
  await wait(80);
  assert.equal((await store.recentMessages("a", 5)).length, 0);
});
