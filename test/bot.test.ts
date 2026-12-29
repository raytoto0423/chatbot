import { test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { createApp } from "../src/server.ts";
import { MemoryStore } from "../src/store.ts";
import questions from "../src/questions.json" with { type: "json" };

const N = questions.length;
async function boot(timeoutMs?: number, store = new MemoryStore()) {
  const server = createApp(store, timeoutMs);
  await new Promise<void>((r) => server.listen(0, r));
  const port = (server.address() as AddressInfo).port;
  const raw = async (body: string) => {
    const r = await fetch(`http://localhost:${port}/skill/personality`, { method: "POST", headers: { "Content-Type": "application/json" }, body });
    return { status: r.status, json: (await r.json()) as any };
  };
  const say = async (user: string, utterance: string) =>
    (await raw(JSON.stringify({ userRequest: { utterance, user: { id: user } } }))).json;
  return { server, raw, say, store };
}
const text = (j: any) => j.template.outputs[0].simpleText.text as string;
const labels = (j: any) => j.template.quickReplies.map((q: any) => q.label) as string[];

test("정상 흐름: 시작→전 문항→결과(4글자, 강점3, 재미용 문구, 축 점수)", async () => {
  const { server, say } = await boot();
  let j = await say("u1", "시작");
  assert.equal(j.version, "2.0");
  assert.match(text(j), new RegExp(`Q1/${N}`));
  assert.deepEqual(labels(j).slice(0, 2), ["A", "B"]);
  for (let i = 0; i < N; i++) j = await say("u1", "A");
  assert.match(text(j), /당신의 유형: [EI][SN][TF][JP]/);
  assert.match(text(j), /재미용이며 진단이 아닙니다/);
  assert.equal((text(j).match(/^\d\. /gm) ?? []).length, 3);
  assert.equal((text(j).match(/^- .+: /gm) ?? []).length, 4);
  server.close();
});

test("잘못된 답은 같은 문항을 다시 묻고 진행하지 않는다", async () => {
  const { server, say } = await boot();
  await say("u1", "시작");
  const j = await say("u1", "모르겠어");
  assert.match(text(j), /A 또는 B/);
  assert.match(text(j), new RegExp(`Q1/${N}`));
  server.close();
});

test("빈 입력·공백 입력", async () => {
  const { server, say } = await boot();
  assert.match(text(await say("u1", "")), /입력해 주세요/);
  assert.match(text(await say("u1", "   ")), /입력해 주세요/);
  server.close();
});

test("5000자 초과 입력은 거절, 5000자 이하는 처리", async () => {
  const { server, say } = await boot();
  assert.match(text(await say("u1", "가".repeat(5001))), /너무 길어요/);
  assert.match(text(await say("u1", "가".repeat(5000))), /시작/);
  server.close();
});

test("깨진 JSON과 필드 누락은 200 + 안내", async () => {
  const { server, raw } = await boot();
  const bad = await raw("{not json");
  assert.equal(bad.status, 200);
  assert.match(text(bad.json), /읽지 못했어요/);
  assert.match(text((await raw("{}")).json), /사용자 정보/);
  assert.match(text((await raw(JSON.stringify({ userRequest: { user: { id: "x" } } }))).json), /메시지를 입력/);
  server.close();
});

test("사용자 간 격리", async () => {
  const { server, say } = await boot();
  await say("a", "시작");
  await say("a", "A");
  await say("b", "시작");
  assert.match(text(await say("b", "결과")), new RegExp(`Q1/${N}`));
  assert.match(text(await say("a", "결과")), new RegExp(`Q2/${N}`));
  server.close();
});

test("중단(그만) 후 결과 없음, 다시 시작 가능", async () => {
  const { server, say } = await boot();
  await say("u", "시작");
  assert.match(text(await say("u", "그만")), /중단/);
  assert.match(text(await say("u", "결과")), /저장된 결과가 없어요/);
  assert.match(text(await say("u", "시작")), new RegExp(`Q1/${N}`));
  server.close();
});

test("재조회: 완료 후 결과 명령은 같은 결과", async () => {
  const { server, say } = await boot();
  await say("u", "시작");
  let last: any;
  for (let i = 0; i < N; i++) last = await say("u", i % 2 ? "A" : "B");
  assert.equal(text(await say("u", "결과")), text(last));
  server.close();
});

test("도움말, 알 수 없는 입력, 잘못된 경로/메서드", async () => {
  const { server, say } = await boot();
  assert.match(text(await say("u", "도움말")), /도움말/);
  assert.match(text(await say("u", "안녕")), /시작/);
  const r = await fetch(server.address() ? `http://localhost:${(server.address() as AddressInfo).port}/nope` : "", { method: "POST" });
  assert.equal(r.status, 404);
  server.close();
});

test("원문 비저장: 저장소에는 ID와 A/B 선택값만", async () => {
  const { server, say, store } = await boot();
  await say("u", "시작");
  await say("u", "A");
  await say("u", "비밀 이야기 xyz");
  const s = await store.get("u");
  assert.deepEqual(Object.keys(s!).sort(), ["answers", "done", "userId"]);
  assert.ok(!JSON.stringify(s).includes("xyz"));
  server.close();
});

test("5초 응답 제한: 저장소가 느리면 타임아웃 안내를 보낸다", async () => {
  const slow = new MemoryStore();
  const orig = slow.get.bind(slow);
  slow.get = async (id) => { await new Promise((r) => setTimeout(r, 300)); return orig(id); };
  const { server, say } = await boot(50, slow);
  const t0 = Date.now();
  assert.match(text(await say("u", "시작")), /지연/);
  assert.ok(Date.now() - t0 < 250);
  server.close();
});

test("questions.json이 유효: 축 4개, 각 문항 a/b 극", () => {
  assert.ok(N >= 12 && N % 4 === 0);
  for (const q of questions) assert.ok(q.a.pole && q.b.pole && q.axis);
});
