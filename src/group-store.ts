import type { GroupMsg, GroupStore } from "./types.ts";
export class MemoryGroupStore implements GroupStore {
  private meta = new Map<string, { name: string; touched: number; result?: string }>();
  private msgs = new Map<string, Map<string, GroupMsg>>();
  async addGroupMessages(gid: string, name: string, list: (GroupMsg & { k: string })[]) {
    const m = this.msgs.get(gid) ?? this.msgs.set(gid, new Map()).get(gid)!;
    const prev = this.meta.get(gid);
    this.meta.set(gid, { ...prev, name, touched: Date.now() });
    let added = 0;
    for (const x of list) if (!m.has(x.k)) { m.set(x.k, { ts: x.ts, sender: x.sender, text: x.text }); added++; }
    return added;
  }
  async groupMessages(gid: string) { return [...(this.msgs.get(gid)?.values() ?? [])].sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0)); }
  async groupMeta(gid: string) { const m = this.meta.get(gid); return m ? { name: m.name, result: m.result } : undefined; }
  async saveGroupResult(gid: string, json: string) { const m = this.meta.get(gid); if (m) { m.result = json; m.touched = Date.now(); } }
  async wipeGroup(gid: string) { this.meta.delete(gid); this.msgs.delete(gid); }
  async purgeGroups(olderThanMs: number) {
    let n = 0;
    for (const [gid, m] of [...this.meta]) if (m.touched < Date.now() - olderThanMs) { await this.wipeGroup(gid); n++; }
    return n;
  }
}
