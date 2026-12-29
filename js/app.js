'use strict';

// ===== 定数 =====
// 複数の再生リストを保存するlocalStorageのキー
const STORAGE_KEY = 'yutplaylist.playlists';
// 旧バージョン(再生リスト1つのみ)の保存キー(移行用)
const LEGACY_STORAGE_KEY = 'yutplaylist.items';
// 埋め込み再生に使うURL(通常のyoutube.com埋め込み)
const EMBED_BASE = 'https://www.youtube.com/embed/';
// タイトル取得に使うoEmbedのURL
const OEMBED_BASE = 'https://www.youtube.com/oembed?format=json&url=';
// 再生リスト名が空のときに使う名前
const DEFAULT_LIST_NAME = '無題の再生リスト';
// 再生リスト名の最大文字数
const MAX_NAME_LENGTH = 50;
// 動画タイトルを手で編集するときの最大文字数
const MAX_TITLE_LENGTH = 200;
// 通知メッセージを自動で消すまでの時間(ミリ秒)
const MESSAGE_AUTO_CLEAR_MS = 3000;
// 画面下部の通知が消えるアニメーションの時間(ミリ秒。CSSの.toastのtransitionと揃える)
const TOAST_FADE_MS = 250;

// ===== DOM要素 =====
const accordionEl = document.getElementById('accordion');
const noListsEl = document.getElementById('no-lists');
const newListBtn = document.getElementById('new-list');
const statusEl = document.getElementById('status');
const dropZone = document.getElementById('drop-zone');
const exportBtn = document.getElementById('export-json');
const exportCountEl = document.getElementById('export-count');
const importFileInput = document.getElementById('import-file');
const playerEl = document.getElementById('player');
const nowPlayingEl = document.getElementById('now-playing');

// ===== 状態 =====
// 再生リスト一覧: { id, name, open, items: [{ id, title, url, playerType }] } の配列
//   playerType: YamaPlayerの再生方式(0: UnityPlayer / 1: AVPro)
//   open: アコーディオンが開いているかどうか
let playlists = loadPlaylists();
// 再生中の動画: { listId, videoId }(未再生ならnull)
let playing = null;
// エクスポート対象として選択(チェック)されている再生リストのID
// (一時的な選択なので保存はしない。1つも選択していなければ全てをエクスポートする)
const selectedListIds = new Set();

// ===== 保存・読み込み =====

// 再生リスト識別用のIDを生成する
function createListId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

// 再生リストを1つ作る
function createPlaylist(name, items = [], open = true) {
  return { id: createListId(), name, open, items };
}

// localStorageから再生リスト一覧を読み込む
// (保存が無ければ旧バージョンのデータを移行し、それも無ければ空のリストを1つ作る)
function loadPlaylists() {
  try {
    const data = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (data && Array.isArray(data.playlists)) {
      // 旧形式(プルダウン版)の選択中リストは開いた状態で引き継ぐ
      return data.playlists.map((p) => ({
        ...p, // YamaPlayerから取り込んだ付加情報(active / youtubeListId)も保持する
        open: typeof p.open === 'boolean' ? p.open : p.id === data.currentListId,
        items: Array.isArray(p.items) ? p.items : [],
      }));
    }
  } catch {
    // 読み込み失敗時は下の初期化処理へ
  }

  // 旧バージョン(リスト1つのみ)のデータがあれば「再生リスト1」として引き継ぐ
  let legacyItems = [];
  try {
    const legacy = JSON.parse(localStorage.getItem(LEGACY_STORAGE_KEY));
    if (Array.isArray(legacy)) legacyItems = legacy;
  } catch {
    // 旧データが壊れている場合は空で開始
  }
  return [createPlaylist('再生リスト1', legacyItems)];
}

// 再生リスト一覧をlocalStorageへ保存する
function savePlaylists() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ playlists }));
  } catch {
    statusEl.textContent = '再生リストを保存できませんでした';
  }
}

// ===== メッセージ =====

// メッセージ欄の内容を消す
// (画面下部の通知の場合は、フェードアウトが終わってから文字を消す)
function clearMessage(messageEl) {
  const toast = messageEl.closest('.toast');
  if (!toast) {
    messageEl.textContent = '';
    return;
  }
  // 表示用のクラスを外してフェードアウトを開始する
  toast.classList.remove('is-visible');
  setTimeout(() => {
    // フェードアウト中に新しいメッセージが表示された場合は消さない
    if (toast.classList.contains('is-visible')) return;
    messageEl.textContent = '';
  }, TOAST_FADE_MS);
}

// メッセージ欄の内容が変わったら、一定時間後に自動で消えるようにする
// (メッセージを表示する側はtextContentを書き換えるだけでよい。
//  新しいメッセージが表示されたら残り時間をリセットする)
function enableAutoClearMessage(messageEl) {
  let timer = null;
  // 画面下部の通知かどうか(通知ならフェードイン用のクラスを付け外しする)
  const toast = messageEl.closest('.toast');
  const observer = new MutationObserver(() => {
    // 前のメッセージ用のタイマーは取り消す
    clearTimeout(timer);
    timer = null;
    // 空になった(消された)ときはタイマー不要
    if (!messageEl.textContent) return;
    // 画面下部の通知はフェードインで表示する
    toast?.classList.add('is-visible');
    timer = setTimeout(() => clearMessage(messageEl), MESSAGE_AUTO_CLEAR_MS);
  });
  // textContentの書き換え(子ノードの入れ替え)と文字の変更を監視する
  observer.observe(messageEl, { childList: true, characterData: true, subtree: true });
}

// メッセージを消すクリアボタンを作る
// (表示/非表示はCSSで制御し、メッセージが空のときは自動的に隠れる)
function createMessageClearButton(messageEl) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'message-clear';
  button.textContent = '×';
  button.setAttribute('aria-label', 'メッセージを消す');
  button.title = 'メッセージを消す';
  button.addEventListener('click', () => clearMessage(messageEl));
  return button;
}

// IDから再生リストを探す
function findList(listId) {
  return playlists.find((p) => p.id === listId);
}

// ===== URL解析 =====

// 入力されたURL(または動画ID)からYouTubeの動画IDを取り出す
function extractVideoId(input) {
  const text = input.trim();
  const idPattern = /^[A-Za-z0-9_-]{11}$/;

  // 動画IDそのものが入力された場合
  if (idPattern.test(text)) return text;

  let url;
  try {
    url = new URL(text);
  } catch {
    return null;
  }

  const host = url.hostname.replace(/^(www\.|m\.|music\.)/, '');
  let id = null;

  if (host === 'youtu.be') {
    // 短縮URL: https://youtu.be/ID
    id = url.pathname.split('/')[1];
  } else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (url.pathname === '/watch') {
      // 通常URL: https://www.youtube.com/watch?v=ID
      id = url.searchParams.get('v');
    } else {
      // ショート・埋め込み・ライブ: /shorts/ID, /embed/ID, /live/ID
      const match = url.pathname.match(/^\/(shorts|embed|live|v)\/([^/?#]+)/);
      if (match) id = match[2];
    }
  }

  return id && idPattern.test(id) ? id : null;
}

// ===== URL生成 =====

// 動画の視聴ページURL
function watchUrl(id) {
  return `https://www.youtube.com/watch?v=${id}`;
}

// 動画のサムネイル画像URL
function thumbnailUrl(id) {
  return `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;
}

// ===== タイトル取得 =====

// oEmbedで動画タイトルを取得する(取得できなければnull)
async function fetchTitle(id) {
  try {
    const res = await fetch(OEMBED_BASE + encodeURIComponent(watchUrl(id)), {
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    });
    if (!res.ok) return null;
    const data = await res.json();
    return typeof data.title === 'string' ? data.title : null;
  } catch {
    return null;
  }
}

// ===== 描画 =====

// アコーディオン全体を描き直す
function renderAll() {
  accordionEl.replaceChildren(...playlists.map(createListElement));
  noListsEl.hidden = playlists.length > 0;
  updateExportButton();
}

// 指定した再生リスト1つ分だけ描き直す(他のリストの入力状態を保つため)
function rerenderList(listId) {
  const list = findList(listId);
  const oldEl = accordionEl.querySelector(`[data-list-id="${listId}"]`);
  if (!list || !oldEl) return null;
  const newEl = createListElement(list);
  oldEl.replaceWith(newEl);
  return newEl;
}

// 再生リスト1つ分のアコーディオン要素を作る
function createListElement(list) {
  const section = document.createElement('section');
  section.className = 'acc';
  section.dataset.listId = list.id;
  const bodyId = `acc-body-${list.id}`;

  // --- 見出し部分(開閉ボタン・名前入力欄・件数・削除ボタン) ---
  const header = document.createElement('div');
  header.className = 'acc-header';

  // エクスポート対象として選択するチェックボックス
  const select = document.createElement('input');
  select.type = 'checkbox';
  select.className = 'acc-select';
  select.checked = selectedListIds.has(list.id);
  select.title = 'エクスポート対象として選択';
  select.setAttribute('aria-label', `再生リスト「${list.name}」をエクスポート対象として選択`);
  select.addEventListener('change', () => {
    if (select.checked) selectedListIds.add(list.id);
    else selectedListIds.delete(list.id);
    updateExportButton();
  });

  // 開閉ボタン
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'acc-toggle';
  toggle.textContent = '▶';
  toggle.setAttribute('aria-controls', bodyId);
  toggle.addEventListener('click', () => toggleList(list.id, section));

  // 再生リスト名の入力欄(直接編集可能)
  const nameInput = document.createElement('input');
  nameInput.type = 'text';
  nameInput.className = 'acc-name';
  nameInput.value = list.name;
  nameInput.maxLength = MAX_NAME_LENGTH;
  nameInput.setAttribute('aria-label', '再生リスト名');
  // 入力のたびに名前を保存する(再描画はしないので入力中のフォーカスは保たれる)
  nameInput.addEventListener('input', () => {
    list.name = nameInput.value;
    savePlaylists();
  });
  // 編集完了時、空欄なら既定の名前に戻す
  nameInput.addEventListener('blur', () => {
    const trimmed = nameInput.value.trim();
    list.name = trimmed || DEFAULT_LIST_NAME;
    nameInput.value = list.name;
    savePlaylists();
  });
  // Enterキーで編集を確定する
  nameInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') nameInput.blur();
  });

  // 登録件数
  const count = document.createElement('span');
  count.className = 'acc-count';
  count.textContent = `${list.items.length}件`;

  // 再生リスト削除ボタン
  const del = document.createElement('button');
  del.type = 'button';
  del.className = 'acc-delete';
  del.textContent = '削除';
  del.setAttribute('aria-label', `再生リスト「${list.name}」を削除`);
  setupTwoStepDelete(del, () => deleteList(list.id));

  // 再生リスト自体の並べ替え用ドラッグハンドル
  const handle = document.createElement('span');
  handle.className = 'drag-handle';
  handle.textContent = '⠿';
  handle.title = 'ドラッグで再生リストを並べ替え(見出し上でAlt+↑↓キーでも移動可)';
  handle.setAttribute('aria-hidden', 'true');
  handle.addEventListener('pointerdown', (e) => startDrag(e, section, () => applyListOrder()));

  // 見出し内(名前入力欄・開閉ボタンなど)でAlt+↑↓キーを押すと、再生リストを1つ上/下へ移動する
  header.addEventListener('keydown', (e) => {
    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      moveList(list.id, e.key === 'ArrowUp' ? -1 : 1);
    }
  });

  header.append(handle, select, toggle, nameInput, count, del);

  // --- 本体部分(動画追加フォーム・動画一覧) ---
  const body = document.createElement('div');
  body.className = 'acc-body';
  body.id = bodyId;

  // 動画追加フォーム
  const form = document.createElement('form');
  form.className = 'add-form';
  form.autocomplete = 'off';
  const urlInput = document.createElement('input');
  urlInput.type = 'text';
  urlInput.className = 'url-input';
  urlInput.placeholder = 'YouTube動画のURLを入力';
  urlInput.required = true;
  const addBtn = document.createElement('button');
  addBtn.type = 'submit';
  addBtn.title = '追加';
  addBtn.setAttribute('aria-label', '動画を追加');
  // ＋アイコン(画面の他のアイコンと同じ線画スタイル)
  addBtn.innerHTML = `
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      <path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`;
  form.append(urlInput, addBtn);

  // メッセージ表示欄(クリアボタンと横並びにする)
  const message = document.createElement('p');
  message.className = 'message';
  message.setAttribute('role', 'status');
  const messageRow = document.createElement('div');
  messageRow.className = 'message-row';
  messageRow.append(message, createMessageClearButton(message));
  // 一定時間後に自動で消す
  enableAutoClearMessage(message);

  // 追加フォームの送信(ページ遷移はさせない)
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!urlInput.value.trim()) return;
    addItem(list.id, urlInput.value, message);
  });

  // 動画一覧
  const ul = document.createElement('ul');
  ul.className = 'playlist';
  ul.replaceChildren(...list.items.map((item) => createItemElement(list.id, item)));

  // 空のときの表示
  const empty = document.createElement('p');
  empty.className = 'empty';
  empty.textContent = '再生リストは空です';
  empty.hidden = list.items.length > 0;

  body.append(form, messageRow, ul, empty);
  section.append(header, body);

  // 開閉状態を反映する
  applyOpenState(section, list.open);
  return section;
}

// アコーディオンの開閉状態を要素に反映する
function applyOpenState(section, open) {
  section.classList.toggle('open', open);
  section.querySelector('.acc-toggle').setAttribute('aria-expanded', String(open));
  section.querySelector('.acc-toggle').setAttribute('aria-label', open ? '再生リストを閉じる' : '再生リストを開く');
  section.querySelector('.acc-body').hidden = !open;
}

// ===== スマホ幅での文字の自動スクロール(タイトル・URL) =====
// スマホ幅では文字を1行表示にし、収まらない場合は左方向へループスクロールして全文を見せる
// (スクロールさせるのは再生中の動画のみ。一覧では再生中の行のタイトル・URLと、プレイヤー下の再生中タイトルが対象)
const mobileQuery = window.matchMedia('(max-width: 600px)');

// 要素がスクロール対象(再生中の動画の文字)かどうか
function isPlayingMarquee(el) {
  return el === nowPlayingEl || el.closest('.playlist-item.active') !== null;
}

// 要素1件分について、はみ出しているかを測ってスクロール表示の有無を切り替える
function updateMarquee(el) {
  const text = el.querySelector('.marquee-text');
  // 文字が消されている場合はスクロール表示を解除して終わる
  if (!text) {
    el.classList.remove('is-marquee');
    el.style.removeProperty('--marquee-duration');
    return;
  }
  // はみ出しているかどうか(スマホ幅でない場合や、再生中の動画でない場合はスクロールせず「…」で省略する)
  // 文字の幅はスクロール用の余白を除いた本来の幅で判定する
  el.classList.remove('is-marquee');
  const textWidth = text.offsetWidth;
  const scrolling = mobileQuery.matches && isPlayingMarquee(el) && textWidth - el.clientWidth > 1;
  el.classList.toggle('is-marquee', scrolling);
  if (scrolling) {
    // 1周の移動量(文字幅+間隔)に応じた所要時間(1秒あたり約40px、最低6秒)をCSSに渡す
    const loopWidth = text.offsetWidth; // 間隔の余白を含んだ幅
    el.style.setProperty('--marquee-duration', `${Math.max(6, loopWidth / 40)}s`);
  } else {
    el.style.removeProperty('--marquee-duration');
  }
}

// 要素の幅が変わったとき(表示開始・画面回転・リスト開閉など)に測り直す
const marqueeObserver = new ResizeObserver((entries) => {
  entries.forEach((entry) => {
    // 描き直しで画面から外れた要素は監視をやめる(メモリを解放するため)
    if (!entry.target.isConnected) {
      marqueeObserver.unobserve(entry.target);
      return;
    }
    updateMarquee(entry.target);
  });
});

// スマホ幅とPC幅が切り替わったら、表示中の全要素を測り直す
mobileQuery.addEventListener('change', () => {
  document.querySelectorAll('.marquee').forEach(updateMarquee);
});

// 要素に、自動スクロールに対応した形で文字を設定する
// (本文と、ループ表示用の複製を並べておき、複製はスクロール時のみCSSで表示する)
function setMarqueeText(el, value) {
  el.classList.add('marquee');
  const track = document.createElement('span');
  track.className = 'marquee-track';
  const text = document.createElement('span');
  text.className = 'marquee-text';
  text.textContent = value;
  const clone = document.createElement('span');
  clone.className = 'marquee-text marquee-clone';
  clone.textContent = value;
  clone.setAttribute('aria-hidden', 'true'); // 読み上げが重複しないようにする
  track.append(text, clone);
  el.replaceChildren(track);
  // 表示幅の変化を監視し、収まらない場合だけスクロール表示にする
  marqueeObserver.observe(el);
  // 表示中の要素の文字だけ差し替えた場合(再生中タイトルなど)は幅が変わらず監視が反応しないため、すぐ測る
  if (el.isConnected) updateMarquee(el);
}

// 動画一覧の1行分の要素を作る
function createItemElement(listId, item) {
  const li = document.createElement('li');
  li.className = 'playlist-item';
  li.tabIndex = 0;
  li.dataset.id = item.id;
  if (playing && playing.listId === listId && playing.videoId === item.id) {
    li.classList.add('active');
  }

  // サムネイル
  const img = document.createElement('img');
  img.src = thumbnailUrl(item.id);
  img.alt = '';
  img.loading = 'lazy';

  // タイトルとURL
  const info = document.createElement('div');
  info.className = 'item-info';
  const title = document.createElement('p');
  title.className = 'item-title';
  title.title = item.title;
  // スマホ幅で収まらない場合は自動スクロールさせる
  setMarqueeText(title, item.title);
  const url = document.createElement('p');
  url.className = 'item-url';
  url.title = item.url;
  // URLもタイトルと同様に、スマホ幅で収まらない場合は自動スクロールさせる
  setMarqueeText(url, item.url);

  // 再生方式(UnityPlayer/AVPro)の切り替えボタン
  // (YamaPlayer形式JSONの Mode として出力される)
  const mode = document.createElement('button');
  mode.type = 'button';
  mode.className = 'mode-btn';
  // ボタンの表示・説明を現在の再生方式に合わせる
  const updateModeButton = () => {
    const type = getPlayerType(item);
    const label = playerTypeLabel(type);
    mode.textContent = label;
    mode.dataset.mode = label.toLowerCase();
    mode.title = `再生方式: ${label}(クリックで${playerTypeLabel(nextPlayerType(type))}に切り替え)`;
    mode.setAttribute('aria-label', `${item.title} の再生方式: ${label}。クリックで切り替え`);
  };
  updateModeButton();
  mode.addEventListener('click', (e) => {
    e.stopPropagation(); // 行クリック(再生)を発火させない
    item.playerType = nextPlayerType(getPlayerType(item));
    savePlaylists();
    // 行全体は描き直さず、ボタンの表示だけ更新する(フォーカスを保つため)
    updateModeButton();
  });

  // 再生方式ボタンとURLを1行に並べる
  const meta = document.createElement('div');
  meta.className = 'item-meta';
  meta.append(mode, url);
  // YouTubeで開くリンク(タイトルの横に表示するアイコンボタン。新しいタブで開く)
  const open = document.createElement('a');
  open.className = 'open-link';
  open.href = item.url;
  open.target = '_blank';
  open.rel = 'noopener noreferrer';
  open.title = 'YouTubeで開く';
  open.setAttribute('aria-label', `${item.title} をYouTubeで開く`);
  open.innerHTML = OPEN_LINK_ICON;
  open.addEventListener('click', (e) => e.stopPropagation()); // 行クリック(再生)を発火させない
  // リンク上のEnterキーで行の再生処理が動かないようにする(リンク本来の動作は残す)
  open.addEventListener('keydown', (e) => e.stopPropagation());

  // タイトル編集ボタン(鉛筆アイコン。押すとタイトルが入力欄に切り替わる)
  // 埋め込み禁止の動画などでタイトルが自動取得できなかった場合に手入力するためのもの
  const edit = document.createElement('button');
  edit.type = 'button';
  edit.className = 'title-edit-btn';
  edit.title = 'タイトルを編集';
  edit.setAttribute('aria-label', `${item.title} のタイトルを編集`);
  edit.innerHTML = EDIT_ICON;
  edit.addEventListener('click', (e) => {
    e.stopPropagation(); // 行クリック(再生)を発火させない
    startTitleEdit(listId, item, li, title);
  });

  // タイトルと編集ボタン・リンクボタンを1行に並べる
  const titleRow = document.createElement('div');
  titleRow.className = 'item-title-row';
  titleRow.append(title, edit, open);

  info.append(titleRow, meta);

  // URLコピーボタン
  const copy = document.createElement('button');
  copy.type = 'button';
  copy.className = 'icon-btn copy-btn';
  copy.title = 'URLをコピー';
  copy.setAttribute('aria-label', `${item.title} のURLをコピー`);
  copy.innerHTML = COPY_ICON;
  copy.addEventListener('click', (e) => {
    e.stopPropagation(); // 行クリック(再生)を発火させない
    copyItemUrl(item.url, copy);
  });

  // 削除ボタン
  const del = document.createElement('button');
  del.type = 'button';
  del.className = 'icon-btn delete-btn';
  del.title = '削除';
  del.setAttribute('aria-label', `${item.title} を削除`);
  // ×アイコン(画面の他のアイコンと同じ線画スタイル)
  del.innerHTML = `
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`;
  // 再生リストの削除と同様に2回押しで削除する(行クリックでの再生はsetupTwoStepDelete内で止める)
  // アイコンボタンなので、確認状態は赤色とツールチップで示す
  setupTwoStepDelete(del, () => removeItem(listId, item.id), { iconOnly: true });

  // 並べ替え用のドラッグハンドル
  const handle = document.createElement('span');
  handle.className = 'drag-handle';
  handle.textContent = '⠿';
  handle.title = 'ドラッグで並べ替え(Alt+↑↓キーでも移動可)';
  handle.setAttribute('aria-hidden', 'true');
  handle.addEventListener('pointerdown', (e) => startDrag(e, li, () => applyItemOrder(listId, li.parentElement)));
  // ハンドル上のクリックで再生が始まらないようにする
  handle.addEventListener('click', (e) => e.stopPropagation());

  // 行クリック/Enterキーで再生
  li.addEventListener('click', () => playVideo(listId, item.id, li));
  li.addEventListener('keydown', (e) => {
    if (e.target !== li) return; // 削除ボタン上のキー操作は対象外
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      playVideo(listId, item.id, li);
    } else if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      // Alt+↑↓キーで1つ上/下へ移動(キーボードでの並べ替え)
      e.preventDefault();
      moveItem(listId, item.id, e.key === 'ArrowUp' ? -1 : 1);
    }
  });

  li.append(handle, img, info, copy, del);
  return li;
}

// 外部リンクアイコン(枠から右上へ矢印が出る形。画面の他のアイコンと同じ線画スタイル)
const OPEN_LINK_ICON = `
  <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
    <path d="M14 4h6v6M20 4l-9 9" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`;

// 編集アイコン(鉛筆。画面の他のアイコンと同じ線画スタイル)
const EDIT_ICON = `
  <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
    <path d="M4 20h4L19 9l-4-4L4 16v4z" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M13 7l4 4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`;

// ===== タイトルの手動編集 =====

// 動画のタイトル表示を入力欄に切り替えて編集を始める
//   Enterキーまたはフォーカスが外れたら確定、Escキーで取り消し
//   空欄で確定した場合は元のタイトルのまま変えない
function startTitleEdit(listId, item, li, titleEl) {
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'item-title-input';
  input.value = item.title;
  input.maxLength = MAX_TITLE_LENGTH;
  input.setAttribute('aria-label', '動画タイトル');

  // 確定・取り消しが二重に動かないようにする(Enter確定後のblurなど)
  let finished = false;
  const finish = (save) => {
    if (finished) return;
    finished = true;
    const trimmed = input.value.trim();
    if (save && trimmed && trimmed !== item.title) {
      item.title = trimmed;
      savePlaylists();
      // 再生中の動画なら、プレイヤー下のタイトルも新しいタイトルにする
      if (playing && playing.listId === listId && playing.videoId === item.id) {
        setMarqueeText(nowPlayingEl, item.title);
        const iframe = playerEl.querySelector('iframe');
        if (iframe) iframe.title = item.title;
      }
    }
    // 編集中に行が画面から消えていた(リストの描き直しなど)場合は、描き直さずに終わる
    if (!li.isConnected) return;
    // 行を作り直してタイトル表示(読み上げ用ラベル含む)を反映し、編集ボタンにフォーカスを戻す
    const newLi = createItemElement(listId, item);
    li.replaceWith(newLi);
    newLi.querySelector('.title-edit-btn').focus();
  };

  input.addEventListener('keydown', (e) => {
    e.stopPropagation(); // 行のキー操作(Alt+↑↓での並べ替えなど)を動かさない
    if (e.key === 'Enter') {
      e.preventDefault();
      finish(true);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      finish(false);
    }
  });
  input.addEventListener('blur', () => finish(true));
  // 入力欄のクリックで行の再生処理が動かないようにする
  input.addEventListener('click', (e) => e.stopPropagation());

  titleEl.replaceWith(input);
  input.focus();
  input.select();
}

// ===== URLのコピー =====

// コピーアイコン(重なった2枚の書類。画面の他のアイコンと同じ線画スタイル)
const COPY_ICON = `
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
    <rect x="9" y="9" width="11" height="11" rx="2" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>
    <path d="M5 15V6a2 2 0 0 1 2-2h8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`;
// コピー完了を示すチェックアイコン
const COPIED_ICON = `
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
    <path d="M5 12l5 5L19 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`;
// コピー完了表示(チェックアイコン)を元に戻すまでの時間(ミリ秒)
const COPIED_DISPLAY_MS = 1500;

// 文字列をクリップボードへコピーする(成功すればtrue)
// (Clipboard APIが使えない環境では、一時的なテキスト欄を使う旧方式で代用する)
async function writeClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // 旧方式: 画面外にテキスト欄を作り、選択してコピーする
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    textarea.remove();
    return ok;
  }
}

// 動画のURLをコピーし、ボタンを一時的にチェックアイコンにして結果を知らせる
async function copyItemUrl(url, button) {
  const ok = await writeClipboard(url);
  if (!ok) {
    statusEl.textContent = 'URLをコピーできませんでした';
    return;
  }
  statusEl.textContent = 'URLをコピーしました';
  // 連続で押された場合は前の戻し処理を取り消す
  clearTimeout(button._copiedTimer);
  button.classList.add('copied');
  button.innerHTML = COPIED_ICON;
  button._copiedTimer = setTimeout(() => {
    button.classList.remove('copied');
    button.innerHTML = COPY_ICON;
  }, COPIED_DISPLAY_MS);
}

// ===== 並べ替え =====

// ドラッグハンドルを押したときに並べ替えを開始する
// (マウス・タッチ共通で動くようPointer Eventsで実装)
//   li: ドラッグする要素(動画の行、または再生リストのアコーディオン)
//   onDrop: ドラッグ終了時に呼ぶ処理(DOM上の並び順をデータへ反映する)
function startDrag(e, li, onDrop) {
  if (e.button !== 0) return; // 左ボタン(タッチ含む)のみ
  e.preventDefault(); // テキスト選択などを防ぐ
  e.stopPropagation(); // 動画の行のハンドルが、外側の再生リストのドラッグを起こさないようにする

  // 並べ替えの範囲(ドラッグする要素の親要素の中で並べ替える)
  const ul = li.parentElement;
  const pointerId = e.pointerId;
  li.classList.add('dragging');
  // ドラッグ中はプレイヤー(iframe)にポインタを奪われないようにする
  document.body.classList.add('is-dragging');

  // ドラッグ開始時のポインタ位置と行の位置(ポインタに追従させる計算用)
  const startY = e.clientY;
  const startTop = li.offsetTop;

  // ドラッグ中の行をポインタに追従させる
  // (DOM上の位置が変わった分を差し引き、見た目上はポインタの真下に留める)
  const followPointer = (clientY) => {
    const offset = clientY - startY - (li.offsetTop - startTop);
    li.style.transform = `translateY(${offset}px)`;
  };

  // ポインタ位置に合わせて、ドラッグ中の行をDOM上で移動する
  const onMove = (ev) => {
    if (ev.pointerId !== pointerId) return; // 別の指・ポインタは無視
    // ドラッグ中の行以外で、ポインタより下にある最初の行を探す
    // (アニメーション中の見た目の位置ではなく、本来の配置位置で判定してちらつきを防ぐ)
    const ulTop = ul.getBoundingClientRect().top;
    const others = [...ul.children].filter((el) => el !== li);
    const next = others.find((el) => ev.clientY < ulTop + el.offsetTop + el.offsetHeight / 2) ?? null;

    // 位置が変わる場合のみ、他の行を滑らかに動かしながら挿入する
    const needsMove = next ? li.nextElementSibling !== next : ul.lastElementChild !== li;
    if (needsMove) {
      animateReorder(others, () => ul.insertBefore(li, next));
    }
    followPointer(ev.clientY);
  };

  // ドラッグ終了時、DOM上の並び順をデータに反映して保存する
  const onEnd = (ev) => {
    if (ev.pointerId !== pointerId) return;
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onEnd);
    window.removeEventListener('pointercancel', onEnd);
    li.classList.remove('dragging');
    document.body.classList.remove('is-dragging');

    // ドラッグしていた行を、ポインタ位置から本来の配置位置へ滑らかに戻す
    const lastTransform = li.style.transform;
    li.style.transform = '';
    if (lastTransform && !prefersReducedMotion()) {
      li.animate([{ transform: lastTransform }, { transform: 'none' }], {
        duration: 150,
        easing: 'ease-out',
      });
    }

    // DOM上の並び順をデータに反映して保存する
    onDrop();
  };

  // 行をDOM上で移動するとポインタキャプチャが外れるため、window全体でポインタを追跡する
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onEnd);
  window.addEventListener('pointercancel', onEnd);
}

// 動画一覧(ul)のDOM上の並び順を、再生リストの動画の順番に反映して保存する
function applyItemOrder(listId, ul) {
  const list = findList(listId);
  if (!list || !ul) return;
  const order = [...ul.children].map((el) => el.dataset.id);
  list.items.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  savePlaylists();
}

// アコーディオンのDOM上の並び順を、再生リスト一覧の順番に反映して保存する
function applyListOrder() {
  const order = [...accordionEl.children].map((el) => el.dataset.listId);
  playlists.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  savePlaylists();
}

// 再生リストを1つ上(-1)または下(+1)へ移動する(キーボード操作用)
function moveList(listId, delta) {
  const from = playlists.findIndex((p) => p.id === listId);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= playlists.length) return;

  // 配列内で入れ替えて保存する
  [playlists[from], playlists[to]] = [playlists[to], playlists[from]];
  savePlaylists();

  // 操作中のリストは動かさず、隣のリストを反対側へ移動させる
  // (フォーカス中の要素をDOMから外すとフォーカスが外れるため。他のリストの入力状態も保たれる)
  const section = accordionEl.querySelector(`[data-list-id="${listId}"]`);
  const neighbor = delta < 0 ? section?.previousElementSibling : section?.nextElementSibling;
  if (!section || !neighbor) return;
  animateReorder([...accordionEl.children], () => {
    if (delta < 0) section.after(neighbor);
    else section.before(neighbor);
  });
}

// OSで「視差効果を減らす」が有効ならアニメーションを省略する
function prefersReducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

// DOMの並び替えを行い、位置が変わった要素を元の位置から新しい位置へ滑らかに動かす
// (FLIP方式: 変更前の位置を記録 → 並び替え → 差分だけずらしてから0へ戻す)
function animateReorder(elements, mutate) {
  // 変更前の見た目上の位置を記録(アニメーション途中の位置も含む)
  const before = new Map(elements.map((el) => [el, el.getBoundingClientRect().top]));

  mutate();

  if (prefersReducedMotion()) return;
  elements.forEach((el) => {
    // 途中のアニメーションを止めて、変更後の本来の位置を測る
    el.getAnimations().forEach((a) => a.cancel());
    const delta = before.get(el) - el.getBoundingClientRect().top;
    if (delta === 0) return;
    // 変更前の位置から本来の位置へ移動させる
    el.animate([{ transform: `translateY(${delta}px)` }, { transform: 'none' }], {
      duration: 200,
      easing: 'cubic-bezier(0.2, 0, 0, 1)',
    });
  });
}

// 動画を1つ上(-1)または下(+1)へ移動する(キーボード操作用)
function moveItem(listId, videoId, delta) {
  const list = findList(listId);
  if (!list) return;
  const from = list.items.findIndex((v) => v.id === videoId);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= list.items.length) return;

  // 配列内で入れ替えて保存し、移動後の行にフォーカスを戻す
  [list.items[from], list.items[to]] = [list.items[to], list.items[from]];
  savePlaylists();
  rerenderList(listId)?.querySelector(`.playlist-item[data-id="${videoId}"]`).focus();
}

// ===== 再生 =====

// 指定した動画をプレイヤーに埋め込んで再生する
function playVideo(listId, videoId, li) {
  const item = findList(listId)?.items.find((v) => v.id === videoId);
  if (!item) return;

  playing = { listId, videoId };

  const iframe = document.createElement('iframe');
  iframe.src = `${EMBED_BASE}${videoId}?autoplay=1&rel=0`;
  iframe.title = item.title;
  iframe.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
  iframe.allowFullscreen = true;
  // YouTube埋め込みにはリファラ(オリジン)が必要
  iframe.referrerPolicy = 'strict-origin-when-cross-origin';

  playerEl.replaceChildren(iframe);
  // 再生中タイトルも、スマホ幅で収まらない場合は1行で自動スクロールさせる
  setMarqueeText(nowPlayingEl, item.title);

  // 再生中の強調表示を付け替える(再描画しないのでフォーカスは保たれる)
  // 前に再生していた行はスクロールを止め、新しく再生する行のタイトル・URLをスクロールさせる
  accordionEl.querySelectorAll('.playlist-item.active').forEach((el) => {
    el.classList.remove('active');
    el.querySelectorAll('.marquee').forEach(updateMarquee);
  });
  li.classList.add('active');
  li.querySelectorAll('.marquee').forEach(updateMarquee);
}

// プレイヤーを初期状態(未選択)に戻す
function clearPlayer() {
  playing = null;
  const p = document.createElement('p');
  p.className = 'player-placeholder';
  p.textContent = '再生リストから動画を選択してください';
  playerEl.replaceChildren(p);
  nowPlayingEl.textContent = '';
  // 文字を消したのでスクロール表示も解除する
  updateMarquee(nowPlayingEl);
}

// ===== 動画の追加・削除 =====

// URLから動画を指定の再生リストへ追加する
async function addItem(listId, input, messageEl) {
  const list = findList(listId);
  if (!list) return;

  const id = extractVideoId(input);
  if (!id) {
    messageEl.textContent = 'YouTube動画のURLを認識できませんでした';
    return;
  }
  if (list.items.some((v) => v.id === id)) {
    messageEl.textContent = 'この動画は既にこの再生リストにあります';
    return;
  }

  messageEl.textContent = 'タイトルを取得中…';
  const title = (await fetchTitle(id)) ?? `動画 ${id}`;

  // 取得待ちの間にリストが削除されたり、同じ動画が追加されたりしていないか再確認
  if (!findList(listId)) return;
  if (list.items.some((v) => v.id === id)) {
    messageEl.textContent = 'この動画は既にこの再生リストにあります';
    return;
  }

  // 再生方式は既定値(AVPro)で追加する(一覧のボタンで後から切り替え可能)
  list.items.push({ id, title, url: watchUrl(id), playerType: YAMA_DEFAULT_PLAYER_TYPE });
  savePlaylists();
  // このリストだけ描き直し、続けて追加できるようURL入力欄にフォーカスを戻す
  rerenderList(listId)?.querySelector('.url-input').focus();
}

// 指定の再生リストから動画を削除する
function removeItem(listId, videoId) {
  const list = findList(listId);
  if (!list) return;
  list.items = list.items.filter((v) => v.id !== videoId);
  savePlaylists();
  // 再生中の動画を削除した場合はプレイヤーも停止する
  if (playing && playing.listId === listId && playing.videoId === videoId) clearPlayer();
  rerenderList(listId);
}

// ===== 再生リスト自体の管理(開閉・作成・削除) =====

// 再生リストの開閉を切り替える
function toggleList(listId, section) {
  const list = findList(listId);
  if (!list) return;
  list.open = !list.open;
  savePlaylists();
  applyOpenState(section, list.open);
}

// 新しい再生リストを作成し、名前をすぐ編集できる状態にする
function createNewList() {
  const list = createPlaylist(`再生リスト${playlists.length + 1}`);
  playlists.push(list);
  savePlaylists();
  renderAll();
  const nameInput = accordionEl.querySelector(`[data-list-id="${list.id}"] .acc-name`);
  nameInput.focus();
  nameInput.select();
}

// 削除確認の待ち時間(この時間内に2回目を押すと削除する)
const DELETE_CONFIRM_MS = 3000;

// ボタンを「2回押しで実行」にする(ダイアログを出さない誤操作防止)
//   1回目: ボタンを確認状態(赤色・「もう一度押して削除」)にする
//   2回目: 確認状態のうちに押されたら onConfirm を実行する
//   一定時間経過、またはフォーカスが外れたら元の状態に戻す
// iconOnly: アイコンボタンの場合はtrue(表示はアイコンのまま、赤色と説明文だけで確認状態を示す)
function setupTwoStepDelete(button, onConfirm, { iconOnly = false } = {}) {
  const originalText = button.textContent;
  const originalLabel = button.getAttribute('aria-label');
  const originalTitle = button.title;
  let timer = null;

  // 確認状態を解除して元の表示に戻す
  const reset = () => {
    clearTimeout(timer);
    timer = null;
    button.classList.remove('confirming');
    if (iconOnly) {
      button.title = originalTitle;
    } else {
      button.textContent = originalText;
    }
    button.setAttribute('aria-label', originalLabel);
  };

  button.addEventListener('click', (e) => {
    e.stopPropagation();
    if (button.classList.contains('confirming')) {
      // 2回目: 削除を実行
      reset();
      onConfirm();
      return;
    }
    // 1回目: 確認状態にして、一定時間後に自動で元に戻す
    button.classList.add('confirming');
    if (iconOnly) {
      button.title = 'もう一度押して削除';
    } else {
      button.textContent = 'もう一度押して削除';
    }
    button.setAttribute('aria-label', `${originalLabel}(もう一度押すと削除されます)`);
    timer = setTimeout(reset, DELETE_CONFIRM_MS);
  });

  // 他の場所を操作したら確認状態を解除する
  button.addEventListener('blur', reset);
}

// 再生リストを削除する(2回押しで確認済みの前提)
function deleteList(listId) {
  const list = findList(listId);
  if (!list) return;
  playlists = playlists.filter((p) => p.id !== listId);
  selectedListIds.delete(listId); // 削除したリストは選択からも外す
  savePlaylists();
  // 再生中の動画が含まれるリストを削除した場合はプレイヤーも停止する
  if (playing && playing.listId === listId) clearPlayer();
  renderAll();
}

// ===== YamaPlayer形式JSONのエクスポート・インポート =====

// 日付をファイル名用の文字列(YYYYMMDD-HHMMSS)にする
function formatFileDate(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`
    + `-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

// Windows(NTFS)のファイル名に使えない文字を、見た目の近い全角文字に置き換えるための対応表
const INVALID_FILENAME_CHARS = {
  '\\': '＼', '/': '／', ':': '：', '*': '＊', '?': '？',
  '"': '＂', '<': '＜', '>': '＞', '|': '｜',
};

// Windowsで予約されているデバイス名(拡張子付きでもファイル名に使えない)
const RESERVED_FILENAME_RE = /^(CON|PRN|AUX|NUL|COM[0-9¹²³]|LPT[0-9¹²³])$/i;

// 拡張子を除いたファイル名の最大文字数(NTFSの上限255文字から拡張子分を差し引いて余裕を持たせる)
const MAX_FILENAME_BASE_LENGTH = 200;

// 文字列をWindows(NTFS)で使用可能なファイル名(拡張子なし)に変換する
function toSafeFileName(name) {
  let safe = name
    // 使用不可の記号を全角文字に置き換える
    .replace(/[\\/:*?"<>|]/g, (c) => INVALID_FILENAME_CHARS[c])
    // 制御文字(改行・タブなど)は空白に置き換える
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    // 末尾のピリオドと空白はWindowsでは自動的に削除されるため取り除く
    .replace(/[. ]+$/, '')
    .trim();
  // 予約デバイス名と一致する場合は末尾に「_」を付けて回避する
  if (RESERVED_FILENAME_RE.test(safe)) safe += '_';
  // 長すぎる場合は切り詰める
  // (NTFSはUTF-16の単位で長さを数えるため、サロゲートペアを壊さないよう1文字ずつ足していく)
  if (safe.length > MAX_FILENAME_BASE_LENGTH) {
    let cut = '';
    for (const ch of safe) {
      if (cut.length + ch.length > MAX_FILENAME_BASE_LENGTH) break;
      cut += ch;
    }
    safe = cut.replace(/[. ]+$/, '');
  }
  return safe;
}

// エクスポートするファイル名を決める
// (再生リストを選択している場合はリスト名を「_」で結合した名前、未選択なら既定名に、日時を付ける)
function exportFileName(targets) {
  const date = formatFileDate(new Date());
  const hasSelection = playlists.some((p) => selectedListIds.has(p.id));
  if (hasSelection) {
    const base = toSafeFileName(targets.map((p) => p.name).join('_'));
    // 置換の結果が空になった場合は既定名にする
    if (base) return `${base}-${date}.json`;
  }
  return `yamaplayer-playlists-${date}.json`;
}

// エクスポート対象の再生リストを返す
// (チェックされたリストがあればそれだけを画面の並び順で、無ければ全てのリスト)
function getExportTargets() {
  const selected = playlists.filter((p) => selectedListIds.has(p.id));
  return selected.length > 0 ? selected : playlists;
}

// エクスポートボタンの説明と選択件数バッジを、現在の選択状態に合わせて更新する
function updateExportButton() {
  const count = playlists.filter((p) => selectedListIds.has(p.id)).length;
  const label = count > 0
    ? `選択した再生リスト(${count}件)をYamaPlayer形式(json)でエクスポート`
    : '全ての再生リストをYamaPlayer形式(json)でエクスポート';
  exportBtn.title = label;
  exportBtn.setAttribute('aria-label', label);
  // 選択件数をボタン右上のバッジに表示する(未選択なら非表示)
  exportCountEl.textContent = count > 0 ? String(count) : '';
  exportCountEl.hidden = count === 0;
}

// エクスポート対象の再生リストをYamaPlayer形式のJSONファイルとしてダウンロードする
// (ブラウザ内でファイルを生成して保存するだけで、外部へは送信しない)
function exportJson() {
  const targets = getExportTargets();
  if (targets.length === 0) {
    statusEl.textContent = 'エクスポートする再生リストがありません';
    return;
  }
  const json = toYamaPlayerJson(targets);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);

  // 一時的なリンクを作ってクリックし、ダウンロードさせる
  const a = document.createElement('a');
  a.href = url;
  a.download = exportFileName(targets);
  document.body.appendChild(a);
  a.click();
  a.remove();
  // ダウンロード開始前に解放されないよう、少し待ってからURLを解放する
  setTimeout(() => URL.revokeObjectURL(url), 1000);

  statusEl.textContent = `${targets.length} 件の再生リストをエクスポートしました`;
}

// YamaPlayer形式のJSONファイルを読み込んで解析する
// (失敗した場合や再生リストが無い場合はメッセージを表示してnullを返す)
async function readYamaPlayerFile(file, messageEl) {
  let result;
  try {
    result = parseYamaPlayerJson(await file.text(), extractVideoId, watchUrl);
  } catch (err) {
    messageEl.textContent = `読み込みに失敗しました: ${err.message}`;
    return null;
  }
  if (result.playlists.length === 0) {
    messageEl.textContent = 'ファイルに再生リストが含まれていません';
    return null;
  }
  return result;
}

// 選択されたYamaPlayer形式のJSONファイルを読み込み、再生リストとして追加する
// (既存の再生リストは残したまま、末尾に追加する)
async function importJson(file) {
  const result = await readYamaPlayerFile(file, statusEl);
  if (!result) return;

  // 取り込んだリストを本ツールの形式に整えて追加する(中身をすぐ確認できるよう開いた状態で追加)
  result.playlists.forEach((p, i) => {
    const list = createPlaylist(p.name || `インポート${i + 1}`, p.items, true);
    list.active = p.active;
    list.youtubeListId = p.youtubeListId;
    playlists.push(list);
  });
  savePlaylists();
  renderAll();

  const itemCount = result.playlists.reduce((sum, p) => sum + p.items.length, 0);
  let text = `${result.playlists.length} 件の再生リスト(動画 ${itemCount} 件)をインポートしました`;
  if (result.skipped > 0) {
    text += `。YouTube以外または重複の ${result.skipped} 件は取り込んでいません`;
  }
  statusEl.textContent = text;
}

// YamaPlayer形式のJSONファイルに含まれる動画を、既存の再生リストの末尾に追加する
// (ファイル内の全再生リストの動画をまとめて追加し、既にある動画は追加しない)
async function importJsonIntoList(file, listId) {
  const list = findList(listId);
  if (!list) return;
  // 結果メッセージは追加先の再生リスト内に表示する
  const listMessageEl = () => accordionEl.querySelector(`[data-list-id="${listId}"] .acc-body .message`);

  const result = await readYamaPlayerFile(file, listMessageEl() ?? statusEl);
  if (!result) return;
  // 読み込み中にリストが削除されていないか再確認
  if (!findList(listId)) return;

  // 既存の動画と重複しないものだけを追加する
  let added = 0;
  let duplicated = 0;
  result.playlists.forEach((p) => {
    p.items.forEach((item) => {
      if (list.items.some((v) => v.id === item.id)) {
        duplicated++;
        return;
      }
      list.items.push(item);
      added++;
    });
  });

  // 追加結果がすぐ見えるよう、追加先のリストを開いて描き直す
  list.open = true;
  savePlaylists();
  const el = rerenderList(listId);

  let text = `動画 ${added} 件を追加しました`;
  if (duplicated > 0) text += `。既にある ${duplicated} 件は追加していません`;
  if (result.skipped > 0) text += `。YouTube以外または重複の ${result.skipped} 件は取り込んでいません`;
  const messageEl = el?.querySelector('.acc-body .message') ?? statusEl;
  messageEl.textContent = text;
}

// ===== イベント登録 =====
newListBtn.addEventListener('click', createNewList);

// 画面下部の通知メッセージのクリアボタン
document.getElementById('status-clear').addEventListener('click', () => clearMessage(statusEl));
// 画面下部の通知メッセージも一定時間後に自動で消す
enableAutoClearMessage(statusEl);

// エクスポートボタン
exportBtn.addEventListener('click', exportJson);

// ドロップエリア: クリックはlabelの機能でファイル選択欄が開く。
// キーボード操作(Enter/Space)でも同様に開けるようにする
dropZone.addEventListener('keydown', (e) => {
  if (e.target !== dropZone) return; // 中のリンクでのEnterはリンク本来の動作にする
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    importFileInput.click();
  }
});
importFileInput.addEventListener('change', async () => {
  const file = importFileInput.files[0];
  if (file) await importJson(file);
  // 同じファイルを続けて選んでも反応するよう選択をリセットする
  importFileInput.value = '';
});

// ===== ドラッグ&ドロップでのインポート =====
// ページ上のどこにJSONファイルをドロップしてもインポートできるようにする
// ・既存の再生リストの上にドロップした場合: そのリストに動画を追加する
// ・それ以外の場所にドロップした場合: 新しい再生リストとして追加する

// ドロップ先の案内文
const DROP_LABEL_NEW = 'ドロップして新しい再生リストとしてインポート';
const DROP_LABEL_ADD = 'ドロップしてこの再生リストに動画を追加';

// ドラッグ中のデータにファイルが含まれているかを判定する
// (ページ内の文字列やリンクのドラッグには反応しないようにするため)
function isFileDrag(e) {
  return e.dataTransfer && [...e.dataTransfer.types].includes('Files');
}

// 子要素への出入りでもdragenter/dragleaveが発生するため、回数を数えて
// ページ全体から出たときだけ強調表示を消す
let fileDragDepth = 0;

// ドラッグ中のポインタ位置にある再生リストの要素を返す(リスト外ならnull)
function findDropTargetList(e) {
  return e.target instanceof Element ? e.target.closest('.acc') : null;
}

// ドロップ先として強調表示する再生リストを切り替え、画面下部の案内文も合わせて変える
function setDropTargetList(section) {
  accordionEl.querySelectorAll('.acc.drop-target').forEach((el) => {
    if (el !== section) el.classList.remove('drop-target');
  });
  section?.classList.add('drop-target');
  document.body.dataset.dropLabel = section ? DROP_LABEL_ADD : DROP_LABEL_NEW;
}

// ドロップ待ちの強調表示を切り替える(終了時はリストの強調表示も消す)
function setFileDragging(on) {
  document.body.classList.toggle('is-file-dragging', on);
  if (!on) setDropTargetList(null);
}

window.addEventListener('dragenter', (e) => {
  if (!isFileDrag(e)) return;
  e.preventDefault();
  fileDragDepth++;
  setFileDragging(true);
});

window.addEventListener('dragover', (e) => {
  if (!isFileDrag(e)) return;
  // preventDefaultしないとドロップが許可されず、ブラウザがファイルを開いてしまう
  e.preventDefault();
  e.dataTransfer.dropEffect = 'copy';
  // ポインタ下の再生リストをドロップ先として強調表示する
  setDropTargetList(findDropTargetList(e));
});

window.addEventListener('dragleave', (e) => {
  if (!isFileDrag(e)) return;
  fileDragDepth = Math.max(0, fileDragDepth - 1);
  if (fileDragDepth === 0) setFileDragging(false);
});

window.addEventListener('drop', async (e) => {
  if (!isFileDrag(e)) return;
  // ブラウザがファイルを開いてページ遷移するのを防ぐ
  e.preventDefault();
  fileDragDepth = 0;
  // ドロップ先の再生リスト(強調表示を消す前に取得しておく)
  const targetList = findDropTargetList(e);
  setFileDragging(false);

  // 複数ファイルが落とされた場合は先頭のJSONファイルだけを読み込む
  const files = [...e.dataTransfer.files];
  const file = files.find((f) => f.name.toLowerCase().endsWith('.json') || f.type === 'application/json');
  if (!file) {
    statusEl.textContent = 'JSONファイルをドロップしてください';
    return;
  }
  // 再生リストの上なら動画を追加、それ以外は新しい再生リストとして取り込む
  if (targetList) {
    await importJsonIntoList(file, targetList.dataset.listId);
  } else {
    await importJson(file);
  }
});

// ===== 初期表示 =====
// 旧データの移行や初期リスト作成の結果をすぐ保存しておく
savePlaylists();
renderAll();
