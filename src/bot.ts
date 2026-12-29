import { randomBytes } from "node:crypto";
import type { BotReply, Choice, Content, Question, Store } from "./types.ts";
import { scoreAnswers, typeCode, pickStrengths, compatibility } from "./scoring.ts";
import questionsJson from "./questions.json" with { type: "json" };
import contentJson from "./content.json" with { type: "json" };
const questions = questionsJson as Question[];
const content = contentJson as unknown as Content;
const HELP = "[도움말]\n시작/다시 하기: 검사 시작 (A/B 버튼으로 답)\n결과: 마지막 결과 보기\n공유: 내 공유 코드 만들기\n궁합 코드: 친구 코드와 비교\n그만: 중단\n도움말: 이 안내";
export function reply(text: string, labels: string[]): BotReply {
  return { text, quickReplies: labels.map((l) => ({ label: l, action: "message", messageText: l })) };
}
export function renderQuestion(index: number): BotReply {
  const q = questions[index];
  return reply(`Q${index + 1}/${questions.length}. ${q.text}\n\nA. ${q.a.label}\nB. ${q.b.label}`, ["A", "B", "그만"]);
}
export function renderResult(answers: Choice[]): BotReply {
  const scores = scoreAnswers(answers, questions);
  const code = typeCode(scores, content);
  const lines = Object.entries(content.axes).map(([ax, def]) => {
    const s = scores[ax] ?? { first: 0, second: 0 };
    return `- ${def.name}: ${def.poles[0]} ${s.first} : ${s.second} ${def.poles[1]}`;
  });
  const label = [...code].map((p) => content.labels[p]).join("·");
  const strengths = pickStrengths(scores, content, 3).map((s, i) => `${i + 1}. ${s}`);
  const recent = answers.slice(-4).filter((c) => c === "A").length;
  const state = content.states[recent];
  return reply(
    `당신의 유형: ${code} (${label})\n\n[축별 점수]\n${lines.join("\n")}\n\n[강점 3가지]\n${strengths.join("\n")}\n\n[오늘의 상태]\n${state}\n\n※ ${content.disclaimer}`,
    ["정확해요", "아쉬워요", "시작"],
  );
}
export async function handleMessage(store: Store, userId: string, utterance: string): Promise<BotReply> {
  const text = utterance.trim();
  if (!text) return reply("메시지를 입력해 주세요. '시작'으로 검사를 시작할 수 있어요.", ["시작", "도움말"]);
  const session = await store.get(userId);
  const log = (t: string, d?: string) => store.log?.(userId, t, d).catch(() => {});
  if (text === "정확해요" || text === "아쉬워요") {
    if (!session?.done) return reply("검사를 끝낸 뒤에 남길 수 있어요.", ["시작", "도움말"]);
    await log("feedback", text === "정확해요" ? "up" : "down");
    return reply("의견 고마워요! 더 나은 질문을 만드는 데 쓸게요.", ["결과", "시작"]);
  }
  if (text === "도움말") { await log("help"); return reply(HELP, ["시작", "결과"]); }
  if (text === "시작" || text === "다시 하기" || text === "다시하기") {
    await log("start");
    await store.save({ userId, answers: [], done: false });
    return renderQuestion(0);
  }
  if (text === "그만") {
    if (session && !session.done) await log("quit", String(session.answers.length));
    await store.remove(userId);
    return reply("검사를 중단했어요. 다시 하려면 '시작'을 보내세요.", ["시작", "도움말"]);
  }
  if (text === "결과") {
    if (session?.done) { await log("result_view"); return renderResult(session.answers); }
    if (session) return renderQuestion(session.answers.length);
    return reply("저장된 결과가 없어요. '시작'을 보내 보세요.", ["시작", "도움말"]);
  }
  if (text === "공유") {
    if (!session?.done) return reply("검사를 끝낸 뒤에 공유 코드를 만들 수 있어요.", ["시작", "도움말"]);
    if (!session.shareCode) {
      session.shareCode = randomBytes(4).toString("hex").slice(0, 6).toUpperCase();
      await store.save(session);
    }
    return reply(`내 공유 코드: ${session.shareCode}\n친구가 검사를 마친 뒤 '궁합 ${session.shareCode}'를 보내면 결과를 비교해요.\n(코드로는 유형과 점수만 비교되며 대화 내용은 공유되지 않아요)`, ["결과", "도움말"]);
  }
  if (text.startsWith("궁합")) {
    const code = text.slice(2).trim().toUpperCase();
    if (!session?.done) return reply("먼저 검사를 끝내 주세요. '시작'을 보내세요.", ["시작", "도움말"]);
    if (!code) return reply("'궁합 코드' 형식으로 보내 주세요. 코드는 친구가 '공유'로 만들 수 있어요.", ["공유", "도움말"]);
    const other = await store.findByShareCode(code);
    if (!other || !other.done) return reply("해당 코드를 찾지 못했어요. 코드를 다시 확인해 주세요.", ["공유", "도움말"]);
    if (other.userId === userId) return reply("내 코드예요. 친구에게 전달해 주세요.", ["공유", "도움말"]);
    return renderMatch(session.answers, other.answers);
  }
  if (!session || session.done) return reply("'시작'을 보내면 검사가 시작돼요. '도움말'도 있어요.", ["시작", "도움말"]);
  const choice = text.toUpperCase();
  if (choice !== "A" && choice !== "B") {
    const q = renderQuestion(session.answers.length);
    return { ...q, text: "A 또는 B 버튼으로 답해 주세요.\n\n" + q.text };
  }
  session.answers.push(choice);
  await log("answer", String(session.answers.length));
  if (session.answers.length >= questions.length) session.done = true;
  await store.save(session);
  if (session.done) await log("complete", typeCode(scoreAnswers(session.answers, questions), content));
  return session.done ? renderResult(session.answers) : renderQuestion(session.answers.length);
}
export function renderMatch(mine: Choice[], theirs: Choice[]): BotReply {
  const a = scoreAnswers(mine, questions);
  const b = scoreAnswers(theirs, questions);
  const ca = typeCode(a, content);
  const cb = typeCode(b, content);
  const rows = Object.entries(content.axes).map(([, def], i) => `- ${def.name}: ${ca[i]} vs ${cb[i]} ${ca[i] === cb[i] ? "(같음)" : "(다름)"}`);
  return reply(
    `[궁합] ${ca} × ${cb}\n궁합 지수: ${compatibility(mine, theirs, questions)}%\n\n${rows.join("\n")}\n\n※ ${content.disclaimer}`,
    ["결과", "시작"],
  );
}
