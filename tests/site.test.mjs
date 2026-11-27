// 自動テスト: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

import { parseJsonc, DataError } from '../src/lib/jsonc.mjs';
import { mdToHtml, parseFrontMatter } from '../src/lib/markdown.mjs';
import { fold, buildIcs } from '../src/lib/ics.mjs';
import { parseFeed } from '../src/lib/youtube.mjs';
import { parseJstDateTime, isoJst, remainText, fmtDateTime } from '../src/lib/util.mjs';
import { loadProject } from '../src/lib/data.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// ---------------------------------------------------------------- jsonc
test('jsonc: コメントと最後のカンマを許す。文字列の中の // は消さない', () => {
  const v = parseJsonc('{ // メモ\n "a": "https://x.example/p", /* ほか */ "b": [1,2,], }', 't');
  assert.deepEqual(v, { a: 'https://x.example/p', b: [1, 2] });
});

test('jsonc: 全体のミスは日本語で行番号つきで教える', () => {
  assert.throws(() => parseJsonc('{\n  "a": “x”\n}', 't.jsonc'), (e) => e instanceof DataError && /2行目/.test(e.message) && /全角/.test(e.message));
  assert.throws(() => parseJsonc('{\n  "a": 1\n  "b": 2\n}', 't.jsonc'), (e) => e instanceof DataError && /カンマ/.test(e.message));
  assert.throws(() => parseJsonc('{\n  "a": 1', 't.jsonc'), (e) => e instanceof DataError && /閉じカッコ/.test(e.message));
});

// ---------------------------------------------------------------- 日時
test('日時: 日本時間として扱い、存在しない日付は弾く', () => {
  const ms = parseJstDateTime('2026-12-10 23:59');
  assert.equal(isoJst(ms), '2026-12-10T23:59:00+09:00');
  assert.equal(new Date(ms).toISOString(), '2026-12-10T14:59:00.000Z');
  assert.equal(parseJstDateTime('2026-02-30 10:00'), null);
  assert.equal(parseJstDateTime('2026-12-10 25:00'), null);
  assert.equal(parseJstDateTime('2026/12/10 10:00'), null);
  assert.equal(fmtDateTime(ms, ms), '12/10(木) 23:59');
});

test('日時: 残り表示', () => {
  const now = parseJstDateTime('2026-12-01 12:00');
  assert.equal(remainText(parseJstDateTime('2026-12-04 12:00'), now).text, 'あと3日');
  assert.equal(remainText(parseJstDateTime('2026-12-04 12:00'), now).urgent, true);
  assert.equal(remainText(parseJstDateTime('2026-12-01 15:00'), now).text, 'あと3時間');
  assert.equal(remainText(parseJstDateTime('2027-03-01 12:00'), now).text, '');
  assert.equal(remainText(parseJstDateTime('2026-11-30 12:00'), now).text, '');
});

// ---------------------------------------------------------------- markdown
test('markdown: HTMLは文字として表示し、危ないリンクは外す', () => {
  const html = mdToHtml('# 見出し\n\n<script>alert(1)</script> **太字** [x](javascript:alert(1)) [ok](https://example.com/?a=1&b=2)');
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(!html.includes('javascript:'));
  assert.ok(html.includes('<strong>太字</strong>'));
  assert.ok(html.includes('href="https://example.com/?a=1&amp;b=2"'));
  assert.ok(html.includes('<h2>見出し</h2>'));
});

test('markdown: 前書き部分を読める（同じ項目名は配列に）', () => {
  const { meta, body } = parseFrontMatter('---\nタイトル: あ\n出典: https://a.example/\n出典: https://b.example/\n---\n本文');
  assert.equal(meta['タイトル'], 'あ');
  assert.deepEqual(meta['出典'], ['https://a.example/', 'https://b.example/']);
  assert.equal(body, '本文');
});

// ---------------------------------------------------------------- ics
test('ics: 75バイトで折り返し、日本語の途中では切らない', () => {
  const line = 'SUMMARY:' + 'あ'.repeat(60);
  const folded = fold(line).split('\r\n');
  assert.ok(folded.length > 1);
  for (const l of folded) assert.ok(new TextEncoder().encode(l).length <= 75, l);
  assert.equal(folded.map((l, i) => (i ? l.slice(1) : l)).join(''), line);
});

test('ics: 予定・通知・日本時間が入る', () => {
  const now = parseJstDateTime('2026-12-01 12:00');
  const ics = buildIcs({
    name: 'テスト',
    description: 'a,b;c',
    events: [{ uid: 'x@y', endMs: parseJstDateTime('2026-12-10 23:59'), summary: '締切, テスト', description: '1行目\n2行目', url: 'https://example.com/' }],
    nowMs: now,
  });
  assert.ok(ics.includes('DTSTART;TZID=Asia/Tokyo:20261210T235900'));
  assert.ok(ics.includes('TRIGGER:-P1D') && ics.includes('TRIGGER:-PT1H'));
  assert.ok(ics.includes('SUMMARY:締切\\, テスト'));
  assert.ok(ics.includes('\\n2行目'));
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
});

// ---------------------------------------------------------------- youtube
test('youtube: RSSから動画の一覧を取り出す（テスト用の架空データ）', () => {
  const xml = `<?xml version="1.0"?><feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns="http://www.w3.org/2005/Atom">
  <entry><yt:videoId>AAAAAAAAAAA</yt:videoId><title>古い動画 &amp; テスト</title><published>2026-01-01T00:00:00+00:00</published></entry>
  <entry><yt:videoId>BBBBBBBBBBB</yt:videoId><title>新しい動画</title><published>2026-02-01T00:00:00+00:00</published></entry>
  <entry><yt:videoId>bad id</yt:videoId><title>壊れたID</title><published>2026-03-01T00:00:00+00:00</published></entry>
  </feed>`;
  const v = parseFeed(xml);
  assert.equal(v.length, 2);
  assert.equal(v[0].ID, 'BBBBBBBBBBB');
  assert.equal(v[1].タイトル, '古い動画 & テスト');
});

// ---------------------------------------------------------------- 入力チェック（一時フォルダで）
function withProject(files, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kpop-test-'));
  try {
    fs.mkdirSync(path.join(dir, 'data', 'groups'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'guides'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'data', 'site.jsonc'), '{ "サイト名": "テスト" }');
    for (const [rel, body] of Object.entries(files)) fs.writeFileSync(path.join(dir, rel), body);
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const goodGroup = (over = {}) =>
  JSON.stringify({
    表示名: 'テスト組',
    よみがな: 'てすとぐみ',
    公演: [
      {
        公演名: 'テスト公演',
        公演日: ['2030-05-01'],
        会場: 'テスト会場',
        申込: [{ 種別: '一般発売', 受付名: '一般', 開始日時: '2030-03-01 10:00', 締切日時: '2030-03-10 23:59', 出典URL: 'https://example.com/a', 確認日: '2026-11-27' }],
      },
    ],
    ...over,
  });

test('入力チェック: 正しいデータはエラーなし', () => {
  withProject({ 'data/groups/test-group.jsonc': goodGroup() }, (dir) => {
    const p = loadProject(dir);
    assert.deepEqual(p.problems.errors, []);
    assert.equal(p.groups.length, 1);
    assert.equal(p.groups[0].events[0].tickets[0].uid.startsWith('test-group-'), true);
  });
});

test('入力チェック: 本物のデータで出典・確認日が空ならエラー', () => {
  const bad = JSON.parse(goodGroup());
  bad.公演[0].申込[0].出典URL = 'ここに入力';
  delete bad.公演[0].申込[0].確認日;
  withProject({ 'data/groups/test-group.jsonc': JSON.stringify(bad) }, (dir) => {
    const e = loadProject(dir).problems.errors.join('\n');
    assert.match(e, /出典URL/);
    assert.match(e, /確認日/);
  });
});

test('入力チェック: 日付の間違い・種別の間違い・IDの間違いを見つける', () => {
  const bad = JSON.parse(goodGroup());
  bad.公演[0].申込[0].締切日時 = '2030-02-01 10:00'; // 開始より前
  bad.公演[0].申込[0].種別 = '先行販売';
  bad.公演[0].公演日 = ['2030/05/01'];
  withProject({ 'data/groups/test-group.jsonc': JSON.stringify(bad), 'data/groups/Bad_ID.jsonc': goodGroup() }, (dir) => {
    const e = loadProject(dir).problems.errors.join('\n');
    assert.match(e, /開始日時」より前/);
    assert.match(e, /「種別」は次のどれか/);
    assert.match(e, /「公演日」/);
    assert.match(e, /Bad_ID/);
  });
});

test('入力チェック: 売買・譲渡の言葉は止める', () => {
  const bad = JSON.parse(goodGroup());
  bad.公演[0].申込[0].受付名 = '公式リセール受付';
  withProject({ 'data/groups/test-group.jsonc': JSON.stringify(bad) }, (dir) => {
    assert.match(loadProject(dir).problems.errors.join('\n'), /売買・譲渡・リセール/);
  });
});

test('入力チェック: 書き間違えた項目名は知らせる', () => {
  const bad = JSON.parse(goodGroup());
  bad.表示名前 = 'x';
  withProject({ 'data/groups/test-group.jsonc': JSON.stringify(bad) }, (dir) => {
    assert.match(loadProject(dir).problems.warnings.join('\n'), /表示名前/);
  });
});

test('入力チェック: YouTubeチャンネルIDの形が違えばエラー、空欄ならOK', () => {
  withProject({ 'data/groups/a.jsonc': goodGroup({ YouTubeチャンネルID: 'abc' }), 'data/groups/b.jsonc': goodGroup({ YouTubeチャンネルID: 'ここに入力' }) }, (dir) => {
    const p = loadProject(dir);
    assert.equal(p.problems.errors.filter((m) => /YouTubeチャンネルID/.test(m)).length, 1);
  });
});

// ---------------------------------------------------------------- 実際のビルドとリンク確認
test('ビルド: 全ページができ、内部リンクが切れていない', () => {
  execFileSync('node', ['src/build.mjs'], { cwd: ROOT, env: { ...process.env, SITE_URL: 'https://example.github.io/kpop-site' }, stdio: 'pipe' });
  const dist = path.join(ROOT, 'dist');
  const htmls = [];
  const walk = (d) => {
    for (const f of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, f.name);
      if (f.isDirectory()) walk(p);
      else if (f.name.endsWith('.html')) htmls.push(p);
    }
  };
  walk(dist);
  assert.ok(htmls.length >= 8);
  const broken = [];
  for (const file of htmls) {
    if (file.endsWith('404.html')) continue;
    const html = fs.readFileSync(file, 'utf8');
    for (const m of html.matchAll(/(?:href|src|data-webcal|data-abs|data-copy-abs)="([^"#]+)"/g)) {
      const link = m[1];
      if (/^(https?:|mailto:|data:|webcal:)/.test(link)) continue;
      let target = path.resolve(path.dirname(file), link);
      if (fs.existsSync(target) && fs.statSync(target).isDirectory()) target = path.join(target, 'index.html');
      if (!fs.existsSync(target)) broken.push(`${path.relative(dist, file)} → ${link}`);
    }
    // 必須の表示: 注意書き・最終更新日・出典
    assert.match(html, /必ず公式で最終確認してください/, file);
    assert.match(html, /最終更新日/, file);
    assert.match(html, /出典/, file);
    assert.match(html, /<title>[^<]+<\/title>/, file);
    assert.match(html, /<meta name="description" content="[^"]+">/, file);
  }
  assert.deepEqual(broken, []);
  const sitemap = fs.readFileSync(path.join(dist, 'sitemap.xml'), 'utf8');
  assert.match(sitemap, /<loc>https:\/\/example\.github\.io\/kpop-site\/<\/loc>/);
  assert.ok(!sitemap.includes('sample-group'), 'サンプルのページはsitemapに入れない');
  assert.match(fs.readFileSync(path.join(dist, 'robots.txt'), 'utf8'), /Sitemap: https:\/\/example\.github\.io\/kpop-site\/sitemap\.xml/);
  // 実際のデータに合わせて確認する（データが変わっても壊れないように）
  const proj = loadProject(ROOT);
  const shown = proj.groups.filter((g) => !g.sample);
  const top = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
  if (shown.length === 0) {
    assert.match(top, /name="robots" content="noindex"/); // サンプルだけのあいだは検索に載せない
  } else {
    assert.doesNotMatch(top, /name="robots" content="noindex"/); // 本物のデータがあれば検索に載せる
    for (const g of shown) assert.ok(sitemap.includes(`/groups/${g.id}/`), `${g.id} のページがsitemapにある`);
  }
});
