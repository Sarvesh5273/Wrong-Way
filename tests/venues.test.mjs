import assert from "node:assert/strict";
import test from "node:test";
import {
  boardOrder,
  boards,
  DAILY_START,
  dailyBoardId,
  utcDayKey,
} from "../src/shared/boards.ts";
import {
  analyzeBoard,
  coordToPoint,
  isValidLayout,
  simulate,
  swapDistance,
  validateChallenge,
} from "../src/shared/engine.ts";

function* layoutsFor(board, order = board.placards.map(({ id }) => id), index = 0) {
  if (index === order.length) {
    yield Object.fromEntries(board.slots.map((slot, i) => [slot, order[i]]));
    return;
  }
  for (let i = index; i < order.length; i += 1) {
    [order[index], order[i]] = [order[i], order[index]];
    yield* layoutsFor(board, order, index + 1);
    [order[index], order[i]] = [order[i], order[index]];
  }
}

function cell(board, coordinate) {
  const { col, row } = coordToPoint(coordinate);
  return board.grid[row]?.[col];
}

test("the archive contains 14 distinct walkable plans and mixed puzzle difficulty", () => {
  assert.deepEqual(boardOrder.slice(0, 2), ["theater", "museum"]);
  assert.equal(boardOrder.length, 14);
  assert.deepEqual(new Set(boardOrder), new Set(Object.keys(boards)));

  const shapes = new Set();
  const parValues = new Set();
  const openingFailures = new Set();
  for (const id of boardOrder) {
    const board = boards[id];
    assert.equal(board.id, id);
    assert.equal(board.grid.length, 5);
    assert.ok(board.grid.every((row) => /^[#+.]{6}$/.test(row)), id);

    const mirrored = board.grid.map((row) => [...row].reverse().join(""));
    const shape = [board.grid, [...board.grid].reverse(), mirrored, [...mirrored].reverse()]
      .map((rows) => rows.join(""))
      .sort()[0];
    assert.ok(!shapes.has(shape), `${id} repeats a floorplan`);
    shapes.add(shape);

    const visitors = [board.main, ...board.peers];
    assert.ok([...board.slots, ...board.rooms.map((room) => room.coord)].every(
      (coordinate) => cell(board, coordinate) === ".",
    ), id);
    assert.ok(visitors.every(({ start, goalRoom }) =>
      cell(board, start) === "." && board.rooms.some((room) => room.id === goalRoom),
    ), id);
    assert.ok(isValidLayout(board, board.opening), id);
    assert.ok(isValidLayout(board, board.internLayout), id);

    const analysis = analyzeBoard(board);
    assert.equal(analysis.totalLayouts, 720, id);
    assert.ok(analysis.mainSolutionCount > 0, id);
    assert.equal(swapDistance(board, board.opening, board.internLayout), analysis.parSwaps, id);
    parValues.add(analysis.parSwaps);
    const opening = simulate(board, board.opening, board.main);
    assert.equal(opening.passed, false, id);
    openingFailures.add(opening.reason);
  }
  assert.deepEqual(parValues, new Set([1, 2, 3]));
  assert.deepEqual(openingFailures, new Set(["wrong_room", "no_sign", "loop", "tied_signs", "wall", "exit"]));
});

test("all venues have an exact one-swap Intern challenge and real alternatives", () => {
  for (const id of boardOrder) {
    const board = boards[id];
    const internChecks = board.peers.map((peer) => ({
      peer, validation: validateChallenge(board, board.internLayout, peer.id),
    })).filter(({ validation }) => validation.valid);
    assert.ok(internChecks.length > 0, `${id} needs a playable Intern challenge`);
    for (const { peer, validation } of internChecks) {
      assert.equal(validation.peerResult.passed, false, id);
      assert.ok(validation.counterFixes.length > 0, id);
      for (const revised of validation.counterFixes) {
        assert.equal(swapDistance(board, revised, board.internLayout), 1, id);
        assert.ok(simulate(board, revised, board.main).passed, id);
        assert.ok(simulate(board, revised, peer).passed, id);
      }
    }
    if (!board.theme) continue;

    const peerBreaks = new Set();
    const visitedRooms = new Set();
    for (const layout of layoutsFor(board)) {
      for (const scenario of [board.main, ...board.peers]) {
        const { roomHit } = simulate(board, layout, scenario);
        if (roomHit) visitedRooms.add(roomHit);
      }
      for (const peer of board.peers) {
        if (validateChallenge(board, layout, peer.id).valid) peerBreaks.add(peer.id);
      }
    }
    assert.deepEqual(peerBreaks, new Set(board.peers.map(({ id: peerId }) => peerId)), id);
    assert.deepEqual(visitedRooms, new Set(board.rooms.map(({ id: roomId }) => roomId)), id);
  }
});

test("daily rotation advances at UTC midnight and wraps after the full roster", () => {
  assert.equal(DAILY_START, Date.parse("2026-12-08T00:00:00Z"));
  const dayMs = 24 * 60 * 60 * 1000;
  assert.equal(dailyBoardId(new Date(DAILY_START - dayMs)), "theater");
  assert.equal(dailyBoardId(new Date(DAILY_START + dayMs - 1)), "theater");
  assert.equal(dailyBoardId(new Date(DAILY_START + dayMs)), "museum");
  assert.equal(dailyBoardId(new Date(DAILY_START + 14 * dayMs)), "theater");
  for (const [index, id] of boardOrder.entries()) {
    assert.equal(dailyBoardId(new Date(DAILY_START + index * dayMs)), id);
  }
  assert.equal(utcDayKey(new Date("2026-12-09T05:29:59+05:30")), "2026-12-08");
  assert.equal(utcDayKey(new Date("2026-12-09T05:30:00+05:30")), "2026-12-09");
});
