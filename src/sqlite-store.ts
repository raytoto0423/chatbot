import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import type { Choice, ChatMsg, ChatStore, Profile, Session, Store } from "./types.ts";
export class SqliteStore implements Store, ChatStore {
  private db: DatabaseSync;
  constructor(path: string = ":memory:") {
    this.db = new DatabaseSync(path);
    this.db.exec("CREATE TABLE IF NOT EXISTS sessions (user_id TEXT PRIMARY KEY, answers TEXT NOT NULL, done INTEGER NOT NULL, share_code TEXT)");
    const cols = this.db.prepare("PRAGMA table_info(sessions)").all() as { name: string }[];
    if (!cols.some((c) => c.name === "share_code")) this.db.exec("ALTER TABLE sessions ADD COLUMN share_code TEXT");
    this.db.exec("CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, uid TEXT NOT NULL, type TEXT NOT NULL, detail TEXT)");
    this.db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_share_code ON sessions (share_code)");
    this.db.exec("CREATE TABLE IF NOT EXISTS chat_profile (user_id TEXT PRIMARY KEY, consent INTEGER NOT NULL, user_msg_count INTEGER NOT NULL, data TEXT NOT NULL)");
    this.db.exec("CREATE TABLE IF NOT EXISTS chat_messages (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, role TEXT NOT NULL, text TEXT NOT NULL, at INTEGER NOT NULL)");
    this.db.exec("CREATE INDEX IF NOT EXISTS idx_chat_user ON chat_messages (user_id, id)");
  }
  private toSession(row: { user_id: string; answers: string; done: number; share_code: string | null } | undefined): Session | undefined {
    if (!row) return undefined;
    const s: Session = { userId: row.user_id, answers: row.answers.split("").filter(Boolean) as Choice[], done: row.done === 1 };
    if (row.share_code) s.shareCode = row.share_code;
    return s;
  }
  async get(userId: string): Promise<Session | undefined> {
    return this.toSession(this.db.prepare("SELECT * FROM sessions WHERE user_id = ?").get(userId) as any);
  }
  async findByShareCode(code: string): Promise<Session | undefined> {
    return this.toSession(this.db.prepare("SELECT * FROM sessions WHERE share_code = ?").get(code) as any);
  }
  async save(session: Session): Promise<void> {
    this.db.prepare("INSERT OR REPLACE INTO sessions (user_id, answers, done, share_code) VALUES (?, ?, ?, ?)").run(session.userId, session.answers.join(""), session.done ? 1 : 0, session.shareCode ?? null);
  }
  async remove(userId: string): Promise<void> {
    this.db.prepare("DELETE FROM sessions WHERE user_id = ?").run(userId);
  }
  async log(userId: string, type: string, detail?: string): Promise<void> {
    const uid = createHash("sha256").update("pb:" + userId).digest("hex").slice(0, 12);
    this.db.prepare("INSERT INTO events (at, uid, type, detail) VALUES (?, ?, ?, ?)").run(Date.now(), uid, type, detail ?? null);
  }
  async getProfile(userId: string): Promise<Profile | undefined> {
    const r = this.db.prepare("SELECT * FROM chat_profile WHERE user_id = ?").get(userId) as any;
    if (!r) return undefined;
    return { userId, consent: r.consent === 1, userMsgCount: r.user_msg_count, data: JSON.parse(r.data) };
  }
  async saveProfile(p: Profile): Promise<void> {
    this.db.prepare("INSERT OR REPLACE INTO chat_profile (user_id, consent, user_msg_count, data) VALUES (?, ?, ?, ?)").run(p.userId, p.consent ? 1 : 0, p.userMsgCount, JSON.stringify(p.data));
  }
  async addMessage(userId: string, role: "user" | "assistant", text: string): Promise<void> {
    this.db.prepare("INSERT INTO chat_messages (user_id, role, text, at) VALUES (?, ?, ?, ?)").run(userId, role, text, Date.now());
  }
  async recentMessages(userId: string, limit: number): Promise<ChatMsg[]> {
    const rows = this.db.prepare("SELECT role, text FROM chat_messages WHERE user_id = ? ORDER BY id DESC LIMIT ?").all(userId, limit) as unknown as ChatMsg[];
    return rows.reverse();
  }
  async wipe(userId: string): Promise<void> {
    this.db.prepare("DELETE FROM chat_messages WHERE user_id = ?").run(userId);
    this.db.prepare("DELETE FROM chat_profile WHERE user_id = ?").run(userId);
  }
  close(): void {
    this.db.close();
  }
}
