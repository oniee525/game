// 엔진 테스트: node test/engine.test.js
const S = require('../js/slither.js');
const assert = require('assert');

function checkSingleLoop(g, sol) {
  // 모든 점의 선 개수가 0 또는 2, 그리고 선들이 하나로 이어져 있는지
  const deg = new Array(g.V).fill(0);
  const adj = Array.from({ length: g.V }, () => []);
  let lines = 0;
  for (let e = 0; e < g.E; e++) {
    if (sol[e] !== S.LINE) continue;
    lines++;
    const [a, b] = g.edgeVerts[e];
    deg[a]++; deg[b]++; adj[a].push(b); adj[b].push(a);
  }
  assert(lines > 0, '선이 없음');
  assert(deg.every(d => d === 0 || d === 2), '점의 선 개수가 0/2가 아님');
  const start = deg.findIndex(d => d === 2);
  const seen = new Set([start]); const stack = [start];
  while (stack.length) { const v = stack.pop(); for (const w of adj[v]) if (!seen.has(w)) { seen.add(w); stack.push(w); } }
  assert.strictEqual(seen.size, deg.filter(d => d === 2).length, '고리가 여러 개');
}

for (const diff of Object.keys(S.DIFFICULTIES)) {
  const cfg = S.DIFFICULTIES[diff];
  const times = [];
  const seeds = cfg.size >= 15 ? 3 : 10;
  for (let seed = 1; seed <= seeds; seed++) {
    const t0 = Date.now();
    const p = S.generate(diff, S.seededRandom(seed));
    times.push(Date.now() - t0);
    const g = S.makeGrid(p.rows, p.cols);
    checkSingleLoop(g, p.solution);
    // 숫자가 정답 고리와 일치하는지
    p.clues.forEach((n, i) => {
      if (n < 0) return;
      const cnt = g.cellEdges[i].filter(e => p.solution[e] === S.LINE).length;
      assert.strictEqual(cnt, n, '숫자 불일치');
    });
    const clues = Int8Array.from(p.clues);
    if (cfg.trials) assert(S.solvableWithTrials(g, clues), '가정 추론으로 안 풀림');
    else assert(S.solvableByLogic(g, clues), '논리로 안 풀림');
    // 답이 정확히 하나인지 전체 탐색으로 확인
    // (큰 판은 전체 탐색이 아주 오래 걸릴 수 있어서 7x7 이하만)
    if (cfg.size <= 7) {
      const res = S.countSolutions(g, clues, 2);
      assert.strictEqual(res.count, 1, '답이 하나가 아님');
      assert(S.isSolved(p, res.solution), '찾은 답이 정답과 다름');
    }
  }
  const clueCount = S.generate(diff, S.seededRandom(42)).clues.filter(n => n >= 0).length;
  console.log(`${diff}: OK, 생성 시간(ms) 평균 ${Math.round(times.reduce((a, b) => a + b) / times.length)}, 최대 ${Math.max(...times)}, 예시 숫자 개수 ${clueCount}`);
}

// 작은 손 퍼즐: 답이 여러 개인 경우를 제대로 세는지
{
  const g = S.makeGrid(2, 2);
  const res = S.countSolutions(g, Int8Array.from([-1, -1, -1, -1]), 100);
  // 2x2 격자에서 가능한 단일 고리 개수는 13개 (1칸짜리 4, 2칸짜리 4, 3칸짜리 4, 4칸짜리 1)
  assert.strictEqual(res.count, 13, '2x2 고리 개수: ' + res.count);
  console.log('2x2 빈 격자 고리 개수 13: OK');
}
// 같은 번호는 언제나 같은 퍼즐
{
  for (const diff of ['5-easy', '7-hard']) {
    const a = S.generateById(diff, 12345), b = S.generateById(diff, 12345), c = S.generateById(diff, 12346);
    assert.deepStrictEqual(a, b, '같은 번호인데 퍼즐이 다름');
    assert.strictEqual(a.id, 12345);
    assert.notDeepStrictEqual(a.clues, c.clues, '다른 번호인데 퍼즐이 같음');
  }
  console.log('퍼즐 번호 → 같은 퍼즐: OK');
}
// 예전 난이도(쉬움/보통/어려움)와 같은 설정이라 예전 퍼즐 번호가 그대로 같은 퍼즐인지
{
  const same = (a, b) => ['rows', 'cols', 'trials'].every(k => S.DIFFICULTIES[a][k] === b[k]);
  assert(same('5-easy', { rows: 5, cols: 5, trials: false }));
  assert(same('7-easy', { rows: 7, cols: 7, trials: false }));
  assert(same('10-hard', { rows: 10, cols: 10, trials: true }));
  console.log('예전 난이도 호환: OK');
}
console.log('모든 테스트 통과');
