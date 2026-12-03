// 게임 화면 동작: 그리기, 도구, 되돌리기, 난이도, 퍼즐 번호, 기록, 자동 저장
(function () {
  'use strict';

  var S = window.Slither;
  var SAVE_KEY = 'slitherlink-save-v1';
  var SAVE_VERSION = 2;
  var SVG_NS = 'http://www.w3.org/2000/svg';
  var PAD = 0.4; // 판 바깥 여백 (칸 크기 = 1)
  var DIFFS = ['easy', 'normal', 'hard'];

  var boardEl = document.getElementById('board');
  var statusEl = document.getElementById('status');
  var infoEl = document.getElementById('puzzle-info');
  var undoBtn = document.getElementById('undo');
  var redoBtn = document.getElementById('redo');
  var newBtn = document.getElementById('new');
  var recordsBtn = document.getElementById('records');
  var dialogEl = document.getElementById('records-dialog');
  var recordTabsEl = document.getElementById('record-tabs');
  var recordSummaryEl = document.getElementById('record-summary');
  var recordListEl = document.getElementById('record-list');
  var openByIdForm = document.getElementById('open-by-id');
  var idInput = document.getElementById('puzzle-id-input');
  var diffBtns = toArray(document.querySelectorAll('.difficulty button'));
  var toolBtns = toArray(document.querySelectorAll('.toolbox button'));

  // 저장 데이터 모양:
  // {
  //   version: 2,
  //   current: 'easy',                 지금 난이도
  //   tool: 'auto',                    지금 도구
  //   games: { easy: game, ... },      난이도별 풀던 판
  //   solved: { easy: [{ id, at }], ... }  완성한 퍼즐 번호와 완성 시각
  // }
  // game = { puzzle, state, history: [[선번호, 전, 후]...], future: [...], solved }
  var save = loadSave();
  var game = null;     // 지금 풀고 있는 판
  var grid = null;     // 격자 구조 (S.makeGrid 결과)
  var edgeEls = [];    // 선 그림들
  var crossEls = [];   // X 그림들
  var clueEls = [];    // 숫자 그림들
  var busy = false;    // 퍼즐 만드는 중
  var recordTab = save.current; // 기록 창에서 보고 있는 난이도

  function toArray(list) { return Array.prototype.slice.call(list); }

  function formatId(id) { return Number(id).toLocaleString('ko-KR'); }

  // ------------------------------------------------------------
  // 저장 / 불러오기 (브라우저의 localStorage 에 저장)
  // ------------------------------------------------------------
  function emptySave() {
    return { version: SAVE_VERSION, current: 'easy', tool: 'auto', games: {}, solved: { easy: [], normal: [], hard: [] } };
  }

  function loadSave() {
    var data = null;
    try {
      var raw = localStorage.getItem(SAVE_KEY);
      if (raw) data = JSON.parse(raw);
    } catch (e) { data = null; }
    var fresh = emptySave();
    if (!data || typeof data !== 'object') return fresh;

    if (S.DIFFICULTIES[data.current]) fresh.current = data.current;
    if (['auto', 'line', 'cross', 'erase'].indexOf(data.tool) >= 0) fresh.tool = data.tool;
    if (data.solved) {
      DIFFS.forEach(function (d) { if (Array.isArray(data.solved[d])) fresh.solved[d] = data.solved[d]; });
    }
    // 예전 버전에서 저장된 판은 번호가 없으니 버리고, 번호 있는 판만 이어서 푼다
    if (data.games) {
      DIFFS.forEach(function (d) {
        var g = data.games[d];
        if (g && g.puzzle && typeof g.puzzle.id === 'number') fresh.games[d] = g;
      });
    }
    return fresh;
  }

  function persist() {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) { /* 무시 */ }
  }

  function isSolvedId(difficulty, id) {
    return save.solved[difficulty].some(function (r) { return r.id === id; });
  }

  function recordSolved(difficulty, id) {
    if (isSolvedId(difficulty, id)) return;
    save.solved[difficulty].push({ id: id, at: new Date().toISOString() });
  }

  // ------------------------------------------------------------
  // 퍼즐 생성 (웹 워커 사용, 안 되면 직접 생성)
  // ------------------------------------------------------------
  var worker = null;
  var requestId = 0;
  var pending = {};
  try {
    worker = new Worker('js/worker.js');
    worker.onmessage = function (event) {
      var cb = pending[event.data.id];
      delete pending[event.data.id];
      if (cb) cb(event.data.error, event.data.puzzle);
    };
    worker.onerror = function () { worker = null; };
  } catch (e) { worker = null; }

  function requestPuzzle(difficulty, puzzleId, cb) {
    if (worker) {
      var id = ++requestId;
      pending[id] = cb;
      worker.postMessage({ id: id, difficulty: difficulty, puzzleId: puzzleId });
    } else {
      setTimeout(function () {
        try { cb(null, S.generateById(difficulty, puzzleId)); } catch (err) { cb(String(err)); }
      }, 30);
    }
  }

  // 아직 안 푼 번호 중에서 무작위로 고르기
  function randomUnsolvedId(difficulty) {
    var id;
    for (var tries = 0; tries < 200; tries++) {
      id = 1 + Math.floor(Math.random() * S.MAX_ID);
      if (!isSolvedId(difficulty, id)) return id;
    }
    return id;
  }

  function newGame(difficulty, puzzleId) {
    if (!puzzleId) puzzleId = randomUnsolvedId(difficulty);
    busy = true;
    showStatus('퍼즐 만드는 중…');
    updateButtons();
    requestPuzzle(difficulty, puzzleId, function (err, puzzle) {
      busy = false;
      if (err || !puzzle) {
        showStatus('퍼즐을 만들지 못했어. 다시 시도해줘.', '다시 시도', function () { newGame(difficulty, puzzleId); });
        return;
      }
      save.games[difficulty] = {
        puzzle: puzzle,
        state: new Array(puzzle.solution.length).fill(S.UNKNOWN),
        history: [],
        future: [],
        solved: false
      };
      persist();
      if (save.current === difficulty) openGame(difficulty);
    });
  }

  // 지금 판을 버려도 되는지 물어보기 (진행 중일 때만)
  function confirmLeave() {
    if (!game || game.solved || game.history.length === 0) return true;
    return window.confirm('지금 퍼즐을 버리고 다른 퍼즐을 열까?');
  }

  // ------------------------------------------------------------
  // 판 열기 / 그리기
  // ------------------------------------------------------------
  function openGame(difficulty) {
    save.current = difficulty;
    persist();
    diffBtns.forEach(function (b) { b.classList.toggle('active', b.dataset.diff === difficulty); });

    var g = save.games[difficulty];
    if (!g || !g.puzzle) {
      game = null;
      clearBoard();
      newGame(difficulty);
      return;
    }
    game = g;
    grid = S.makeGrid(g.puzzle.rows, g.puzzle.cols);
    buildBoard();
    render();
  }

  function clearBoard() {
    while (boardEl.firstChild) boardEl.removeChild(boardEl.firstChild);
    var cfg = S.DIFFICULTIES[save.current];
    boardEl.setAttribute('viewBox', (-PAD) + ' ' + (-PAD) + ' ' + (cfg.cols + PAD * 2) + ' ' + (cfg.rows + PAD * 2));
    edgeEls = []; crossEls = []; clueEls = [];
    infoEl.textContent = '';
    updateButtons();
  }

  function el(name, attrs, parent) {
    var node = document.createElementNS(SVG_NS, name);
    for (var k in attrs) node.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(node);
    return node;
  }

  function edgeCoords(e) {
    // 선의 양 끝 좌표 (x = 열, y = 행)
    var C = grid.C;
    if (e < grid.H) {
      var r = Math.floor(e / C), c = e % C;
      return [c, r, c + 1, r];
    }
    var i = e - grid.H, rr = Math.floor(i / (C + 1)), cc = i % (C + 1);
    return [cc, rr, cc, rr + 1];
  }

  function buildBoard() {
    clearBoard();
    var R = grid.R, C = grid.C;
    var size = Math.max(R, C);
    var lineW = size >= 10 ? 0.11 : 0.13;
    var dotR = size >= 10 ? 0.07 : 0.08;

    var clueLayer = el('g', {}, boardEl);
    var crossLayer = el('g', {}, boardEl);
    var edgeLayer = el('g', {}, boardEl);
    var dotLayer = el('g', {}, boardEl);

    for (var i = 0; i < R * C; i++) {
      var n = game.puzzle.clues[i];
      if (n < 0) { clueEls.push(null); continue; }
      var t = el('text', {
        x: (i % C) + 0.5, y: Math.floor(i / C) + 0.53,
        'font-size': 0.62, 'class': 'clue'
      }, clueLayer);
      t.textContent = String(n);
      clueEls.push(t);
    }

    for (var e = 0; e < grid.E; e++) {
      var p = edgeCoords(e);
      edgeEls.push(el('line', {
        x1: p[0], y1: p[1], x2: p[2], y2: p[3],
        'stroke-width': lineW, 'class': 'edge'
      }, edgeLayer));
      var mx = (p[0] + p[2]) / 2, my = (p[1] + p[3]) / 2, d = 0.09;
      var gx = el('g', { 'class': 'cross', 'stroke-width': 0.05 }, crossLayer);
      el('line', { x1: mx - d, y1: my - d, x2: mx + d, y2: my + d }, gx);
      el('line', { x1: mx - d, y1: my + d, x2: mx + d, y2: my - d }, gx);
      crossEls.push(gx);
    }

    for (var r = 0; r <= R; r++) {
      for (var c = 0; c <= C; c++) el('circle', { cx: c, cy: r, r: dotR, 'class': 'dot' }, dotLayer);
    }
  }

  function render() {
    if (!game) return;
    var st = game.state;
    for (var e = 0; e < grid.E; e++) {
      edgeEls[e].classList.toggle('on', st[e] === S.LINE);
      crossEls[e].classList.toggle('on', st[e] === S.CROSS);
    }
    for (var i = 0; i < clueEls.length; i++) {
      if (!clueEls[i]) continue;
      var n = game.puzzle.clues[i], cnt = 0;
      for (var k = 0; k < 4; k++) if (st[grid.cellEdges[i][k]] === S.LINE) cnt++;
      // 0은 처음부터 맞는 상태라 회색 처리하면 헷갈려서 1~3만 표시
      clueEls[i].classList.toggle('done', n > 0 && cnt === n);
      clueEls[i].classList.toggle('over', cnt > n);
    }
    boardEl.classList.toggle('solved', !!game.solved);
    if (game.solved) {
      showStatus('완성! 🎉', '새 퍼즐', function () { newGame(save.current); }, true);
    } else if (!busy) {
      hideStatus();
    }
    renderInfo();
    renderCounts();
    updateButtons();
  }

  function renderInfo() {
    if (!game) { infoEl.textContent = ''; return; }
    var p = game.puzzle;
    var label = S.DIFFICULTIES[save.current].label;
    infoEl.textContent = p.rows + '×' + p.cols + ' ' + label + ' · 퍼즐 번호 ' + formatId(p.id);
    if (isSolvedId(save.current, p.id)) {
      var mark = document.createElement('span');
      mark.className = 'solved-mark';
      mark.textContent = ' ✓ 푼 퍼즐';
      infoEl.appendChild(mark);
    }
  }

  function renderCounts() {
    DIFFS.forEach(function (d) {
      var node = document.querySelector('[data-count="' + d + '"]');
      if (node) node.textContent = String(save.solved[d].length);
    });
  }

  function updateButtons() {
    var playable = !!game && !busy;
    undoBtn.disabled = !playable || game.solved || game.history.length === 0;
    redoBtn.disabled = !playable || game.solved || game.future.length === 0;
    newBtn.disabled = busy;
    toolBtns.forEach(function (b) {
      var on = b.dataset.tool === save.tool;
      b.classList.toggle('active', on);
      b.setAttribute('aria-checked', on ? 'true' : 'false');
    });
  }

  function showStatus(text, btnText, onClick, isWin) {
    statusEl.textContent = '';
    statusEl.classList.toggle('win', !!isWin);
    var msg = document.createElement('div');
    msg.textContent = text;
    statusEl.appendChild(msg);
    if (btnText) {
      var b = document.createElement('button');
      b.type = 'button';
      b.textContent = btnText;
      b.addEventListener('click', onClick);
      statusEl.appendChild(b);
    }
    statusEl.hidden = false;
  }

  function hideStatus() { statusEl.hidden = true; }

  // ------------------------------------------------------------
  // 입력 처리
  // ------------------------------------------------------------
  function setEdge(e, value, record) {
    var before = game.state[e];
    if (before === value) return;
    game.state[e] = value;
    if (record) {
      game.history.push([e, before, value]);
      game.future = [];
    }
    game.solved = S.isSolved(game.puzzle, game.state);
    if (game.solved) recordSolved(save.current, game.puzzle.id);
    persist();
    render();
  }

  // 도구에 따라 탭했을 때 바뀔 값
  function nextValue(cur) {
    switch (save.tool) {
      case 'line': return cur === S.LINE ? S.UNKNOWN : S.LINE;
      case 'cross': return cur === S.CROSS ? S.UNKNOWN : S.CROSS;
      case 'erase': return S.UNKNOWN;
      default: // 자동: 빈칸 → 선 → X → 빈칸
        return cur === S.UNKNOWN ? S.LINE : cur === S.LINE ? S.CROSS : S.UNKNOWN;
    }
  }

  // 탭한 위치에서 가장 가까운 선 찾기
  function edgeAt(x, y) {
    var R = grid.R, C = grid.C;
    var best = -1, bestDist = 0.4; // 이보다 멀면(칸 한가운데 등) 무시

    var hr = Math.round(y), hc = Math.floor(x);
    if (hr >= 0 && hr <= R && hc >= 0 && hc < C) {
      var dh = Math.abs(y - hr);
      if (dh < bestDist) { bestDist = dh; best = grid.hIdx(hr, hc); }
    }
    var vc = Math.round(x), vr = Math.floor(y);
    if (vc >= 0 && vc <= C && vr >= 0 && vr < R) {
      var dv = Math.abs(x - vc);
      if (dv < bestDist) { bestDist = dv; best = grid.vIdx(vr, vc); }
    }
    return best;
  }

  boardEl.addEventListener('click', function (ev) {
    if (!game || busy || game.solved) return;
    var ctm = boardEl.getScreenCTM();
    if (!ctm) return;
    var pt = boardEl.createSVGPoint();
    pt.x = ev.clientX; pt.y = ev.clientY;
    var p = pt.matrixTransform(ctm.inverse());
    var e = edgeAt(p.x, p.y);
    if (e < 0) return;
    setEdge(e, nextValue(game.state[e]), true);
  });

  toolBtns.forEach(function (b) {
    b.addEventListener('click', function () {
      save.tool = b.dataset.tool;
      persist();
      updateButtons();
    });
  });

  undoBtn.addEventListener('click', function () {
    if (!game || game.solved || !game.history.length) return;
    var move = game.history.pop();
    game.future.push(move);
    setEdge(move[0], move[1], false);
  });

  redoBtn.addEventListener('click', function () {
    if (!game || game.solved || !game.future.length) return;
    var move = game.future.pop();
    game.history.push(move);
    setEdge(move[0], move[2], false);
  });

  newBtn.addEventListener('click', function () {
    if (busy || !confirmLeave()) return;
    newGame(save.current);
  });

  diffBtns.forEach(function (b) {
    b.addEventListener('click', function () {
      if (busy || b.dataset.diff === save.current) return;
      openGame(b.dataset.diff);
    });
  });

  // ------------------------------------------------------------
  // 기록 창
  // ------------------------------------------------------------
  function renderRecords() {
    recordTabsEl.textContent = '';
    DIFFS.forEach(function (d) {
      var b = document.createElement('button');
      b.type = 'button';
      b.textContent = S.DIFFICULTIES[d].label + ' ' + save.solved[d].length;
      b.classList.toggle('active', d === recordTab);
      b.addEventListener('click', function () { recordTab = d; renderRecords(); });
      recordTabsEl.appendChild(b);
    });

    document.querySelector('label[for="puzzle-id-input"]').textContent =
      S.DIFFICULTIES[recordTab].label + ' 퍼즐을 번호로 열기';

    var list = save.solved[recordTab].slice().sort(function (a, b) { return a.id - b.id; });
    recordSummaryEl.textContent = S.DIFFICULTIES[recordTab].label + '에서 완성한 퍼즐 ' + list.length + '개' +
      (list.length ? ' · 번호를 누르면 다시 풀 수 있어' : '');

    recordListEl.textContent = '';
    if (!list.length) {
      var empty = document.createElement('p');
      empty.className = 'record-empty';
      empty.textContent = '아직 완성한 퍼즐이 없어.';
      recordListEl.appendChild(empty);
      return;
    }
    list.forEach(function (r) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'record-chip';
      b.textContent = '✓ ' + formatId(r.id);
      if (r.at) b.title = new Date(r.at).toLocaleString('ko-KR') + ' 완성';
      b.addEventListener('click', function () { openPuzzleById(recordTab, r.id); });
      recordListEl.appendChild(b);
    });
  }

  function openPuzzleById(difficulty, id) {
    if (busy) return;
    var g = save.games[difficulty];
    var alreadyOpen = g && g.puzzle && g.puzzle.id === id;
    if (!alreadyOpen && difficulty === save.current && !confirmLeave()) return;
    if (!alreadyOpen && difficulty !== save.current) {
      var other = save.games[difficulty];
      if (other && !other.solved && other.history.length > 0 &&
          !window.confirm(S.DIFFICULTIES[difficulty].label + '에서 풀던 퍼즐을 버리고 이 퍼즐을 열까?')) return;
    }
    closeDialog();
    if (alreadyOpen) { openGame(difficulty); return; }
    save.current = difficulty;
    diffBtns.forEach(function (b) { b.classList.toggle('active', b.dataset.diff === difficulty); });
    game = null;
    clearBoard();
    newGame(difficulty, id);
  }

  function closeDialog() {
    if (dialogEl.open) dialogEl.close();
  }

  recordsBtn.addEventListener('click', function () {
    recordTab = save.current;
    renderRecords();
    idInput.value = '';
    if (typeof dialogEl.showModal === 'function') dialogEl.showModal();
    else dialogEl.setAttribute('open', '');
  });

  openByIdForm.addEventListener('submit', function (ev) {
    ev.preventDefault();
    var id = parseInt(idInput.value, 10);
    if (!(id >= 1 && id <= S.MAX_ID)) {
      idInput.setCustomValidity('1부터 ' + formatId(S.MAX_ID) + ' 사이 번호를 넣어줘');
      idInput.reportValidity();
      return;
    }
    openPuzzleById(recordTab, id);
  });
  idInput.addEventListener('input', function () { idInput.setCustomValidity(''); });

  // ------------------------------------------------------------
  // 시작
  // ------------------------------------------------------------
  openGame(save.current);

  // 오프라인에서도 열리도록 서비스 워커 등록
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function () { /* 무시 */ });
    });
  }
})();
