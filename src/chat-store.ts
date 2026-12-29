import type { ChatMsg, ChatStore, Profile } from "./types.ts";
export class MemoryChatStore implements ChatStore {
  private profiles = new Map<string, Profile>();
  private msgs = new Map<string, ChatMsg[]>();
  async getProfile(u: string) { const p = this.profiles.get(u); return p ? structuredClone(p) : undefined; }
  async saveProfile(p: Profile) { this.profiles.set(p.userId, structuredClone(p)); }
  async addMessage(u: string, role: "user" | "assistant", text: string) { (this.msgs.get(u) ?? this.msgs.set(u, []).get(u)!).push({ role, text }); }
  async recentMessages(u: string, limit: number) { return (this.msgs.get(u) ?? []).slice(-limit); }
  async wipe(u: string) { this.profiles.delete(u); this.msgs.delete(u); }
}
