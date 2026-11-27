// コメント付きJSON(.jsonc)の読み込み。
// ・「//」と「/* */」のコメントを無視する
// ・最後の項目のあとのカンマ(,)を許す
// ・ミスがあるときは、日本語で「何行目あたりか」を教える

export class DataError extends Error {}

const FULLWIDTH_HINTS = {
  '“': '全角の引用符「“」',
  '”': '全角の引用符「”」',
  '＂': '全角の引用符「＂」',
  '‘': '全角の引用符「‘」',
  '’': '全角の引用符「’」',
  '，': '全角のカンマ「，」',
  '、': '全角の読点「、」',
  '：': '全角のコロン「：」',
  '［': '全角のカッコ「［」',
  '］': '全角のカッコ「］」',
  '｛': '全角のカッコ「｛」',
  '｝': '全角のカッコ「｝」',
};

/**
 * コメントと余分なカンマを取り除く。
 * 取り除いた部分は空白に置き換えるので、行番号と文字位置は元のまま。
 */
export function stripJsonc(text) {
  const out = [];
  const suspects = []; // 全角記号の見つかった場所
  let i = 0;
  let inString = false;
  let line = 1;
  let col = 0;

  const push = (ch) => {
    out.push(ch);
    if (ch === '\n') {
      line++;
      col = 0;
    } else {
      col++;
    }
  };

  while (i < text.length) {
    const ch = text[i];
    const next = text[i + 1];

    if (inString) {
      push(ch);
      if (ch === '\\' && i + 1 < text.length) {
        push(text[i + 1]);
        i += 2;
        continue;
      }
      if (ch === '"') inString = false;
      if (ch === '\n') inString = false; // 閉じ忘れの文字列は行末で打ち切る
      i++;
      continue;
    }

    if (ch === '"') {
      inString = true;
      push(ch);
      i++;
      continue;
    }
    if (ch === '/' && next === '/') {
      while (i < text.length && text[i] !== '\n') {
        out.push(' ');
        col++;
        i++;
      }
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      out.push(' ', ' ');
      col += 2;
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) {
        if (text[i] === '\n') push('\n');
        else {
          out.push(' ');
          col++;
        }
        i++;
      }
      if (i < text.length) {
        out.push(' ', ' ');
        col += 2;
        i += 2;
      }
      continue;
    }
    if (FULLWIDTH_HINTS[ch]) suspects.push({ line, col: col + 1, ch });

    if (ch === '}' || ch === ']') {
      // 直前の（空白でない）文字が , なら取り除く
      for (let k = out.length - 1; k >= 0; k--) {
        if (/\s/.test(out[k])) continue;
        if (out[k] === ',') out[k] = ' ';
        break;
      }
    }
    push(ch);
    i++;
  }
  return { text: out.join(''), suspects };
}

function lineOf(text, position) {
  let line = 1;
  for (let i = 0; i < position && i < text.length; i++) if (text[i] === '\n') line++;
  return line;
}

/**
 * コメント付きJSONを読み込む。
 * @param {string} text ファイルの中身
 * @param {string} label エラーに出すファイル名
 */
export function parseJsonc(text, label) {
  const clean = text.replace(/^﻿/, '');
  const { text: stripped, suspects } = stripJsonc(clean);
  try {
    return JSON.parse(stripped);
  } catch (e) {
    const lines = clean.split('\n');
    const posMatch = /position (\d+)/.exec(String(e.message));
    let line = posMatch ? lineOf(stripped, Number(posMatch[1])) : null;
    let hint = 'カンマ(,)の付け忘れ・余分、引用符(")の閉じ忘れ、カッコの閉じ忘れがないか確認してください。';

    if (suspects.length > 0) {
      const s = suspects[0];
      line = s.line;
      hint = `${FULLWIDTH_HINTS[s.ch]}が使われています。半角に直してください（日本語入力を「半角英数」にして打ち直すと確実です）。`;
    } else if (/Unexpected end|end of JSON/i.test(e.message) || (posMatch && Number(posMatch[1]) >= stripped.trimEnd().length)) {
      hint = '最後が途中で終わっています。閉じカッコ( } や ] )が足りない可能性があります。';
      line = lines.length;
    } else if (/after property value|Expected ','/i.test(e.message)) {
      hint = 'この行、またはその前の行の最後に、カンマ(,)が足りない可能性があります。';
    } else if (/property name|double-quoted/i.test(e.message)) {
      hint = '項目名は半角の " で囲む必要があります。余分なカンマがないかも確認してください。';
    }
    const where = line ? `${line}行目あたり` : 'どこか';
    const shown = line && lines[line - 1] !== undefined ? `\n    該当行: ${lines[line - 1].trim().slice(0, 80)}` : '';
    throw new DataError(`${label} の${where}に書き方のミスがあります。\n    ${hint}${shown}`);
  }
}
