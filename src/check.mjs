// 入力チェック: npm run check
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadProject, summarize } from './lib/data.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function printProblems(problems, { showNotes = true } = {}) {
  const line = (mark, list) => list.forEach((m) => console.log(`${mark} ${m}`));
  if (problems.errors.length) {
    console.log('\n【直してください】');
    line('✖', problems.errors);
  }
  if (problems.warnings.length) {
    console.log('\n【確認してください（公開は止まりません）】');
    line('△', problems.warnings);
  }
  if (showNotes && problems.notes.length) {
    const max = 12;
    console.log('\n【未入力のお知らせ（空欄でも動きます）】');
    line('・', problems.notes.slice(0, max));
    if (problems.notes.length > max) console.log(`・ ほか ${problems.notes.length - max} 件`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const project = loadProject(ROOT);
  const s = summarize(project);
  console.log(`グループ ${s.groups} 件 / 公演 ${s.events} 件 / 申込 ${s.tickets} 件 / ガイド ${project.guides.length} 件`);
  printProblems(project.problems);
  if (project.problems.errors.length) {
    console.log(`\n結果: エラーが ${project.problems.errors.length} 件あります。上の内容を直してから、もう一度 npm run check を実行してください。`);
    process.exit(1);
  }
  console.log('\n結果: OK（エラーはありません）');
}
