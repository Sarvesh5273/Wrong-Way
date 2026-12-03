import assert from "node:assert/strict";
import test from "node:test";
import { createMemoryStore, createPreviewApi } from "../scripts/preview.mjs";
import { boards } from "../src/shared/boards.ts";
import { swapSlots } from "../src/shared/engine.ts";

const theater = boards.theater;
const solo = swapSlots(theater.opening, "C4", "E3");
const revised = swapSlots(solo, "D2", "B3");

function request(app, tester, path, body) {
  const headers = { "X-Wrong-Way-Tester": tester };
  return app.request(
    path,
    body === undefined
      ? { headers }
      : {
          headers: { ...headers, "Content-Type": "application/json" },
          method: "POST",
          body: JSON.stringify(body),
        }
  );
}

test("authentic cross-player challenge opens, fixes once, and survives retries", async () => {
  const app = await createPreviewApi();
  const savedResponse = await request(app, "alice", "/api/layout", {
    boardId: "theater",
    layout: solo,
  });
  assert.equal(savedResponse.status, 200);
  const { saved } = await savedResponse.json();
  assert.equal(saved.author, "u/alice");
  assert.equal(
    (
      await request(app, "bob", "/api/challenge", {
        boardId: "theater",
        saved: { ...saved, author: "u/forged" },
        scenarioId: "lobby-speaker",
      })
    ).status,
    400
  );

  const bob = await (
    await request(app, "bob", "/api/state?boardId=theater")
  ).json();
  assert.deepEqual(bob.peerLayout, saved);
  assert.equal(bob.hasSavedSolve, false);
  const challengeResponse = await request(app, "bob", "/api/challenge", {
    boardId: "theater",
    savedId: saved.id,
    scenarioId: "lobby-speaker",
  });
  assert.equal(challengeResponse.status, 200);
  const { challenge } = await challengeResponse.json();
  assert.equal(challenge.author, "u/bob");

  const alice = await (
    await request(app, "alice", "/api/state?boardId=theater")
  ).json();
  assert.deepEqual(alice.activeChallenge, challenge);
  assert.equal(alice.hasSavedSolve, true);
  assert.equal(
    (
      await request(app, "alice", "/api/counter-fix", {
        boardId: "theater",
        challengeId: challenge.id,
        revised: solo,
      })
    ).status,
    400
  );

  const payload = { boardId: "theater", challengeId: challenge.id, revised };
  const fixByAuthor = await (
    await request(app, "bob", "/api/counter-fix", payload)
  ).json();
  assert.equal(fixByAuthor.countedRealPeer, false);
  const fixes = await Promise.all(
    [1, 2].map(async () =>
      (await request(app, "alice", "/api/counter-fix", payload)).json()
    )
  );
  assert.equal(fixes.filter((fix) => fix.countedRealPeer).length, 1);
  const after = await (
    await request(app, "alice", "/api/state?boardId=theater")
  ).json();
  assert.equal(after.activeChallenge, null);
  assert.equal(after.stats.counterFixes, 2);
});

test("guest can break and one-swap fix Intern's Layout after other people solve", async () => {
  const store = createMemoryStore();
  const app = await createPreviewApi({
    store,
    async identity(c) {
      const slug = c.req.header("X-Wrong-Way-Tester");
      return {
        postId: "guest-test",
        username: slug === "guest" ? "Guest" : `u/${slug}`,
      };
    },
  });
  assert.equal(
    (
      await request(app, "alice", "/api/layout", {
        boardId: "theater",
        layout: solo,
      })
    ).status,
    200
  );
  const initial = await (
    await request(app, "guest", "/api/state?boardId=theater")
  ).json();
  assert.equal(initial.peerLayout.id, "intern-theater");
  assert.equal(initial.canShare, false);
  const response = await request(app, "guest", "/api/challenge", {
    boardId: "theater",
    savedId: initial.peerLayout.id,
    scenarioId: "lobby-speaker",
  });
  assert.equal(response.status, 200);
  const { challenge } = await response.json();
  assert.equal(challenge.id, "intern-theater--lobby-speaker");
  assert.equal(challenge.author, null);
  const result = await (
    await request(app, "guest", "/api/counter-fix", {
      boardId: "theater",
      challengeId: challenge.id,
      revised,
    })
  ).json();
  assert.equal(result.ok, true);
  assert.equal(result.countedRealPeer, false);
  assert.equal(result.stats.counterFixes, 0);
});

test("only UTC daily solves extend streak and archived venues keep their own layouts", async () => {
  let now = new Date("2026-12-08T23:59:00Z");
  const app = await createPreviewApi({ now: () => now });
  const solveMuseum = { boardId: "museum", layout: boards.museum.internLayout };
  const archive = await (
    await request(app, "alice", "/api/layout", solveMuseum)
  ).json();
  assert.equal(archive.streak, 0);
  const soloDay = await (
    await request(app, "alice", "/api/layout", {
      boardId: "theater",
      layout: solo,
    })
  ).json();
  assert.equal(soloDay.streak, 1);
  assert.equal(soloDay.dailyBoardId, "theater");

  now = new Date("2026-12-09T00:01:00Z");
  const nextDay = await (await request(app, "alice", "/api/state")).json();
  assert.equal(nextDay.boardId, "museum");
  assert.equal(nextDay.streak, 1);
  const nextSolve = await (
    await request(app, "alice", "/api/layout", solveMuseum)
  ).json();
  assert.equal(nextSolve.streak, 2);
  assert.equal(nextSolve.stats.solves, 1);

  now = new Date("2026-12-11T00:01:00Z");
  const afterGap = await (await request(app, "alice", "/api/state")).json();
  assert.equal(afterGap.streak, 0);
});

test("share text is derived from a saved solve and posting needs separate consent", async () => {
  let comments = 0;
  let canPostComment = false;
  const app = await createPreviewApi({
    now: () => new Date("2026-12-08T12:00:00Z"),
    async identity() {
      return {
        postId: "t3_play",
        username: "u/alice",
        canPostComment,
        postUrl: "https://www.reddit.com/comments/play/",
      };
    },
    async postComment() {
      comments += 1;
      return "https://www.reddit.com/comments/play/comment/";
    },
  });
  const share = {
    boardId: "theater",
    challengeId: "intern-theater--lobby-speaker",
  };
  assert.equal((await request(app, "alice", "/api/share", share)).status, 404);
  await request(app, "alice", "/api/layout", {
    boardId: "theater",
    layout: solo,
  });
  const playtest = await (
    await request(app, "alice", "/api/share", { ...share, post: true })
  ).json();
  assert.equal(playtest.posted, false);
  assert.equal(comments, 0);
  assert.match(playtest.text, /Day 1: The Theater — 1 swap.*Speaker.*Closet/);

  canPostComment = true;
  const prepareOnly = await (
    await request(app, "alice", "/api/share", share)
  ).json();
  assert.equal(prepareOnly.posted, false);
  const post = { ...share, post: true };
  const firstClick = await (
    await request(app, "alice", "/api/share", post)
  ).json();
  const secondClick = await (
    await request(app, "alice", "/api/share", post)
  ).json();
  assert.equal(firstClick.posted, true);
  assert.equal(secondClick.url, firstClick.url);
  assert.equal(comments, 1);
});
