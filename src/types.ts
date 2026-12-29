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
