import { test } from "node:test";
import assert from "node:assert/strict";
import { geminiLlm, QuotaError, withStats } from "../src/llm.ts";

const opts = { maxTokens: 10, timeoutMs: 1000 };
test("Gemini 요청 형식과 답변 읽기", async (t) => {
  let sent: any;
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    sent = JSON.parse(String(init.body));
    return new Response(JSON.stringify({ steps: [{ type: "thought" }, { type: "model_output", content: [{ type: "text", text: " 안녕하세요 " }] }] }));
  });
  const llm = geminiLlm("test", "m");
  assert.equal(await llm("s", [{ role: "user", text: "안녕" }], opts), "안녕하세요");
  assert.equal(sent.store, false);
  assert.equal(sent.input, "안녕");
  await llm("s", [{ role: "user", text: "하나" }, { role: "assistant", text: "둘" }, { role: "user", text: "셋" }], opts);
  assert.match(sent.input, /상대: 하나\n나: 둘\n상대: 셋/);
});
test("429는 하루 한도와 잠깐 몰림을 구분", async (t) => {
  let code = "quota_exceeded";
  t.mock.method(globalThis, "fetch", async () => new Response(JSON.stringify({ error: { code, message: "" } }), { status: 429 }));
  const call = () => geminiLlm("test", "m")("s", [{ role: "user", text: "안녕" }], opts);
  await assert.rejects(call, (e: unknown) => e instanceof QuotaError && e.daily);
  code = "rate_limit_exceeded";
  await assert.rejects(call, (e: unknown) => e instanceof QuotaError && !e.daily);
});
test("일시 오류는 한 번 다시 시도하고, 한도 초과는 다시 시도하지 않는다", async () => {
  let n = 0;
  const a = withStats(async () => { if (++n === 1) throw new Error("llm 503"); return "ok"; }, 1);
  assert.equal(await a.llm("s", [], opts), "ok");
  assert.deepEqual([a.stats.ok, a.stats.errors], [1, { "503": 1 }]);
  n = 0;
  const b = withStats(async () => { n++; throw new QuotaError(true); }, 1);
  await assert.rejects(() => b.llm("s", [], opts), QuotaError);
  assert.equal(n, 1);
});
