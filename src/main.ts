import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { createApp } from "./server.ts";
import { SqliteStore } from "./sqlite-store.ts";
import { createChatHandler } from "./chat.ts";
import { anthropicLlm } from "./llm.ts";
const port = Number(process.env.PORT ?? 3000);
const dbPath = process.env.DB_PATH ?? "data/personality.db";
if (dbPath !== ":memory:") mkdirSync(dirname(dbPath), { recursive: true });
const store = new SqliteStore(dbPath);
const key = process.env.ANTHROPIC_API_KEY;
if (!key) console.warn("ANTHROPIC_API_KEY 없음: 대화 기능이 비활성화됩니다");
const llm = key ? anthropicLlm(key, process.env.ANTHROPIC_MODEL ?? "claude-haiku-5-5") : undefined;
createApp(store, 4500, createChatHandler(store, llm)).listen(port, () => console.log(`listening on ${port}`));
// Render 무료 플랜은 15분 무요청 시 잠들어 첫 응답이 5초 제한을 넘김 → 외부 주소로 자기 자신을 10분마다 호출
const selfUrl = process.env.RENDER_EXTERNAL_URL;
if (selfUrl) setInterval(() => { fetch(selfUrl).catch(() => {}); }, 10 * 60 * 1000).unref();
