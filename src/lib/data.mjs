// data/ と guides/ を読み込んで、入力ミスがないかチェックする。
// エラーメッセージはすべて日本語。

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { parseJsonc, DataError } from './jsonc.mjs';
import { parseFrontMatter } from './markdown.mjs';
import { CHANNEL_ID_PATTERN, VIDEO_ID_PATTERN } from './youtube.mjs';
import { isFilled, parseJstDate, parseJstDateTime, ID_PATTERN, maxYmd, PLACEHOLDER } from './util.mjs';

export const TICKET_TYPES = ['ファンクラブ先行', '公式先行', 'プレイガイド先行', '一般発売', 'その他の公式受付'];

// チケットの売買・譲渡に関わる言葉（このサイトでは扱わない）
const TRADE_WORDS = /(転売|譲渡|リセール|売ります|買います|売却|買取|買い取り|ダフ屋|チケット流通|定価以上|交換します|余ってい|余りました)/;

const SITE_KEYS = ['サイト名', 'サイト説明', '公開URL', 'サンプルを表示する', 'トップの表示件数'];
const GROUP_KEYS = ['サンプル', '表示名', 'よみがな', '公式サイトURL', 'YouTubeチャンネルID', '公演'];
const EVENT_KEYS = ['公演名', '公演日', '会場', '公演の公式ページURL', '申込'];
const TICKET_KEYS = ['種別', '受付名', '開始日時', '締切日時', '申込ページURL', '出典URL', '確認日'];
const GUIDE_KEYS = ['サンプル', 'タイトル', '説明', '更新日', '出典', '順番'];

const relPath = (root, p) => path.relative(root, p).split(path.sep).join('/');

class Problems {
  constructor() {
    this.errors = [];
    this.warnings = [];
    this.notes = [];
  }
  error(m) {
    this.errors.push(m);
  }
  warn(m) {
    this.warnings.push(m);
  }
  note(m) {
    this.notes.push(m);
  }
}

function readText(file) {
  return fs.readFileSync(file, 'utf8');
}

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function warnUnknown(obj, allowed, where, problems) {
  for (const k of Object.keys(obj)) {
    if (!allowed.includes(k)) {
      problems.warn(`${where}: 「${k}」という項目は使われません（書き間違いかも）。使える項目: ${allowed.join('、')}`);
    }
  }
}

function scanTradeWords(value, where, problems, asError) {
  const walk = (v) => {
    if (typeof v === 'string') {
      const m = v.match(TRADE_WORDS);
      if (m) {
        const msg = `${where}: 「${m[0]}」という言葉があります。このサイトは、チケットの売買・譲渡・リセールの情報を載せない方針です。この部分を消してください。`;
        asError ? problems.error(msg) : problems.warn(msg);
      }
    } else if (Array.isArray(v)) v.forEach(walk);
    else if (isPlainObject(v)) Object.values(v).forEach(walk);
  };
  walk(value);
}

/** 文字の項目を取り出す。未入力なら null */
function getText(obj, key, where, problems, { required = false, sample = false } = {}) {
  const v = obj[key];
  if (v === undefined || v === null) {
    if (required) problems.error(`${where}: 「${key}」がありません。`);
    return null;
  }
  if (typeof v !== 'string') {
    problems.error(`${where}: 「${key}」は文字（" で囲む）で書いてください。`);
    return null;
  }
  if (!isFilled(v)) {
    if (required) {
      if (sample) problems.note(`${where}: 「${key}」が未入力（サンプルなのでOK）`);
      else problems.error(`${where}: 「${key}」が「${PLACEHOLDER}」のままです。入力してください。`);
    }
    return null;
  }
  return v.trim();
}

function getUrl(obj, key, where, problems, opts = {}) {
  const v = getText(obj, key, where, problems, opts);
  if (v === null) return null;
  if (!/^https:\/\/[^\s"<>]+$/.test(v)) {
    problems.error(`${where}: 「${key}」は https:// から始まるURLを入れてください（今: ${v.slice(0, 60)}）。`);
    return null;
  }
  return v;
}

// ---------------------------------------------------------------------------

function loadSite(root, problems) {
  const file = path.join(root, 'data', 'site.jsonc');
  const label = 'data/site.jsonc';
  const defaults = {
    name: 'K-POP申込カレンダー（仮）',
    description: 'K-POPグループのライブ・チケット申込期限をまとめたサイトです。',
    url: null,
    showSamples: true,
    topLimit: 30,
  };
  if (!fs.existsSync(file)) {
    problems.error(`${label} が見つかりません。`);
    return defaults;
  }
  let raw;
  try {
    raw = parseJsonc(readText(file), label);
  } catch (e) {
    if (e instanceof DataError) {
      problems.error(e.message);
      return defaults;
    }
    throw e;
  }
  if (!isPlainObject(raw)) {
    problems.error(`${label}: 全体を { } で囲んでください。`);
    return defaults;
  }
  warnUnknown(raw, SITE_KEYS, label, problems);
  const site = { ...defaults };
  site.name = getText(raw, 'サイト名', label, problems) ?? defaults.name;
  site.description = getText(raw, 'サイト説明', label, problems) ?? defaults.description;
  const url = getUrl(raw, '公開URL', label, problems);
  site.url = url ? url.replace(/\/*$/, '/') : null;
  if (raw['サンプルを表示する'] !== undefined) {
    if (typeof raw['サンプルを表示する'] !== 'boolean') problems.error(`${label}: 「サンプルを表示する」は true か false で書いてください（" で囲まない）。`);
    else site.showSamples = raw['サンプルを表示する'];
  }
  if (raw['トップの表示件数'] !== undefined) {
    const n = raw['トップの表示件数'];
    if (!Number.isInteger(n) || n < 1 || n > 500) problems.error(`${label}: 「トップの表示件数」は 1〜500 の整数で書いてください。`);
    else site.topLimit = n;
  }
  return site;
}

/** サンプルのデータは「未入力のお知らせ」を出さない（いつも未入力なので） */
function quietNotes(p) {
  return { error: (m) => p.error(m), warn: (m) => p.warn(m), note: () => {} };
}

function validateGroup(raw, id, label, problems) {
  if (!isPlainObject(raw)) {
    problems.error(`${label}: 全体を { } で囲んでください。`);
    return null;
  }
  warnUnknown(raw, GROUP_KEYS, label, problems);
  if (!ID_PATTERN.test(id)) {
    problems.error(`${label}: ファイル名「${id}」は、半角の英小文字・数字・ハイフンだけにしてください（例: my-group-1）。`);
    return null;
  }
  let sample = false;
  if (raw['サンプル'] !== undefined) {
    if (typeof raw['サンプル'] !== 'boolean') problems.error(`${label}: 「サンプル」は true か false で書いてください（" で囲まない）。`);
    else sample = raw['サンプル'];
  }
  scanTradeWords(raw, label, problems, true); // サンプルでも売買・譲渡の言葉は止める
  if (sample) problems = quietNotes(problems);

  const group = {
    id,
    sample,
    name: getText(raw, '表示名', label, problems, { required: true, sample }),
    yomi: getText(raw, 'よみがな', label, problems),
    siteUrl: getUrl(raw, '公式サイトURL', label, problems),
    channelId: null,
    events: [],
    videos: [],
    videosFetchedAt: null,
  };
  if (!group.yomi) group.yomi = group.name || id;
  if (!raw['公式サイトURL'] || !isFilled(raw['公式サイトURL'])) problems.note(`${label}: 「公式サイトURL」が未入力`);

  const ch = getText(raw, 'YouTubeチャンネルID', label, problems);
  if (ch) {
    if (!CHANNEL_ID_PATTERN.test(ch)) problems.error(`${label}: 「YouTubeチャンネルID」は「UC」で始まる24文字です（今: ${ch}）。`);
    else group.channelId = ch;
  } else {
    problems.note(`${label}: 「YouTubeチャンネルID」が未入力（YouTubeの新着は表示されません）`);
  }

  if (!Array.isArray(raw['公演'])) {
    problems.error(`${label}: 「公演」は [ ] で囲んだリストで書いてください。`);
    return group.name ? group : null;
  }

  raw['公演'].forEach((ev, i) => {
    const where = `${label} 公演${i + 1}つ目`;
    if (!isPlainObject(ev)) {
      problems.error(`${where}: { } で囲んで書いてください。`);
      return;
    }
    warnUnknown(ev, EVENT_KEYS, where, problems);
    const name = getText(ev, '公演名', where, problems, { required: true, sample });
    const venue = getText(ev, '会場', where, problems, { required: true, sample });
    const url = getUrl(ev, '公演の公式ページURL', where, problems);

    // 公演日（文字1つでも、リストでもOK）
    const rawDates = Array.isArray(ev['公演日']) ? ev['公演日'] : ev['公演日'] !== undefined ? [ev['公演日']] : [];
    const dateStrs = [];
    const dateMs = [];
    if (rawDates.length === 0) problems.error(`${where}: 「公演日」がありません。例: ["2026-12-24"]`);
    rawDates.forEach((d) => {
      const ms = parseJstDate(d);
      if (ms === null) problems.error(`${where}: 「公演日」の「${d}」は「年-月-日」の形で書いてください（例: 2026-12-24）。`);
      else {
        dateStrs.push(d.trim());
        dateMs.push(ms);
      }
    });
    dateStrs.sort();
    dateMs.sort((a, b) => a - b);

    const event = { name: name || `公演${i + 1}`, dateStrs, dateMs, venue, url, tickets: [] };
    const rawTickets = ev['申込'];
    if (rawTickets !== undefined && !Array.isArray(rawTickets)) {
      problems.error(`${where}: 「申込」は [ ] で囲んだリストで書いてください。`);
    }
    (Array.isArray(rawTickets) ? rawTickets : []).forEach((t, j) => {
      const tw = `${where} 申込${j + 1}つ目`;
      if (!isPlainObject(t)) {
        problems.error(`${tw}: { } で囲んで書いてください。`);
        return;
      }
      warnUnknown(t, TICKET_KEYS, tw, problems);
      const type = getText(t, '種別', tw, problems, { required: true, sample });
      if (type && !TICKET_TYPES.includes(type)) {
        problems.error(`${tw}: 「種別」は次のどれかにしてください: ${TICKET_TYPES.join(' / ')}（今: ${type}）`);
      }
      const startStr = getText(t, '開始日時', tw, problems, { required: true });
      const endStr = getText(t, '締切日時', tw, problems, { required: true });
      const startMs = startStr ? parseJstDateTime(startStr) : null;
      const endMs = endStr ? parseJstDateTime(endStr) : null;
      if (startStr && startMs === null) problems.error(`${tw}: 「開始日時」は「年-月-日 時:分」の形で書いてください（例: 2026-12-01 18:00）。今: ${startStr}`);
      if (endStr && endMs === null) problems.error(`${tw}: 「締切日時」は「年-月-日 時:分」の形で書いてください（例: 2026-12-10 23:59）。今: ${endStr}`);
      if (startMs !== null && endMs !== null && endMs <= startMs) problems.error(`${tw}: 「締切日時」が「開始日時」より前（または同じ）になっています。`);
      if (endMs !== null && dateMs.length && endMs > dateMs[dateMs.length - 1] + 86400000) {
        problems.warn(`${tw}: 締切が公演日より後になっています。年の書き間違いがないか確認してください。`);
      }
      const checked = getText(t, '確認日', tw, problems, { required: true, sample });
      if (checked && parseJstDate(checked) === null) problems.error(`${tw}: 「確認日」は「年-月-日」の形で書いてください（例: 2026-11-27）。今: ${checked}`);
      const source = getUrl(t, '出典URL', tw, problems, { required: true, sample });
      const applyUrl = getUrl(t, '申込ページURL', tw, problems);
      if (!applyUrl) problems.note(`${tw}: 「申込ページURL」が未入力`);
      if (!type || startMs === null || endMs === null) return;
      event.tickets.push({
        type,
        name: getText(t, '受付名', tw, problems) || type,
        startMs,
        endMs,
        applyUrl,
        source,
        checked: checked && parseJstDate(checked) !== null ? checked : null,
      });
    });
    event.tickets.sort((a, b) => a.endMs - b.endMs);
    if (event.tickets.length === 0) problems.note(`${where}: 「申込」がまだありません`);
    group.events.push(event);
  });

  if (!group.name) return null;

  // カレンダー用の固定ID（並び替えても変わらないように、名前から作る）
  const seen = new Map();
  for (const ev of group.events) {
    for (const t of ev.tickets) {
      const h = crypto.createHash('sha1').update(`${ev.name}|${t.type}|${t.name}`).digest('hex').slice(0, 12);
      const n = (seen.get(h) ?? 0) + 1;
      seen.set(h, n);
      t.uid = `${id}-${h}${n > 1 ? '-' + n : ''}@kpop-site`;
    }
  }
  return group;
}

function loadYoutube(root, group, problems) {
  const file = path.join(root, 'data', 'youtube', `${group.id}.json`);
  if (!fs.existsSync(file)) return;
  const label = `data/youtube/${group.id}.json`;
  try {
    const raw = parseJsonc(readText(file), label);
    const list = Array.isArray(raw['動画']) ? raw['動画'] : [];
    group.videos = list
      .filter((v) => isPlainObject(v) && VIDEO_ID_PATTERN.test(String(v.ID)) && typeof v.タイトル === 'string')
      .map((v) => ({ id: v.ID, title: v.タイトル, published: typeof v.公開日時 === 'string' ? v.公開日時 : '' }));
    group.videosFetchedAt = typeof raw['取得日時'] === 'string' ? raw['取得日時'] : null;
  } catch (e) {
    problems.warn(`${label}: 読み込めませんでした（YouTubeの新着は表示されません）。このファイルを削除すると、次の自動取得でやり直されます。`);
  }
}

function loadGroups(root, site, problems) {
  const dir = path.join(root, 'data', 'groups');
  const groups = [];
  if (!fs.existsSync(dir)) {
    problems.error('data/groups フォルダが見つかりません。');
    return groups;
  }
  const files = fs
    .readdirSync(dir)
    .filter((f) => /\.jsonc?$/.test(f))
    .sort();
  for (const f of files) {
    const id = f.replace(/\.jsonc?$/, '');
    const label = relPath(root, path.join(dir, f));
    try {
      const raw = parseJsonc(readText(path.join(dir, f)), label);
      const g = validateGroup(raw, id, label, problems);
      if (g) groups.push(g);
    } catch (e) {
      if (e instanceof DataError) problems.error(e.message);
      else throw e;
    }
  }
  const visible = groups.filter((g) => site.showSamples || !g.sample);
  for (const g of visible) loadYoutube(root, g, problems);
  visible.sort((a, b) => a.yomi.localeCompare(b.yomi, 'ja'));
  return visible;
}

function loadGuides(root, site, problems) {
  const dir = path.join(root, 'guides');
  const guides = [];
  if (!fs.existsSync(dir)) return guides;
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.md')).sort()) {
    const id = f.replace(/\.md$/, '');
    const label = `guides/${f}`;
    if (!ID_PATTERN.test(id)) {
      problems.error(`${label}: ファイル名は、半角の英小文字・数字・ハイフンだけにしてください（例: fanclub-basic.md）。`);
      continue;
    }
    const { meta, body, hasFrontMatter } = parseFrontMatter(readText(path.join(dir, f)));
    if (!hasFrontMatter) {
      problems.error(`${label}: 一番上に --- で囲んだ「タイトル」「更新日」などの部分がありません。sample-guide.md を見本にしてください。`);
      continue;
    }
    warnUnknown(meta, GUIDE_KEYS, label, problems);
    const sample = meta['サンプル'] === 'はい' || meta['サンプル'] === 'true';
    if (sample && !site.showSamples) continue;
    const title = isFilled(meta['タイトル']) ? meta['タイトル'] : null;
    if (!title) {
      problems.error(`${label}: 「タイトル」がありません。`);
      continue;
    }
    const updated = isFilled(meta['更新日']) ? meta['更新日'] : null;
    if (updated && parseJstDate(updated) === null) problems.error(`${label}: 「更新日」は「年-月-日」の形で書いてください（例: 2026-11-27）。`);
    if (!updated && !sample) problems.error(`${label}: 「更新日」を入れてください。`);
    const sources = [].concat(meta['出典'] ?? []).filter((s) => isFilled(s));
    for (const s of sources) if (!/^https:\/\/\S+$/.test(s)) problems.error(`${label}: 「出典」は https:// から始まる公式URLにしてください（今: ${s}）。`);
    if (sources.length === 0 && !sample) problems.error(`${label}: 「出典」（公式ページのURL）を入れてください。`);
    if (!isFilled(meta['説明'])) problems.warn(`${label}: 「説明」がありません（検索結果に出る短い文です）。`);
    if (!body.trim()) problems.error(`${label}: 本文がありません。`);
    if (!sample) scanTradeWords(body + '\n' + title, label, problems, false);
    const order = meta['順番'] !== undefined ? Number(meta['順番']) : 1000;
    guides.push({
      id,
      sample,
      title,
      description: isFilled(meta['説明']) ? meta['説明'] : '',
      updated: updated && parseJstDate(updated) !== null ? updated : null,
      sources: sources.filter((s) => /^https:\/\/\S+$/.test(s)),
      order: Number.isFinite(order) ? order : 1000,
      body,
    });
  }
  guides.sort((a, b) => a.order - b.order || (b.updated || '').localeCompare(a.updated || '') || a.title.localeCompare(b.title, 'ja'));
  return guides;
}

/** プロジェクト全体を読み込む */
export function loadProject(root) {
  const problems = new Problems();
  const site = loadSite(root, problems);
  const groups = loadGroups(root, site, problems);
  const guides = loadGuides(root, site, problems);
  return { site, groups, guides, problems };
}

/** チェック結果のまとめ用 */
export function summarize({ groups }) {
  const events = groups.reduce((n, g) => n + g.events.length, 0);
  const tickets = groups.reduce((n, g) => n + g.events.reduce((m, e) => m + e.tickets.length, 0), 0);
  const checked = maxYmd(groups.flatMap((g) => g.events.flatMap((e) => e.tickets.map((t) => t.checked))));
  return { groups: groups.length, events, tickets, latestChecked: checked };
}
