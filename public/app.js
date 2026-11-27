/* ちいさな動き。JavaScriptが使えなくてもページは読めます。 */
(function () {
  'use strict';
  var LABEL = { before: '受付前', open: '受付中', closed: '受付終了' };

  // 1. 受付の状態と「あと◯日」を、いまの時刻で更新する（サイトを作り直さなくても正しく出る）
  function remain(end, now) {
    var diff = end - now;
    if (diff < 0 || diff > 30 * 86400000) return { text: '', urgent: false };
    var days = Math.floor(diff / 86400000);
    if (days >= 1) return { text: 'あと' + days + '日', urgent: days <= 3 };
    var hours = Math.floor(diff / 3600000);
    if (hours >= 1) return { text: 'あと' + hours + '時間', urgent: true };
    return { text: 'あと' + Math.max(1, Math.floor(diff / 60000)) + '分', urgent: true };
  }
  function updateStatus() {
    var now = Date.now();
    var items = document.querySelectorAll('[data-start][data-end]');
    for (var i = 0; i < items.length; i++) {
      var el = items[i];
      var s = Date.parse(el.getAttribute('data-start'));
      var e = Date.parse(el.getAttribute('data-end'));
      if (isNaN(s) || isNaN(e)) continue;
      var st = now < s ? 'before' : now <= e ? 'open' : 'closed';
      var label = el.querySelector('.status');
      if (label) {
        label.textContent = LABEL[st];
        label.className = 'status status-' + st;
      }
      var r = el.querySelector('.remain');
      if (r) {
        var x = remain(e, now);
        r.textContent = x.text;
        r.className = 'remain' + (x.urgent ? ' urgent' : '');
      }
      if (st === 'closed' && el.hasAttribute('data-hide-closed')) el.hidden = true;
    }
  }

  // 2. グループ一覧の絞り込み
  function normalize(s) {
    return String(s)
      .toLowerCase()
      .replace(/[ァ-ヶ]/g, function (c) {
        return String.fromCharCode(c.charCodeAt(0) - 0x60);
      });
  }
  function setupSearch() {
    var input = document.getElementById('group-search');
    var list = document.getElementById('group-list');
    if (!input || !list) return;
    var empty = document.getElementById('group-empty');
    input.addEventListener('input', function () {
      var q = normalize(input.value.trim());
      var shown = 0;
      var rows = list.querySelectorAll('.group-item');
      for (var i = 0; i < rows.length; i++) {
        var hit = !q || normalize(rows[i].getAttribute('data-search') || '').indexOf(q) >= 0;
        rows[i].hidden = !hit;
        if (hit) shown++;
      }
      if (empty) empty.hidden = shown > 0;
    });
  }

  // 3. カレンダーの登録リンク（webcal）とURLコピー
  function absolute(rel) {
    return new URL(rel, location.href).href;
  }
  function setupCalendar() {
    var links = document.querySelectorAll('[data-webcal]');
    for (var i = 0; i < links.length; i++) {
      links[i].href = absolute(links[i].getAttribute('data-webcal')).replace(/^https?:/, 'webcal:');
    }
    var codes = document.querySelectorAll('[data-abs]');
    for (var j = 0; j < codes.length; j++) codes[j].textContent = absolute(codes[j].getAttribute('data-abs'));
    var btns = document.querySelectorAll('[data-copy-abs]');
    Array.prototype.forEach.call(btns, function (b) {
      b.addEventListener('click', function () {
        var url = absolute(b.getAttribute('data-copy-abs'));
        var done = function () {
          var old = b.textContent;
          b.textContent = 'コピーしました';
          setTimeout(function () { b.textContent = old; }, 2000);
        };
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(url).then(done, function () { window.prompt('このURLをコピーしてください', url); });
        } else {
          window.prompt('このURLをコピーしてください', url);
        }
      });
    });
  }

  // 4. YouTube: 「再生する」を押したときだけ読み込む（ページを軽くするため）
  function setupYoutube() {
    document.addEventListener('click', function (ev) {
      var btn = ev.target.closest ? ev.target.closest('.yt-play') : null;
      if (!btn) return;
      var box = btn.closest('.yt');
      var id = box && box.getAttribute('data-id');
      if (!id) return;
      var f = document.createElement('iframe');
      f.src = 'https://www.youtube-nocookie.com/embed/' + encodeURIComponent(id) + '?autoplay=1&rel=0';
      f.title = box.getAttribute('data-title') || 'YouTube動画';
      f.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
      f.setAttribute('allowfullscreen', '');
      f.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
      while (box.firstChild) box.removeChild(box.firstChild);
      box.appendChild(f);
    });
  }

  updateStatus();
  setupSearch();
  setupCalendar();
  setupYoutube();
})();
