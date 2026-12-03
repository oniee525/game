// 퍼즐 생성은 시간이 좀 걸릴 수 있어서, 화면이 멈추지 않게 별도 일꾼(웹 워커)에서 한다.
importScripts('slither.js');

self.onmessage = function (event) {
  var id = event.data.id;
  try {
    var puzzle = self.Slither.generateById(event.data.difficulty, event.data.puzzleId);
    self.postMessage({ id: id, puzzle: puzzle });
  } catch (err) {
    self.postMessage({ id: id, error: String(err && err.message || err) });
  }
};
