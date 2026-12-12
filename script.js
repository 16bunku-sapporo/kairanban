/**
 * 閲覧ページ（GitHub Pages で動く画面）
 * 仕様：docs/specs/step5-github-viewer.md、画面の動きは docs/specs/step2-viewer.md
 * 公開用のリポジトリに写して使う。秘密情報・個人情報は書かない。
 * 文字はすべて textContent で入れる（DBの文字をHTMLとして扱わない）。
 */
(function () {
  'use strict';

  // データの窓口（閲覧サイトのGAS）。公開される情報で、秘密ではない
  var API = 'https://script.google.com/macros/s/AKfycbxikrtDdtXl5HDKu5dAtc7DJVxENopapxpJRI677doffcAJWO9_pXf-aBXtWzpngeKygQ/exec';

  var WEEK = ['日', '月', '火', '水', '木', '金', '土'];
  var MAX_FILTER_BUTTONS = 5; // 「すべて」を含めてこの数を超えたら選択リストにする
  var MAX_EVENTS_IN_CELL = 2;
  var PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/'; // PDFを画像にするライブラリ（PDF.js）
  var PAGE_WIDTH = 1600; // 画像にするときの横幅（px）

  var state = {
    data: null,
    tab: 'new',
    filter: '',      // '' は「すべて」
    year: 0,
    month: 0         // 1〜12
  };

  // ---------- 小さな道具 ----------
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = text;
    return e;
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function ymd(y, m, d) { return y + '-' + pad(m) + '-' + pad(d); }
  function parse(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || '');
    return m ? { y: +m[1], m: +m[2], d: +m[3] } : null;
  }
  function dow(p) { return new Date(p.y, p.m - 1, p.d).getDay(); }
  function fmtDate(s) {
    var p = parse(s);
    return p ? p.m + '月' + p.d + '日（' + WEEK[dow(p)] + '）' : '';
  }
  function fmtMonth(s) {
    var p = parse(s);
    return p.y + '年' + p.m + '月（日は未定）';
  }
  function whenText(ev) {
    var from = ev.undated ? fmtMonth(ev.date) : fmtDate(ev.date);
    if (!ev.endDate) return from;
    var to = ev.endUndated ? fmtMonth(ev.endDate) : fmtDate(ev.endDate);
    return from === to ? from : from + ' 〜 ' + to;
  }
  function tagColor(name) {
    var tags = state.data.tags;
    for (var i = 0; i < tags.length; i++) if (tags[i].name === name) return tags[i].color;
    return '#777777';
  }
  function setTagColor(node, name) { node.style.setProperty('--tag', tagColor(name)); }
  function tagChip(name) {
    var c = el('span', 'tag', name || 'タグなし');
    setTagColor(c, name);
    return c;
  }
  function passes(item) { return !state.filter || item.tag === state.filter; }

  // ---------- 読み込み ----------
  /** 窓口から読む。Googleのログイン情報は送らない（複数アカウントの端末でも開けるようにするため） */
  function callApi(query) {
    return fetch(API + query, { credentials: 'omit' })
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (json) {
        if (!json.ok) throw new Error(json.error);
        return json.data;
      });
  }

  function load() {
    var status = document.getElementById('status');
    status.textContent = '読み込み中…';
    callApi('?format=json')
      .then(function (data) {
        state.data = data;
        var t = parse(data.today);
        state.year = t.y;
        state.month = t.m;
        status.textContent = '';
        document.getElementById('sample-note').hidden = !data.sample;
        renderFilter();
        render();
      })
      .catch(function (err) {
        console.error(err);
        status.textContent = '読み込めませんでした。電波の状態を確かめて、もう一度お試しください。';
        var retry = el('button', 'retry', 'もう一度読み込む');
        retry.type = 'button';
        retry.addEventListener('click', load);
        status.appendChild(retry);
      });
  }

  // ---------- タブ ----------
  function setupTabs() {
    var btns = document.querySelectorAll('.tabs__btn');
    Array.prototype.forEach.call(btns, function (b) {
      b.addEventListener('click', function () {
        state.tab = b.getAttribute('data-tab');
        Array.prototype.forEach.call(btns, function (x) {
          x.setAttribute('aria-selected', String(x === b));
        });
        render();
        window.scrollTo(0, 0);
      });
    });
  }

  // ---------- 絞り込み ----------
  function renderFilter() {
    var box = document.getElementById('filter');
    box.textContent = '';
    var options = [{ value: '', label: 'すべて' }].concat(state.data.tags.map(function (t) {
      return { value: t.name, label: t.name };
    }));

    if (options.length <= MAX_FILTER_BUTTONS) {
      options.forEach(function (o) {
        var b = el('button', 'chip-btn', o.label);
        b.type = 'button';
        b.setAttribute('aria-pressed', String(o.value === state.filter));
        b.addEventListener('click', function () {
          state.filter = o.value;
          renderFilter();
          render();
        });
        box.appendChild(b);
      });
    } else {
      var label = el('label', null, 'タグ：');
      var sel = el('select');
      options.forEach(function (o) {
        var op = el('option', null, o.label);
        op.value = o.value;
        if (o.value === state.filter) op.selected = true;
        sel.appendChild(op);
      });
      sel.addEventListener('change', function () { state.filter = sel.value; render(); });
      label.appendChild(sel);
      box.appendChild(label);
    }
  }

  // ---------- 画面の切り替え ----------
  function render() {
    if (!state.data) return;
    var views = { 'new': 'view-new', cal: 'view-cal', past: 'view-past' };
    Object.keys(views).forEach(function (k) {
      document.getElementById(views[k]).hidden = (k !== state.tab);
    });
    if (state.tab === 'new') renderNotices('view-new', '掲載中');
    if (state.tab === 'past') renderNotices('view-past', '過去');
    if (state.tab === 'cal') renderCalendar();
  }

  // ---------- 新着一覧・過去のお知らせ（4.3） ----------
  function renderNotices(viewId, status) {
    var view = document.getElementById(viewId);
    view.textContent = '';
    var list = state.data.notices
      .filter(function (n) { return n.status === status && passes(n); })
      .sort(function (a, b) {
        if (a.postedOn !== b.postedOn) return a.postedOn < b.postedOn ? 1 : -1;
        return a.id < b.id ? 1 : -1;
      });

    if (list.length === 0) {
      view.appendChild(el('p', 'empty', 'お知らせはありません'));
      return;
    }
    var ul = el('ul', 'cards');
    list.forEach(function (n) { ul.appendChild(el('li')).appendChild(noticeCard(n)); });
    view.appendChild(ul);
  }

  function noticeCard(n) {
    var card;
    if (n.pdfUrl) {
      card = el('a', 'card');
      card.href = n.pdfUrl;
      card.target = '_blank';
      card.rel = 'noopener';
      opensPdf(card, n);
    } else {
      card = el('div', 'card is-disabled');
    }
    setTagColor(card, n.tag);

    var head = el('div', 'card__head');
    head.appendChild(tagChip(n.tag));
    if (n.source) head.appendChild(el('span', null, n.source));
    card.appendChild(head);

    card.appendChild(el('h2', 'card__title', n.title));
    if (n.summary) card.appendChild(el('p', 'card__summary', n.summary));
    if (n.status === '過去') {
      noticeWhen(n).forEach(function (t) { card.appendChild(el('p', 'card__when', t)); });
    }

    var foot = el('div', 'card__foot');
    var dates = '掲載 ' + fmtDate(n.postedOn);
    if (n.status === '掲載中' && n.until) dates += '・' + fmtDate(n.until) + 'まで';
    foot.appendChild(el('span', null, dates));
    foot.appendChild(el('span', 'card__open', n.pdfUrl ? 'PDFを開く' + pageLabel(n) + ' ›' : 'PDFは準備中です'));
    card.appendChild(foot);
    return card;
  }

  /** 関連する予定の日にち（1件につき1行）。関連予定が2件以上なら予定名も付ける */
  function noticeWhen(n) {
    var events = state.data.events.filter(function (ev) { return n.eventIds.indexOf(ev.id) >= 0; });
    return events.map(function (ev) {
      return '日にち ' + whenText(ev) +
        (events.length > 1 ? ' ' + ev.name : '') +
        (ev.status === '中止' ? '（中止）' : '');
    });
  }

  // ---------- カレンダー（4.4） ----------
  function filteredEvents() {
    return state.data.events.filter(passes);
  }

  function eventsOnDay(key, events) {
    return events.filter(function (ev) {
      if (ev.undated) return false;
      // 終了日の「日」が決まっていなければ、開始日だけに出す
      var end = (ev.endDate && !ev.endUndated) ? ev.endDate : ev.date;
      return ev.date <= key && key <= end;
    });
  }

  function moveMonth(diff) {
    var d = new Date(state.year, state.month - 1 + diff, 1);
    state.year = d.getFullYear();
    state.month = d.getMonth() + 1;
    renderCalendar();
  }

  function renderCalendar() {
    var view = document.getElementById('view-cal');
    view.textContent = '';
    var events = filteredEvents();

    // 見出し（前の月・次の月）
    var head = el('div', 'cal-head');
    var prev = el('button', 'btn', '‹ 前の月');
    prev.type = 'button';
    prev.addEventListener('click', function () { moveMonth(-1); });
    var next = el('button', 'btn', '次の月 ›');
    next.type = 'button';
    next.addEventListener('click', function () { moveMonth(1); });
    head.appendChild(prev);
    head.appendChild(el('h2', 'cal-head__title', state.year + '年' + state.month + '月'));
    head.appendChild(next);
    view.appendChild(head);

    var t = parse(state.data.today);
    if (!(t.y === state.year && t.m === state.month)) {
      var back = el('button', 'btn cal-today', '今月にもどる');
      back.type = 'button';
      back.addEventListener('click', function () { moveMonth((t.y - state.year) * 12 + (t.m - state.month)); });
      view.appendChild(back);
    }

    // そのほかの今月の予定（日が決まっていない予定）
    var undated = events.filter(function (ev) {
      var p = parse(ev.date);
      return ev.undated && p.y === state.year && p.m === state.month;
    });
    if (undated.length) {
      var box = el('div', 'undated');
      box.appendChild(el('h3', 'undated__title', 'そのほかの今月の予定'));
      var ul = el('ul', 'rows');
      undated.forEach(function (ev) {
        ul.appendChild(el('li')).appendChild(eventRow(ev, '日は未定'));
      });
      box.appendChild(ul);
      view.appendChild(box);
    }

    // 月の表
    var table = el('table', 'grid');
    var thead = el('thead');
    var hr = el('tr');
    WEEK.forEach(function (w, i) {
      hr.appendChild(el('th', i === 0 ? 'sun' : (i === 6 ? 'sat' : ''), w));
    });
    thead.appendChild(hr);
    table.appendChild(thead);

    var tbody = el('tbody');
    var first = new Date(state.year, state.month - 1, 1);
    var start = new Date(state.year, state.month - 1, 1 - first.getDay());
    for (var w = 0; w < 6; w++) {
      var tr = el('tr');
      for (var i = 0; i < 7; i++) {
        var d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + w * 7 + i);
        tr.appendChild(el('td')).appendChild(dayCell(d, events));
      }
      tbody.appendChild(tr);
      // 最後の週が来月だけになったら止める
      var nextWeek = new Date(start.getFullYear(), start.getMonth(), start.getDate() + (w + 1) * 7);
      if (nextWeek.getMonth() !== state.month - 1) break;
    }
    table.appendChild(tbody);
    view.appendChild(table);
    view.appendChild(el('p', 'cal-hint', '予定のある日を押すと、その日の予定のくわしい内容とPDFが開きます。'));
  }

  function dayCell(date, events) {
    var inMonth = date.getMonth() === state.month - 1;
    var key = ymd(date.getFullYear(), date.getMonth() + 1, date.getDate());
    var cls = 'day';
    if (!inMonth) cls += ' is-other';
    if (key === state.data.today) cls += ' is-today';
    if (date.getDay() === 0) cls += ' sun';
    if (date.getDay() === 6) cls += ' sat';

    var btn = el('button', cls);
    btn.type = 'button';
    btn.appendChild(el('span', 'day__num', String(date.getDate())));
    if (!inMonth) {
      btn.disabled = true;
      return btn;
    }

    var list = eventsOnDay(key, events);
    list.slice(0, MAX_EVENTS_IN_CELL).forEach(function (ev) {
      var c = 'ev';
      if (ev.status === '仮') c += ' is-tentative';
      if (ev.status === '中止') c += ' is-cancelled';
      var s = el('span', c, ev.name);
      setTagColor(s, ev.tag);
      btn.appendChild(s);
    });
    if (list.length > MAX_EVENTS_IN_CELL) {
      btn.appendChild(el('span', 'ev-more', 'ほか' + (list.length - MAX_EVENTS_IN_CELL) + '件'));
    }
    btn.setAttribute('aria-label', (date.getMonth() + 1) + '月' + date.getDate() + '日 予定' + list.length + '件');
    if (list.length === 0) {
      btn.className += ' is-empty';
      btn.disabled = true;
      return btn;
    }
    btn.addEventListener('click', function () {
      openPanel(fmtDate(key) + 'の予定', list);
    });
    return btn;
  }

  function eventRow(ev, when) {
    var b = el('button', 'row' + (ev.status === '中止' ? ' is-cancelled' : ''));
    b.type = 'button';
    if (when) b.appendChild(el('span', 'row__when', when));
    b.appendChild(tagChip(ev.tag));
    var name = el('span', 'row__name', ev.name);
    if (ev.status === '仮') name.appendChild(el('span', 'badge', '仮'));
    if (ev.status === '中止') name.appendChild(el('span', 'badge', '中止'));
    b.appendChild(name);
    b.appendChild(el('span', 'row__arrow', '›'));
    b.addEventListener('click', function () { openPanel('予定のくわしい内容', [ev]); });
    return b;
  }

  // ---------- 「戻る」ボタンでポップアップを閉じる（4.10） ----------
  // ポップアップを開くたびに、ブラウザの履歴に印を1つ足す。「戻る」で印が消えたら、そのポップアップを閉じる
  var popups = []; // 開いているポップアップ（下から順）。{ id, hide }

  function popupOpened(hide) {
    var id = Date.now() + '-' + Math.random(); // 読み込み直しても、前の印と重ならないようにする
    popups.push({ id: id, hide: hide });
    try {
      history.pushState({ popups: popups.map(function (p) { return p.id; }) }, '');
    } catch (err) {
      console.error(err); // 履歴が使えなくても、「×」では閉じられる
    }
  }

  /** 「×」などで、いちばん上のポップアップを閉じる。足した印も1つ戻す */
  function closeTopPopup() {
    var top = popups.pop();
    if (!top) return;
    top.hide();
    if (history.state && history.state.popups && history.state.popups.indexOf(top.id) >= 0) history.back();
  }

  function setupBackButton() {
    window.addEventListener('popstate', function (e) {
      var ids = (e.state && e.state.popups) || [];
      while (popups.length && ids.indexOf(popups[popups.length - 1].id) < 0) popups.pop().hide();
    });
  }

  // ---------- 予定の詳細（ポップアップ） ----------
  function openPanel(title, events) {
    document.getElementById('detail-title').textContent = title;
    var body = document.getElementById('detail-body');
    body.textContent = '';
    events.forEach(function (ev) { body.appendChild(eventBlock(ev)); });
    body.scrollTop = 0;

    document.getElementById('detail').hidden = false;
    document.body.classList.add('is-locked');
    document.getElementById('detail-close').focus();
    popupOpened(hidePanel);
  }

  function eventBlock(ev) {
    var box = el('article', 'event' + (ev.status === '中止' ? ' is-cancelled' : ''));
    setTagColor(box, ev.tag);
    box.appendChild(tagChip(ev.tag));
    var name = el('h3', 'event__name', ev.name);
    if (ev.status === '仮') name.appendChild(el('span', 'badge', '仮'));
    if (ev.status === '中止') name.appendChild(el('span', 'badge', '中止'));
    box.appendChild(name);
    if (ev.summary) box.appendChild(el('p', 'card__summary', ev.summary));

    var dl = el('dl', 'facts');
    function fact(label, value) {
      if (!value) return;
      dl.appendChild(el('dt', null, label));
      dl.appendChild(el('dd', null, value));
    }
    fact('日にち', whenText(ev));
    fact('会場', ev.place);
    fact('住所', ev.address);
    fact('状態', ev.status === '仮' ? '仮（変わることがあります）' : ev.status);
    fact('備考', ev.note);
    box.appendChild(dl);

    var related = state.data.notices.filter(function (n) { return n.eventIds.indexOf(ev.id) >= 0; });
    if (related.length) {
      var links = el('div', 'links');
      related.forEach(function (n) {
        var a;
        if (n.pdfUrl) {
          a = el('a', 'link-btn', 'PDFを開く' + pageLabel(n) + '：' + n.title);
          a.href = n.pdfUrl;
          a.target = '_blank';
          a.rel = 'noopener';
          opensPdf(a, n);
        } else {
          a = el('span', 'link-btn is-disabled', n.title + '（PDFは準備中です）');
        }
        links.appendChild(a);
      });
      box.appendChild(links);
    }
    return box;
  }

  function hidePanel() {
    document.getElementById('detail').hidden = true;
    document.body.classList.remove('is-locked');
  }

  // ---------- PDFを画像で出すポップアップ（4.9） ----------
  var pdfOpenNo = 0;      // 開くたびに増やす。閉じたあとに届いた結果を捨てるため
  var pdfImageUrls = [];  // 閉じるときに片付ける画像
  var pdfOpener = null;   // 閉じたあとに、押した場所へ戻すため

  /** リンクを押したとき、Driveの画面の代わりにポップアップを開く */
  function opensPdf(link, n) {
    link.addEventListener('click', function (e) {
      e.preventDefault();
      openPdf(n, link);
    });
  }

  /** 「（2枚）」。枚数がまだ分からないPDFは何も出さない */
  function pageLabel(n) {
    return n.pages ? '（' + n.pages + '枚）' : '';
  }

  /** まだ出ていないページの場所に「2枚目を読み込み中…」の枠を置く。枚数が分かった時点で呼ぶ */
  function setWaitingPages(pages, total) {
    for (var i = 2; i <= total; i++) {
      if (!shownPage(pages, i)) putPage(pages, i, el('div', 'viewer__wait', i + '枚目を読み込み中…（全' + total + '枚）'));
    }
  }

  function shownPage(pages, pageNo) {
    return pages.querySelector('[data-page="' + pageNo + '"]');
  }

  /** ページの順番どおりの場所に置く。同じページの枠や粗い画像があれば差し替える */
  function putPage(pages, pageNo, node) {
    node.setAttribute('data-page', pageNo);
    var old = shownPage(pages, pageNo);
    if (old) { pages.replaceChild(node, old); return; }
    var next = [].filter.call(pages.children, function (c) { return Number(c.getAttribute('data-page')) > pageNo; })[0];
    pages.insertBefore(node, next || null);
  }

  function removeWaitingPages(pages) {
    pages.querySelectorAll('.viewer__wait').forEach(function (w) { w.remove(); });
  }

  function openPdf(n, opener) {
    var no = ++pdfOpenNo;
    var pages = document.getElementById('viewer-pages');
    var status = document.getElementById('viewer-status');
    pdfOpener = opener;
    pages.textContent = '';
    status.textContent = '読み込み中…';
    document.getElementById('viewer-title').textContent = n.title;
    document.getElementById('viewer-link').href = n.pdfUrl;
    document.getElementById('viewer').hidden = false;
    document.getElementById('viewer-body').scrollTop = 0;
    document.body.classList.add('is-locked');
    document.getElementById('viewer-close').focus();
    popupOpened(hidePdf);

    // まず、Googleが作る1ページ目の画像をすぐに出す。全ページの用意ができたら差し替える
    var first = pageImage(n, 1);
    first.onload = function () {
      if (no !== pdfOpenNo || shownPage(pages, 1)) return;
      putPage(pages, 1, first);
      if (n.pages) status.textContent = ''; // 残りのページは枠で分かる
    };
    first.src = driveImageUrl(n.fileId);
    if (n.pages) setWaitingPages(pages, n.pages);

    // ページごとの画像が用意してあれば、それを出す。まだないときや失敗したときは、PDFを読んで画像にする
    var ready = n.pageImages && n.pageImages.length
      ? showPageImages(n, no, pages).catch(function (err) {
        if (no !== pdfOpenNo) return;
        console.error(err);
        return drawWholePdf(n, no, pages, status);
      })
      : drawWholePdf(n, no, pages, status);

    ready
      .then(function () { if (no === pdfOpenNo) status.textContent = ''; })
      .catch(function (err) {
        if (no !== pdfOpenNo) return;
        console.error(err);
        removeWaitingPages(pages);
        status.textContent = pages.firstChild
          ? '読み込めなかったページがあります。すべてのページは、下の「Googleドライブで開く」から見られます。'
          : '読み込めませんでした。下の「Googleドライブで開く」から見てください。';
      });
  }

  function driveImageUrl(fileId) {
    return 'https://lh3.googleusercontent.com/d/' + fileId + '=w' + PAGE_WIDTH + '-rj'; // -rj は軽いJPEGで受け取る指定
  }

  function pageImage(n, pageNo) {
    var img = el('img');
    img.alt = n.title + '（' + pageNo + 'ページ目）';
    return img;
  }

  /** 用意してある画像を、全ページ同時に読み、読めたものから出す */
  function showPageImages(n, no, pages) {
    return Promise.all(n.pageImages.map(function (id, i) {
      return new Promise(function (resolve, reject) {
        var img = pageImage(n, i + 1);
        img.onload = function () {
          if (no === pdfOpenNo) putPage(pages, i + 1, img);
          resolve();
        };
        img.onerror = function () { reject(new Error((i + 1) + 'ページ目の画像を読めませんでした')); };
        img.src = driveImageUrl(id);
      });
    }));
  }

  function drawWholePdf(n, no, pages, status) {
    return Promise.all([fetchPdf(n.id), import(PDFJS + 'legacy/build/pdf.min.mjs')])
      .then(function (r) { if (no === pdfOpenNo) return drawPdf(r[0], r[1], no, n, pages, status); });
  }

  function fetchPdf(noticeId) {
    return callApi('?format=pdf&notice=' + encodeURIComponent(noticeId)).then(function (base64) {
      var bin = atob(base64);
      var bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return bytes;
    });
  }

  /** 1ページずつ画像にして並べる（まとめて描くと、スマホのメモリが足りなくなるため） */
  function drawPdf(bytes, pdfjs, no, n, pages, status) {
    pdfjs.GlobalWorkerOptions.workerSrc = PDFJS + 'legacy/build/pdf.worker.min.mjs';
    var task = pdfjs.getDocument({
      data: bytes,
      isEvalSupported: false,
      cMapUrl: PDFJS + 'cmaps/',
      cMapPacked: true,
      standardFontDataUrl: PDFJS + 'standard_fonts/'
    });

    function drawFrom(doc, i) {
      if (no !== pdfOpenNo || i > doc.numPages) return null;
      return doc.getPage(i).then(function (page) {
        var viewport = page.getViewport({ scale: PAGE_WIDTH / page.getViewport({ scale: 1 }).width });
        var canvas = el('canvas');
        canvas.width = Math.round(viewport.width);
        canvas.height = Math.round(viewport.height);
        return page.render({ canvasContext: canvas.getContext('2d'), viewport: viewport }).promise
          .then(function () { return canvasToImage(canvas, n.title + '（' + i + 'ページ目）'); });
      }).then(function (img) {
        if (no !== pdfOpenNo) { URL.revokeObjectURL(img.src); return null; }
        pdfImageUrls.push(img.src);
        putPage(pages, i, img);
        if (i === 1) {
          if (n.pages !== doc.numPages) removeWaitingPages(pages);
          n.pages = doc.numPages;
          setWaitingPages(pages, n.pages);
          status.textContent = '';
        }
        return drawFrom(doc, i + 1);
      });
    }

    return task.promise
      .then(function (doc) { return drawFrom(doc, 1); })
      .finally(function () { task.destroy(); });
  }

  function canvasToImage(canvas, alt) {
    return new Promise(function (resolve, reject) {
      canvas.toBlob(function (blob) {
        canvas.width = canvas.height = 0; // メモリを早く空ける
        if (!blob) { reject(new Error('画像にできませんでした')); return; }
        var img = el('img');
        img.alt = alt;
        img.onload = function () { resolve(img); };
        img.onerror = reject;
        img.src = URL.createObjectURL(blob);
      }, 'image/jpeg', 0.9);
    });
  }

  function hidePdf() {
    pdfOpenNo++;
    document.getElementById('viewer').hidden = true;
    document.getElementById('viewer-pages').textContent = '';
    pdfImageUrls.forEach(function (u) { URL.revokeObjectURL(u); });
    pdfImageUrls = [];
    // 予定の詳細の上に開いていたときは、詳細を開いたままにする
    if (document.getElementById('detail').hidden) document.body.classList.remove('is-locked');
    if (pdfOpener) pdfOpener.focus();
  }

  function setupPanel() {
    var modal = document.getElementById('detail');
    document.getElementById('detail-close').addEventListener('click', closeTopPopup);
    // ポップアップの外側（暗いところ）を押しても閉じる
    modal.addEventListener('click', function (e) { if (e.target === modal) closeTopPopup(); });

    document.getElementById('viewer-close').addEventListener('click', closeTopPopup);
    // 画像の外側を押しても閉じる
    document.getElementById('viewer-body').addEventListener('click', function (e) {
      if (e.target === e.currentTarget || e.target.id === 'viewer-pages') closeTopPopup();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') closeTopPopup();
    });
  }

  setupTabs();
  setupPanel();
  setupBackButton();
  load();
})();
