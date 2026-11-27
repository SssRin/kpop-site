// カレンダー(.ics)を作る。時間は日本時間(Asia/Tokyo)。
// 申込の「締切」を1件の予定にして、前日と1時間前に通知を付ける。

import { jstParts, fmtDateTime } from './util.mjs';

const pad = (n) => String(n).padStart(2, '0');

function localStamp(ms) {
  const p = jstParts(ms);
  return `${p.y}${pad(p.mo)}${pad(p.d)}T${pad(p.h)}${pad(p.mi)}00`;
}

function utcStamp(ms) {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
}

/** テキスト値のエスケープ */
function text(s) {
  return String(s ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

/** 1行を75バイトごとに折り返す（日本語の文字の途中では切らない） */
export function fold(line) {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const parts = [];
  let cur = '';
  let curBytes = 0;
  let limit = 75;
  for (const ch of line) {
    const b = enc.encode(ch).length;
    if (curBytes + b > limit) {
      parts.push(cur);
      cur = '';
      curBytes = 0;
      limit = 74; // 2行目以降は先頭の空白1バイト分を引く
    }
    cur += ch;
    curBytes += b;
  }
  parts.push(cur);
  return parts.join('\r\n ');
}

/**
 * @param {object} o
 * @param {string} o.name カレンダーの名前
 * @param {string} o.description カレンダーの説明
 * @param {Array}  o.events { uid, endMs, summary, description, url }
 * @param {number} o.nowMs
 */
export function buildIcs({ name, description, events, nowMs }) {
  const L = [];
  L.push('BEGIN:VCALENDAR');
  L.push('VERSION:2.0');
  L.push('PRODID:-//kpop-site//Application Deadlines//JA');
  L.push('CALSCALE:GREGORIAN');
  L.push('METHOD:PUBLISH');
  L.push(`X-WR-CALNAME:${text(name)}`);
  L.push(`X-WR-CALDESC:${text(description)}`);
  L.push('X-WR-TIMEZONE:Asia/Tokyo');
  L.push('REFRESH-INTERVAL;VALUE=DURATION:PT6H');
  L.push('X-PUBLISHED-TTL:PT6H');
  L.push('BEGIN:VTIMEZONE');
  L.push('TZID:Asia/Tokyo');
  L.push('BEGIN:STANDARD');
  L.push('DTSTART:19700101T000000');
  L.push('TZOFFSETFROM:+0900');
  L.push('TZOFFSETTO:+0900');
  L.push('TZNAME:JST');
  L.push('END:STANDARD');
  L.push('END:VTIMEZONE');

  for (const e of events) {
    L.push('BEGIN:VEVENT');
    L.push(`UID:${e.uid}`);
    L.push(`DTSTAMP:${utcStamp(nowMs)}`);
    L.push(`DTSTART;TZID=Asia/Tokyo:${localStamp(e.endMs)}`);
    L.push(`SUMMARY:${text(e.summary)}`);
    L.push(`DESCRIPTION:${text(e.description)}`);
    if (e.url) L.push(`URL:${e.url}`);
    L.push('TRANSP:TRANSPARENT'); // 「予定あり」扱いにしない（空き時間を邪魔しない）
    L.push('BEGIN:VALARM');
    L.push('ACTION:DISPLAY');
    L.push(`DESCRIPTION:${text('申込締切は明日です')}`);
    L.push('TRIGGER:-P1D');
    L.push('END:VALARM');
    L.push('BEGIN:VALARM');
    L.push('ACTION:DISPLAY');
    L.push(`DESCRIPTION:${text('申込締切の1時間前です')}`);
    L.push('TRIGGER:-PT1H');
    L.push('END:VALARM');
    L.push('END:VEVENT');
  }
  L.push('END:VCALENDAR');
  return L.map(fold).join('\r\n') + '\r\n';
}

/** 申込1件 → カレンダーの予定 */
export function ticketToEvent(group, event, ticket, nowMs) {
  const time = fmtDateTime(ticket.endMs, nowMs).split(' ')[1];
  const prefix = group.sample ? '【サンプル】' : '';
  const label = ticket.name === ticket.type ? ticket.type : `${ticket.type}（${ticket.name}）`;
  const lines = [
    `受付期間: ${fmtDateTime(ticket.startMs, nowMs)} 〜 ${fmtDateTime(ticket.endMs, nowMs)}（日本時間）`,
  ];
  if (ticket.applyUrl) lines.push(`申込ページ（公式）: ${ticket.applyUrl}`);
  if (ticket.source) lines.push(`出典（公式）: ${ticket.source}`);
  if (ticket.checked) lines.push(`確認日: ${ticket.checked}`);
  lines.push('※必ず公式サイトで最終確認してください。');
  return {
    uid: ticket.uid,
    endMs: ticket.endMs,
    summary: `${prefix}【締切 ${time}】${group.name}｜${event.name}｜${label}`,
    description: lines.join('\n'),
    url: ticket.applyUrl || ticket.source || null,
  };
}
