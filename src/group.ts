import http from "node:http";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { GroupMsg, GroupStore } from "./types.ts";
import { QuotaError, type Llm } from "./llm.ts";
import { parseKakaoExport, pseudonym, withKeys } from "./group-parse.ts";
import { GROUP_PAGE } from "./group-page.ts";
export const MAX_UPLOAD = 6_000_000;
export const MIN_MEMBER_MSGS = 5;
const hashToken = (t: string) => createHash("sha256").update("grp:" + t).digest("hex").slice(0, 32);
const SYSTEM = "너는 친구들 단톡방 대화 발췌를 보고 재미로 성격과 관계를 읽어 주는 분석가야. 사람은 P1, P2처럼 표기돼 있어. 글에서 사람을 가리킬 때는 반드시 'P1님은', 'P2님과'처럼 P번호 뒤에 '님'을 붙여. 대화에서 근거가 보이는 것만 쓰고, 근거가 약하면 단정하지 말고 비워 둬. 진단·평가·비난하는 말투는 쓰지 말고 존댓말(~요)로 써. JSON 한 개만 출력해(설명·코드블록 금지). 형식: {\"group\":{\"mood\":\"분위기 2문장 이내\",\"topics\":[\"자주 나온 주제 최대 5개\"]},\"members\":[{\"id\":\"P1\",\"summary\":\"2문장 이내\",\"traits\":[\"성향 최대 4개\"],\"tone\":\"말투 특징\",\"role\":\"단톡방 안에서의 역할\"}],\"relations\":[{\"a\":\"P1\",\"b\":\"P2\",\"note\":\"둘의 상호작용 1문장\"}]} (relations는 최대 6개)";
export interface MemberStat { name: string; count: number; share: number; avgLen: number; peakHour: number; laughPct: number }
export interface GroupStats { total: number; from: string; to: string; members: MemberStat[]; pairs: { a: string; b: string; n: number }[] }
/** LLM 없이 계산하는 숫자 통계: 발언량·평균 길이·주 활동 시간·웃음 비율·연달아 말한 쌍 */
export function computeStats(msgs: GroupMsg[]): GroupStats {
  const by = new Map<string, GroupMsg[]>();
  for (const m of msgs) (by.get(m.sender) ?? by.set(m.sender, []).get(m.sender)!).push(m);
  const members: MemberStat[] = [...by].map(([name, list]) => {
    const hours = new Array(24).fill(0);
    for (const m of list) hours[+m.ts.slice(11, 13)]++;
    return {
      name, count: list.length, share: Math.round((list.length / Math.max(1, msgs.length)) * 100),
      avgLen: Math.round(list.reduce((n, m) => n + m.text.length, 0) / list.length),
      peakHour: hours.indexOf(Math.max(...hours)),
      laughPct: Math.round((list.filter((m) => /[ㅋㅎ]{2,}/.test(m.text)).length / list.length) * 100),
    };
  }).sort((a, b) => b.count - a.count);
  const pairCount = new Map<string, number>();
  for (let i = 1; i < msgs.length; i++) {
    const a = msgs[i - 1].sender, b = msgs[i].sender;
    if (a === b || msgs[i].ts.slice(0, 10) !== msgs[i - 1].ts.slice(0, 10)) continue;
    const key = [a, b].sort().join("\u0000");
    pairCount.set(key, (pairCount.get(key) ?? 0) + 1);
  }
  const pairs = [...pairCount].map(([k, n]) => { const [a, b] = k.split("\u0000"); return { a, b, n }; }).sort((x, y) => y.n - x.n).slice(0, 8);
  return { total: msgs.length, from: msgs[0]?.ts.slice(0, 10) ?? "", to: msgs.at(-1)?.ts.slice(0, 10) ?? "", members, pairs };
}
/** LLM에 보낼 글: 이름은 P번호로 바꾸고, 사람마다 최근 발언 일부만 */
export function buildPrompt(msgs: GroupMsg[], stats: GroupStats): { text: string; names: string[] } {
  const names = stats.members.filter((m) => m.count >= MIN_MEMBER_MSGS).slice(0, 12).map((m) => m.name);
  const id = new Map(names.map((n, i) => [n, `P${i + 1}`]));
  const picked = new Set<GroupMsg>();
  for (const n of names) for (const m of msgs.filter((x) => x.sender === n).slice(-40)) picked.add(m);
  const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const nameRe = stats.members.map((m) => m.name).filter((n) => n.length >= 2).sort((a, b) => b.length - a.length).map(esc);
  const scrub = (t: string) => nameRe.length ? t.replace(new RegExp(nameRe.join("|"), "g"), (n) => id.get(n) ?? "[이름]") : t;
  const lines = msgs.filter((m) => picked.has(m)).map((m) => `${id.get(m.sender)}: ${scrub(m.text.replace(/\s+/g, " ")).slice(0, 120)}`);
  let text = lines.join("\n");
  if (text.length > 9000) text = text.slice(-9000);
  const pairs = stats.pairs.filter((p) => id.has(p.a) && id.has(p.b)).map((p) => `${id.get(p.a)}-${id.get(p.b)} ${p.n}회`).join(", ");
  return { text: `대화 발췌(시간순):\n${text}\n\n연달아 말을 주고받은 횟수: ${pairs || "없음"}`, names };
}
function parseAi(raw: string, names: string[]) {
  const m = raw.match(/\{[\s\S]*\}/);
  if (!m) return undefined;
  try {
    const o = JSON.parse(m[0]);
    const back = (s: unknown) => String(s ?? "").slice(0, 300).replace(/\bP(\d+)\b/g, (x, n) => names[+n - 1] ?? x);
    const arr = (v: unknown, n: number) => (Array.isArray(v) ? v.slice(0, n).map(back) : []);
    return {
      group: { mood: back(o.group?.mood), topics: arr(o.group?.topics, 5) },
      members: (Array.isArray(o.members) ? o.members : []).slice(0, 12).map((x: any) => ({ name: back(x?.id), summary: back(x?.summary), traits: arr(x?.traits, 4), tone: back(x?.tone), role: back(x?.role) })),
      relations: (Array.isArray(o.relations) ? o.relations : []).slice(0, 6).map((x: any) => ({ a: back(x?.a), b: back(x?.b), note: back(x?.note) })),
    };
  } catch { return undefined; }
}
const sameCode = (a: unknown, b: string) => { const x = Buffer.from(String(a ?? "")), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };
export interface GroupOpts { accessCode?: string; maxAnalysesPerDay?: number; cooldownMs?: number }
type Job = { status: "running" | "error"; error?: string };
export function createGroupRoutes(store: GroupStore, llm: Llm | undefined, opts: GroupOpts = {}) {
  const jobs = new Map<string, Job>();
  const lastAnalyze = new Map<string, number>();
  const daily = { day: "", n: 0 };
  const ipHits = new Map<string, { t: number; n: number }>();
  const cooldown = opts.cooldownMs ?? 60_000;
  const send = (res: http.ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    res.end(JSON.stringify(body));
  };
  const readJson = (req: http.IncomingMessage): Promise<any> => new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (c: Buffer) => { size += c.length; if (size > MAX_UPLOAD) { reject(new Error("big")); req.destroy(); } else chunks.push(c); });
    req.on("end", () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString("utf8"))); } catch { reject(new Error("json")); } });
    req.on("error", reject);
  });
  const limited = (ip: string) => {
    const now = Date.now();
    const h = ipHits.get(ip);
    if (!h || now - h.t > 3600_000) { ipHits.set(ip, { t: now, n: 1 }); return false; }
    return ++h.n > 30;
  };
  async function results(gid: string) {
    const meta = await store.groupMeta(gid);
    if (!meta) return undefined;
    const stats = computeStats(await store.groupMessages(gid));
    const ai = meta.result ? JSON.parse(meta.result) : undefined;
    const job = jobs.get(gid);
    return { name: meta.name, stats, ai, job: job ?? null, aiEnabled: !!llm };
  }
  async function analyze(gid: string) {
    const msgs = await store.groupMessages(gid);
    const stats = computeStats(msgs);
    const { text, names } = buildPrompt(msgs, stats);
    try {
      const ai = parseAi(await llm!(SYSTEM, [{ role: "user", text }], { maxTokens: 2500, timeoutMs: 90_000 }), names);
      if (!ai) throw new Error("parse");
      await store.saveGroupResult(gid, JSON.stringify({ ...ai, at: new Date().toISOString().slice(0, 16).replace("T", " ") }));
      jobs.delete(gid);
    } catch (e) {
      jobs.set(gid, { status: "error", error: e instanceof QuotaError ? (e.daily ? "오늘 AI 사용 한도를 다 썼어요. 내일 다시 눌러 주세요." : "AI가 바빠요. 1분 뒤에 다시 눌러 주세요.") : "AI 분석에 실패했어요. 잠시 뒤 다시 시도해 주세요." });
    }
  }
  /** 이 경로들이면 처리하고 true, 아니면 false */
  return async function route(req: http.IncomingMessage, res: http.ServerResponse): Promise<boolean> {
    const url = req.url?.split("?")[0] ?? "";
    if (!url.startsWith("/group")) return false;
    if (req.method === "GET" && url === "/group") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff" });
      res.end(GROUP_PAGE.replace("__NEED_CODE__", opts.accessCode ? "1" : "0"));
      return true;
    }
    if (req.method !== "POST" || !url.startsWith("/group/api/")) { send(res, 404, { error: "not found" }); return true; }
    const ip = String(req.headers["x-forwarded-for"] ?? req.socket.remoteAddress ?? "").split(",")[0].trim();
    if (limited(ip)) { send(res, 429, { error: "요청이 너무 많아요. 잠시 뒤에 다시 해 주세요." }); return true; }
    let b: any;
    try { b = await readJson(req); } catch (e) { send(res, e instanceof Error && e.message === "big" ? 413 : 400, { error: e instanceof Error && e.message === "big" ? "파일이 너무 커요(6MB 이하). 기간을 나눠 올려 주세요." : "요청을 읽지 못했어요." }); return true; }
    const action = url.slice("/group/api/".length);
    if (action === "upload") {
      if (opts.accessCode && !sameCode(b.code, opts.accessCode)) { send(res, 403, { error: "접근 코드가 맞지 않아요." }); return true; }
      if (b.consentAll !== true || b.age18 !== true) { send(res, 400, { error: "참여자 전원 동의와 만 18세 이상 확인이 필요해요." }); return true; }
      if (typeof b.text !== "string" || !b.text.trim()) { send(res, 400, { error: "대화 파일이 비어 있어요." }); return true; }
      const { msgs, skipped } = parseKakaoExport(b.text);
      if (!msgs.length) { send(res, 400, { error: "카카오톡 대화 내보내기 형식을 찾지 못했어요. 'txt' 파일이 맞는지 확인해 주세요." }); return true; }
      const token = typeof b.token === "string" && /^[0-9a-f]{48}$/.test(b.token) ? b.token : randomBytes(24).toString("hex");
      const gid = hashToken(token);
      const revived = b.token === token && !(await store.groupMeta(gid)); // 서버가 재시작돼 기록이 사라진 경우 같은 열쇠로 새로 시작
      const out = b.anonymize === true ? msgs.map((m) => ({ ...m, sender: pseudonym(gid, m.sender) })) : msgs;
      const name = String(b.name ?? "").replace(/\s+/g, " ").trim().slice(0, 40) || "우리 단톡방";
      const added = await store.addGroupMessages(gid, name, withKeys(out));
      send(res, 200, { token, added, duplicates: msgs.length - added, skipped, parsed: msgs.length, revived });
      return true;
    }
    const token = typeof b.token === "string" && /^[0-9a-f]{48}$/.test(b.token) ? b.token : "";
    const gid = token ? hashToken(token) : "";
    if (!gid || !(await store.groupMeta(gid))) { send(res, 404, { error: "그룹을 찾지 못했어요." }); return true; }
    if (action === "result") { send(res, 200, await results(gid)); return true; }
    if (action === "delete") { jobs.delete(gid); await store.wipeGroup(gid); send(res, 200, { ok: true }); return true; }
    if (action === "analyze") {
      if (!llm) { send(res, 200, { error: "AI 분석 기능이 꺼져 있어요. 숫자 통계만 볼 수 있어요." }); return true; }
      if (b.consentGoogle !== true) { send(res, 400, { error: "대화 일부가 Google로 전달되는 것에 동의해야 AI 분석을 할 수 있어요." }); return true; }
      if (jobs.get(gid)?.status === "running") { send(res, 200, { ok: true }); return true; }
      const stats = computeStats(await store.groupMessages(gid));
      if (stats.members.filter((m) => m.count >= MIN_MEMBER_MSGS).length < 2) { send(res, 200, { error: `분석하려면 ${MIN_MEMBER_MSGS}번 이상 말한 사람이 2명 이상 필요해요.` }); return true; }
      const now = Date.now();
      if (now - (lastAnalyze.get(gid) ?? 0) < cooldown) { send(res, 200, { error: "방금 분석했어요. 1분 뒤에 다시 눌러 주세요." }); return true; }
      const day = new Date().toISOString().slice(0, 10);
      if (daily.day !== day) { daily.day = day; daily.n = 0; }
      if (daily.n >= (opts.maxAnalysesPerDay ?? 40)) { send(res, 200, { error: "오늘 전체 분석 횟수를 다 썼어요. 내일 다시 눌러 주세요." }); return true; }
      daily.n++;
      lastAnalyze.set(gid, now);
      jobs.set(gid, { status: "running" });
      void analyze(gid);
      send(res, 200, { ok: true });
      return true;
    }
    send(res, 404, { error: "not found" });
    return true;
  };
}
