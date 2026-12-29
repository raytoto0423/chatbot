import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import type { Choice, ChatMsg, ChatStore, GroupMsg, GroupStore, Profile, Session, Store } from "./types.ts";
export class SqliteStore implements Store, ChatStore, GroupStore {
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
    this.db.exec("CREATE TABLE IF NOT EXISTS group_meta (gid TEXT PRIMARY KEY, name TEXT NOT NULL, touched INTEGER NOT NULL, result TEXT)");
    this.db.exec("CREATE TABLE IF NOT EXISTS group_msgs (gid TEXT NOT NULL, k TEXT NOT NULL, ts TEXT NOT NULL, sender TEXT NOT NULL, text TEXT NOT NULL, PRIMARY KEY (gid, k))");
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
  async addGroupMessages(gid: string, name: string, msgs: (GroupMsg & { k: string })[]): Promise<number> {
    const now = Date.now();
    this.db.prepare("INSERT INTO group_meta (gid, name, touched) VALUES (?, ?, ?) ON CONFLICT(gid) DO UPDATE SET name = excluded.name, touched = excluded.touched").run(gid, name, now);
    const ins = this.db.prepare("INSERT OR IGNORE INTO group_msgs (gid, k, ts, sender, text) VALUES (?, ?, ?, ?, ?)");
    let added = 0;
    this.db.exec("BEGIN");
    try {
      for (const m of msgs) added += Number(ins.run(gid, m.k, m.ts, m.sender, m.text).changes);
      this.db.exec("COMMIT");
    } catch (e) { this.db.exec("ROLLBACK"); throw e; }
    return added;
  }
  async groupMessages(gid: string): Promise<GroupMsg[]> {
    return this.db.prepare("SELECT ts, sender, text FROM group_msgs WHERE gid = ? ORDER BY ts, rowid").all(gid) as unknown as GroupMsg[];
  }
  async groupMeta(gid: string) {
    const r = this.db.prepare("SELECT name, result FROM group_meta WHERE gid = ?").get(gid) as any;
    return r ? { name: r.name as string, result: (r.result ?? undefined) as string | undefined } : undefined;
  }
  async saveGroupResult(gid: string, json: string): Promise<void> {
    this.db.prepare("UPDATE group_meta SET result = ?, touched = ? WHERE gid = ?").run(json, Date.now(), gid);
  }
  async wipeGroup(gid: string): Promise<void> {
    this.db.prepare("DELETE FROM group_msgs WHERE gid = ?").run(gid);
    this.db.prepare("DELETE FROM group_meta WHERE gid = ?").run(gid);
  }
  async purgeGroups(olderThanMs: number): Promise<number> {
    const old = this.db.prepare("SELECT gid FROM group_meta WHERE touched < ?").all(Date.now() - olderThanMs) as { gid: string }[];
    for (const g of old) await this.wipeGroup(g.gid);
    return old.length;
  }
  close(): void {
    this.db.close();
  }
}
