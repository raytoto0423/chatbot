import type { ChatMsg } from "./types.ts";
export type Llm = (system: string, messages: ChatMsg[], opts: { maxTokens: number; timeoutMs: number }) => Promise<string>;
/** 무료 사용량 초과. daily면 하루 한도(태평양 시간 자정에 초기화), 아니면 잠깐 몰린 것. */
export class QuotaError extends Error {
  daily: boolean;
  constructor(daily: boolean) { super("quota"); this.daily = daily; }
}
/** 이전 답변의 생각 단계를 보관하지 않으므로, 대화를 글 한 덩어리로 묶어 보낸다. */
function toInput(messages: ChatMsg[]): string {
  if (messages.length === 1) return messages[0].text;
  const lines = messages.map((m) => `${m.role === "user" ? "상대" : "나"}: ${m.text}`).join("\n");
  return `지금까지의 대화:\n${lines}\n\n상대의 마지막 말에 이어질 내 답변 내용만 써. 이름표는 붙이지 마.`;
}
/** Gemini Interactions API (fetch). 키는 환경변수 GEMINI_API_KEY. */
export function geminiLlm(apiKey: string, model: string): Llm {
  return async (system, messages, { maxTokens, timeoutMs }) => {
    const res = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": apiKey, "api-revision": "2026-05-20" },
      body: JSON.stringify({
        model,
        store: false,
        system_instruction: system,
        input: toInput(messages),
        generation_config: { thinking_level: "minimal", max_output_tokens: maxTokens },
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (res.status === 429) {
      const body = await res.text().catch(() => "");
      throw new QuotaError(/quota_exceeded|PerDay/.test(body));
    }
    if (!res.ok) throw new Error(`llm ${res.status}`);
    const j: any = await res.json();
    const steps: any[] = Array.isArray(j?.steps) ? j.steps : [];
    return steps.filter((s) => s?.type === "model_output")
      .flatMap((s) => (Array.isArray(s.content) ? s.content : [s.content]))
      .map((c) => (typeof c === "string" ? c : c?.type === "text" ? String(c.text ?? "") : ""))
      .join("").trim();
  };
}
/** 실패 원인을 종류로만 나타낸다 (대화 내용·키는 담지 않음) */
export function errorKind(e: unknown): string {
  if (e instanceof QuotaError) return e.daily ? "quota_day" : "quota_minute";
  const err = e as Error | undefined;
  if (err?.name === "TimeoutError") return "timeout";
  return err?.message.match(/^llm (\d+)$/)?.[1] ?? (err?.message === "empty" ? "empty" : "network");
}
/** 호출 결과를 세고 로그로 남기며, 일시적인 오류(5xx·시간 초과·연결 실패·빈 답)는 한 번만 다시 시도한다. */
export function withStats(llm: Llm, retryDelayMs = 400) {
  const stats = { ok: 0, lastMs: 0, maxMs: 0, errors: {} as Record<string, number> };
  const once: Llm = async (...args) => {
    const start = Date.now();
    try {
      const text = await llm(...args);
      if (!text) throw new Error("empty");
      stats.ok += 1;
      return text;
    } catch (e) {
      const kind = errorKind(e);
      stats.errors[kind] = (stats.errors[kind] ?? 0) + 1;
      console.error(`llm 실패: ${kind} (${Date.now() - start}ms)`);
      throw e;
    } finally {
      stats.lastMs = Date.now() - start;
      stats.maxMs = Math.max(stats.maxMs, stats.lastMs);
    }
  };
  const wrapped: Llm = async (...args) => {
    try { return await once(...args); }
    catch (e) {
      if (!/^(5\d\d|timeout|network|empty)$/.test(errorKind(e))) throw e;
      await new Promise((r) => setTimeout(r, retryDelayMs));
      return once(...args);
    }
  };
  return { llm: wrapped, stats };
}
