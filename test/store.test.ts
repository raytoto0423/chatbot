import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MemoryStore } from "../src/store.ts";
import { SqliteStore } from "../src/sqlite-store.ts";
import type { Store } from "../src/types.ts";

for (const [name, make] of [["Memory", () => new MemoryStore()], ["Sqlite", () => new SqliteStore(":memory:")]] as [string, () => Store][]) {
  test(`${name} 저장소 계약: 저장/조회/덮어쓰기/삭제/격리`, async () => {
    const s = make();
    assert.equal(await s.get("a"), undefined);
    await s.save({ userId: "a", answers: ["A", "B"], done: false });
    await s.save({ userId: "b", answers: ["B"], done: true });
    assert.deepEqual(await s.get("a"), { userId: "a", answers: ["A", "B"], done: false });
    await s.save({ userId: "a", answers: ["A", "B", "A"], done: false });
    assert.equal((await s.get("a"))!.answers.length, 3);
    assert.equal((await s.get("b"))!.done, true);
    await s.remove("a");
    assert.equal(await s.get("a"), undefined);
    assert.ok(await s.get("b"));
  });
}

test("Sqlite 파일 재오픈 후에도 유지", async () => {
  const dir = mkdtempSync(join(tmpdir(), "pb-"));
  const f = join(dir, "t.db");
  const s1 = new SqliteStore(f);
  await s1.save({ userId: "u", answers: ["A"], done: false });
  s1.close();
  const s2 = new SqliteStore(f);
  assert.deepEqual((await s2.get("u"))!.answers, ["A"]);
  s2.close();
  rmSync(dir, { recursive: true, force: true });
});

import { test as t2 } from "node:test";
import assert2 from "node:assert/strict";
import { MemoryStore as MS2 } from "../src/store.ts";
import { handleMessage as hm2 } from "../src/bot.ts";
t2("익명 이벤트 기록: 원문 없이 종류만", async () => {
  const s = new MS2();
  await hm2(s, "u1", "시작");
  for (let i = 0; i < 16; i++) await hm2(s, "u1", "A");
  await hm2(s, "u1", "정확해요");
  const types = s.events.map((e) => e.type);
  assert2.ok(types.includes("start") && types.includes("complete") && types.includes("feedback"));
  assert2.equal(types.filter((x) => x === "answer").length, 16);
});
