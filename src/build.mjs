// サイトを作る: npm run build  → dist/ フォルダに完成品ができます。
//
// 環境変数（ふだんは気にしなくてOK）:
//   SITE_URL   公開後のURL。GitHub Actions が自動で入れます
//   BUILD_NOW  動作確認用。「2099-01-09 12:00」のように書くと、その日時に作ったことになります

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadProject, summarize } from './lib/data.mjs';
import { renderSite } from './lib/pages.mjs';
import { printProblems } from './check.mjs';
import { parseJstDateTime, ymd, isFilled } from './lib/util.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');

const project = loadProject(ROOT);
printProblems(project.problems, { showNotes: false });
if (project.problems.errors.length) {
  console.error(`\nエラーが ${project.problems.errors.length} 件あるため、サイトは作りませんでした。上の内容を直してください。`);
  process.exit(1);
}

let nowMs = Date.now();
if (process.env.BUILD_NOW) {
  const t = parseJstDateTime(process.env.BUILD_NOW);
  if (t === null) {
    console.error('BUILD_NOW は「2099-01-09 12:00」の形で書いてください。');
    process.exit(1);
  }
  nowMs = t;
}

const { site, groups, guides } = project;
const envUrl = process.env.SITE_URL && isFilled(process.env.SITE_URL) ? process.env.SITE_URL.replace(/\/*$/, '/') : null;
const siteUrl = site.url || envUrl; // 設定ファイルの「公開URL」が優先
const noindexAll = groups.length === 0 || groups.every((g) => g.sample);

const ctx = { site, groups, guides, nowMs, siteUrl, noindexAll, buildDate: ymd(nowMs) };
const files = renderSite(ctx);

fs.rmSync(DIST, { recursive: true, force: true });
for (const [rel, content] of files) {
  const out = path.join(DIST, ...rel.split('/'));
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, content, 'utf8');
}
// 画面の見た目と動きのファイルをコピー
for (const f of fs.readdirSync(path.join(ROOT, 'public'))) {
  fs.copyFileSync(path.join(ROOT, 'public', f), path.join(DIST, f));
}

const s = summarize(project);
console.log(`\nサイトを作りました → dist/（ページ ${[...files.keys()].filter((k) => k.endsWith('.html')).length} 枚、カレンダー ${[...files.keys()].filter((k) => k.endsWith('.ics')).length} 個）`);
console.log(`グループ ${s.groups} 件 / 公演 ${s.events} 件 / 申込 ${s.tickets} 件 / ガイド ${guides.length} 件`);
if (noindexAll) console.log('メモ: サンプルだけのあいだは、検索に載らない設定（noindex）になっています。本物のデータを入れると自動で解除されます。');
if (!siteUrl) console.log('メモ: 公開URLが分からないため、sitemap.xml は作っていません（公開時は自動で作られます）。');
