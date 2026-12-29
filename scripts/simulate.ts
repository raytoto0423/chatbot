// 카카오 서버 없이 실제 오픈빌더 스킬 요청 형식으로 payload를 쏜다. 사용: node scripts/simulate.ts [URL]
const url = process.argv[2] ?? "http://localhost:3000/skill/personality";
const user = "sim-" + Date.now();
function payload(utterance: string) {
  return {
    intent: { id: "x", name: "성격 분석" },
    userRequest: { timezone: "Asia/Seoul", utterance, lang: "kr", user: { id: user, type: "botUserKey", properties: {} } },
    bot: { id: "b", name: "personality" },
    action: { name: "personality", params: {}, detailParams: {}, clientExtra: {} },
  };
}
async function send(utterance: string) {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload(utterance)) });
  const j: any = await r.json();
  console.log(`> ${utterance}\n${j.template.outputs[0].simpleText.text}\n[${j.template.quickReplies.map((q: any) => q.label).join(" | ")}]\n`);
  return j;
}
await send("도움말");
let j = await send("시작");
for (let i = 0; i < 40 && !j.template.outputs[0].simpleText.text.includes("재미용"); i++) j = await send(i % 3 === 0 ? "B" : "A");
await send("결과");
