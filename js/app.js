// 게임 화면 동작: 그리기(탭/드래그), 도구, 되돌리기, 난이도, 퍼즐 번호, 기록, 타이머, 설정, 자동 저장
(function () {
  'use strict';

  var S = window.Slither;
  var SAVE_KEY = 'slitherlink-save-v1';
  var SAVE_VERSION = 3;
  var SVG_NS = 'http://www.w3.org/2000/svg';
  var PAD = 0.4; // 판 바깥 여백 (칸 크기 = 1)
  var DIFFS = Object.keys(S.DIFFICULTIES); // '5-easy', '5-hard', '7-easy', ...
  var DEFAULT_DIFF = '5-easy';
  // 예전 버전 난이도 이름 → 새 이름 (만드는 방식이 같아서 퍼즐 번호도 그대로 유지)
  var OLD_DIFFS = { easy: '5-easy', normal: '7-easy', hard: '10-hard' };
  var TOOLS = ['line', 'cross', 'erase', 'cell'];
  var EDGE = 0, CELL = 1;           // 바뀐 것이 선인지 칸인지
  var CELL_NONE = 0, CELL_IN = 1, CELL_OUT = 2;

  var DEFAULT_SETTINGS = {
    timer: true,       // 타이머 보이기
    drag: true,        // 드래그로 연속 선 긋기
    autoCross: false,  // 완성된 숫자 주변 자동 X
    grayDone: true,    // 완료된 숫자 회색
    wrongClue: true,   // 잘못된 숫자 빨간색
    mistakes: false,   // 틀린 선 표시 (힌트)
    theme: 'auto'      // auto | light | dark
  };

  var $ = function (id) { return document.getElementById(id); };
  var boardEl = $('board');
  var statusEl = $('status');
  var infoEl = $('puzzle-info');
  var timerEl = $('timer');
  var undoBtn = $('undo');
  var redoBtn = $('redo');
  var clearBtn = $('clear');
  var newBtn = $('new');
  var recordsDialog = $('records-dialog');
  var settingsDialog = $('settings-dialog');
  var recordSummaryEl = $('record-summary');
  var recordListEl = $('record-list');
  var openByIdForm = $('open-by-id');
  var idInput = $('puzzle-id-input');
  var sizeBtns = toArray(document.querySelectorAll('[data-size]'));
  var levelBtns = toArray(document.querySelectorAll('[data-level]'));
  var recordSizeTabsEl = $('record-size-tabs');
  var recordLevelTabsEl = $('record-level-tabs');
  var toolBtns = toArray(document.querySelectorAll('.toolbox button'));
  var settingInputs = toArray(document.querySelectorAll('[data-setting]'));
  var themeBtns = toArray(document.querySelectorAll('[data-theme-choice]'));

  // 저장 데이터 모양:
  // {
  //   version, current: '5-easy', tool: 'line', settings: {...},
  //   games: { '5-easy': game, ... },                 난이도별 풀던 판
  //   solved: { '5-easy': [{ id, at, time }], ... }   완성한 퍼즐 (번호, 완성 시각, 걸린 시간 ms)
  // }
  // game = { puzzle, state: 선 상태들, cells: 칸 색들, elapsed: 걸린 시간(ms),
  //          history: [한 번의 동작], future: [...], solved }
  // 한 번의 동작 = [[종류(0 선/1 칸), 번호, 전, 후], ...]  (드래그 한 번 = 동작 하나)
  var save = loadSave();
  var game = null;
  var grid = null;
  var edgeEls = [], crossEls = [], clueEls = [], cellEls = [];
  var generating = {}; // 지금 만들고 있는 난이도들 { '15-hard': true }
  function isBusy() { return !!generating[save.current]; }
  var recordTab = save.current;

  function toArray(list) { return Array.prototype.slice.call(list); }
  function formatId(id) { return Number(id).toLocaleString('ko-KR'); }

  function formatTime(ms) {
    var total = Math.floor((ms || 0) / 1000);
    var h = Math.floor(total / 3600), m = Math.floor(total / 60) % 60, s = total % 60;
    var mm = (m < 10 ? '0' : '') + m, ss = (s < 10 ? '0' : '') + s;
    return h > 0 ? h + ':' + mm + ':' + ss : mm + ':' + ss;
  }

  // ------------------------------------------------------------
  // 저장 / 불러오기 (브라우저의 localStorage 에 저장)
  // ------------------------------------------------------------
  function loadSave() {
    var data = null;
    try {
      var raw = localStorage.getItem(SAVE_KEY);
      if (raw) data = JSON.parse(raw);
    } catch (e) { data = null; }

    var fresh = {
      version: SAVE_VERSION, current: DEFAULT_DIFF, tool: 'line',
      settings: Object.assign({}, DEFAULT_SETTINGS),
      games: {}, solved: {}
    };
    DIFFS.forEach(function (d) { fresh.solved[d] = []; });
    if (!data || typeof data !== 'object') return fresh;

    // 예전 난이도 이름을 새 이름으로 옮기기
    var rename = function (obj) {
      if (!obj) return obj;
      Object.keys(OLD_DIFFS).forEach(function (old) {
        if (obj[old] !== undefined && obj[OLD_DIFFS[old]] === undefined) obj[OLD_DIFFS[old]] = obj[old];
        delete obj[old];
      });
      return obj;
    };
    rename(data.games);
    rename(data.solved);
    if (OLD_DIFFS[data.current]) data.current = OLD_DIFFS[data.current];

    if (S.DIFFICULTIES[data.current]) fresh.current = data.current;
    if (TOOLS.indexOf(data.tool) >= 0) fresh.tool = data.tool;
    if (data.settings) {
      Object.keys(DEFAULT_SETTINGS).forEach(function (k) {
        if (typeof data.settings[k] === typeof DEFAULT_SETTINGS[k]) fresh.settings[k] = data.settings[k];
      });
    }
    if (data.solved) {
      DIFFS.forEach(function (d) { if (Array.isArray(data.solved[d])) fresh.solved[d] = data.solved[d]; });
    }
    if (data.games) {
      DIFFS.forEach(function (d) {
        var g = data.games[d];
        // 번호 없는 아주 옛날 판은 버린다
        if (!g || !g.puzzle || typeof g.puzzle.id !== 'number') return;
        if (!Array.isArray(g.cells)) g.cells = new Array(g.puzzle.rows * g.puzzle.cols).fill(CELL_NONE);
        if (typeof g.elapsed !== 'number') g.elapsed = 0;
        g.puzzle.difficulty = d;
        // 예전 되돌리기 기록 [선번호, 전, 후] → 새 형식 [[0, 선번호, 전, 후]]
        var fix = function (entry) { return typeof entry[0] === 'number' ? [[EDGE, entry[0], entry[1], entry[2]]] : entry; };
        g.history = (g.history || []).map(fix);
        g.future = (g.future || []).map(fix);
        fresh.games[d] = g;
      });
    }
    return fresh;
  }

  function persist() {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) { /* 무시 */ }
  }

  function findSolved(difficulty, id) {
    var list = save.solved[difficulty];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  function recordSolved(difficulty, id, time) {
    var r = findSolved(difficulty, id);
    if (r) {
      // 다시 풀어서 더 빨랐으면 시간만 갱신 (개수는 그대로)
      if (typeof r.time !== 'number' || time < r.time) r.time = time;
      return;
    }
    save.solved[difficulty].push({ id: id, at: new Date().toISOString(), time: time });
  }

  // ------------------------------------------------------------
  // 퍼즐 생성 (웹 워커 사용, 안 되면 직접 생성)
  // ------------------------------------------------------------
  var worker = null, requestId = 0, pending = {};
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

  function randomUnsolvedId(difficulty) {
    var id;
    for (var tries = 0; tries < 200; tries++) {
      id = 1 + Math.floor(Math.random() * S.MAX_ID);
      if (!findSolved(difficulty, id)) return id;
    }
    return id;
  }

  function showGenerating(difficulty) {
    var cfg = S.DIFFICULTIES[difficulty];
    var slow = cfg.size >= 15 && cfg.trials;
    showStatus('퍼즐 만드는 중…', null, null, false, slow ? '큰 퍼즐이라 몇 초 걸릴 수 있어' : '');
  }

  // 퍼즐 만들기. 만드는 동안 다른 크기/난이도로 옮겨가도 되고,
  // 다 만들어지면 그 난이도에 저장해뒀다가 돌아오면 보여준다.
  function newGame(difficulty, puzzleId) {
    if (generating[difficulty]) return;
    if (!puzzleId) puzzleId = randomUnsolvedId(difficulty);
    generating[difficulty] = true;
    if (save.current === difficulty) { showGenerating(difficulty); updateButtons(); }
    requestPuzzle(difficulty, puzzleId, function (err, puzzle) {
      delete generating[difficulty];
      if (err || !puzzle) {
        if (save.current === difficulty) {
          updateButtons();
          showStatus('퍼즐을 만들지 못했어. 다시 시도해줘.', '다시 시도', function () { newGame(difficulty, puzzleId); });
        }
        return;
      }
      save.games[difficulty] = {
        puzzle: puzzle,
        state: new Array(puzzle.solution.length).fill(S.UNKNOWN),
        cells: new Array(puzzle.rows * puzzle.cols).fill(CELL_NONE),
        elapsed: 0,
        history: [],
        future: [],
        solved: false
      };
      persist();
      if (save.current === difficulty) openGame(difficulty);
    });
  }

  function hasProgress(g) {
    return !!g && !g.solved && g.history.length > 0;
  }

  // ------------------------------------------------------------
  // 판 열기 / 그리기
  // ------------------------------------------------------------
  function openGame(difficulty) {
    save.current = difficulty;
    persist();
    renderSelectors();

    var g = save.games[difficulty];
    if (!g || !g.puzzle) {
      game = null;
      clearBoard();
      if (generating[difficulty]) showGenerating(difficulty);
      else newGame(difficulty);
      return;
    }
    game = g;
    grid = S.makeGrid(g.puzzle.rows, g.puzzle.cols);
    buildBoard();
    render();
    if (generating[difficulty]) showGenerating(difficulty);
  }

  function clearBoard() {
    while (boardEl.firstChild) boardEl.removeChild(boardEl.firstChild);
    var cfg = S.DIFFICULTIES[save.current];
    boardEl.setAttribute('viewBox', (-PAD) + ' ' + (-PAD) + ' ' + (cfg.cols + PAD * 2) + ' ' + (cfg.rows + PAD * 2));
    edgeEls = []; crossEls = []; clueEls = []; cellEls = [];
    infoEl.textContent = '';
    renderTimer();
    updateButtons();
  }

  function el(name, attrs, parent) {
    var node = document.createElementNS(SVG_NS, name);
    for (var k in attrs) node.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(node);
    return node;
  }

  function edgeCoords(e) {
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
    var lineW = size >= 15 ? 0.12 : size >= 10 ? 0.11 : 0.13;
    var dotR = size >= 15 ? 0.08 : size >= 10 ? 0.07 : 0.08;

    var cellLayer = el('g', {}, boardEl);
    var clueLayer = el('g', {}, boardEl);
    var crossLayer = el('g', {}, boardEl);
    var edgeLayer = el('g', {}, boardEl);
    var dotLayer = el('g', {}, boardEl);

    for (var i = 0; i < R * C; i++) {
      cellEls.push(el('rect', { x: (i % C) + 0.04, y: Math.floor(i / C) + 0.04, width: 0.92, height: 0.92, rx: 0.08, 'class': 'cellfill' }, cellLayer));
      var n = game.puzzle.clues[i];
      if (n < 0) { clueEls.push(null); continue; }
      // 숫자를 칸 한가운데에: y는 칸 중심, dy로 숫자 높이의 절반만큼 내린다
      // (dominant-baseline 은 아이폰 사파리에서 안 먹어서 쓰지 않음)
      var t = el('text', { x: (i % C) + 0.5, y: Math.floor(i / C) + 0.5, dy: '0.35em', 'font-size': 0.62, 'class': 'clue' }, clueLayer);
      t.textContent = String(n);
      clueEls.push(t);
    }

    for (var e = 0; e < grid.E; e++) {
      var p = edgeCoords(e);
      edgeEls.push(el('line', { x1: p[0], y1: p[1], x2: p[2], y2: p[3], 'stroke-width': lineW, 'class': 'edge' }, edgeLayer));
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
    var st = game.state, sol = game.puzzle.solution, set = save.settings;
    for (var e = 0; e < grid.E; e++) {
      edgeEls[e].classList.toggle('on', st[e] === S.LINE);
      crossEls[e].classList.toggle('on', st[e] === S.CROSS);
      // 틀린 선 표시 (힌트): 정답에 없는 선, 정답 선 위의 X
      edgeEls[e].classList.toggle('wrong', set.mistakes && st[e] === S.LINE && sol[e] !== S.LINE);
      crossEls[e].classList.toggle('wrong', set.mistakes && st[e] === S.CROSS && sol[e] === S.LINE);
    }
    for (var i = 0; i < cellEls.length; i++) {
      cellEls[i].classList.toggle('in', game.cells[i] === CELL_IN);
      cellEls[i].classList.toggle('out', game.cells[i] === CELL_OUT);
      if (!clueEls[i]) continue;
      var n = game.puzzle.clues[i], cnt = 0, unk = 0;
      for (var k = 0; k < 4; k++) {
        var v = st[grid.cellEdges[i][k]];
        if (v === S.LINE) cnt++;
        else if (v === S.UNKNOWN) unk++;
      }
      // 0은 처음부터 맞는 상태라 회색 처리하면 헷갈려서 1~3만
      clueEls[i].classList.toggle('done', set.grayDone && n > 0 && cnt === n);
      // 잘못된 숫자: 선이 너무 많거나, 남은 자리로는 숫자를 못 채우는 경우
      clueEls[i].classList.toggle('over', set.wrongClue && (cnt > n || cnt + unk < n));
    }
    boardEl.classList.toggle('solved', !!game.solved);
    if (game.solved) {
      showStatus('완성! 🎉', '새 퍼즐', function () { newGame(save.current); }, true,
        '걸린 시간 ' + formatTime(game.elapsed));
      var shareBtn = document.createElement('button');
      shareBtn.type = 'button';
      shareBtn.className = 'secondary';
      shareBtn.textContent = '⚔ 결과 보내기';
      shareBtn.addEventListener('click', shareChallenge);
      statusEl.appendChild(shareBtn);
    } else if (!isBusy()) {
      hideStatus();
    }
    renderInfo();
    renderCounts();
    renderTimer();
    updateButtons();
  }

  function renderInfo() {
    if (!game) { infoEl.textContent = ''; return; }
    var p = game.puzzle;
    infoEl.textContent = S.DIFFICULTIES[save.current].label + ' · 퍼즐 번호 ' + formatId(p.id);
    if (findSolved(save.current, p.id)) {
      var mark = document.createElement('span');
      mark.className = 'solved-mark';
      mark.textContent = ' ✓ 푼 퍼즐';
      infoEl.appendChild(mark);
    }
  }

  function diffKey(size, level) { return size + '-' + level; }

  // 판 크기 / 난이도 버튼 표시 + 지금 판 크기의 난이도별 완성 개수
  function renderSelectors() {
    var cfg = S.DIFFICULTIES[save.current];
    sizeBtns.forEach(function (b) { b.classList.toggle('active', Number(b.dataset.size) === cfg.size); });
    levelBtns.forEach(function (b) { b.classList.toggle('active', b.dataset.level === cfg.level); });
    renderCounts();
  }

  function renderCounts() {
    var cfg = S.DIFFICULTIES[save.current];
    S.LEVELS.forEach(function (lv) {
      var node = document.querySelector('[data-count="' + lv.key + '"]');
      if (node) node.textContent = String(save.solved[diffKey(cfg.size, lv.key)].length);
    });
  }

  function renderTimer() {
    timerEl.hidden = !save.settings.timer;
    timerEl.textContent = formatTime(game ? game.elapsed : 0);
  }

  function updateButtons() {
    var playable = !!game && !isBusy();
    undoBtn.disabled = !playable || game.solved || game.history.length === 0;
    redoBtn.disabled = !playable || game.solved || game.future.length === 0;
    clearBtn.disabled = !playable || game.solved || !hasMarks();
    newBtn.disabled = isBusy();
    toolBtns.forEach(function (b) {
      var on = b.dataset.tool === save.tool;
      b.classList.toggle('active', on);
      b.setAttribute('aria-checked', on ? 'true' : 'false');
    });
  }

  function showStatus(text, btnText, onClick, isWin, subText) {
    statusEl.textContent = '';
    statusEl.classList.toggle('win', !!isWin);
    var msg = document.createElement('div');
    msg.textContent = text;
    statusEl.appendChild(msg);
    if (subText) {
      var sub = document.createElement('div');
      sub.className = 'sub';
      sub.textContent = subText;
      statusEl.appendChild(sub);
    }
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
  // 판 바꾸기 (모든 변경은 여기를 거친다)
  // ------------------------------------------------------------

  // list: [[종류, 번호, 새 값], ...] 를 적용하고, 실제로 바뀐 것만 [[종류, 번호, 전, 후], ...] 로 돌려준다
  function applyChanges(list) {
    var done = [];
    var touchedCells = [];
    list.forEach(function (c) {
      var arr = c[0] === EDGE ? game.state : game.cells;
      var from = arr[c[1]];
      if (from === c[2]) return;
      arr[c[1]] = c[2];
      done.push([c[0], c[1], from, c[2]]);
      if (c[0] === EDGE) touchedCells.push.apply(touchedCells, grid.edgeCells[c[1]]);
    });
    // 완성된 숫자 주변 자동 X
    if (save.settings.autoCross && touchedCells.length) {
      touchedCells.forEach(function (ci) {
        var n = game.puzzle.clues[ci];
        if (n < 0) return;
        var edges = grid.cellEdges[ci], cnt = 0;
        edges.forEach(function (e) { if (game.state[e] === S.LINE) cnt++; });
        if (cnt !== n) return;
        edges.forEach(function (e) {
          if (game.state[e] === S.UNKNOWN) {
            game.state[e] = S.CROSS;
            done.push([EDGE, e, S.UNKNOWN, S.CROSS]);
          }
        });
      });
    }
    return done;
  }

  function afterChange() {
    var was = game.solved;
    game.solved = S.isSolved(game.puzzle, game.state);
    if (game.solved && !was) recordSolved(save.current, game.puzzle.id, game.elapsed);
    persist();
    render();
  }

  function commit(entry) {
    if (!entry.length) return;
    game.history.push(entry);
    game.future = [];
    persist();
    updateButtons();
  }

  function undo() {
    if (!game || game.solved || !game.history.length) return;
    var entry = game.history.pop();
    for (var i = entry.length - 1; i >= 0; i--) {
      (entry[i][0] === EDGE ? game.state : game.cells)[entry[i][1]] = entry[i][2];
    }
    game.future.push(entry);
    afterChange();
  }

  function redo() {
    if (!game || game.solved || !game.future.length) return;
    var entry = game.future.pop();
    entry.forEach(function (c) { (c[0] === EDGE ? game.state : game.cells)[c[1]] = c[3]; });
    game.history.push(entry);
    afterChange();
  }

  // 판에 그린 게 하나라도 있는지 (선, X, 칸 색칠)
  function hasMarks() {
    return game.state.some(function (v) { return v !== S.UNKNOWN; }) ||
      game.cells.some(function (v) { return v !== CELL_NONE; });
  }

  // 전체 지우기: 되돌리기 한 번으로 되살릴 수 있게 동작 하나로 기록한다.
  // 타이머는 그대로 둔다 (지우고 다시 시작해서 시간을 줄이는 걸 막으려고).
  function clearAll() {
    if (!game || game.solved || isBusy() || !hasMarks()) return;
    if (!window.confirm('선, X, 칸 색칠을 모두 지울까?\n(되돌리기로 다시 살릴 수 있어)')) return;
    var entry = [];
    game.state.forEach(function (v, e) {
      if (v !== S.UNKNOWN) { entry.push([EDGE, e, v, S.UNKNOWN]); game.state[e] = S.UNKNOWN; }
    });
    game.cells.forEach(function (v, i) {
      if (v !== CELL_NONE) { entry.push([CELL, i, v, CELL_NONE]); game.cells[i] = CELL_NONE; }
    });
    commit(entry);
    afterChange();
  }

  // ------------------------------------------------------------
  // 입력: 탭과 드래그
  // ------------------------------------------------------------
  function nextEdgeValue(cur, tool) {
    switch (tool) {
      case 'cross': return cur === S.CROSS ? S.UNKNOWN : S.CROSS;
      case 'erase': return S.UNKNOWN;
      default: return cur === S.LINE ? S.UNKNOWN : S.LINE; // 선
    }
  }

  // 드래그할 때: 첫 선을 보고 "긋기"인지 "지우기"인지 정한다
  function dragEdgeValue(cur, tool) {
    if (tool === 'erase') return S.UNKNOWN;
    if (tool === 'cross') return cur === S.CROSS ? S.UNKNOWN : S.CROSS;
    return cur === S.LINE ? S.UNKNOWN : S.LINE; // 선
  }

  function nextCellValue(cur) { return (cur + 1) % 3; } // 없음 → 안쪽 → 바깥 → 없음

  function toBoard(ev) {
    var ctm = boardEl.getScreenCTM();
    if (!ctm) return null;
    var pt = boardEl.createSVGPoint();
    pt.x = ev.clientX; pt.y = ev.clientY;
    return pt.matrixTransform(ctm.inverse());
  }

  // 탭한 위치에서 가장 가까운 선
  function edgeAt(x, y) {
    var R = grid.R, C = grid.C, best = -1, bestDist = 0.4;
    var hr = Math.round(y), hc = Math.floor(x);
    if (hr >= 0 && hr <= R && hc >= 0 && hc < C && Math.abs(y - hr) < bestDist) {
      bestDist = Math.abs(y - hr); best = grid.hIdx(hr, hc);
    }
    var vc = Math.round(x), vr = Math.floor(y);
    if (vc >= 0 && vc <= C && vr >= 0 && vr < R && Math.abs(x - vc) < bestDist) {
      best = grid.vIdx(vr, vc);
    }
    return best;
  }

  function cellAt(x, y) {
    var r = Math.floor(y), c = Math.floor(x);
    if (r < 0 || c < 0 || r >= grid.R || c >= grid.C) return -1;
    return r * grid.C + c;
  }

  // 가까운 점 (손가락이 점 근처에 있을 때만)
  function vertexAt(x, y, radius) {
    var r = Math.round(y), c = Math.round(x);
    if (r < 0 || c < 0 || r > grid.R || c > grid.C) return null;
    if (Math.hypot(x - c, y - r) > radius) return null;
    return { r: r, c: c };
  }

  function edgeBetween(a, b) {
    if (a.r === b.r && Math.abs(a.c - b.c) === 1) return grid.hIdx(a.r, Math.min(a.c, b.c));
    if (a.c === b.c && Math.abs(a.r - b.r) === 1) return grid.vIdx(Math.min(a.r, b.r), a.c);
    return -1;
  }

  var drag = null;

  function tap(p, rightClick) {
    var tool = rightClick ? 'cross' : save.tool;
    if (tool === 'cell') {
      var ci = cellAt(p.x, p.y);
      if (ci < 0) return;
      commit(applyChanges([[CELL, ci, nextCellValue(game.cells[ci])]]));
    } else {
      var e = edgeAt(p.x, p.y);
      if (e < 0) return;
      commit(applyChanges([[EDGE, e, nextEdgeValue(game.state[e], tool)]]));
    }
    afterChange();
  }

  boardEl.addEventListener('contextmenu', function (ev) { ev.preventDefault(); });

  boardEl.addEventListener('pointerdown', function (ev) {
    if (!game || isBusy() || game.solved || drag) return;
    if (ev.button !== 0 && ev.button !== 2) return;
    var p = toBoard(ev);
    if (!p) return;
    ev.preventDefault();
    drag = {
      id: ev.pointerId, start: p, moved: false, right: ev.button === 2,
      lastV: vertexAt(p.x, p.y, 0.5), lastCell: -1, value: null, changes: []
    };
    try { boardEl.setPointerCapture(ev.pointerId); } catch (e) { /* 무시 */ }
  });

  boardEl.addEventListener('pointermove', function (ev) {
    if (!drag || ev.pointerId !== drag.id) return;
    var p = toBoard(ev);
    if (!p) return;
    if (!drag.moved) {
      if (!save.settings.drag || Math.hypot(p.x - drag.start.x, p.y - drag.start.y) < 0.3) return;
      drag.moved = true;
      if (save.tool === 'cell' && !drag.right) dragCell(drag.start);
    }
    if (save.tool === 'cell' && !drag.right) { dragCell(p); return; }

    var v = vertexAt(p.x, p.y, 0.35);
    if (!v) return;
    if (!drag.lastV) { drag.lastV = v; return; }
    if (v.r === drag.lastV.r && v.c === drag.lastV.c) return;
    var e = edgeBetween(drag.lastV, v);
    drag.lastV = v;
    if (e < 0) return; // 손가락이 점을 건너뛰면 그 칸은 무시
    var tool = drag.right ? 'cross' : save.tool;
    if (drag.value === null) drag.value = dragEdgeValue(game.state[e], tool);
    drag.changes = drag.changes.concat(applyChanges([[EDGE, e, drag.value]]));
    afterChange();
    if (game.solved) endDrag();
  });

  function dragCell(p) {
    var ci = cellAt(p.x, p.y);
    if (ci < 0 || ci === drag.lastCell) return;
    drag.lastCell = ci;
    if (drag.value === null) drag.value = nextCellValue(game.cells[ci]);
    drag.changes = drag.changes.concat(applyChanges([[CELL, ci, drag.value]]));
    afterChange();
  }

  function endDrag() {
    if (!drag) return;
    commit(drag.changes); // 드래그 한 번은 되돌리기 한 번으로 취소
    drag = null;
  }

  boardEl.addEventListener('pointerup', function (ev) {
    if (!drag || ev.pointerId !== drag.id) return;
    var d = drag;
    if (!d.moved) { drag = null; tap(d.start, d.right); return; }
    endDrag();
  });
  boardEl.addEventListener('pointercancel', function (ev) {
    if (drag && ev.pointerId === drag.id) endDrag();
  });

  // ------------------------------------------------------------
  // 버튼들
  // ------------------------------------------------------------
  toolBtns.forEach(function (b) {
    b.addEventListener('click', function () {
      save.tool = b.dataset.tool;
      persist();
      updateButtons();
    });
  });

  undoBtn.addEventListener('click', undo);
  redoBtn.addEventListener('click', redo);
  clearBtn.addEventListener('click', clearAll);

  newBtn.addEventListener('click', function () {
    if (isBusy()) return;
    if (hasProgress(game) && !window.confirm('지금 퍼즐을 버리고 새 퍼즐을 만들까?')) return;
    newGame(save.current);
  });

  function switchTo(key) {
    if (key === save.current || !S.DIFFICULTIES[key]) return;
    endDrag();
    openGame(key);
  }
  sizeBtns.forEach(function (b) {
    b.addEventListener('click', function () {
      switchTo(diffKey(b.dataset.size, S.DIFFICULTIES[save.current].level));
    });
  });
  levelBtns.forEach(function (b) {
    b.addEventListener('click', function () {
      switchTo(diffKey(S.DIFFICULTIES[save.current].size, b.dataset.level));
    });
  });

  function openDialog(d) {
    if (typeof d.showModal === 'function') d.showModal();
    else d.setAttribute('open', '');
  }
  function closeDialog(d) {
    if (d.open) { if (typeof d.close === 'function') d.close(); else d.removeAttribute('open'); }
  }

  // ------------------------------------------------------------
  // 기록 창
  // ------------------------------------------------------------
  function renderRecords() {
    var tabCfg = S.DIFFICULTIES[recordTab];
    var makeTab = function (parent, text, active, onClick) {
      var b = document.createElement('button');
      b.type = 'button';
      b.textContent = text;
      b.classList.toggle('active', active);
      b.addEventListener('click', onClick);
      parent.appendChild(b);
    };
    recordSizeTabsEl.textContent = '';
    S.SIZES.forEach(function (n) {
      var total = S.LEVELS.reduce(function (sum, lv) { return sum + save.solved[diffKey(n, lv.key)].length; }, 0);
      makeTab(recordSizeTabsEl, n + '×' + n + ' (' + total + ')', n === tabCfg.size, function () {
        recordTab = diffKey(n, tabCfg.level); renderRecords();
      });
    });
    recordLevelTabsEl.textContent = '';
    S.LEVELS.forEach(function (lv) {
      var key = diffKey(tabCfg.size, lv.key);
      makeTab(recordLevelTabsEl, lv.label + ' ' + save.solved[key].length, lv.key === tabCfg.level, function () {
        recordTab = key; renderRecords();
      });
    });

    document.querySelector('label[for="puzzle-id-input"]').textContent =
      S.DIFFICULTIES[recordTab].label + ' 퍼즐을 번호로 열기';

    var list = save.solved[recordTab].slice().sort(function (a, b) { return a.id - b.id; });
    var times = list.filter(function (r) { return typeof r.time === 'number'; }).map(function (r) { return r.time; });
    var summary = S.DIFFICULTIES[recordTab].label + '에서 완성한 퍼즐 ' + list.length + '개';
    if (times.length) summary += ' · 최고 기록 ' + formatTime(Math.min.apply(null, times));
    if (list.length) summary += ' · 번호를 누르면 다시 풀 수 있어';
    recordSummaryEl.textContent = summary;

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
      if (typeof r.time === 'number') {
        var t = document.createElement('small');
        t.textContent = ' ' + formatTime(r.time);
        b.appendChild(t);
      }
      if (r.at) b.title = new Date(r.at).toLocaleString('ko-KR') + ' 완성';
      b.addEventListener('click', function () { openPuzzleById(recordTab, r.id); });
      recordListEl.appendChild(b);
    });
  }

  // 퍼즐을 열었으면 true, 취소했으면 false
  function openPuzzleById(difficulty, id) {
    if (isBusy()) return false;
    var g = save.games[difficulty];
    var alreadyOpen = g && g.puzzle && g.puzzle.id === id;
    if (!alreadyOpen && hasProgress(g)) {
      var msg = difficulty === save.current
        ? '지금 퍼즐을 버리고 이 퍼즐을 열까?'
        : S.DIFFICULTIES[difficulty].label + '에서 풀던 퍼즐을 버리고 이 퍼즐을 열까?';
      if (!window.confirm(msg)) return false;
    }
    closeDialog(recordsDialog);
    if (alreadyOpen) { openGame(difficulty); return true; }
    save.current = difficulty;
    renderSelectors();
    game = null;
    clearBoard();
    newGame(difficulty, id);
    return true;
  }

  $('records').addEventListener('click', function () {
    recordTab = save.current;
    renderRecords();
    idInput.value = '';
    openDialog(recordsDialog);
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
  // 설정 창
  // ------------------------------------------------------------
  function applyTheme() {
    var t = save.settings.theme;
    if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t;
    else delete document.documentElement.dataset.theme;
  }

  function renderSettings() {
    settingInputs.forEach(function (input) { input.checked = !!save.settings[input.dataset.setting]; });
    themeBtns.forEach(function (b) { b.classList.toggle('active', b.dataset.themeChoice === save.settings.theme); });
  }

  settingInputs.forEach(function (input) {
    input.addEventListener('change', function () {
      save.settings[input.dataset.setting] = input.checked;
      persist();
      render();
      renderTimer();
    });
  });

  themeBtns.forEach(function (b) {
    b.addEventListener('click', function () {
      save.settings.theme = b.dataset.themeChoice;
      persist();
      applyTheme();
      renderSettings();
    });
  });

  $('settings').addEventListener('click', function () {
    renderSettings();
    openDialog(settingsDialog);
  });

  // ------------------------------------------------------------
  // 타이머: 화면을 보고 있을 때만 시간이 간다
  // ------------------------------------------------------------
  var lastTick = Date.now(), tickCount = 0;
  setInterval(function () {
    var now = Date.now(), dt = now - lastTick;
    lastTick = now;
    if (!game || game.solved || isBusy() || document.visibilityState !== 'visible') return;
    game.elapsed = (game.elapsed || 0) + Math.min(dt, 2000); // 폰이 잠들었다 깨도 시간이 튀지 않게
    renderTimer();
    if (++tickCount % 5 === 0) persist();
  }, 1000);

  document.addEventListener('visibilitychange', function () {
    lastTick = Date.now();
    persist();
  });

  // ------------------------------------------------------------
  // 대결: 링크로 같은 퍼즐을 보내고, 걸린 시간을 비교한다
  // 링크 모양: https://주소/game/?d=7-hard&n=4242
  // ------------------------------------------------------------
  var toastEl = $('toast');
  var toastTimer = null;
  function toast(text) {
    toastEl.textContent = text;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.hidden = true; }, 4000);
  }

  function challengeUrl(difficulty, id) {
    return location.origin + location.pathname + '?d=' + encodeURIComponent(difficulty) + '&n=' + id;
  }

  function shareChallenge() {
    if (!game) return;
    var p = game.puzzle;
    var label = S.DIFFICULTIES[save.current].label + ' #' + formatId(p.id);
    var url = challengeUrl(save.current, p.id);
    var text;
    if (game.solved) {
      text = '🧩 질긴고리 ' + label + '\n⏱ ' + formatTime(game.elapsed) + '에 완성! 나보다 빨리 풀 수 있어?';
    } else {
      var best = findSolved(save.current, p.id);
      text = '🧩 질긴고리 ' + label + '\n' +
        (best && typeof best.time === 'number'
          ? '⏱ 내 기록은 ' + formatTime(best.time) + '! 이길 수 있어?'
          : '같은 퍼즐로 누가 더 빨리 푸나 대결하자!');
    }
    shareOrCopy(text, url);
  }

  // 폰의 공유창을 띄우고, 안 되면 클립보드에 복사
  function shareOrCopy(text, url) {
    var full = text + '\n' + url;
    if (navigator.share) {
      navigator.share({ text: text, url: url }).catch(function (err) {
        if (err && err.name === 'AbortError') return; // 사용자가 공유창을 닫음
        copyText(full);
      });
      return;
    }
    copyText(full);
  }

  function copyText(full) {
    var manual = function () { window.prompt('아래 내용을 복사해서 친구한테 보내줘', full); };
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(full).then(function () {
        toast('대결 링크를 복사했어! 카톡에 붙여넣어 보내줘');
      }, manual);
    } else {
      manual();
    }
  }

  // 주소에 대결 퍼즐 정보가 있으면 읽기
  function readChallenge() {
    var params;
    try { params = new URLSearchParams(location.search); } catch (e) { return null; }
    var d = params.get('d'), n = parseInt(params.get('n'), 10);
    if (!d || !S.DIFFICULTIES[d] || !(n >= 1 && n <= S.MAX_ID)) return null;
    return { difficulty: d, id: n };
  }

  $('challenge').addEventListener('click', shareChallenge);

  // ------------------------------------------------------------
  // 화면 확대/축소 막기 (나중에 돋보기 기능으로 따로 제공)
  // 아이폰 사파리는 viewport 설정의 확대 금지를 무시할 때가 있어서 직접 막는다.
  // ------------------------------------------------------------
  ['gesturestart', 'gesturechange', 'gestureend'].forEach(function (type) {
    document.addEventListener(type, function (ev) { ev.preventDefault(); }, { passive: false });
  });
  document.addEventListener('touchmove', function (ev) {
    if (ev.touches && ev.touches.length > 1) ev.preventDefault(); // 두 손가락 = 확대 시도
  }, { passive: false });
  document.addEventListener('dblclick', function (ev) { ev.preventDefault(); }, { passive: false });

  // ------------------------------------------------------------
  // 시작
  // ------------------------------------------------------------
  applyTheme();
  var challenge = readChallenge();
  if (challenge) {
    // 새로고침할 때마다 다시 열리지 않게 주소에서 지운다
    try { history.replaceState(null, '', location.pathname); } catch (e) { /* 무시 */ }
    if (openPuzzleById(challenge.difficulty, challenge.id)) {
      toast('⚔ 대결 퍼즐이야! ' + S.DIFFICULTIES[challenge.difficulty].label + ' #' + formatId(challenge.id) +
        ' — 다 풀면 결과를 보내줘');
    } else {
      openGame(save.current);
    }
  } else {
    openGame(save.current);
  }

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function () { /* 무시 */ });
    });
  }
})();
