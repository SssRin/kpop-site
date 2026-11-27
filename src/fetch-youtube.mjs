// YouTubeの新着を取得して data/youtube/グループID.json に保存する。
// GitHub Actions から定期的に動きます。手元で試すときは: npm run youtube
//
// ・チャンネルIDが空欄のグループは何もしません
// ・取得に失敗したグループは、前回のデータをそのまま残します（サイトは止まりません）
// ・動画に変化がなければファイルを書き換えません（無駄な更新記録を作らない）

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadProject } from './lib/data.mjs';
import { fetchChannelVideos } from './lib/youtube.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = path.join(ROOT, 'data', 'youtube');

const project = loadProject(ROOT);
const targets = project.groups.filter((g) => g.channelId);

fs.mkdirSync(OUT_DIR, { recursive: true });
if (targets.length === 0) {
  console.log('YouTubeチャンネルIDが入っているグループはありません。何もしません。');
  process.exit(0);
}

let changed = 0;
let failed = 0;
for (const g of targets) {
  const file = path.join(OUT_DIR, `${g.id}.json`);
  try {
    const videos = await fetchChannelVideos(g.channelId);
    let before = [];
    try {
      before = JSON.parse(fs.readFileSync(file, 'utf8'))['動画'] ?? [];
    } catch {
      /* 初回はファイルがない */
    }
    if (JSON.stringify(before) === JSON.stringify(videos)) {
      console.log(`変化なし: ${g.id}（${videos.length}件）`);
    } else {
      const body = {
        説明: 'このファイルは自動で作られます。手で編集しないでください。',
        チャンネルID: g.channelId,
        取得日時: new Date().toISOString(),
        動画: videos,
      };
      fs.writeFileSync(file, JSON.stringify(body, null, 2) + '\n', 'utf8');
      console.log(`更新: ${g.id}（${videos.length}件）`);
      changed++;
    }
  } catch (e) {
    failed++;
    console.warn(`取得できませんでした: ${g.id}（${e.message}）。チャンネルIDが正しいか確認してください。前回のデータは残します。`);
  }
  await new Promise((r) => setTimeout(r, 500)); // 続けて取りすぎない
}
console.log(`完了: 更新 ${changed} 件 / 失敗 ${failed} 件 / 対象 ${targets.length} 件`);
