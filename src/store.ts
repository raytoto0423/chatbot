import type { Session, Store } from "./types.ts";
export class MemoryStore implements Store {
  private data = new Map<string, Session>();
  events: { type: string; detail?: string }[] = [];
  async log(_userId: string, type: string, detail?: string): Promise<void> {
    this.events.push({ type, detail });
  }
  async get(userId: string): Promise<Session | undefined> {
    const s = this.data.get(userId);
    return s ? { ...s, answers: [...s.answers] } : undefined;
  }
  async findByShareCode(code: string): Promise<Session | undefined> {
    for (const s of this.data.values()) if (s.shareCode === code) return { ...s, answers: [...s.answers] };
    return undefined;
  }
  async save(session: Session): Promise<void> {
    this.data.set(session.userId, { ...session, answers: [...session.answers] });
  }
  async remove(userId: string): Promise<void> {
    this.data.delete(userId);
  }
}
