import type {
  Board,
  BoardAnalysis,
  ChallengeValidation,
  Coord,
  DecisionEvent,
  Dir,
  Layout,
  PeerChallenge,
  Placard,
  Point,
  Room,
  Scenario,
  SimResult,
  TraceStep,
} from "./types.js";

const RAY_DIRS: readonly Dir[] = ["N", "E", "S", "W"];

const DIR_VECTORS: Readonly<Record<Dir, Point>> = {
  N: { col: 0, row: -1 },
  E: { col: 1, row: 0 },
  S: { col: 0, row: 1 },
  W: { col: -1, row: 0 },
};

const DIR_ARROWS: Readonly<Record<Dir, string>> = {
  N: "↑",
  E: "→",
  S: "↓",
  W: "←",
};

const analysisCache = new WeakMap<Board, BoardAnalysis>();

export function coordToPoint(coord: Coord): Point {
  if (!/^[A-Z]\d+$/.test(coord)) {
    throw new Error(`Invalid coordinate: "${coord}"`);
  }
  const col = coord.charCodeAt(0) - 65;
  const row = Number.parseInt(coord.slice(1), 10) - 1;
  return { col, row };
}

export function pointToCoord(point: Point): Coord {
  const colChar = String.fromCharCode(65 + point.col);
  return `${colChar}${point.row + 1}`;
}

export function dirVector(dir: Dir): Point {
  const vec = DIR_VECTORS[dir];
  return { col: vec.col, row: vec.row };
}

export function dirArrow(dir: Dir): string {
  return DIR_ARROWS[dir];
}

export function getPlacardAt(
  board: Board,
  layout: Layout,
  coord: Coord,
): Placard | null {
  const placardId = layout[coord];
  if (typeof placardId !== "string") {
    return null;
  }
  for (const placard of board.placards) {
    if (placard.id === placardId) {
      return placard;
    }
  }
  return null;
}

export function isValidLayout(board: Board, layout: unknown): layout is Layout {
  if (!layout || typeof layout !== "object" || Array.isArray(layout)) {
    return false;
  }
  const record = layout as Record<string, unknown>;
  const keys = Object.keys(record);
  if (keys.length !== board.slots.length) {
    return false;
  }

  const expectedIds = new Set<string>(board.placards.map((p) => p.id));
  if (expectedIds.size !== board.slots.length) {
    return false;
  }

  const seenIds = new Set<string>();
  for (const slot of board.slots) {
    if (!Object.prototype.hasOwnProperty.call(record, slot)) {
      return false;
    }
    const id = record[slot];
    if (typeof id !== "string" || !expectedIds.has(id) || seenIds.has(id)) {
      return false;
    }
    seenIds.add(id);
  }

  return seenIds.size === expectedIds.size;
}

export function swapSlots(layout: Layout, a: Coord, b: Coord): Layout {
  if (!Object.prototype.hasOwnProperty.call(layout, a)) {
    throw new Error(`Unknown slot "${a}" in layout`);
  }
  if (!Object.prototype.hasOwnProperty.call(layout, b)) {
    throw new Error(`Unknown slot "${b}" in layout`);
  }
  if (a === b) {
    return { ...layout };
  }
  return {
    ...layout,
    [a]: layout[b],
    [b]: layout[a],
  };
}

export function layoutsEqual(board: Board, a: Layout, b: Layout): boolean {
  if (!isValidLayout(board, a) || !isValidLayout(board, b)) {
    return false;
  }
  for (const slot of board.slots) {
    if (a[slot] !== b[slot]) {
      return false;
    }
  }
  return true;
}

export function swapDistance(board: Board, a: Layout, b: Layout): number {
  if (!isValidLayout(board, a) || !isValidLayout(board, b)) {
    return Number.POSITIVE_INFINITY;
  }

  const n = board.slots.length;
  const targetIndexByPlacard = new Map<string, number>();
  for (let i = 0; i < n; i += 1) {
    targetIndexByPlacard.set(b[board.slots[i]], i);
  }

  const visited = new Array<boolean>(n).fill(false);
  let cycles = 0;

  for (let i = 0; i < n; i += 1) {
    if (visited[i]) {
      continue;
    }
    cycles += 1;
    let cur = i;
    while (!visited[cur]) {
      visited[cur] = true;
      const placardId = a[board.slots[cur]];
      const next = targetIndexByPlacard.get(placardId);
      if (next === undefined) {
        return Number.POSITIVE_INFINITY;
      }
      cur = next;
    }
  }

  return n - cycles;
}

export function formatLayoutCompact(board: Board, layout: Layout): string {
  const parts: string[] = [];
  for (const slot of board.slots) {
    const placard = getPlacardAt(board, layout, slot);
    if (placard) {
      parts.push(`${slot}:${placard.group}${dirArrow(placard.dir)}`);
    } else {
      parts.push(`${slot}:?`);
    }
  }
  return parts.join(" ");
}

function cellAt(board: Board, col: number, row: number): string | null {
  if (col < 0 || col >= board.cols || row < 0 || row >= board.rows) {
    return null;
  }
  const line = board.grid[row];
  if (line === undefined || col >= line.length) {
    return null;
  }
  return line[col];
}

function roomAt(board: Board, coord: Coord): Room | null {
  for (const room of board.rooms) {
    if (room.coord === coord) {
      return room;
    }
  }
  return null;
}

function formatPlacard(placard: Placard): string {
  return `${placard.group}${dirArrow(placard.dir)}`;
}

interface VisibleHit {
  coord: Coord;
  placard: Placard;
  distance: number;
  sightline: Coord[];
}

interface BlockedHit {
  coord: Coord;
  placard: Placard;
  blocker: "wall" | "room";
}

interface JunctionEval {
  decision: DecisionEvent;
  blockedHits: BlockedHit[];
}

function evaluateJunction(
  board: Board,
  layout: Layout,
  junction: Coord,
  scenario: Scenario,
): JunctionEval {
  const origin = coordToPoint(junction);
  const roomCoords = new Set<Coord>(board.rooms.map((r) => r.coord));
  const visibleHits: VisibleHit[] = [];
  const blockedHits: BlockedHit[] = [];

  for (const dir of RAY_DIRS) {
    const vec = DIR_VECTORS[dir];
    const rayCells: Coord[] = [junction];
    let col = origin.col + vec.col;
    let row = origin.row + vec.row;
    let dist = 1;
    let blocker: "wall" | "room" | null = null;

    while (col >= 0 && col < board.cols && row >= 0 && row < board.rows) {
      const coord = pointToCoord({ col, row });
      const cell = cellAt(board, col, row);
      const isWall = cell === "#";
      const isRoom = roomCoords.has(coord);

      if (blocker === null) {
        if (isWall) {
          blocker = "wall";
        } else if (isRoom) {
          blocker = "room";
        } else {
          rayCells.push(coord);
          const placard = getPlacardAt(board, layout, coord);
          if (placard && placard.group === scenario.group) {
            visibleHits.push({
              coord,
              placard,
              distance: dist,
              sightline: [...rayCells],
            });
            break;
          }
        }
      } else if (!isWall && !isRoom) {
        const placard = getPlacardAt(board, layout, coord);
        if (placard && placard.group === scenario.group) {
          blockedHits.push({ coord, placard, blocker });
        }
      }

      col += vec.col;
      row += vec.row;
      dist += 1;
    }
  }

  if (visibleHits.length === 0) {
    return {
      decision: {
        junction,
        sightline: [],
        chosenSlot: null,
        chosenPlacardId: null,
        tiedSlots: [],
        blockedSlots: blockedHits.map((hit) => hit.coord),
        newHeading: null,
        distance: null,
      },
      blockedHits,
    };
  }

  let minDist = visibleHits[0].distance;
  for (let i = 1; i < visibleHits.length; i += 1) {
    if (visibleHits[i].distance < minDist) {
      minDist = visibleHits[i].distance;
    }
  }

  const closest = visibleHits.filter((hit) => hit.distance === minDist);
  if (closest.length === 1) {
    const winner = closest[0];
    return {
      decision: {
        junction,
        sightline: winner.sightline,
        chosenSlot: winner.coord,
        chosenPlacardId: winner.placard.id,
        tiedSlots: [],
        blockedSlots: [],
        newHeading: winner.placard.dir,
        distance: winner.distance,
      },
      blockedHits: [],
    };
  }

  const seenCells = new Set<Coord>();
  const combinedSightline: Coord[] = [];
  for (const hit of closest) {
    for (const coord of hit.sightline) {
      if (!seenCells.has(coord)) {
        seenCells.add(coord);
        combinedSightline.push(coord);
      }
    }
  }

  return {
    decision: {
      junction,
      sightline: combinedSightline,
      chosenSlot: null,
      chosenPlacardId: null,
      tiedSlots: closest.map((hit) => hit.coord),
      blockedSlots: [],
      newHeading: null,
      distance: minDist,
    },
    blockedHits: [],
  };
}

function decisionPrefix(
  board: Board,
  layout: Layout,
  decision: DecisionEvent | null,
): string | null {
  if (!decision || !decision.chosenSlot) {
    return null;
  }
  const placard = getPlacardAt(board, layout, decision.chosenSlot);
  if (!placard) {
    return null;
  }
  return `Saw ${formatPlacard(placard)} at ${decision.chosenSlot}`;
}

export function simulate(
  board: Board,
  layout: Layout,
  scenario: Scenario,
): SimResult {
  let point = coordToPoint(scenario.start);
  let heading: Dir = scenario.heading;
  const steps: TraceStep[] = [];
  const visited = new Set<string>();
  let lastDecision: DecisionEvent | null = null;

  const startCell = cellAt(board, point.col, point.row);
  if (startCell === null) {
    return {
      passed: false,
      reason: "exit",
      message: `${scenario.roleLabel} started off the floor at ${scenario.start}.`,
      steps,
      guiltyDecision: null,
    };
  }
  if (startCell === "#") {
    return {
      passed: false,
      reason: "wall",
      message: `${scenario.roleLabel} hit wall at ${scenario.start}.`,
      steps,
      guiltyDecision: null,
    };
  }

  const maxSteps = board.cols * board.rows * 4 + 4;

  for (let iter = 0; iter < maxSteps; iter += 1) {
    const coord = pointToCoord(point);
    const cell = cellAt(board, point.col, point.row);

    const room = roomAt(board, coord);
    if (room) {
      steps.push({ coord, heading });
      if (room.id === scenario.goalRoom) {
        return {
          passed: true,
          reason: "goal",
          roomHit: room.id,
          message: `${scenario.roleLabel} reached ${room.label}.`,
          steps,
          guiltyDecision: null,
        };
      }
      const prefix = decisionPrefix(board, layout, lastDecision);
      return {
        passed: false,
        reason: "wrong_room",
        roomHit: room.id,
        message: prefix
          ? `${prefix} → turned into ${room.label}`
          : `${scenario.roleLabel} entered ${room.label}`,
        steps,
        guiltyDecision: lastDecision,
      };
    }

    let decision: DecisionEvent | undefined;
    if (cell === "+") {
      const evaluated = evaluateJunction(board, layout, coord, scenario);
      decision = evaluated.decision;

      if (decision.newHeading === null) {
        steps.push({ coord, heading, decision });
        if (decision.tiedSlots.length > 0) {
          return {
            passed: false,
            reason: "tied_signs",
            message: `Tied ${scenario.roleLabel} signs at ${decision.tiedSlots.join(" & ")} from ${coord}`,
            steps,
            guiltyDecision: decision,
          };
        }

        if (evaluated.blockedHits.length > 0) {
          const firstBlocked = evaluated.blockedHits[0];
          const blockerWord = firstBlocked.blocker === "wall" ? "Wall" : "Room";
          return {
            passed: false,
            reason: "no_sign",
            message: `${blockerWord} blocked ${formatPlacard(firstBlocked.placard)} at ${firstBlocked.coord} — no ${scenario.roleLabel} sign visible from ${coord}`,
            steps,
            guiltyDecision: decision,
          };
        }

        return {
          passed: false,
          reason: "no_sign",
          message: `No ${scenario.roleLabel} sign visible from ${coord}`,
          steps,
          guiltyDecision: decision,
        };
      }

      heading = decision.newHeading;
      lastDecision = decision;
    }

    const stateKey = `${coord}:${heading}`;
    steps.push(decision ? { coord, heading, decision } : { coord, heading });

    if (visited.has(stateKey)) {
      const prefix = decisionPrefix(board, layout, lastDecision);
      return {
        passed: false,
        reason: "loop",
        message: prefix
          ? `${prefix} → looped back at ${coord}`
          : `${scenario.roleLabel} looped back at ${coord}`,
        steps,
        guiltyDecision: lastDecision,
      };
    }
    visited.add(stateKey);

    const vec = DIR_VECTORS[heading];
    const nextPoint: Point = { col: point.col + vec.col, row: point.row + vec.row };
    const nextCell = cellAt(board, nextPoint.col, nextPoint.row);

    if (nextCell === null) {
      const prefix = decisionPrefix(board, layout, lastDecision);
      return {
        passed: false,
        reason: "exit",
        message: prefix
          ? `${prefix} → left the floor at ${coord}`
          : `${scenario.roleLabel} left the floor at ${coord}`,
        steps,
        guiltyDecision: lastDecision,
      };
    }

    if (nextCell === "#") {
      const wallCoord = pointToCoord(nextPoint);
      const prefix = decisionPrefix(board, layout, lastDecision);
      return {
        passed: false,
        reason: "wall",
        message: prefix
          ? `${prefix} → hit wall at ${wallCoord}`
          : `${scenario.roleLabel} hit wall at ${wallCoord}`,
        steps,
        guiltyDecision: lastDecision,
      };
    }

    point = nextPoint;
  }

  return {
    passed: false,
    reason: "loop",
    message: `${scenario.roleLabel} looped indefinitely.`,
    steps,
    guiltyDecision: lastDecision,
  };
}

export function findOneSwapCounterFixes(
  board: Board,
  layout: Layout,
  scenario: Scenario,
): Layout[] {
  if (!isValidLayout(board, layout)) {
    return [];
  }

  const fixes: Layout[] = [];
  const slots = board.slots;

  for (let i = 0; i < slots.length; i += 1) {
    for (let j = i + 1; j < slots.length; j += 1) {
      const candidate = swapSlots(layout, slots[i], slots[j]);
      if (
        simulate(board, candidate, board.main).passed &&
        simulate(board, candidate, scenario).passed
      ) {
        fixes.push(candidate);
      }
    }
  }

  return fixes;
}

export function validateChallenge(
  board: Board,
  layout: Layout,
  scenarioId: string,
): ChallengeValidation {
  if (!isValidLayout(board, layout)) {
    return {
      valid: false,
      reason: "invalid_layout",
      counterFixes: [],
    };
  }

  const scenario = board.peers.find((peer) => peer.id === scenarioId);
  if (!scenario) {
    return {
      valid: false,
      reason: "unknown_scenario",
      counterFixes: [],
    };
  }

  const mainResult = simulate(board, layout, board.main);
  if (!mainResult.passed) {
    return {
      valid: false,
      reason: "main_failed",
      mainResult,
      counterFixes: [],
    };
  }

  const peerResult = simulate(board, layout, scenario);
  if (peerResult.passed) {
    return {
      valid: false,
      reason: "peer_passed",
      mainResult,
      peerResult,
      counterFixes: [],
    };
  }

  const counterFixes = findOneSwapCounterFixes(board, layout, scenario);
  if (counterFixes.length === 0) {
    return {
      valid: false,
      reason: "no_one_swap_fix",
      mainResult,
      peerResult,
      counterFixes: [],
    };
  }

  return {
    valid: true,
    mainResult,
    peerResult,
    counterFixes,
  };
}

function isRealAuthor(author: string | null | undefined): author is string {
  return typeof author === "string" && author.trim().length > 0;
}

export function countsAsPeerEdit(
  board: Board,
  challenge: PeerChallenge,
  player: string,
  revised: Layout,
): boolean {
  if (!challenge || !challenge.saved || challenge.saved.board !== board.id) {
    return false;
  }
  if (!isRealAuthor(player)) {
    return false;
  }
  if (!isRealAuthor(challenge.saved.author) || !isRealAuthor(challenge.author)) {
    return false;
  }
  if (challenge.author === challenge.saved.author) {
    return false;
  }
  if (challenge.author === player) {
    return false;
  }

  const validation = validateChallenge(
    board,
    challenge.saved.layout,
    challenge.scenarioId,
  );
  if (!validation.valid) {
    return false;
  }

  if (!isValidLayout(board, revised)) {
    return false;
  }
  if (swapDistance(board, challenge.saved.layout, revised) !== 1) {
    return false;
  }

  const scenario = board.peers.find((peer) => peer.id === challenge.scenarioId);
  if (!scenario) {
    return false;
  }

  return (
    simulate(board, revised, board.main).passed &&
    simulate(board, revised, scenario).passed
  );
}

export function analyzeBoard(board: Board): BoardAnalysis {
  const cached = analysisCache.get(board);
  if (cached) {
    return cached;
  }

  const slots = board.slots;
  const ids = board.placards.map((p) => p.id);
  const n = ids.length;
  const perm = [...ids];

  let totalLayouts = 0;
  let mainSolutionCount = 0;
  let parSwaps = Number.POSITIVE_INFINITY;

  const evaluateCurrent = (): void => {
    const layout: Record<Coord, string> = {};
    for (let i = 0; i < n; i += 1) {
      layout[slots[i]] = perm[i];
    }
    totalLayouts += 1;
    if (simulate(board, layout, board.main).passed) {
      mainSolutionCount += 1;
      const dist = swapDistance(board, board.opening, layout);
      if (dist < parSwaps) {
        parSwaps = dist;
      }
    }
  };

  // Heap's algorithm (non-recursive) to enumerate all n! layouts deterministically
  const c = new Array<number>(n).fill(0);
  evaluateCurrent();
  let i = 0;
  while (i < n) {
    if (c[i] < i) {
      const swapIdx = i % 2 === 0 ? 0 : c[i];
      const tmp = perm[swapIdx];
      perm[swapIdx] = perm[i];
      perm[i] = tmp;
      evaluateCurrent();
      c[i] += 1;
      i = 0;
    } else {
      c[i] = 0;
      i += 1;
    }
  }

  const result: BoardAnalysis = {
    totalLayouts,
    mainSolutionCount,
    parSwaps: Number.isFinite(parSwaps) ? parSwaps : -1,
  };
  analysisCache.set(board, result);
  return result;
}
