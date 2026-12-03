import { Hono, type Context } from "hono";
import {
  boards,
  DAILY_START,
  dailyBoardId,
  utcDayKey,
} from "../shared/boards.js";
import {
  countsAsPeerEdit,
  isValidLayout,
  simulate,
  swapDistance,
  validateChallenge,
} from "../shared/engine.js";
import type {
  Board,
  BoardId,
  Layout,
  PeerChallenge,
  SavedLayout,
} from "../shared/types.js";

const TTL = 90 * 24 * 60 * 60;
const STREAK_TTL = 370 * 24 * 60 * 60;
const DAY_MS = 86_400_000;
const GUEST = "Guest";

export interface GameStore {
  hGet(key: string, field: string): Promise<string | undefined | null>;
  hGetAll(key: string): Promise<Record<string, string> | null | undefined>;
  hSet(key: string, fields: Record<string, string>): Promise<unknown>;
  hSetNX(key: string, field: string, value: string): Promise<number>;
  hLen(key: string): Promise<number>;
  hIncrBy(key: string, field: string, amount: number): Promise<number>;
  expire(key: string, seconds: number): Promise<unknown>;
}

interface Identity {
  postId: string;
  username: string;
  canPostComment?: boolean;
  postUrl?: string;
}

interface ApiOptions {
  store: GameStore;
  identity: (context: Context) => Promise<Identity>;
  postComment?: (identity: Identity, text: string) => Promise<string>;
  now?: () => Date;
}

interface Day {
  boardId: BoardId;
  dailyBoardId: BoardId;
  dayKey: string;
}

interface ChallengeRecord {
  id: string;
  savedId: string;
  scenarioId: string;
  author: string;
}

function gameKeys(postId: string, boardId: BoardId) {
  // The first Theater playtest already has data on this key prefix.
  const prefix =
    boardId === "theater" ? `ww:${postId}` : `ww:${postId}:${boardId}`;
  return {
    layouts: `${prefix}:layouts`,
    challenges: `${prefix}:challenges`,
    metrics: `${prefix}:metrics`,
    players: `${prefix}:players`,
    fixes: `${prefix}:fixes`,
    comments: `${prefix}:comments`,
  };
}

function chooseDay(now: Date, requested: unknown): Day | null {
  const today = dailyBoardId(now);
  if (requested === undefined)
    return { boardId: today, dailyBoardId: today, dayKey: utcDayKey(now) };
  if (typeof requested !== "string" || !Object.hasOwn(boards, requested))
    return null;
  return {
    boardId: requested as BoardId,
    dailyBoardId: today,
    dayKey: utcDayKey(now),
  };
}

function readRecord<T>(raw?: string | null): T | null {
  if (!raw) return null;
  try {
    const record: unknown = JSON.parse(raw);
    return record && typeof record === "object" ? (record as T) : null;
  } catch {
    return null;
  }
}

function recordLayout(
  board: Board,
  layout: Layout,
  author: string | null,
  id: string
): SavedLayout {
  return {
    id,
    board: board.id,
    layout,
    swapsFromOpening: swapDistance(board, board.opening, layout),
    author,
  };
}

function makeIntern(board: Board): SavedLayout {
  return recordLayout(board, board.internLayout, null, `intern-${board.id}`);
}

function makeInternChallenge(board: Board, scenarioId: string): PeerChallenge {
  return {
    id: `intern-${board.id}--${scenarioId}`,
    saved: makeIntern(board),
    scenarioId,
    author: null,
  };
}

function validSaved(
  board: Board,
  id: string,
  raw?: string | null
): SavedLayout | null {
  const saved = readRecord<SavedLayout>(raw);
  if (
    !saved ||
    saved.id !== id ||
    saved.board !== board.id ||
    typeof saved.author !== "string" ||
    !saved.author.startsWith("u/") ||
    !isValidLayout(board, saved.layout) ||
    !simulate(board, saved.layout, board.main).passed
  )
    return null;
  return recordLayout(board, saved.layout, saved.author, id);
}

function readChallenge(
  raw: string | null | undefined,
  id: string
): ChallengeRecord | null {
  const record = readRecord<ChallengeRecord & { saved?: SavedLayout }>(raw);
  const savedId = record?.savedId ?? record?.saved?.id;
  if (
    !record ||
    record.id !== id ||
    typeof savedId !== "string" ||
    typeof record.scenarioId !== "string" ||
    typeof record.author !== "string" ||
    !record.author.startsWith("u/")
  )
    return null;
  return { id, savedId, scenarioId: record.scenarioId, author: record.author };
}

function canonicalChallenge(
  board: Board,
  record: ChallengeRecord,
  saved: SavedLayout | null
): PeerChallenge | null {
  if (
    !saved ||
    saved.author === record.author ||
    !validateChallenge(board, saved.layout, record.scenarioId).valid
  )
    return null;
  return {
    id: record.id,
    saved,
    scenarioId: record.scenarioId,
    author: record.author,
  };
}

export function createGameApi({
  store,
  identity,
  postComment,
  now = () => new Date(),
}: ApiOptions) {
  const api = new Hono();

  async function readHash(key: string): Promise<Record<string, string>> {
    return (await store.hGetAll(key)) ?? {};
  }

  async function trackPlayer(id: Identity, boardId: BoardId): Promise<void> {
    if (id.username === GUEST) return;
    const { players } = gameKeys(id.postId, boardId);
    await store.hSet(players, { [id.username]: "1" });
    await store.expire(players, TTL);
  }

  async function readStats(id: Identity, boardId: BoardId) {
    const k = gameKeys(id.postId, boardId);
    const [legacy, players, solves, peerBreaks, fixes] = await Promise.all([
      readHash(k.metrics),
      store.hLen(k.players),
      store.hLen(k.layouts),
      store.hLen(k.challenges),
      store.hLen(k.fixes),
    ]);
    return {
      players,
      solves,
      peerBreaks,
      counterFixes: Number(legacy.counterFixes ?? 0) + fixes,
      under30s: Number(legacy.under30s ?? 0),
    };
  }

  async function readStreak(username: string, dayKey: string): Promise<number> {
    if (username === GUEST) return 0;
    const days = await readHash(`ww:streak:${username}`);
    let day = Date.parse(dayKey);
    if (!days[dayKey]) day -= DAY_MS;
    let streak = 0;
    while (days[utcDayKey(new Date(day))]) {
      streak += 1;
      day -= DAY_MS;
    }
    return streak;
  }

  async function markDailySolve(id: Identity, day: Day): Promise<void> {
    if (day.boardId !== day.dailyBoardId || id.username === GUEST) return;
    const key = `ww:streak:${id.username}`;
    await store.hSetNX(key, day.dayKey, "1");
    await store.expire(key, STREAK_TTL);
  }

  async function pickTargets(id: Identity, board: Board) {
    const k = gameKeys(id.postId, board.id);
    const [rows, challengeRows] = await Promise.all([
      readHash(k.layouts),
      readHash(k.challenges),
    ]);
    const layouts = new Map<string, SavedLayout | null>();
    function loadLayout(key: string) {
      if (!layouts.has(key))
        layouts.set(key, validSaved(board, key, rows[key]));
      return layouts.get(key) ?? null;
    }

    const saveIds = Object.keys(rows);
    const hasSavedSolve =
      id.username !== GUEST &&
      saveIds.some(
        (key) =>
          key.startsWith(`${id.username}-`) &&
          loadLayout(key)?.author === id.username
      );
    let peerLayout = makeIntern(board);
    if (id.username !== GUEST) {
      for (const key of saveIds) {
        const saved = loadLayout(key);
        if (
          saved &&
          saved.author !== id.username &&
          board.peers.some(
            (peer) => validateChallenge(board, saved.layout, peer.id).valid
          )
        ) {
          peerLayout = saved;
          break;
        }
      }
    }
    let activeChallenge: PeerChallenge | null = null;
    for (const [challengeId, raw] of Object.entries(challengeRows)) {
      const record = readChallenge(raw, challengeId);
      if (!record || record.author === id.username) continue;
      const challenge = canonicalChallenge(
        board,
        record,
        loadLayout(record.savedId)
      );
      const alreadyFixed =
        challenge &&
        id.username !== GUEST &&
        (await store.hGet(k.fixes, `${id.username}|${challengeId}`));
      if (!challenge || alreadyFixed) continue;
      activeChallenge = challenge;
      break;
    }
    return { peerLayout, activeChallenge, hasSavedSolve };
  }

  async function readState(id: Identity, day: Day) {
    const [community, stats, streak] = await Promise.all([
      pickTargets(id, boards[day.boardId]),
      readStats(id, day.boardId),
      readStreak(id.username, day.dayKey),
    ]);
    return {
      postId: id.postId,
      username: id.username,
      ...day,
      ...community,
      stats,
      streak,
      canShare: id.username !== GUEST,
      canPostComment: Boolean(
        postComment && id.canPostComment && id.username !== GUEST
      ),
    };
  }

  async function loadChallenge(
    board: Board,
    postId: string,
    challengeId: string
  ): Promise<PeerChallenge | null> {
    const intern = board.peers.find(
      (peer) => `intern-${board.id}--${peer.id}` === challengeId
    );
    if (intern) {
      return validateChallenge(board, board.internLayout, intern.id).valid
        ? makeInternChallenge(board, intern.id)
        : null;
    }
    const k = gameKeys(postId, board.id);
    const record = readChallenge(
      await store.hGet(k.challenges, challengeId),
      challengeId
    );
    if (!record) return null;
    return canonicalChallenge(
      board,
      record,
      validSaved(
        board,
        record.savedId,
        await store.hGet(k.layouts, record.savedId)
      )
    );
  }

  api.get("/api/state", async (c) => {
    const day = chooseDay(now(), c.req.query("boardId"));
    if (!day) return c.json({ error: "Unknown venue" }, 400);
    const id = await identity(c);
    await trackPlayer(id, day.boardId);
    return c.json(await readState(id, day));
  });

  api.post("/api/layout", async (c) => {
    const body = await c.req
      .json<{ boardId?: unknown; layout?: unknown; firstReplayMs?: unknown }>()
      .catch(() => null);
    const day = chooseDay(now(), body?.boardId);
    if (!day) return c.json({ error: "Unknown venue" }, 400);
    const board = boards[day.boardId];
    const layout = body?.layout;
    if (
      !isValidLayout(board, layout) ||
      !simulate(board, layout, board.main).passed
    ) {
      return c.json({ error: "Layout must pass the main route" }, 400);
    }
    const id = await identity(c);
    const k = gameKeys(id.postId, board.id);
    const signature = board.slots.map((slot) => layout[slot]).join("-");
    const saved = recordLayout(
      board,
      layout,
      id.username === GUEST ? null : id.username,
      `${id.username}-${signature}`
    );
    if (id.username !== GUEST) {
      const added = await store.hSetNX(
        k.layouts,
        saved.id,
        JSON.stringify(saved)
      );
      if (added) {
        await store.expire(k.layouts, TTL);
        const timing = body?.firstReplayMs;
        if (typeof timing === "number" && timing >= 0 && timing <= 30_000) {
          await store.hIncrBy(k.metrics, "under30s", 1);
          await store.expire(k.metrics, TTL);
        }
      }
      await trackPlayer(id, board.id);
      await markDailySolve(id, day);
    }
    return c.json({ saved, ...(await readState(id, day)) });
  });

  api.post("/api/challenge", async (c) => {
    const body = await c.req
      .json<{ boardId?: unknown; savedId?: unknown; scenarioId?: unknown }>()
      .catch(() => null);
    const day = chooseDay(now(), body?.boardId);
    if (
      !day ||
      typeof body?.savedId !== "string" ||
      typeof body.scenarioId !== "string"
    ) {
      return c.json({ error: "Missing venue, saved layout, or scenario" }, 400);
    }
    const board = boards[day.boardId];
    const id = await identity(c);
    const k = gameKeys(id.postId, board.id);
    const { savedId, scenarioId } = body;
    const saved =
      savedId === `intern-${board.id}`
        ? makeIntern(board)
        : validSaved(board, savedId, await store.hGet(k.layouts, savedId));
    if (!saved) return c.json({ error: "Saved layout expired or moved" }, 404);
    const validation = validateChallenge(board, saved.layout, scenarioId);
    if (!validation.valid)
      return c.json({ error: validation.reason ?? "Invalid challenge" }, 400);
    if (saved.author === null) {
      return c.json({
        challenge: makeInternChallenge(board, scenarioId),
        stats: await readStats(id, board.id),
      });
    }
    if (id.username === GUEST || saved.author === id.username) {
      return c.json(
        { error: "Sign in to challenge another player's layout" },
        403
      );
    }

    const challengeId = `ch-${saved.id}--${scenarioId}`;
    const record: ChallengeRecord = {
      id: challengeId,
      savedId,
      scenarioId,
      author: id.username,
    };
    const added = await store.hSetNX(
      k.challenges,
      challengeId,
      JSON.stringify(record)
    );
    if (added) await store.expire(k.challenges, TTL);
    const challenge = added
      ? canonicalChallenge(board, record, saved)
      : await loadChallenge(board, id.postId, challengeId);
    if (!challenge)
      return c.json({ error: "Challenge no longer available" }, 410);
    return c.json({ challenge, stats: await readStats(id, board.id) });
  });

  api.post("/api/counter-fix", async (c) => {
    const body = await c.req
      .json<{ boardId?: unknown; challengeId?: unknown; revised?: unknown }>()
      .catch(() => null);
    const day = chooseDay(now(), body?.boardId);
    if (!day || typeof body?.challengeId !== "string")
      return c.json({ error: "Missing venue or challenge" }, 400);
    const board = boards[day.boardId];
    const revised = body.revised;
    if (!isValidLayout(board, revised))
      return c.json({ error: "Invalid revised layout" }, 400);
    const id = await identity(c);
    const challenge = await loadChallenge(board, id.postId, body.challengeId);
    if (!challenge)
      return c.json({ error: "Challenge no longer available" }, 404);
    const scenario = board.peers.find(
      (peer) => peer.id === challenge.scenarioId
    );
    if (
      !scenario ||
      swapDistance(board, challenge.saved.layout, revised) !== 1 ||
      !simulate(board, revised, board.main).passed ||
      !simulate(board, revised, scenario).passed
    ) {
      return c.json(
        { error: "Counter-fix must be 1 swap passing both visitors" },
        400
      );
    }
    const realPeer =
      id.username !== GUEST &&
      countsAsPeerEdit(board, challenge, id.username, revised);
    let countedRealPeer = false;
    if (id.username !== GUEST) {
      const k = gameKeys(id.postId, board.id);
      const added = await store.hSetNX(
        k.fixes,
        `${id.username}|${challenge.id}`,
        realPeer ? "real" : "practice"
      );
      if (added) await store.expire(k.fixes, TTL);
      countedRealPeer = Boolean(added && realPeer);
    }
    return c.json({
      ok: true,
      countedRealPeer,
      stats: await readStats(id, board.id),
    });
  });

  api.post("/api/share", async (c) => {
    const body = await c.req
      .json<{ boardId?: unknown; challengeId?: unknown; post?: unknown }>()
      .catch(() => null);
    const day = chooseDay(now(), body?.boardId);
    if (!day) return c.json({ error: "Unknown venue" }, 400);
    const board = boards[day.boardId];
    const id = await identity(c);
    if (id.username === GUEST)
      return c.json({ error: "Sign in to share a result" }, 403);
    const k = gameKeys(id.postId, board.id);
    const entries = await readHash(k.layouts);
    const best = Object.entries(entries).reduce<SavedLayout | null>(
      (best, [key, raw]) => {
        const saved = validSaved(board, key, raw);
        if (
          saved?.author !== id.username ||
          (best && best.swapsFromOpening <= saved.swapsFromOpening)
        )
          return best;
        return saved;
      },
      null
    );
    if (!best) return c.json({ error: "Solve this venue first" }, 404);

    const number = Math.max(
      1,
      Math.floor((Date.parse(day.dayKey) - DAILY_START) / DAY_MS) + 1
    );
    const dayPrefix = day.boardId === day.dailyBoardId ? `Day ${number}: ` : "";
    const swapCount = `${best.swapsFromOpening} ${
      best.swapsFromOpening === 1 ? "swap" : "swaps"
    }`;
    let text = `Wrong Way · ${dayPrefix}${board.title} — ${swapCount} ✅`;
    if (typeof body?.challengeId === "string") {
      const challenge = await loadChallenge(board, id.postId, body.challengeId);
      if (
        challenge &&
        (challenge.author === id.username || challenge.author === null)
      ) {
        const scenario = board.peers.find(
          (peer) => peer.id === challenge.scenarioId
        );
        const result =
          scenario && simulate(board, challenge.saved.layout, scenario);
        const room =
          result && board.rooms.find((item) => item.id === result.roomHit);
        if (room && scenario)
          text += ` | ${scenario.roleLabel} took a wrong turn into ${room.label}.`;
      }
    }
    if (body?.post !== true || !postComment || !id.canPostComment) {
      return c.json({ text, url: id.postUrl, posted: false });
    }

    const shareKey = `${day.dayKey}|${id.username}`;
    const reserved = await store.hSetNX(k.comments, shareKey, "pending");
    if (!reserved) {
      const url = await store.hGet(k.comments, shareKey);
      if (url?.startsWith("https://www.reddit.com/"))
        return c.json({ text, url, posted: true });
      return c.json({ text, url: id.postUrl, posted: false });
    }
    await store.expire(k.comments, TTL);
    try {
      const url = await postComment(id, text);
      await store.hSet(k.comments, { [shareKey]: url });
      return c.json({ text, url, posted: true });
    } catch {
      // A timeout may occur after Reddit receives the comment. Keep the reservation to avoid reposts.
      return c.json({ text, url: id.postUrl, posted: false });
    }
  });

  api.post("/api/event", async (c) => {
    const body = await c.req
      .json<{ boardId?: unknown; type?: string }>()
      .catch(() => null);
    const day = chooseDay(now(), body?.boardId);
    if (!day) return c.json({ error: "Unknown venue" }, 400);
    if (
      body?.type &&
      ["first_swap", "first_replay", "started_peer", "opening_closet"].includes(
        body.type
      )
    ) {
      const id = await identity(c);
      const { metrics } = gameKeys(id.postId, day.boardId);
      await store.hIncrBy(metrics, `ev_${body.type}`, 1);
      await store.expire(metrics, TTL);
    }
    return c.json({ ok: true });
  });

  api.get("/api/metrics", async (c) => {
    const day = chooseDay(now(), c.req.query("boardId"));
    if (!day) return c.json({ error: "Unknown venue" }, 400);
    const id = await identity(c);
    const k = gameKeys(id.postId, day.boardId);
    const [stats, raw, fixes] = await Promise.all([
      readStats(id, day.boardId),
      readHash(k.metrics),
      readHash(k.fixes),
    ]);
    const real = Object.values(fixes).filter((fix) => fix === "real").length;
    const metrics = {
      ...raw,
      counterFixes: stats.counterFixes,
      realPeerCounterFixes: Number(raw.realPeerCounterFixes ?? 0) + real,
    };
    return c.json({
      postId: id.postId,
      boardId: day.boardId,
      players: stats.players,
      layouts: stats.solves,
      challenges: stats.peerBreaks,
      metrics,
    });
  });

  return api;
}
