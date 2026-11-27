// 小さな便利関数（日時・文字の処理）。日本時間(JST, +09:00)固定で扱います。

export const PLACEHOLDER = 'ここに入力';
const JST_OFFSET = 9 * 3600 * 1000;
const WEEK = ['日', '月', '火', '水', '木', '金', '土'];

/** 値が入っているか（空欄と「ここに入力」は未入力扱い） */
export function isFilled(v) {
  return typeof v === 'string' && v.trim() !== '' && !v.includes(PLACEHOLDER);
}

/** HTML用のエスケープ */
export function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const pad = (n) => String(n).padStart(2, '0');

/** "2026-12-01 18:00"（日本時間）→ ミリ秒。形式が違えば null */
export function parseJstDateTime(str) {
  if (typeof str !== 'string') return null;
  const m = str.trim().match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})$/);
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  if (h > 23 || mi > 59) return null;
  const ms = Date.UTC(y, mo - 1, d, h, mi) - JST_OFFSET;
  const back = new Date(ms + JST_OFFSET);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) return null;
  return ms;
}

/** "2026-12-01"（日本時間の0時）→ ミリ秒。形式が違えば null */
export function parseJstDate(str) {
  if (typeof str !== 'string') return null;
  const m = str.trim().match(/^(\d{4}-\d{2}-\d{2})$/);
  if (!m) return null;
  return parseJstDateTime(`${m[1]} 00:00`);
}

/** ミリ秒 → 日本時間の各部分 */
export function jstParts(ms) {
  const d = new Date(ms + JST_OFFSET);
  return {
    y: d.getUTCFullYear(),
    mo: d.getUTCMonth() + 1,
    d: d.getUTCDate(),
    h: d.getUTCHours(),
    mi: d.getUTCMinutes(),
    w: d.getUTCDay(),
  };
}

/** "2026-12-01" 形式の日付文字列（日本時間） */
export function ymd(ms) {
  const p = jstParts(ms);
  return `${p.y}-${pad(p.mo)}-${pad(p.d)}`;
}

/** 日本時間の0時のミリ秒（その日の始まり） */
export function startOfJstDay(ms) {
  const p = jstParts(ms);
  return Date.UTC(p.y, p.mo - 1, p.d) - JST_OFFSET;
}

/** "2099-01-10T23:59:00+09:00" */
export function isoJst(ms) {
  const p = jstParts(ms);
  return `${p.y}-${pad(p.mo)}-${pad(p.d)}T${pad(p.h)}:${pad(p.mi)}:00+09:00`;
}

/** 表示用の日付 "2099/03/01(日)"。今年なら年を省略 */
export function fmtDate(ms, nowMs) {
  const p = jstParts(ms);
  const sameYear = nowMs !== undefined && jstParts(nowMs).y === p.y;
  return `${sameYear ? '' : p.y + '/'}${pad(p.mo)}/${pad(p.d)}(${WEEK[p.w]})`;
}

/** 表示用の日時 "2099/01/10(土) 23:59" */
export function fmtDateTime(ms, nowMs) {
  const p = jstParts(ms);
  return `${fmtDate(ms, nowMs)} ${pad(p.h)}:${pad(p.mi)}`;
}

/** 時刻だけ "23:59" */
export function fmtTime(ms) {
  const p = jstParts(ms);
  return `${pad(p.h)}:${pad(p.mi)}`;
}

/** 受付の状態 */
export function statusAt(startMs, endMs, nowMs) {
  if (nowMs < startMs) return 'before';
  if (nowMs <= endMs) return 'open';
  return 'closed';
}
export const STATUS_LABEL = { before: '受付前', open: '受付中', closed: '受付終了' };

/** 締切までの残り表示（30日より先は空） */
export function remainText(endMs, nowMs) {
  const diff = endMs - nowMs;
  if (diff < 0 || diff > 30 * 86400000) return { text: '', urgent: false };
  const days = Math.floor(diff / 86400000);
  if (days >= 1) return { text: `あと${days}日`, urgent: days <= 3 };
  const hours = Math.floor(diff / 3600000);
  if (hours >= 1) return { text: `あと${hours}時間`, urgent: true };
  return { text: `あと${Math.max(1, Math.floor(diff / 60000))}分`, urgent: true };
}

/** "YYYY-MM-DD" の文字列のうち一番新しいもの（なければ null） */
export function maxYmd(list) {
  const ok = list.filter((s) => typeof s === 'string' && parseJstDate(s) !== null).sort();
  return ok.length ? ok[ok.length - 1] : null;
}

/** ファイル名・IDに使える形か */
export const ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
