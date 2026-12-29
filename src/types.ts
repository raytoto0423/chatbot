export type Choice = "A" | "B";
export interface Option { label: string; pole: string }
export interface Question { id: number; axis: string; text: string; a: Option; b: Option }
export interface Session { userId: string; answers: Choice[]; done: boolean; shareCode?: string }
export interface Store {
  get(userId: string): Promise<Session | undefined>;
  findByShareCode(code: string): Promise<Session | undefined>;
  save(session: Session): Promise<void>;
  remove(userId: string): Promise<void>;
  /** 익명 사용 이벤트(원문 없음). 선택 구현. */
  log?(userId: string, type: string, detail?: string): Promise<void>;
}
export interface QuickReply { label: string; action: "message"; messageText: string }
export interface BotReply { text: string; quickReplies: QuickReply[] }
export interface Content {
  axes: Record<string, { name: string; poles: [string, string] }>;
  strengths: Record<string, string>;
  labels: Record<string, string>;
  states: string[];
  disclaimer: string;
}
export type Scores = Record<string, { first: number; second: number }>;
export interface ChatMsg { role: "user" | "assistant"; text: string }
export interface Profile {
  userId: string;
  consent: boolean;
  userMsgCount: number;
  data: { summary?: string; traits?: string[]; interests?: string[]; tone?: string; emotions?: string; decisions?: string };
}
export interface ChatStore {
  getProfile(userId: string): Promise<Profile | undefined>;
  saveProfile(p: Profile): Promise<void>;
  addMessage(userId: string, role: "user" | "assistant", text: string): Promise<void>;
  recentMessages(userId: string, limit: number): Promise<ChatMsg[]>;
  /** 대화·프로필 전부 삭제 */
  wipe(userId: string): Promise<void>;
}
export interface GroupMsg { ts: string; sender: string; text: string }
export interface GroupStore {
  /** 새로 들어간 메시지 수 (key가 같으면 중복으로 보고 건너뜀) */
  addGroupMessages(gid: string, name: string, msgs: (GroupMsg & { k: string })[]): Promise<number>;
  groupMessages(gid: string): Promise<GroupMsg[]>;
  groupMeta(gid: string): Promise<{ name: string; result?: string } | undefined>;
  saveGroupResult(gid: string, json: string): Promise<void>;
  wipeGroup(gid: string): Promise<void>;
  /** 마지막 업로드/분석 후 olderThanMs 이상 지난 그룹을 지우고 개수를 돌려줌 */
  purgeGroups(olderThanMs: number): Promise<number>;
}
