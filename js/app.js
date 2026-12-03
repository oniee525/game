// 게임 화면 동작: 그리기, 되돌리기, 난이도 바꾸기, 자동 저장
(function () {
  'use strict';

  var S = window.Slither;
  var SAVE_KEY = 'slitherlink-save-v1';
  var SVG_NS = 'http://www.w3.org/2000/svg';
  var PAD = 0.4; // 판 바깥 여백 (칸 크기 = 1)

  var boardEl = document.getElementById('board');
  var statusEl = document.getElementById('status');
  var undoBtn = document.getElementById('undo');
  var redoBtn = document.getElementById('redo');
  var newBtn = document.getElementById('new');
  var diffBtns = Array.prototype.slice.call(document.querySelectorAll('.difficulty button'));

  // 저장 데이터 모양:
  // { current: 'easy', games: { easy: game, normal: game, hard: game } }
  // game = { puzzle, state: [0|1|-1...], history: [[선번호, 전, 후]...], future: [...], solved }
  var save = loadSave();
  var game = null;     // 지금 풀고 있는 판
  var grid = null;     // 격자 구조 (S.makeGrid 결과)
  var edgeEls = [];    // 선 그림들
  var crossEls = [];   // X 그림들
  var clueEls = [];    // 숫자 그림들
  var busy = false;    // 퍼즐 만드는 중

  // ------------------------------------------------------------
  // 저장 / 불러오기 (브라우저의 localStorage 에 저장)
  // ------------------------------------------------------------
  function loadSave() {
    try {
      var raw = localStorage.getItem(SAVE_KEY);
      if (raw) {
        var data = JSON.parse(raw);
        if (data && data.games) return data;
      }
    } catch (e) { /* 저장소를 못 쓰는 환경이면 새로 시작 */ }
    return { current: 'easy', games: {} };
  }

  function persist() {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) { /* 무시 */ }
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

  function requestPuzzle(difficulty, cb) {
    if (worker) {
      var id = ++requestId;
      pending[id] = cb;
      worker.postMessage({ id: id, difficulty: difficulty });
    } else {
      setTimeout(function () {
        try { cb(null, S.generate(difficulty)); } catch (err) { cb(String(err)); }
      }, 30);
    }
  }

  function newGame(difficulty) {
    busy = true;
    showStatus('퍼즐 만드는 중…');
    updateButtons();
    requestPuzzle(difficulty, function (err, puzzle) {
      busy = false;
      if (err || !puzzle) {
        showStatus('퍼즐을 만들지 못했어. 다시 시도해줘.', '다시 시도', function () { newGame(difficulty); });
        return;
      }
      // 그사이 사용자가 다른 난이도로 바꿨으면 이 결과는 저장만 해둔다
      var g = {
        puzzle: puzzle,
        state: new Array(puzzle.solution.length).fill(S.UNKNOWN),
        history: [],
        future: [],
        solved: false
      };
      save.games[difficulty] = g;
      persist();
      if (save.current === difficulty) openGame(difficulty);
    });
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
    var fontSize = 0.62;

    var clueLayer = el('g', {}, boardEl);
    var crossLayer = el('g', {}, boardEl);
    var edgeLayer = el('g', {}, boardEl);
    var dotLayer = el('g', {}, boardEl);

    for (var i = 0; i < R * C; i++) {
      var n = game.puzzle.clues[i];
      if (n < 0) { clueEls.push(null); continue; }
      var t = el('text', {
        x: (i % C) + 0.5, y: Math.floor(i / C) + 0.53,
        'font-size': fontSize, 'class': 'clue'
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
    updateButtons();
  }

  function updateButtons() {
    var playable = !!game && !busy;
    undoBtn.disabled = !playable || game.solved || game.history.length === 0;
    redoBtn.disabled = !playable || game.solved || game.future.length === 0;
    newBtn.disabled = busy;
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
    persist();
    render();
  }

  // 탭한 위치에서 가장 가까운 선 찾기
  function edgeAt(x, y) {
    var R = grid.R, C = grid.C;
    var best = -1, bestDist = 0.4; // 이보다 멀면(칸 한가운데 등) 무시

    // 가로선 후보
    var hr = Math.round(y), hc = Math.floor(x);
    if (hr >= 0 && hr <= R && hc >= 0 && hc < C) {
      var dh = Math.abs(y - hr);
      if (dh < bestDist) { bestDist = dh; best = grid.hIdx(hr, hc); }
    }
    // 세로선 후보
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
    // 빈칸 → 선 → X → 빈칸
    var cur = game.state[e];
    var next = cur === S.UNKNOWN ? S.LINE : cur === S.LINE ? S.CROSS : S.UNKNOWN;
    setEdge(e, next, true);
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
    if (busy) return;
    if (game && !game.solved && game.history.length > 0 &&
        !window.confirm('지금 퍼즐을 버리고 새 퍼즐을 만들까?')) return;
    newGame(save.current);
  });

  diffBtns.forEach(function (b) {
    b.addEventListener('click', function () {
      if (busy || b.dataset.diff === save.current) return;
      openGame(b.dataset.diff);
    });
  });

  // ------------------------------------------------------------
  // 시작
  // ------------------------------------------------------------
  openGame(S.DIFFICULTIES[save.current] ? save.current : 'easy');

  // 오프라인에서도 열리도록 서비스 워커 등록
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function () { /* 무시 */ });
    });
  }
})();
