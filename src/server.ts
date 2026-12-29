import http from "node:http";
import type { Store } from "./types.ts";
import { handleMessage, reply } from "./bot.ts";
export const MAX_BODY = 20000;
export const MAX_UTTERANCE = 5000;
export const TIMEOUT_MS = 5000;
export function toKakao(r: { text: string; quickReplies: unknown[] }) {
  return {
    version: "2.0",
    template: {
      outputs: [{ simpleText: { text: r.text.slice(0, 1000) } }],
      quickReplies: r.quickReplies.slice(0, 10),
    },
  };
}
export type Handler = (userId: string, utterance: string) => Promise<{ text: string; quickReplies: unknown[] }>;
export function createApp(store: Store, timeoutMs: number = TIMEOUT_MS, handler?: Handler, status: () => object = () => ({}), extra?: (req: http.IncomingMessage, res: http.ServerResponse) => Promise<boolean>): http.Server {
  const handle: Handler = handler ?? ((u, t) => handleMessage(store, u, t));
  const send = (res: http.ServerResponse, status: number, body: unknown) => {
    if (res.writableEnded) return;
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify(body));
  };
  const say = (text: string, labels: string[] = ["시작", "도움말"]) => toKakao(reply(text, labels));
  return http.createServer(async (req, res) => {
    if (extra) { try { if (await extra(req, res)) return; } catch { if (!res.writableEnded) send(res, 500, { error: "server error" }); return; } }
    if (req.method === "GET" && req.url === "/") return send(res, 200, { ok: true, ...status() });
    if (req.method !== "POST" || req.url !== "/skill/personality") return send(res, 404, { error: "not found" });
    const chunks: Buffer[] = [];
    let size = 0;
    let tooBig = false;
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) tooBig = true; else chunks.push(c);
    });
    req.on("end", async () => {
      if (tooBig) return send(res, 200, say("입력이 너무 길어요. 짧게 다시 보내 주세요."));
      let payload: any;
      try { payload = JSON.parse(Buffer.concat(chunks).toString("utf8")); }
      catch { return send(res, 200, say("요청을 읽지 못했어요. 다시 시도해 주세요.")); }
      const userId = payload?.userRequest?.user?.id;
      const utterance = payload?.userRequest?.utterance;
      if (typeof userId !== "string" || !userId) return send(res, 200, say("사용자 정보를 확인할 수 없어요."));
      if (typeof utterance !== "string") return send(res, 200, say("메시지를 입력해 주세요."));
      if (utterance.length > MAX_UTTERANCE) return send(res, 200, say("입력이 너무 길어요(5000자 이하). 짧게 다시 보내 주세요."));
      const timer = setTimeout(() => send(res, 200, say("응답이 지연되고 있어요. 잠시 후 다시 시도해 주세요.")), timeoutMs);
      try { send(res, 200, toKakao(await handle(userId, utterance))); }
      catch { send(res, 200, say("일시적인 오류가 있어요. 다시 시도해 주세요.")); }
      finally { clearTimeout(timer); }
    });
  });
}
