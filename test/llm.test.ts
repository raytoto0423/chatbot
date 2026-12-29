import { test } from "node:test";
import assert from "node:assert/strict";
import { anthropicLlm } from "../src/llm.ts";

test("생각 기능을 끄고, 첫 블록이 텍스트가 아니어도 답변을 읽는다", async (t) => {
  let sent: any;
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    sent = JSON.parse(String(init.body));
    return new Response(JSON.stringify({ content: [{ type: "thinking", thinking: "" }, { type: "text", text: " 안녕하세요 " }] }));
  });
  const out = await anthropicLlm("test", "m")("s", [{ role: "user", text: "안녕" }], { maxTokens: 10, timeoutMs: 1000 });
  assert.equal(out, "안녕하세요");
  assert.deepEqual(sent.thinking, { type: "disabled" });
});
