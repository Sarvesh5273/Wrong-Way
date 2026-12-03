import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";
import { resolve } from "node:path";
import test from "node:test";
import { gzipSync } from "node:zlib";
import { boards } from "../src/shared/boards.ts";
import {
  analyzeBoard,
  countsAsPeerEdit,
  simulate,
  swapDistance,
  swapSlots,
  validateChallenge,
} from "../src/shared/engine.ts";

const THEATER = boards.theater;

test("Theater opening wrong turn, solo swap, peer break, and 1-swap counter-fix", () => {
  const analysis = analyzeBoard(THEATER);
  assert.equal(analysis.totalLayouts, 720);
  assert.equal(analysis.mainSolutionCount, 48);
  assert.equal(analysis.parSwaps, 1);

  // 1. Opening wrong turn -> Closet via C4
  const opening = simulate(THEATER, THEATER.opening, THEATER.main);
  assert.equal(opening.passed, false);
  assert.equal(opening.roomHit, "closet");
  assert.equal(opening.guiltyDecision?.chosenSlot, "C4");

  // 2. Solo fix C4 <-> E3 -> Stage
  const soloFixed = swapSlots(THEATER.opening, "C4", "E3");
  const soloRes = simulate(THEATER, soloFixed, THEATER.main);
  assert.equal(soloRes.passed, true);
  assert.equal(soloRes.roomHit, "stage");

  // 3. Peer scenarios: Service holds, Lobby breaks with verified 1-swap counter-fix
  const serviceCheck = validateChallenge(THEATER, soloFixed, "service-speaker");
  assert.equal(serviceCheck.valid, false);
  assert.equal(serviceCheck.reason, "peer_passed");

  const lobbyCheck = validateChallenge(THEATER, soloFixed, "lobby-speaker");
  assert.equal(lobbyCheck.valid, true);
  assert.equal(lobbyCheck.peerResult?.roomHit, "closet");
  assert.ok(lobbyCheck.counterFixes.length >= 1);

  // 4. Counter-fix D2 <-> B3 passes both Audience and Lobby Speaker in 1 swap
  const counterFixed = swapSlots(soloFixed, "D2", "B3");
  assert.equal(swapDistance(THEATER, soloFixed, counterFixed), 1);
  assert.equal(simulate(THEATER, counterFixed, THEATER.main).passed, true);
  assert.equal(simulate(THEATER, counterFixed, THEATER.peers[1]).passed, true);

  // Real peer challenge counts; Intern's Layout does not inflate real-peer count
  const realChallenge = {
    id: "ch-real",
    saved: { id: "s1", board: "theater", layout: soloFixed, swapsFromOpening: 1, author: "u/alice" },
    scenarioId: "lobby-speaker",
    author: "u/bob",
  };
  assert.equal(countsAsPeerEdit(THEATER, realChallenge, "u/alice", counterFixed), true);

  const internChallenge = {
    id: "ch-intern",
    saved: { id: "intern-theater", board: "theater", layout: THEATER.internLayout, swapsFromOpening: 1, author: null },
    scenarioId: "lobby-speaker",
    author: null,
  };
  assert.equal(countsAsPeerEdit(THEATER, internChallenge, "u/alice", counterFixed), false);
});

test("Devvit client stays under 88 KiB raw and 27 KiB compressed", async () => {
  const [html, css, js, srv] = await Promise.all([
    readFile(resolve("dist/client/index.html")),
    readFile(resolve("dist/client/style.css")),
    readFile(resolve("dist/client/game.js")),
    stat(resolve("dist/server/index.cjs")),
  ]);
  const client = [html, css, js];
  const clientBytes = client.reduce((total, file) => total + file.byteLength, 0);
  const gzipBytes = client.reduce((total, file) => total + gzipSync(file).byteLength, 0);
  assert.ok(clientBytes < 88 * 1024, `Client bundle too large: ${clientBytes} bytes`);
  assert.ok(gzipBytes < 27 * 1024, `Compressed client bundle too large: ${gzipBytes} bytes`);
  assert.ok(srv.size > 1024, "Server CJS bundle unexpectedly tiny");
});
