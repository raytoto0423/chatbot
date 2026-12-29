import type { ChatMsg } from "./types.ts";
export type Llm = (system: string, messages: ChatMsg[], opts: { maxTokens: number; timeoutMs: number }) => Promise<string>;
/** Anthropic Messages API (fetch). 키는 환경변수 ANTHROPIC_API_KEY. */
export function anthropicLlm(apiKey: string, model: string): Llm {
  return async (system, messages, { maxTokens, timeoutMs }) => {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model, max_tokens: maxTokens, thinking: { type: "disabled" }, system, messages: messages.map((m) => ({ role: m.role, content: m.text })) }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) throw new Error(`llm ${res.status}`);
    const j: any = await res.json();
    const block = Array.isArray(j?.content) ? j.content.find((b: any) => b?.type === "text") : undefined;
    return String(block?.text ?? "").trim();
  };
}
