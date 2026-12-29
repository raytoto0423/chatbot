import type { BotReply, ChatMsg, ChatStore, Profile } from "./types.ts";
import { QuotaError, type Llm } from "./llm.ts";
import { reply } from "./bot.ts";
export const MIN_FOR_ANALYSIS = 10;
const EXTRACT_EVERY = 3;
const CHAT_SYSTEM = "너는 카카오톡에서 편하게 수다 떠는 다정한 한국어 대화 상대야. 상대가 반말을 써도 너는 모든 문장을 '~요'로 끝나는 존댓말로만 써(반말 금지). 따뜻하고 자연스럽게, 1~3문장(150자 이내)으로 답하고, 가끔 가볍게 되물어서 상대가 자기 이야기를 더 하게 만들어. 성격 분석이나 검사 얘기는 먼저 꺼내지 마. 진단·평가하는 말투는 쓰지 마.";
const EXTRACT_SYSTEM = "다음은 한 사용자의 카톡 대화와 기존 프로필이야. 사용자의 말에서만 근거를 찾아 프로필을 갱신해 JSON 한 개만 출력해(설명·코드블록 금지). 형식: {\"summary\":\"2문장 이내 요약\",\"traits\":[\"성향 최대 5개\"],\"interests\":[\"관심사 최대 6개\"],\"tone\":\"말투 특징\",\"emotions\":\"감정 표현 방식\",\"decisions\":\"결정·판단 방식\"}. 근거가 약하면 단정하지 말고 빈 문자열이나 빈 배열로 둬.";
const CONSENT = "18세 이상이고 동의해요";
const NOTICE = "안녕하세요! 평소처럼 편하게 이야기 나누면, 대화에서 말투·관심사·성향을 파악해 나중에 성격을 분석해 드려요.\n\n[시작 전에 꼭 읽어 주세요]\n- 만 18세 이상만 쓸 수 있어요.\n- 답변은 Google의 AI(Gemini)가 만들어요. 보내신 말은 Google로 전달되고, Google 제품 개선에 쓰이거나 Google 쪽 사람이 읽을 수 있어요.\n- 이름, 연락처, 건강, 비밀 같은 개인적이거나 민감한 내용은 보내지 마세요.\n- 대화는 이 챗봇 서버에도 저장돼요. '내 데이터 지워줘'라고 하면 챗봇 서버에서 지워져요. 이미 Google로 전달된 내용은 여기서 지울 수 없어요.\n\n괜찮으시면 '" + CONSENT + "'를 눌러 주세요.";
const AGREE = [CONSENT, "만 " + CONSENT];
const ANALYZE = ["내 성격 알려줘", "성격 알려줘", "내 성격", "분석"];
const WIPE = ["내 데이터 지워줘", "데이터 삭제", "삭제"];
const LATE = "답변 보기";
const BTN = ["내 성격 알려줘", "내 데이터 지워줘"];
const locks = new Map<string, Promise<unknown>>();
/** 같은 사용자의 읽기-수정-쓰기를 순서대로 실행 (프로필 덮어쓰기 경합 방지) */
function withLock<T>(userId: string, fn: () => Promise<T>): Promise<T> {
  const run = (locks.get(userId) ?? Promise.resolve()).then(fn, fn);
  const tail = run.catch(() => {});
  locks.set(userId, tail);
  tail.then(() => { if (locks.get(userId) === tail) locks.delete(userId); });
  return run;
}
const clean = (s: string) => s.replace(/\s+/g, " ").trim();
export function renderAnalysis(p: Profile): BotReply {
  if (p.userMsgCount < MIN_FOR_ANALYSIS) return reply(`아직 자료가 부족해요 (${p.userMsgCount}/${MIN_FOR_ANALYSIS}). 조금 더 편하게 이야기 나눠 볼까요?`, BTN.slice(0, 1));
  const d = p.data;
  const parts = [`[지금까지 ${p.userMsgCount}번의 대화로 본 모습]`];
  if (d.summary) parts.push(d.summary);
  if (d.traits?.length) parts.push("\n[성향]\n" + d.traits.map((t) => `- ${t}`).join("\n"));
  if (d.interests?.length) parts.push("\n[관심사] " + d.interests.join(", "));
  if (d.tone) parts.push("\n[말투] " + d.tone);
  if (d.emotions) parts.push("[감정 표현] " + d.emotions);
  if (d.decisions) parts.push("[결정 방식] " + d.decisions);
  parts.push("\n※ 대화만으로 추정한 재미용 분석이에요. 진단이 아니고, 대화가 쌓일수록 달라질 수 있어요.");
  return reply(parts.join("\n"), ["내 데이터 지워줘"]);
}
export function parseProfileJson(raw: string): Profile["data"] | undefined {
  const m = raw.match(/\{[\s\S]*\}/);
  if (!m) return undefined;
  try {
    const o = JSON.parse(m[0]);
    const arr = (v: unknown, n: number) => (Array.isArray(v) ? v.map(String).slice(0, n) : []);
    const str = (v: unknown) => (typeof v === "string" ? v.slice(0, 300) : "");
    return { summary: str(o.summary), traits: arr(o.traits, 5), interests: arr(o.interests, 6), tone: str(o.tone), emotions: str(o.emotions), decisions: str(o.decisions) };
  } catch { return undefined; }
}
/** 응답 이후 백그라운드에서 프로필 갱신 (5초 제한과 무관) */
export async function updateProfile(store: ChatStore, llm: Llm, userId: string): Promise<void> {
  const p = await store.getProfile(userId);
  if (!p?.consent) return;
  const msgs = (await store.recentMessages(userId, 30)).filter((m) => m.role === "user").map((m) => `- ${m.text}`).join("\n");
  const input: ChatMsg[] = [{ role: "user", text: `기존 프로필: ${JSON.stringify(p.data)}\n\n최근 사용자 발화:\n${msgs}` }];
  const next = parseProfileJson(await llm(EXTRACT_SYSTEM, input, { maxTokens: 600, timeoutMs: 30000 }));
  if (!next) return;
  await withLock(userId, async () => {
    const cur = await store.getProfile(userId);
    if (cur?.consent) await store.saveProfile({ ...cur, data: next });
  });
}
type Outcome = { answer: string } | { error: unknown };
export function createChatHandler(store: ChatStore, llm: Llm | undefined, opts: { llmTimeoutMs?: number; onBackground?: (p: Promise<void>) => void } = {}) {
  const waitMs = opts.llmTimeoutMs ?? 3800;
  /** 카카오 5초 제한 안에 못 온 답변. 뒤에서 계속 받아 두었다가 '답변 보기'에서 전달한다. */
  const pending = new Map<string, Promise<Outcome>>();
  return function handleChat(userId: string, utterance: string): Promise<BotReply> {
    return withLock(userId, () => handleLocked(userId, utterance));
  };
  async function handleLocked(userId: string, utterance: string): Promise<BotReply> {
    const text = clean(utterance);
    if (!text) return reply("하고 싶은 이야기를 편하게 보내 주세요.", []);
    let p = await store.getProfile(userId);
    if (WIPE.includes(text)) {
      pending.delete(userId);
      await store.wipe(userId);
      return reply("챗봇 서버에 있던 대화 기록과 분석을 모두 삭제했어요. 다시 이야기하고 싶으면 아무 말이나 보내 주세요.", []);
    }
    if (!p?.consent) {
      if (AGREE.includes(text)) {
        await store.saveProfile({ userId, consent: true, userMsgCount: 0, data: {} });
        return reply("고마워요! 이제 편하게 이야기해요. 오늘 하루는 어땠어요?", []);
      }
      return reply(NOTICE, [CONSENT]);
    }
    if (ANALYZE.includes(text)) return renderAnalysis(p);
    if (!llm) return reply("지금은 대화 기능을 준비 중이에요. 잠시 후 다시 이야기해요.", []);
    if (text === LATE) {
      const job = pending.get(userId);
      return job ? deliver(userId, job, p) : reply("지금 기다리는 답변은 없어요. 편하게 이야기를 이어 가 주세요.", []);
    }
    await store.addMessage(userId, "user", text.slice(0, 1000));
    p.userMsgCount += 1;
    await store.saveProfile(p);
    const history = await store.recentMessages(userId, 12);
    while (history[0]?.role === "assistant") history.shift();
    const job: Promise<Outcome> = llm(CHAT_SYSTEM, history, { maxTokens: 300, timeoutMs: 12000 })
      .then((a) => (a ? { answer: a.slice(0, 600) } : { error: new Error("empty") }), (error: unknown) => ({ error }));
    pending.set(userId, job); // 새 말을 걸면 이전에 늦어진 답변은 버린다
    return deliver(userId, job, p);
  }
  async function deliver(userId: string, job: Promise<Outcome>, p: Profile): Promise<BotReply> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<undefined>((r) => { timer = setTimeout(() => r(undefined), waitMs); });
    const out = await Promise.race([job, late]);
    clearTimeout(timer);
    if (!out) return reply(`답을 조금 더 생각하고 있어요. 잠시 뒤에 '${LATE}'를 눌러 주세요.`, [LATE]);
    pending.delete(userId);
    if ("error" in out) {
      const e = out.error;
      if (e instanceof QuotaError) return reply(e.daily ? "오늘은 제가 답할 수 있는 횟수를 다 썼어요. 내일 다시 이야기해요!" : "지금 이야기하는 분이 많아서 잠깐 숨을 고르고 있어요. 1분쯤 뒤에 다시 보내 주세요.", BTN.slice(0, 1));
      return reply("앗, 지금은 답을 만들지 못했어요. 조금 뒤에 한 번만 다시 보내 주실래요?", []);
    }
    const answer = out.answer;
    await store.addMessage(userId, "assistant", answer);
    if (p.userMsgCount % EXTRACT_EVERY === 0 || p.userMsgCount === MIN_FOR_ANALYSIS) {
      const update = updateProfile(store, llm!, userId).catch(() => {});
      opts.onBackground?.(update);
    }
    return reply(answer, p.userMsgCount >= MIN_FOR_ANALYSIS ? ["내 성격 알려줘"] : []);
  }
}
