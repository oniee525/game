// 슬리더링크 엔진: 퍼즐 생성 + 풀이(답이 하나뿐인지 확인)
// 브라우저(window), 웹 워커(self), Node(테스트용) 어디서든 쓸 수 있게 만들었어.
(function (root) {
  'use strict';

  // 선 상태 값
  var UNKNOWN = 0, LINE = 1, CROSS = -1;

  // ---------------------------------------------------------------
  // 격자 구조 만들기
  // R행 C열 칸이 있으면 점은 (R+1) x (C+1)개.
  // 가로선 h(r,c): r=0..R, c=0..C-1  → 번호 r*C + c
  // 세로선 v(r,c): r=0..R-1, c=0..C  → 번호 H + r*(C+1) + c
  // ---------------------------------------------------------------
  function makeGrid(R, C) {
    var H = (R + 1) * C;
    var E = H + R * (C + 1);
    var V = (R + 1) * (C + 1);
    var hIdx = function (r, c) { return r * C + c; };
    var vIdx = function (r, c) { return H + r * (C + 1) + c; };
    var vert = function (r, c) { return r * (C + 1) + c; };

    var cellEdges = [];
    for (var r = 0; r < R; r++) {
      for (var c = 0; c < C; c++) {
        cellEdges.push([hIdx(r, c), hIdx(r + 1, c), vIdx(r, c), vIdx(r, c + 1)]);
      }
    }
    var vertEdges = [];
    for (r = 0; r <= R; r++) {
      for (c = 0; c <= C; c++) {
        var list = [];
        if (c > 0) list.push(hIdx(r, c - 1));
        if (c < C) list.push(hIdx(r, c));
        if (r > 0) list.push(vIdx(r - 1, c));
        if (r < R) list.push(vIdx(r, c));
        vertEdges.push(list);
      }
    }
    var edgeVerts = new Array(E);
    var edgeCells = new Array(E);
    for (var e = 0; e < E; e++) edgeCells[e] = [];
    for (r = 0; r <= R; r++) {
      for (c = 0; c < C; c++) edgeVerts[hIdx(r, c)] = [vert(r, c), vert(r, c + 1)];
    }
    for (r = 0; r < R; r++) {
      for (c = 0; c <= C; c++) edgeVerts[vIdx(r, c)] = [vert(r, c), vert(r + 1, c)];
    }
    for (var i = 0; i < cellEdges.length; i++) {
      for (var k = 0; k < 4; k++) edgeCells[cellEdges[i][k]].push(i);
    }
    return {
      R: R, C: C, H: H, E: E, V: V,
      hIdx: hIdx, vIdx: vIdx,
      cellEdges: cellEdges, vertEdges: vertEdges,
      edgeVerts: edgeVerts, edgeCells: edgeCells
    };
  }

  // ---------------------------------------------------------------
  // 논리 추론(전파): 확실한 것만 채워 넣는다.
  // 모순이 생기면 false 를 돌려준다.
  // ---------------------------------------------------------------
  function propagate(g, clues, st) {
    var changed = true;
    var parent = new Int32Array(g.V);
    var compEdges = new Int32Array(g.V);
    var compVerts = new Int32Array(g.V);
    var deg = new Int8Array(g.V);

    function find(x) {
      while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; }
      return x;
    }

    while (changed) {
      changed = false;
      var i, k, e, line, unk, list;

      // 1) 숫자 칸 규칙
      for (i = 0; i < clues.length; i++) {
        var n = clues[i];
        if (n < 0) continue;
        list = g.cellEdges[i];
        line = 0; unk = 0;
        for (k = 0; k < 4; k++) {
          if (st[list[k]] === LINE) line++;
          else if (st[list[k]] === UNKNOWN) unk++;
        }
        if (line > n || line + unk < n) return false;
        if (unk === 0) continue;
        if (line === n) {
          for (k = 0; k < 4; k++) if (st[list[k]] === UNKNOWN) st[list[k]] = CROSS;
          changed = true;
        } else if (line + unk === n) {
          for (k = 0; k < 4; k++) if (st[list[k]] === UNKNOWN) st[list[k]] = LINE;
          changed = true;
        }
      }

      // 2) 점 규칙: 한 점에 연결된 선은 0개 또는 2개
      for (i = 0; i < g.V; i++) {
        list = g.vertEdges[i];
        line = 0; unk = 0;
        for (k = 0; k < list.length; k++) {
          if (st[list[k]] === LINE) line++;
          else if (st[list[k]] === UNKNOWN) unk++;
        }
        if (line > 2) return false;
        if (unk === 0) {
          if (line === 1) return false;
          continue;
        }
        if (line === 2 || (line === 0 && unk === 1)) {
          for (k = 0; k < list.length; k++) if (st[list[k]] === UNKNOWN) st[list[k]] = CROSS;
          changed = true;
        } else if (line === 1 && unk === 1) {
          for (k = 0; k < list.length; k++) if (st[list[k]] === UNKNOWN) st[list[k]] = LINE;
          changed = true;
        }
      }
      if (changed) continue;

      // 3) 고리 규칙: 작은 고리가 따로 생기면 안 된다
      var totalLines = 0;
      for (i = 0; i < g.V; i++) { parent[i] = i; compEdges[i] = 0; compVerts[i] = 1; deg[i] = 0; }
      for (e = 0; e < g.E; e++) {
        if (st[e] !== LINE) continue;
        totalLines++;
        var a = g.edgeVerts[e][0], b = g.edgeVerts[e][1];
        deg[a]++; deg[b]++;
        var ra = find(a), rb = find(b);
        if (ra === rb) {
          compEdges[ra]++;
        } else {
          parent[ra] = rb;
          compEdges[rb] += compEdges[ra] + 1;
          compVerts[rb] += compVerts[ra];
        }
      }
      if (totalLines === 0) continue;

      // 이미 닫힌 고리가 있는지 확인
      for (i = 0; i < g.V; i++) {
        if (parent[i] !== i || compEdges[i] === 0) continue;
        if (compEdges[i] === compVerts[i]) {
          // 닫힌 고리 발견
          if (compEdges[i] !== totalLines) return false; // 다른 선이 또 있으면 모순
          for (e = 0; e < g.E; e++) {
            if (st[e] === UNKNOWN) { st[e] = CROSS; changed = true; }
          }
        }
      }
      if (changed) continue;

      // 같은 선 조각의 양 끝을 잇는 칸은, 그걸로 퍼즐이 끝나지 않는 한 X
      for (e = 0; e < g.E; e++) {
        if (st[e] !== UNKNOWN) continue;
        var va = g.edgeVerts[e][0], vb = g.edgeVerts[e][1];
        if (deg[va] !== 1 || deg[vb] !== 1) continue;
        var root2 = find(va);
        if (root2 !== find(vb)) continue;
        var closesAll = compEdges[root2] === totalLines && closingSatisfiesClues(g, clues, st, e);
        if (!closesAll) { st[e] = CROSS; changed = true; }
      }
    }
    return true;
  }

  // 선 e 를 그어서 고리를 닫았을 때 모든 숫자가 맞는지 확인
  function closingSatisfiesClues(g, clues, st, e) {
    for (var i = 0; i < clues.length; i++) {
      if (clues[i] < 0) continue;
      var list = g.cellEdges[i], line = 0;
      for (var k = 0; k < 4; k++) {
        if (st[list[k]] === LINE || list[k] === e) line++;
      }
      if (line !== clues[i]) return false;
    }
    return true;
  }

  function hasUnknown(st) {
    for (var i = 0; i < st.length; i++) if (st[i] === UNKNOWN) return true;
    return false;
  }

  function hasLine(st) {
    for (var i = 0; i < st.length; i++) if (st[i] === LINE) return true;
    return false;
  }

  // 다음에 정해볼 선 고르기: 선 끝이 걸린 점 옆을 먼저 고른다
  function pickEdge(g, st) {
    for (var v = 0; v < g.V; v++) {
      var list = g.vertEdges[v], line = 0, cand = -1;
      for (var k = 0; k < list.length; k++) {
        if (st[list[k]] === LINE) line++;
        else if (st[list[k]] === UNKNOWN) cand = list[k];
      }
      if (line === 1 && cand >= 0) return cand;
    }
    for (var e = 0; e < st.length; e++) if (st[e] === UNKNOWN) return e;
    return -1;
  }

  // ---------------------------------------------------------------
  // 답 개수 세기 (limit 개까지만). 답이 하나뿐인지 확인할 때 쓴다.
  // ---------------------------------------------------------------
  function countSolutions(g, clues, limit, startState) {
    var found = 0;
    var firstSolution = null;
    function rec(st) {
      if (!propagate(g, clues, st)) return;
      var e = pickEdge(g, st);
      if (e < 0) {
        if (hasLine(st)) {
          found++;
          if (!firstSolution) firstSolution = st;
        }
        return;
      }
      var s1 = st.slice(); s1[e] = LINE;
      rec(s1);
      if (found >= limit) return;
      var s2 = st.slice(); s2[e] = CROSS;
      rec(s2);
    }
    rec(startState ? startState.slice() : new Int8Array(g.E));
    return { count: found, solution: firstSolution };
  }

  // 추론만으로(찍지 않고) 끝까지 풀리는지
  function solvableByLogic(g, clues) {
    var st = new Int8Array(g.E);
    if (!propagate(g, clues, st)) return false;
    return !hasUnknown(st) && hasLine(st);
  }

  // 한 단계 가정 추론까지 써서 풀리는지:
  // "여기에 선을 그어보면 모순 → 그러니까 X" (반대도 마찬가지)
  // 추론이 모두 확실한 것들이라, 끝까지 풀리면 답이 하나뿐이라는 뜻이다.
  function solvableWithTrials(g, clues) {
    var st = new Int8Array(g.E);
    if (!propagate(g, clues, st)) return false;
    var progress = true;
    while (progress && hasUnknown(st)) {
      progress = false;
      for (var e = 0; e < g.E; e++) {
        if (st[e] !== UNKNOWN) continue;
        var tryLine = st.slice(); tryLine[e] = LINE;
        if (!propagate(g, clues, tryLine)) {
          st[e] = CROSS;
        } else {
          var tryCross = st.slice(); tryCross[e] = CROSS;
          if (!propagate(g, clues, tryCross)) st[e] = LINE;
          else continue;
        }
        if (!propagate(g, clues, st)) return false;
        progress = true;
      }
    }
    return !hasUnknown(st) && hasLine(st);
  }

  // ---------------------------------------------------------------
  // 무작위 고리 만들기: 칸 덩어리(안쪽)를 키워서 그 테두리를 고리로 쓴다.
  // ---------------------------------------------------------------
  function randomLoop(g, rand, fillRatio) {
    var R = g.R, C = g.C, N = R * C;
    var inside = new Uint8Array(N);
    var start = Math.floor(rand() * N);
    inside[start] = 1;
    var size = 1;
    var target = Math.max(2, Math.floor(N * fillRatio));

    function isIn(r, c) {
      if (r < 0 || c < 0 || r >= R || c >= C) return 0;
      return inside[r * C + c];
    }

    // 2x2 블록이 체크무늬(대각선으로만 닿음)가 되면 한 점에 선이 4개 → 안 됨
    function checkerAround(r, c) {
      for (var dr = -1; dr <= 0; dr++) {
        for (var dc = -1; dc <= 0; dc++) {
          var a = isIn(r + dr, c + dc), b = isIn(r + dr, c + dc + 1);
          var x = isIn(r + dr + 1, c + dc), y = isIn(r + dr + 1, c + dc + 1);
          if (a === y && b === x && a !== b) return true;
        }
      }
      return false;
    }

    // 바깥 칸들이 모두 격자 테두리와 이어져 있어야 구멍(두 번째 고리)이 안 생긴다
    function outsideConnected() {
      var seen = new Uint8Array(N), queue = [], count = 0, outsideCount = 0;
      for (var i = 0; i < N; i++) {
        if (inside[i]) continue;
        outsideCount++;
        var r = Math.floor(i / C), c = i % C;
        if (r === 0 || c === 0 || r === R - 1 || c === C - 1) { seen[i] = 1; queue.push(i); }
      }
      while (queue.length) {
        var cur = queue.pop(); count++;
        var cr = Math.floor(cur / C), cc = cur % C;
        var nb = [[cr - 1, cc], [cr + 1, cc], [cr, cc - 1], [cr, cc + 1]];
        for (var k = 0; k < 4; k++) {
          var nr = nb[k][0], nc = nb[k][1];
          if (nr < 0 || nc < 0 || nr >= R || nc >= C) continue;
          var j = nr * C + nc;
          if (inside[j] || seen[j]) continue;
          seen[j] = 1; queue.push(j);
        }
      }
      return count === outsideCount;
    }

    var fails = 0;
    while (size < target && fails < N * 20) {
      // 안쪽과 맞닿은 바깥 칸 후보 모으기
      var cands = [];
      for (var i = 0; i < N; i++) {
        if (inside[i]) continue;
        var r = Math.floor(i / C), c = i % C;
        if (isIn(r - 1, c) || isIn(r + 1, c) || isIn(r, c - 1) || isIn(r, c + 1)) cands.push(i);
      }
      if (!cands.length) break;
      var pick = cands[Math.floor(rand() * cands.length)];
      inside[pick] = 1;
      var pr = Math.floor(pick / C), pc = pick % C;
      if (checkerAround(pr, pc) || !outsideConnected()) {
        inside[pick] = 0;
        fails++;
        continue;
      }
      size++;
    }

    // 안쪽/바깥쪽 경계 = 고리
    var st = new Int8Array(g.E);
    for (var e = 0; e < g.E; e++) {
      var cells = g.edgeCells[e];
      var aIn = inside[cells[0]];
      var bIn = cells.length > 1 ? inside[cells[1]] : 0;
      st[e] = aIn !== bIn ? LINE : CROSS;
    }
    return st;
  }

  function cluesFromLoop(g, loop) {
    var clues = new Int8Array(g.R * g.C);
    for (var i = 0; i < clues.length; i++) {
      var n = 0;
      for (var k = 0; k < 4; k++) if (loop[g.cellEdges[i][k]] === LINE) n++;
      clues[i] = n;
    }
    return clues;
  }

  function shuffle(arr, rand) {
    for (var i = arr.length - 1; i > 0; i--) {
      var j = Math.floor(rand() * (i + 1));
      var t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  }

  // 시드로 매번 같은 결과를 낼 수 있는 난수 (테스트용)
  function seededRandom(seed) {
    var s = seed >>> 0;
    return function () {
      s = (s + 0x6D2B79F5) >>> 0;
      var t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // 난이도 설정: 판 크기 x 단계
  // trials: false → 기본 규칙만으로 풀리는 퍼즐 (입문)
  //         true  → "그어보면 모순" 식의 가정 추론까지 필요할 수 있는 퍼즐 (조금 어려움)
  var SIZES = [5, 7, 10, 15];
  var LEVELS = [
    { key: 'easy', label: '입문', trials: false },
    { key: 'hard', label: '조금 어려움', trials: true }
  ];
  var DIFFICULTIES = {};
  SIZES.forEach(function (n) {
    LEVELS.forEach(function (lv) {
      DIFFICULTIES[n + '-' + lv.key] = {
        label: n + '×' + n + ' ' + lv.label,
        size: n, level: lv.key, levelLabel: lv.label,
        rows: n, cols: n, trials: lv.trials
      };
    });
  });

  // ---------------------------------------------------------------
  // 퍼즐 생성
  // 결과: { rows, cols, clues: [-1(빈칸) 또는 0~3], solution: [1(선) / -1] }
  // ---------------------------------------------------------------
  function generate(difficulty, rand) {
    rand = rand || Math.random;
    var cfg = DIFFICULTIES[difficulty];
    if (!cfg) throw new Error('알 수 없는 난이도: ' + difficulty);
    var g = makeGrid(cfg.rows, cfg.cols);

    for (var attempt = 0; attempt < 50; attempt++) {
      var loop = randomLoop(g, rand, 0.45 + rand() * 0.2);
      var full = cluesFromLoop(g, loop);
      var clues = Int8Array.from(full);

      var check = cfg.trials ? solvableWithTrials : solvableByLogic;

      // 숫자가 전부 있을 때 풀리는지 먼저 확인
      if (!check(g, clues)) continue;

      // 숫자를 하나씩 지워보고, 여전히 조건을 만족하면 지운 상태로 둔다
      var order = shuffle(Array.from({ length: clues.length }, function (_, i) { return i; }), rand);
      for (var oi = 0; oi < order.length; oi++) {
        var idx = order[oi];
        var keep = clues[idx];
        clues[idx] = -1;
        if (!check(g, clues)) clues[idx] = keep;
      }

      return {
        difficulty: difficulty,
        rows: cfg.rows,
        cols: cfg.cols,
        clues: Array.from(clues),
        solution: Array.from(loop)
      };
    }
    throw new Error('퍼즐 생성 실패');
  }

  // 퍼즐 번호로 만들기: 같은 난이도 + 같은 번호 → 언제나 같은 퍼즐
  var MAX_ID = 999999;
  function generateById(difficulty, id) {
    var puzzle = generate(difficulty, seededRandom(id));
    puzzle.id = id;
    return puzzle;
  }

  // 플레이어가 그린 선이 정답인지 (답이 하나뿐이라 정답과 비교하면 된다)
  function isSolved(puzzle, state) {
    for (var e = 0; e < puzzle.solution.length; e++) {
      var want = puzzle.solution[e] === LINE;
      var have = state[e] === LINE;
      if (want !== have) return false;
    }
    return true;
  }

  var api = {
    UNKNOWN: UNKNOWN, LINE: LINE, CROSS: CROSS,
    DIFFICULTIES: DIFFICULTIES,
    SIZES: SIZES,
    LEVELS: LEVELS,
    makeGrid: makeGrid,
    propagate: propagate,
    countSolutions: countSolutions,
    solvableByLogic: solvableByLogic,
    solvableWithTrials: solvableWithTrials,
    generate: generate,
    generateById: generateById,
    MAX_ID: MAX_ID,
    isSolved: isSolved,
    seededRandom: seededRandom
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Slither = api;
})(typeof self !== 'undefined' ? self : this);
