import { test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { parseKakaoExport, withKeys, mask } from "../src/group-parse.ts";
import { MemoryGroupStore } from "../src/group-store.ts";
import { SqliteStore } from "../src/sqlite-store.ts";
import { createGroupRoutes, computeStats, buildPrompt } from "../src/group.ts";
import { createApp } from "../src/server.ts";
import { MemoryStore } from "../src/store.ts";
import type { Llm } from "../src/llm.ts";

const ANDROID = `카카오톡 대화
저장한 날짜 : 2024-03-06 10:00:00

2024년 3월 5일 화요일
2024년 3월 5일 오후 3:24, 민수 : 안녕
2024년 3월 5일 오후 3:24, 지은 : 여러 줄
두번째 줄

네번째 줄
2024년 3월 5일 오후 3:25: 철수님이 들어왔습니다.
2024년 3월 5일 오후 3:26, 철수 : 사진
2024년 3월 5일 오전 12:05, 민수 : ㅋㅋㅋ 010-1234-5678 https://x.com/a
2024년 3월 5일 오후 12:30, 지은 : 점심`;
const IOS = `2024. 3. 5. 오후 3:24, 민수 : 아이폰 형식
2024. 3. 5. 오전 9:01, 지은 : 아침`;
const PC = `--------------- 2024년 3월 5일 화요일 ---------------
[민수] [오후 3:24] PC 형식
이어지는 줄
[지은] [오전 12:10] 새벽`;

test("안드로이드: 여러 줄·시스템 줄·사진·개인정보 처리", () => {
  const { msgs, skipped } = parseKakaoExport(ANDROID);
  assert.equal(msgs.length, 4);
  assert.equal(skipped, 1);
  assert.deepEqual(msgs[0], { ts: "2024-03-05 15:24", sender: "민수", text: "안녕" });
  assert.equal(msgs[1].text, "여러 줄\n두번째 줄\n\n네번째 줄");
  assert.equal(msgs[2].ts, "2024-03-05 00:05");
  assert.equal(msgs[2].text, "ㅋㅋㅋ [가림] [링크]");
  assert.equal(msgs[3].ts, "2024-03-05 12:30");
  assert.ok(!msgs.some((m) => m.text.includes("들어왔")));
});
test("아이폰·PC 형식", () => {
  assert.deepEqual(parseKakaoExport(IOS).msgs.map((m) => m.ts), ["2024-03-05 15:24", "2024-03-05 09:01"]);
  const pc = parseKakaoExport(PC).msgs;
  assert.equal(pc[0].text, "PC 형식\n이어지는 줄");
  assert.equal(pc[1].ts, "2024-03-05 00:10");
});
test("마스킹", () => { assert.equal(mask("연락 02-123-4567 a@b.com 9012345678901"), "연락 [가림] [가림] [가림]"); });
test("중복 제거: 겹치는 파일은 합치고 같은 분의 연타는 지킨다", async () => {
  const store = new MemoryGroupStore();
  const a = withKeys(parseKakaoExport("2024. 3. 5. 오후 3:24, 민수 : ㅋ\n2024. 3. 5. 오후 3:24, 민수 : ㅋ\n2024. 3. 5. 오후 3:25, 지은 : 응").msgs);
  assert.equal(await store.addGroupMessages("g", "방", a), 3);
  const b = withKeys(parseKakaoExport("2024. 3. 5. 오후 3:24, 민수 : ㅋ\n2024. 3. 5. 오후 3:24, 민수 : ㅋ\n2024. 3. 5. 오후 3:25, 지은 : 응\n2024. 3. 5. 오후 3:26, 민수 : 새 글").msgs);
  assert.equal(await store.addGroupMessages("g", "방", b), 1);
  assert.equal((await store.groupMessages("g")).length, 4);
});
test("통계와 프롬프트: 이름은 P번호로", () => {
  const msgs = [] as any[];
  for (let i = 0; i < 12; i++) msgs.push({ ts: "2024-03-05 10:" + String(i).padStart(2, "0"), sender: i % 2 ? "민수" : "지은", text: "ㅋㅋ 안녕" });
  const s = computeStats(msgs);
  assert.equal(s.members.length, 2);
  assert.equal(s.pairs[0].n, 11);
  const p = buildPrompt(msgs, s);
  assert.ok(!p.text.includes("민수") && p.text.includes("P1:"));
});

async function withServer(llm: Llm | undefined, store: any, fn: (call: (a: string, b: object) => Promise<any>, base: string) => Promise<void>, opts = {}) {
  const srv = createApp(new MemoryStore(), 4500, undefined, undefined, createGroupRoutes(store, llm, { cooldownMs: 0, ...opts }));
  await new Promise<void>((r) => srv.listen(0, r));
  const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  const call = (a: string, b: object) => fetch(`${base}/group/api/${a}`, { method: "POST", body: JSON.stringify(b) }).then(async (r) => ({ status: r.status, ...(await r.json()) }));
  try { await fn(call, base); } finally { srv.close(); }
}
const many = Array.from({ length: 12 }, (_, i) => `2024. 3. 5. 오후 3:${10 + i}, ${i % 2 ? "민수" : "지은"} : 대화 ${i}`).join("\n");
const ai: Llm = async (_s, m) => { assert.ok(!m[0].text.includes("민수")); return '{"group":{"mood":"P1님과 P2님은 활발해요","topics":["일상"]},"members":[{"id":"P1","summary":"s","traits":["a"],"tone":"t","role":"r"}],"relations":[{"a":"P1","b":"P2","note":"친해요"}]}'; };

for (const [name, mk] of [["Memory", () => new MemoryGroupStore()], ["Sqlite", () => new SqliteStore(":memory:")]] as const) {
  test(`${name}: 업로드 → 이어 올리기 → 분석 → 삭제 (HTTP)`, async () => {
    await withServer(ai, mk(), async (call, base) => {
      const page = await (await fetch(base + "/group")).text();
      assert.match(page, /전원이 동의/);
      assert.equal((await call("upload", { text: many, consentAll: false, age18: true })).status, 400); // 동의 없으면 거절
      assert.equal((await call("upload", { text: "아무 글", consentAll: true, age18: true })).status, 400);
      const up = await call("upload", { text: many, consentAll: true, age18: true, name: "테스트방" });
      assert.equal(up.added, 12);
      const again = await call("upload", { token: up.token, text: many + "\n2024. 3. 5. 오후 4:00, 민수 : 새 글", consentAll: true, age18: true });
      assert.equal(again.added, 1);
      assert.equal(again.duplicates, 12);
      assert.equal((await call("result", { token: "0".repeat(48) })).status, 404); // 열쇠 없으면 못 봄
      assert.equal((await call("analyze", { token: up.token })).status, 400); // Google 전달 동의 없으면 거절
      assert.equal((await call("analyze", { token: up.token, consentGoogle: true })).ok, true);
      let r: any;
      for (let i = 0; i < 50; i++) { r = await call("result", { token: up.token }); if (r.ai) break; await new Promise((x) => setTimeout(x, 20)); }
      assert.equal(r.stats.total, 13);
      assert.match(r.ai.group.mood, /민수님과 지은님|지은님과 민수님/); // P번호가 이름으로 복원
      assert.equal((await call("delete", { token: up.token })).ok, true);
      assert.equal((await call("result", { token: up.token })).status, 404);
    });
  });
}
test("가명 저장, 접근 코드, LLM 없음", async () => {
  await withServer(undefined, new MemoryGroupStore(), async (call) => {
    assert.equal((await call("upload", { text: many, consentAll: true, age18: true })).status, 403);
    const up = await call("upload", { code: "c", text: many, consentAll: true, age18: true, anonymize: true });
    const r = await call("result", { token: up.token });
    assert.ok(r.stats.members.every((m: any) => m.name.startsWith("참여자-")));
    assert.match((await call("analyze", { token: up.token })).error, /꺼져/);
  }, { accessCode: "c" });
});
test("오래된 그룹 자동 삭제", async () => {
  const s = new SqliteStore(":memory:");
  await s.addGroupMessages("g", "n", withKeys([{ ts: "2024-03-05 10:00", sender: "a", text: "x" }]));
  assert.equal(await s.purgeGroups(1000), 0);
  assert.equal(await s.purgeGroups(-1), 1);
  assert.equal((await s.groupMessages("g")).length, 0);
});
test("대화 본문 속 참여자 이름도 P번호로 가린다", () => {
  const msgs = Array.from({ length: 12 }, (_, i) => ({ ts: "2024-03-05 10:" + String(i).padStart(2, "0"), sender: i % 2 ? "민수" : "지은", text: i % 2 ? "지은아 안녕" : "민수야 뭐해" }));
  const p = buildPrompt(msgs, computeStats(msgs));
  assert.ok(!p.text.includes("민수") && !p.text.includes("지은"));
});
test("서버 기록이 사라진 뒤 같은 열쇠로 이어 올리면 새로 시작", async () => {
  await withServer(undefined, new MemoryGroupStore(), async (call) => {
    const token = "ab".repeat(24);
    const up = await call("upload", { token, text: many, consentAll: true, age18: true });
    assert.equal(up.status, 200); assert.equal(up.revived, true); assert.equal(up.token, token);
  });
});
