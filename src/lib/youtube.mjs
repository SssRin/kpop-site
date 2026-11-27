// YouTubeの公式チャンネルのRSS（新着一覧）を読む。
// APIキーは不要・無料です。

export const CHANNEL_ID_PATTERN = /^UC[A-Za-z0-9_-]{22}$/;
export const VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;

export function feedUrl(channelId) {
  return `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`;
}

function decodeXml(s) {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, '&')
    .trim();
}

function tag(block, name) {
  const m = block.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`));
  return m ? decodeXml(m[1]) : '';
}

/** RSS(XML)の文字列 → 動画の一覧（新しい順） */
export function parseFeed(xml, limit = 6) {
  const videos = [];
  for (const m of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
    const block = m[1];
    const id = tag(block, 'yt:videoId');
    const title = tag(block, 'title');
    const published = tag(block, 'published');
    if (!VIDEO_ID_PATTERN.test(id) || !title) continue;
    videos.push({ ID: id, タイトル: title, 公開日時: published });
  }
  videos.sort((a, b) => (a.公開日時 < b.公開日時 ? 1 : a.公開日時 > b.公開日時 ? -1 : 0));
  return videos.slice(0, limit);
}

/** チャンネルのRSSを取得する（失敗したら例外） */
export async function fetchChannelVideos(channelId, fetchImpl = fetch) {
  const res = await fetchImpl(feedUrl(channelId), {
    headers: { 'user-agent': 'kpop-site-bot (fan info site; contact via repository)' },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const xml = await res.text();
  return parseFeed(xml);
}
