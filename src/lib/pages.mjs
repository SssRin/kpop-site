// HTMLページを作る。すべて静的なHTML（サーバー不要）。
// リンクは「相対パス」で書くので、どこに公開しても動きます。

import { esc, fmtDate, fmtDateTime, isoJst, remainText, statusAt, STATUS_LABEL, startOfJstDay, maxYmd, parseJstDate, ymd } from './util.mjs';
import { mdToHtml } from './markdown.mjs';
import { buildIcs, ticketToEvent } from './ics.mjs';

const NAV = [
  ['トップ', ''],
  ['グループ', 'groups/'],
  ['カレンダー', 'calendar/'],
  ['ガイド', 'guides/'],
];

const FAVICON =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='7' fill='%236d28d9'/%3E%3Cpath d='M9 17l5 5 9-11' stroke='white' stroke-width='3' fill='none' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E";

function prefixOf(pagePath) {
  const depth = pagePath.split('/').filter(Boolean).length;
  return depth === 0 ? './' : '../'.repeat(depth);
}

const extLink = (url, label) => `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${label}</a>`;

// ---------------------------------------------------------------------------
// 共通部品

function layout(ctx, o) {
  const { site, siteUrl, noindexAll } = ctx;
  const pfx = o.rootRelative ? './' : prefixOf(o.path);
  const desc = o.description || site.description;
  const noindex = noindexAll || o.noindex;
  const canonical = siteUrl && !noindex && !o.rootRelative ? `${siteUrl}${o.path}` : null;
  const nav = NAV.map(([label, p]) => `<a href="${pfx}${p}"${o.active === p ? ' aria-current="page"' : ''}>${label}</a>`).join('');
  return `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(o.title)}</title>
<meta name="description" content="${esc(desc)}">
${noindex ? '<meta name="robots" content="noindex">\n' : ''}${canonical ? `<link rel="canonical" href="${esc(canonical)}">\n` : ''}<meta property="og:type" content="website">
<meta property="og:locale" content="ja_JP">
<meta property="og:site_name" content="${esc(site.name)}">
<meta property="og:title" content="${esc(o.title)}">
<meta property="og:description" content="${esc(desc)}">
${canonical ? `<meta property="og:url" content="${esc(canonical)}">\n` : ''}<meta name="twitter:card" content="summary">
<meta name="theme-color" content="#6d28d9">
${o.rootRelative && siteUrl ? `<base href="${esc(siteUrl)}">\n` : ''}<link rel="icon" href="${FAVICON}">
<link rel="stylesheet" href="${pfx}style.css">
<script>document.documentElement.className='js'</script>
<script src="${pfx}app.js" defer></script>
</head>
<body>
<a class="skip" href="#main">本文へ移動</a>
<header class="site-header">
  <div class="wrap">
    <a class="brand" href="${pfx}">${esc(site.name)}</a>
    <nav aria-label="メニュー">${nav}</nav>
  </div>
</header>
<main id="main" class="wrap">
${o.body}
</main>
<footer class="site-footer">
  <div class="wrap">
    <p class="notice"><strong>必ず公式で最終確認してください。</strong>日程や申込方法は変更されることがあります。</p>
    <p>このサイトは、アーティスト・所属会社・主催者とは関係のない、非公式の情報サイトです。チケットの売買・譲渡の情報は載せません。</p>
    <p class="small">サイトの更新: ${esc(ctx.buildDate)}</p>
  </div>
</footer>
</body>
</html>
`;
}

const notice = () =>
  `<p class="notice"><strong>必ず公式で最終確認してください。</strong>このページは、申込期限を見逃さないための目安です。日程や申込方法は変更されることがあります。</p>`;

function sampleBanner(ctx) {
  if (!ctx.groups.some((g) => g.sample) && !ctx.guides.some((g) => g.sample)) return '';
  return `<p class="sample-banner"><strong>サンプル表示中。</strong>「サンプル」の印があるデータは、動作確認用の仮のもので、実際の情報ではありません。</p>`;
}

function sourceBox(ctx, { updated, html }) {
  const date = updated || ctx.buildDate;
  return `<section class="source-box" aria-label="出典と最終更新日">
  <h2>出典と最終更新日</h2>
  <p>最終更新日: <time datetime="${esc(date)}">${esc(date)}</time></p>
  ${html}
</section>`;
}

const sampleBadge = (on) => (on ? ' <span class="badge badge-sample">サンプル</span>' : '');

function typeClass(type) {
  return { ファンクラブ先行: 'fc', 公式先行: 'official', プレイガイド先行: 'guide', 一般発売: 'general', その他の公式受付: 'other' }[type] || 'other';
}

function ticketLinks(tk) {
  const apply = tk.applyUrl ? `<a class="btn" href="${esc(tk.applyUrl)}" target="_blank" rel="noopener noreferrer">公式の申込ページ</a>` : '';
  const src = tk.source ? extLink(tk.source, '出典（公式リンク）') : '出典（公式リンク）: 未入力';
  const chk = tk.checked ? `確認日: ${esc(tk.checked)}` : '確認日: 未入力';
  return `<p class="links">${apply}<span class="src">${src} ・ ${chk}</span></p>`;
}

function statusBadge(ctx, tk) {
  const st = statusAt(tk.startMs, tk.endMs, ctx.nowMs);
  return `<span class="status status-${st}">${STATUS_LABEL[st]}</span>`;
}

function remainBadge(ctx, tk) {
  const r = remainText(tk.endMs, ctx.nowMs);
  return `<span class="remain${r.urgent ? ' urgent' : ''}">${esc(r.text)}</span>`;
}

function period(ctx, tk) {
  return `受付期間: ${esc(fmtDateTime(tk.startMs, ctx.nowMs))} 〜 ${esc(fmtDateTime(tk.endMs, ctx.nowMs))}`;
}

function allTickets(ctx) {
  const list = [];
  for (const group of ctx.groups) for (const event of group.events) for (const ticket of event.tickets) list.push({ group, event, ticket });
  return list;
}

function lastChecked(items) {
  return maxYmd(items.map((t) => t.ticket?.checked ?? t.checked));
}

// ---------------------------------------------------------------------------
// トップページ

function deadlineItem(ctx, t) {
  const { group: g, event: ev, ticket: tk } = t;
  return `<li class="deadline" data-start="${isoJst(tk.startMs)}" data-end="${isoJst(tk.endMs)}" data-hide-closed>
  <p class="dl-head">${statusBadge(ctx, tk)}<span class="dl-time">締切 ${esc(fmtDateTime(tk.endMs, ctx.nowMs))}</span>${remainBadge(ctx, tk)}</p>
  <p class="dl-title"><a href="./groups/${g.id}/">${esc(g.name)}</a>${sampleBadge(g.sample)}</p>
  <p class="dl-sub">${esc(ev.name)}<br><span class="badge badge-${typeClass(tk.type)}">${esc(tk.type)}</span> ${tk.name !== tk.type ? esc(tk.name) : ''}</p>
  <p class="dl-period">${period(ctx, tk)}</p>
  ${ticketLinks(tk)}
</li>`;
}

function topPage(ctx) {
  const upcoming = allTickets(ctx)
    .filter((t) => t.ticket.endMs >= ctx.nowMs)
    .sort((a, b) => a.ticket.endMs - b.ticket.endMs || a.ticket.startMs - b.ticket.startMs || a.group.yomi.localeCompare(b.group.yomi, 'ja'));
  const first = upcoming.slice(0, ctx.site.topLimit);
  const rest = upcoming.slice(ctx.site.topLimit);
  const items = first.map((t) => deadlineItem(ctx, t)).join('\n');
  const more = rest.length
    ? `<details class="more"><summary>もっと見る（残り${rest.length}件）</summary><ol class="deadlines">${rest.map((t) => deadlineItem(ctx, t)).join('\n')}</ol></details>`
    : '';
  const list = upcoming.length
    ? `<ol class="deadlines">${items}</ol>${more}`
    : `<p class="empty">いま受付中・受付予定の申込は、まだ登録されていません。</p>`;
  const sources = ctx.groups.filter((g) => g.siteUrl).map((g) => `<li>${extLink(g.siteUrl, esc(g.name) + ' の公式サイト')}</li>`);
  const body = `<h1>チケット申込の締切が近い順</h1>
<p class="lead">日本で活動するK-POPグループのライブ・チケット申込（先行・一般）を、締切が近い順に並べています。</p>
${sampleBanner(ctx)}
${notice()}
${list}
${sourceBox(ctx, {
  updated: lastChecked(allTickets(ctx)),
  html: `<p>各申込のカードに「出典（公式リンク）」と「確認日」を載せています。申込は、必ず公式ページから行ってください。</p>${sources.length ? `<ul class="plain">${sources.join('')}</ul>` : ''}`,
})}`;
  return layout(ctx, {
    path: '',
    active: '',
    title: `${ctx.site.name}｜チケット申込の締切が近い順`,
    description: ctx.site.description,
    body,
  });
}

// ---------------------------------------------------------------------------
// グループ一覧

function nextDeadline(ctx, g) {
  const list = g.events.flatMap((e) => e.tickets).filter((t) => t.endMs >= ctx.nowMs).sort((a, b) => a.endMs - b.endMs);
  return list[0] || null;
}

function groupsIndex(ctx) {
  const items = ctx.groups
    .map((g) => {
      const nx = nextDeadline(ctx, g);
      return `<li class="group-item" data-search="${esc((g.name + ' ' + g.yomi).toLowerCase())}">
  <a class="group-link" href="./${g.id}/"><span class="group-name">${esc(g.name)}${sampleBadge(g.sample)}</span>
  <span class="group-next">${nx ? `次の締切: ${esc(fmtDateTime(nx.endMs, ctx.nowMs))}` : '受付予定の申込はありません'}</span></a>
</li>`;
    })
    .join('\n');
  const body = `<h1>グループ一覧</h1>
<p class="lead">全${ctx.groups.length}グループ。名前（よみがな順）から探せます。</p>
${sampleBanner(ctx)}
<div class="search js-only"><label for="group-search">グループ名で探す</label><input id="group-search" type="search" placeholder="例: さんぷる" autocomplete="off"></div>
<ul class="group-list" id="group-list">
${items || '<li class="empty">まだグループが登録されていません。</li>'}
</ul>
<p id="group-empty" class="empty" hidden>見つかりませんでした。</p>
${sourceBox(ctx, {
  updated: lastChecked(allTickets(ctx)),
  html: `<p>出典: 各グループのページに、公式リンクと確認日を載せています。</p>`,
})}`;
  return layout(ctx, {
    path: 'groups/',
    active: 'groups/',
    title: `グループ一覧｜${ctx.site.name}`,
    description: 'ライブ・チケットの申込期限をまとめているK-POPグループの一覧です。',
    body,
  });
}

// ---------------------------------------------------------------------------
// グループ詳細

function eventCard(ctx, g, ev) {
  const dates = ev.dateStrs.map((s) => fmtDate(parseJstDate(s), ctx.nowMs)).join('・');
  const tickets = ev.tickets.length
    ? `<ul class="tickets">${ev.tickets
        .map(
          (tk) => `<li class="ticket" data-start="${isoJst(tk.startMs)}" data-end="${isoJst(tk.endMs)}">
    <p class="tk-head"><span class="badge badge-${typeClass(tk.type)}">${esc(tk.type)}</span>${tk.name !== tk.type ? ` <strong>${esc(tk.name)}</strong>` : ''}</p>
    <p class="tk-period">${statusBadge(ctx, tk)} ${period(ctx, tk)} ${remainBadge(ctx, tk)}</p>
    ${ticketLinks(tk)}
  </li>`
        )
        .join('\n')}</ul>`
    : '<p class="empty">申込の情報は、まだ登録されていません。</p>';
  return `<article class="event">
  <h3>${esc(ev.name)}</h3>
  <p class="ev-meta">公演日: ${esc(dates)}<br>会場: ${esc(ev.venue || '未入力')}${ev.url ? `<br>${extLink(ev.url, '公演の公式ページ')}` : ''}</p>
  ${tickets}
</article>`;
}

function youtubeSection(ctx, g) {
  if (!g.channelId && !g.videos.length) {
    return g.sample
      ? `<section class="yt-section"><h2>公式YouTubeの新着</h2><p class="empty">サンプルです。チャンネルIDを入れると、ここに新着動画が出ます。</p></section>`
      : '';
  }
  const channelLink = g.channelId ? `<p class="small">${extLink(`https://www.youtube.com/channel/${g.channelId}`, '公式YouTubeチャンネルを開く')}</p>` : '';
  if (!g.videos.length) {
    return `<section class="yt-section"><h2>公式YouTubeの新着</h2><p class="empty">まだ取得できていません。自動取得は6時間ごとに行われます。</p>${channelLink}</section>`;
  }
  const cards = g.videos
    .slice(0, 3)
    .map((v) => {
      const t = Date.parse(v.published);
      const date = Number.isNaN(t) ? '' : `公開: ${fmtDate(t, ctx.nowMs)}`;
      return `<li class="yt-item">
  <p class="yt-title">${esc(v.title)}</p>
  <div class="yt" data-id="${esc(v.id)}" data-title="${esc(v.title)}"><button type="button" class="yt-play js-only">▶ ここで再生する</button></div>
  <p class="small">${date}${date ? ' ・ ' : ''}${extLink(`https://www.youtube.com/watch?v=${v.id}`, 'YouTubeで開く')}</p>
</li>`;
    })
    .join('\n');
  const fetched = g.videosFetchedAt ? ymd(Date.parse(g.videosFetchedAt)) : null;
  return `<section class="yt-section"><h2>公式YouTubeの新着</h2>
<ul class="yt-list">${cards}</ul>
${channelLink}${fetched ? `<p class="small">取得日: ${esc(fetched)}（公式チャンネルのRSSから自動取得）</p>` : ''}
</section>`;
}

function calButtons(ctx, pfx, name) {
  return `<div class="cal-actions">
  <a class="btn js-only" data-webcal="${pfx}calendar/${name}.ics" href="${pfx}calendar/${name}.ics">カレンダーに登録（自動で更新）</a>
  <a class="btn btn-sub" href="${pfx}calendar/${name}.ics" download>ファイルを保存（1回だけ登録）</a>
</div>`;
}

function groupPage(ctx, g) {
  const today = startOfJstDay(ctx.nowMs);
  const isCurrent = (e) => (e.dateMs.length ? e.dateMs[e.dateMs.length - 1] >= today : true) || e.tickets.some((t) => t.endMs >= ctx.nowMs);
  const events = [...g.events].sort((a, b) => (a.dateMs[0] ?? 0) - (b.dateMs[0] ?? 0));
  const current = events.filter(isCurrent);
  const past = events.filter((e) => !isCurrent(e)).reverse();
  const tickets = g.events.flatMap((e) => e.tickets);

  const eventsHtml = current.length ? current.map((e) => eventCard(ctx, g, e)).join('\n') : '<p class="empty">これからの公演は、まだ登録されていません。</p>';
  const pastHtml = past.length
    ? `<details class="more"><summary>終了した公演（${past.length}件）</summary>${past.map((e) => eventCard(ctx, g, e)).join('\n')}</details>`
    : '';
  const sourceLinks = [
    ...(g.siteUrl ? [`<li>${extLink(g.siteUrl, '公式サイト')}</li>`] : []),
    ...[...new Set(tickets.map((t) => t.source).filter(Boolean))].map((u) => `<li>${extLink(u, esc(u))}</li>`),
  ];
  const body = `<p class="crumb"><a href="../">グループ一覧</a></p>
<h1>${esc(g.name)}${sampleBadge(g.sample)}</h1>
${g.sample ? '<p class="sample-banner"><strong>これはサンプルです。</strong>実在の情報ではありません。</p>' : ''}
${g.siteUrl ? `<p>${extLink(g.siteUrl, '公式サイトを開く')}</p>` : ''}
${notice()}
<section class="cal-box"><h2>このグループの締切をカレンダーに登録</h2>
<p>申込の締切が、前日と1時間前に通知されます（アプリによっては通知の設定が必要です）。</p>
${calButtons(ctx, '../../', g.id)}
<p class="small"><a href="../../calendar/">登録のしかたを見る</a></p></section>
<section><h2>公演と申込期間</h2>
${eventsHtml}
${pastHtml}
</section>
${youtubeSection(ctx, g)}
${sourceBox(ctx, {
  updated: maxYmd(tickets.map((t) => t.checked)),
  html: sourceLinks.length
    ? `<p>出典（公式リンク）:</p><ul class="plain">${sourceLinks.join('')}</ul>`
    : '<p>出典（公式リンク）: まだ入力されていません。</p>',
})}`;
  return layout(ctx, {
    path: `groups/${g.id}/`,
    active: 'groups/',
    title: `${g.name}のチケット申込期限・公演日程｜${ctx.site.name}`,
    description: `${g.name}のライブ・チケットの申込期限、公演日・会場、公式リンクをまとめています。締切をカレンダーに登録できます。`,
    noindex: g.sample,
    body,
  });
}

// ---------------------------------------------------------------------------
// カレンダーの案内ページ

function calendarPage(ctx) {
  const rows = ctx.groups
    .map(
      (g) => `<li class="cal-row"><span class="cal-name">${esc(g.name)}${sampleBadge(g.sample)}</span>
  <span class="cal-links"><a class="js-only" data-webcal="../calendar/${g.id}.ics" href="../calendar/${g.id}.ics">登録</a> <a href="../calendar/${g.id}.ics" download>ファイル</a></span></li>`
    )
    .join('\n');
  const body = `<h1>申込期限をカレンダーに登録</h1>
<p class="lead">申込の締切を、スマホやパソコンのカレンダーに入れられます。前日と1時間前に通知する設定です。時間は日本時間です。</p>
${sampleBanner(ctx)}
${notice()}
<section class="cal-box"><h2>すべてのグループ</h2>
${calButtons(ctx, '../', 'all')}
<div class="copy-row js-only"><code data-abs="../calendar/all.ics"></code><button type="button" class="btn btn-sub" data-copy-abs="../calendar/all.ics">URLをコピー</button></div>
</section>
<section><h2>登録のしかた</h2>
<h3>iPhone / Mac</h3>
<ol><li>「カレンダーに登録（自動で更新）」を押します。</li><li>「購読」を押して、完了します。</li></ol>
<h3>Googleカレンダー（Android など）</h3>
<ol><li>上の「URLをコピー」を押します。</li><li>パソコンのブラウザで Googleカレンダー を開きます。</li><li>左の「他のカレンダー」の「＋」から「URLで追加」を選び、コピーしたURLを貼り付けます。</li></ol>
<p class="small">スマホのGoogleカレンダーのアプリからは、URLでの追加ができません。パソコンで追加すると、スマホにも出ます。</p>
<h3>「ファイルを保存」を使うとき</h3>
<p>保存したファイルを、カレンダーアプリで開くと登録できます。この方法は1回だけの登録なので、あとから日程が変わっても自動では直りません。</p>
<h3>通知について</h3>
<p>通知は「前日」と「1時間前」を入れています。ただし、アプリによっては、ファイルの中の通知設定が使われないことがあります（特にGoogleカレンダー）。その場合は、アプリ側のカレンダーの設定で、通知を追加してください。</p>
</section>
<section><h2>グループごとのカレンダー</h2>
<ul class="cal-list">${rows || '<li class="empty">まだグループが登録されていません。</li>'}</ul>
</section>
${sourceBox(ctx, {
  updated: lastChecked(allTickets(ctx)),
  html: `<p>出典: 各予定の説明欄に、公式の申込ページと出典（公式リンク）を入れています。</p>`,
})}`;
  return layout(ctx, {
    path: 'calendar/',
    active: 'calendar/',
    title: `申込期限をカレンダーに登録｜${ctx.site.name}`,
    description: 'チケットの申込期限を、スマホのカレンダーに登録して通知を受け取れます。全体用とグループ別があります。',
    body,
  });
}

// ---------------------------------------------------------------------------
// ガイド

function guidesIndex(ctx) {
  const items = ctx.guides
    .map(
      (g) => `<li class="guide-item"><a href="./${g.id}/"><span class="guide-title">${esc(g.title)}${sampleBadge(g.sample)}</span></a>
  ${g.description ? `<p>${esc(g.description)}</p>` : ''}
  <p class="small">更新日: ${esc(g.updated || ctx.buildDate)}</p></li>`
    )
    .join('\n');
  const sources = [...new Set(ctx.guides.flatMap((g) => g.sources))];
  const body = `<h1>買い方ガイド</h1>
<p class="lead">チケットの申込の流れや、気をつけたいことをまとめます。</p>
${sampleBanner(ctx)}
${notice()}
<ul class="guide-list">${items || '<li class="empty">まだ記事がありません。</li>'}</ul>
${sourceBox(ctx, {
  updated: maxYmd(ctx.guides.map((g) => g.updated)),
  html: sources.length ? `<p>出典（公式リンク）:</p><ul class="plain">${sources.map((u) => `<li>${extLink(u, esc(u))}</li>`).join('')}</ul>` : '<p>出典: 各記事のページに、公式リンクを載せています。</p>',
})}`;
  return layout(ctx, {
    path: 'guides/',
    active: 'guides/',
    title: `買い方ガイド一覧｜${ctx.site.name}`,
    description: 'ライブ・チケットの申込の流れや注意点をまとめたガイドの一覧です。',
    body,
  });
}

function guidePage(ctx, g) {
  const body = `<p class="crumb"><a href="../">買い方ガイド</a></p>
<h1>${esc(g.title)}${sampleBadge(g.sample)}</h1>
<p class="small">更新日: ${esc(g.updated || ctx.buildDate)}</p>
${g.sample ? '<p class="sample-banner"><strong>これはサンプル記事です。</strong>実際の情報ではありません。</p>' : ''}
${notice()}
<div class="prose">
${mdToHtml(g.body)}
</div>
${sourceBox(ctx, {
  updated: g.updated,
  html: g.sources.length ? `<p>出典（公式リンク）:</p><ul class="plain">${g.sources.map((u) => `<li>${extLink(u, esc(u))}</li>`).join('')}</ul>` : '<p>出典（公式リンク）: まだ入力されていません。</p>',
})}`;
  return layout(ctx, {
    path: `guides/${g.id}/`,
    active: 'guides/',
    title: `${g.title}｜${ctx.site.name}`,
    description: g.description || `${g.title}（${ctx.site.name}）`,
    noindex: g.sample,
    body,
  });
}

function notFoundPage(ctx) {
  return layout(ctx, {
    path: '404.html',
    rootRelative: true,
    noindex: true,
    title: `ページが見つかりません｜${ctx.site.name}`,
    description: 'ページが見つかりません。',
    body: `<h1>ページが見つかりません</h1><p>URLが変わったか、ページがなくなった可能性があります。</p><p><a class="btn" href="./">トップページへ</a></p>`,
  });
}

// ---------------------------------------------------------------------------
// 検索エンジン向け・カレンダー

function sitemap(ctx) {
  if (!ctx.siteUrl) return null;
  const urls = [
    { p: '', d: lastChecked(allTickets(ctx)) },
    { p: 'groups/', d: lastChecked(allTickets(ctx)) },
    ...ctx.groups.filter((g) => !g.sample).map((g) => ({ p: `groups/${g.id}/`, d: maxYmd(g.events.flatMap((e) => e.tickets.map((t) => t.checked))) })),
    { p: 'calendar/', d: null },
    { p: 'guides/', d: maxYmd(ctx.guides.map((g) => g.updated)) },
    ...ctx.guides.filter((g) => !g.sample).map((g) => ({ p: `guides/${g.id}/`, d: g.updated })),
  ];
  const items = urls
    .map((u) => `  <url>\n    <loc>${esc(ctx.siteUrl + u.p)}</loc>${u.d ? `\n    <lastmod>${u.d}</lastmod>` : ''}\n  </url>`)
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${items}\n</urlset>\n`;
}

function robots(ctx) {
  return `User-agent: *\nAllow: /\n${ctx.siteUrl ? `\nSitemap: ${ctx.siteUrl}sitemap.xml\n` : ''}`;
}

function calendars(ctx) {
  const out = new Map();
  const horizon = ctx.nowMs - 30 * 86400000; // 過去30日ぶんまで残す
  const toEvents = (groups) =>
    groups.flatMap((g) =>
      g.events.flatMap((e) => e.tickets.filter((t) => t.endMs >= horizon).map((t) => ticketToEvent(g, e, t, ctx.nowMs)))
    );
  const desc = '申込の締切を日本時間で入れています。必ず公式サイトで最終確認してください。';
  out.set(
    'calendar/all.ics',
    buildIcs({ name: `${ctx.site.name} すべて`, description: desc, events: toEvents(ctx.groups), nowMs: ctx.nowMs })
  );
  for (const g of ctx.groups) {
    out.set(
      `calendar/${g.id}.ics`,
      buildIcs({ name: `${g.name} 申込締切`, description: desc, events: toEvents([g]), nowMs: ctx.nowMs })
    );
  }
  return out;
}

// ---------------------------------------------------------------------------

/** すべてのページを作って { 出力パス → 中身 } で返す */
export function renderSite(ctx) {
  const files = new Map();
  files.set('index.html', topPage(ctx));
  files.set('groups/index.html', groupsIndex(ctx));
  for (const g of ctx.groups) files.set(`groups/${g.id}/index.html`, groupPage(ctx, g));
  files.set('calendar/index.html', calendarPage(ctx));
  files.set('guides/index.html', guidesIndex(ctx));
  for (const g of ctx.guides) files.set(`guides/${g.id}/index.html`, guidePage(ctx, g));
  files.set('404.html', notFoundPage(ctx));
  for (const [k, v] of calendars(ctx)) files.set(k, v);
  const sm = sitemap(ctx);
  if (sm) files.set('sitemap.xml', sm);
  files.set('robots.txt', robots(ctx));
  files.set('.nojekyll', '');
  return files;
}
