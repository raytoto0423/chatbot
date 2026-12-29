import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { createApp } from "./server.ts";
import { SqliteStore } from "./sqlite-store.ts";
import { createChatHandler } from "./chat.ts";
import { createGroupRoutes } from "./group.ts";
import { geminiLlm, withStats } from "./llm.ts";
const port = Number(process.env.PORT ?? 3000);
const dbPath = process.env.DB_PATH ?? "data/personality.db";
if (dbPath !== ":memory:") mkdirSync(dirname(dbPath), { recursive: true });
const store = new SqliteStore(dbPath);
const key = process.env.GEMINI_API_KEY;
if (!key) console.warn("GEMINI_API_KEY 없음: 대화 기능이 비활성화됩니다");
const ai = key ? withStats(geminiLlm(key, process.env.GEMINI_MODEL ?? "gemini-3.5-flash-lite")) : undefined;
const selfUrl = process.env.RENDER_EXTERNAL_URL;
const chat = createChatHandler(store, ai?.llm);
const GROUP_WORDS = ["단톡방 분석", "단톡 분석", "단톡방"];
const handler = async (u: string, t: string) => GROUP_WORDS.includes(t.trim()) && selfUrl
  ? { text: `단톡방 대화 분석은 이 주소에서 해요. 단톡방에서 '대화 내보내기(텍스트만)'로 만든 txt 파일을 올리면 돼요. 참여자 모두의 동의가 필요해요.\n${selfUrl}/group`, quickReplies: [] }
  : chat(u, t);
const groups = createGroupRoutes(store, ai?.llm, { accessCode: process.env.GROUP_ACCESS_CODE });
const purge = () => store.purgeGroups(90 * 24 * 3600_000).catch(() => 0);
void purge();
setInterval(purge, 24 * 3600_000).unref();
createApp(store, 4500, handler, () => ({ ai: ai?.stats ?? null }), groups).listen(port, () => console.log(`listening on ${port}`));
// Render 무료 플랜은 15분 무요청 시 잠들어 첫 응답이 5초 제한을 넘김 → 외부 주소로 자기 자신을 10분마다 호출
if (selfUrl) setInterval(() => { fetch(selfUrl).catch(() => {}); }, 10 * 60 * 1000).unref();
