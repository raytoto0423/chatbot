import { createHash } from "node:crypto";
import type { GroupMsg } from "./types.ts";
/** 카카오톡 '대화 내보내기' TXT 파서: 안드로이드/아이폰(한 줄형)·PC(대괄호형), 여러 줄 메시지, 시스템 줄 제외 */
const MOBILE = /^(\d{4})[년.]\s*(\d{1,2})[월.]\s*(\d{1,2})[일.]?\s*(?:(오전|오후)\s*)?(\d{1,2}):(\d{2}),\s(.+?)\s:\s([\s\S]*)$/;
const PC_DATE = /^-{3,}\s*(\d{4})년\s*(\d{1,2})월\s*(\d{1,2})일.*-{3,}$/;
const PC_MSG = /^\[(.+?)\]\s\[(오전|오후)\s*(\d{1,2}):(\d{2})\]\s?([\s\S]*)$/;
const DATE_START = /^\d{4}[년.]\s*\d{1,2}/;
const SKIP = /^(사진( \d+장)?|동영상|이모티콘|\(이모티콘\)|음성메시지|파일: .*|삭제된 메시지입니다\.?|보이스톡 .*|통화 .*|채팅방 관리자가 메시지를 가렸습니다\.)$/;
const pad = (n: number | string) => String(n).padStart(2, "0");
function hour24(h: number, ap?: string): number {
  if (ap === "오후") return h < 12 ? h + 12 : h;
  if (ap === "오전") return h === 12 ? 0 : h;
  return h;
}
/** 개인정보처럼 보이는 것을 저장 전에 가린다 */
export function mask(s: string): string {
  return s
    .replace(/https?:\/\/\S+/g, "[링크]")
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "[가림]")
    .replace(/\b\d{6}-?[1-4]\d{6}\b/g, "[가림]")
    .replace(/\b0\d{1,2}[-.\s]?\d{3,4}[-.\s]?\d{4}\b/g, "[가림]")
    .replace(/\d[\d-]{9,}\d/g, "[가림]");
}
export function parseKakaoExport(raw: string): { msgs: GroupMsg[]; skipped: number } {
  const lines = raw.replace(/^\uFEFF/, "").replace(/\r/g, "").split("\n");
  const msgs: GroupMsg[] = [];
  let cur: GroupMsg | null = null;
  let skipped = 0;
  let pcDate = "";
  const flush = () => {
    if (!cur) return;
    cur.text = cur.text.trim();
    if (!cur.text || SKIP.test(cur.text)) skipped++; else msgs.push(cur);
    cur = null;
  };
  for (const line of lines) {
    let m = MOBILE.exec(line);
    if (m) {
      flush();
      cur = { ts: `${m[1]}-${pad(m[2])}-${pad(m[3])} ${pad(hour24(+m[5], m[4]))}:${m[6]}`, sender: m[7].trim(), text: m[8] };
      continue;
    }
    if ((m = PC_DATE.exec(line))) { flush(); pcDate = `${m[1]}-${pad(m[2])}-${pad(m[3])}`; continue; }
    if (pcDate && (m = PC_MSG.exec(line))) {
      flush();
      cur = { ts: `${pcDate} ${pad(hour24(+m[3], m[2]))}:${m[4]}`, sender: m[1].trim(), text: m[5] };
      continue;
    }
    if (DATE_START.test(line)) { flush(); continue; } // 날짜 줄·입퇴장 같은 시스템 줄
    if (cur) cur.text += "\n" + line; // 여러 줄 메시지의 이어지는 줄
  }
  flush();
  return { msgs: msgs.map((x) => ({ ...x, text: mask(x.text).slice(0, 2000) })), skipped };
}
/** 같은 (시각, 보낸이, 내용)이 한 번 더 나오면 번호를 붙여, 겹치는 내보내기 파일은 합치고 진짜 연타는 지키는 키 */
export function withKeys(msgs: GroupMsg[]): (GroupMsg & { k: string })[] {
  const seen = new Map<string, number>();
  return msgs.map((m) => {
    const base = `${m.ts}|${m.sender}|${m.text}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return { ...m, k: createHash("sha1").update(base + "|" + n).digest("hex").slice(0, 20) };
  });
}
/** 이름 대신 쓸 가명 (그룹마다 같은 사람은 항상 같은 이름) */
export function pseudonym(gid: string, name: string): string {
  return "참여자-" + createHash("sha1").update(gid + "|" + name).digest("hex").slice(0, 4);
}
