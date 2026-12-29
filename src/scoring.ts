import type { Choice, Content, Question, Scores } from "./types.ts";
export function scoreAnswers(answers: Choice[], questions: Question[]): Scores {
  const scores: Scores = {};
  questions.forEach((q, i) => {
    const c = answers[i];
    if (!c) return;
    const s = (scores[q.axis] ??= { first: 0, second: 0 });
    if (c === "A") s.first += 1; else s.second += 1;
  });
  return scores;
}
export function typeCode(scores: Scores, content: Content): string {
  return Object.keys(content.axes).map((ax) => {
    const s = scores[ax] ?? { first: 0, second: 0 };
    const [p1, p2] = content.axes[ax].poles;
    return s.first >= s.second ? p1 : p2;
  }).join("");
}
export function pickStrengths(scores: Scores, content: Content, n: number): string[] {
  const code = typeCode(scores, content);
  const axes = Object.keys(content.axes);
  const ranked = axes
    .map((ax, i) => ({ pole: code[i], gap: Math.abs((scores[ax]?.first ?? 0) - (scores[ax]?.second ?? 0)) }))
    .sort((a, b) => b.gap - a.gap);
  return ranked.slice(0, n).map((r) => content.strengths[r.pole]);
}
export function compatibility(a: Choice[], b: Choice[], questions: Question[]): number {
  const sa = scoreAnswers(a, questions);
  const sb = scoreAnswers(b, questions);
  const axes = Object.keys(sa);
  if (!axes.length) return 0;
  const total = axes.map((ax) => {
    const n = (sa[ax].first + sa[ax].second) || 1;
    return 1 - Math.abs(sa[ax].first - (sb[ax]?.first ?? 0)) / n;
  }).reduce((x, y) => x + y, 0);
  return Math.round((total / axes.length) * 100);
}
