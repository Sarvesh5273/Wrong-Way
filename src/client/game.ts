import { boards, boardOrder, dailyBoardId } from "../shared/boards.js";
import {
  analyzeBoard,
  coordToPoint,
  dirArrow,
  getPlacardAt,
  simulate,
  swapDistance,
  swapSlots,
  validateChallenge,
} from "../shared/engine.js";
import type {
  Board,
  BoardId,
  Coord,
  DecisionEvent,
  Dir,
  Group,
  Layout,
  PeerChallenge,
  Room,
  SavedLayout,
  Scenario,
  SimResult,
  TraceStep,
} from "../shared/types.js";
import { renderDiorama } from "./diorama.js";
import { isMuted, playSound, setMuted } from "./sounds.js";

let today: BoardId = dailyBoardId();
let venue: Board = boards[today];
let viewGeneration = 0;
const previewTester = ["127.0.0.1", "localhost"].includes(location.hostname)
  ? new URLSearchParams(location.search).get("tester")
  : null;
const STAGE_W = 370;
const STAGE_H = 280;
const GRID_X = 38;
const GRID_Y = 16;
const CELL = 48;
const SVG_NS = "http://www.w3.org/2000/svg";

const STEP_WALK_MS = 160;
const JUNCTION_PAUSE_MS = 300;
const CHAIN_PAUSE_MS = 460;
const ROOM_REACTION_MS = 340;
const SWAP_ANIMATION_MS = 210;
let roomReaction: { roomId: string; startedAt: number } | null = null;

type PlayMode = "solo" | "peer_test" | "counter_fix";
type CalloutTone = "neutral" | "guilty" | "pass" | "warn";
type CheckBadgeState = "idle" | "running" | "pass" | "fail";

interface PostStats {
  players: number;
  solves: number;
  peerBreaks: number;
  counterFixes: number;
  under30s?: number;
}

interface StateResponse {
  boardId: BoardId;
  dailyBoardId: BoardId;
  streak: number;
  canShare?: boolean;
  canPostComment?: boolean;
  hasSavedSolve?: boolean;
  peerLayout: SavedLayout;
  activeChallenge: PeerChallenge | null;
  stats: PostStats;
}

interface PlayState {
  mode: PlayMode;
  layout: Layout;
  baseLayout: Layout;
  selectedSlot: Coord | null;
  isReplaying: boolean;
  replayToken: number;
  soloSolved: boolean;
  archiveOpen: boolean;
  streak: number;
  canShare: boolean;
  canPostComment: boolean;
  savedSolve: boolean;
  sharing: boolean;
  shareMessage: string;
  shareText: string;
  commentUrl: string | null;
  shareChallenge: PeerChallenge | null;
  // Session timing (first real player telemetry)
  startedAtMs: number;
  firstSwapSent: boolean;
  firstReplayMs: number | null;
  // Remote Devvit Redis state (falls back cleanly to Intern's Layout)
  peerLayout: SavedLayout;
  activeChallenge: PeerChallenge | null;
  stats: PostStats;
  // Peer challenge state
  peerTarget: SavedLayout | null;
  activePeerScenarioId: string;
  peerTestOutcomes: Record<string, "held" | "saved" | "no_fix">;
  createdChallenge: PeerChallenge | null;
  // Counter-fix state
  targetChallenge: PeerChallenge | null;
  counterFixSolved: boolean;
  check1State: CheckBadgeState;
  check2State: CheckBadgeState;
  // Callout strip
  calloutTone: CalloutTone;
  calloutTitle: string;
  calloutSub: string;
}

function makeInternLayout(): SavedLayout {
  return {
    id: `intern-${venue.id}`,
    board: venue.id,
    layout: { ...venue.internLayout },
    swapsFromOpening: swapDistance(venue, venue.opening, venue.internLayout),
    author: null,
  };
}

const state: PlayState = {
  mode: "solo",
  layout: { ...venue.opening },
  baseLayout: { ...venue.opening },
  selectedSlot: null,
  isReplaying: false,
  replayToken: 0,
  soloSolved: false,
  archiveOpen: false,
  streak: 0,
  canShare: false,
  canPostComment: false,
  savedSolve: false,
  sharing: false,
  shareMessage: "",
  shareText: "",
  commentUrl: null,
  shareChallenge: null,
  startedAtMs: performance.now(),
  firstSwapSent: false,
  firstReplayMs: null,
  peerLayout: makeInternLayout(),
  activeChallenge: null,
  stats: { players: 1, solves: 0, peerBreaks: 0, counterFixes: 0 },
  peerTarget: null,
  activePeerScenarioId: venue.peers[0].id,
  peerTestOutcomes: {},
  createdChallenge: null,
  targetChallenge: null,
  counterFixSolved: false,
  check1State: "idle",
  check2State: "idle",
  calloutTone: "neutral",
  calloutTitle: "Open Doors to see the wrong turn, or swap 2 signs.",
  calloutSub: "At +, visitors read the nearest matching sign in sight.",
};

const appFrame = document.getElementById("app-frame");
if (!appFrame) {
  throw new Error("Missing #app-frame element");
}
const rootEl: HTMLElement = appFrame;

/* ---------- Lightweight Devvit /api/* Client Helpers ---------- */

async function request<T>(path: string, body?: Record<string, unknown>): Promise<T | null> {
  try {
    const headers: Record<string, string> = {};
    if (previewTester === "alice" || previewTester === "bob") headers["X-Wrong-Way-Tester"] = previewTester;
    if (body) headers["Content-Type"] = "application/json";
    const res = await fetch(`/api/${path}`, {
      cache: "no-store",
      headers,
      ...(body && { method: "POST", body: JSON.stringify({ boardId: venue.id, ...body }) }),
    });
    return res.ok ? await res.json() as T : null;
  } catch {
    return null;
  }
}

function applyRemoteState(data: Partial<StateResponse>): void {
  if (data.boardId && data.boardId !== venue.id) return;
  if (data.dailyBoardId) today = data.dailyBoardId;
  if (data.peerLayout && data.peerLayout.board === venue.id) state.peerLayout = data.peerLayout;
  if (data.activeChallenge !== undefined) {
    state.activeChallenge = data.activeChallenge?.saved.board === venue.id ? data.activeChallenge : null;
  }
  if (data.stats) state.stats = data.stats;
  if (typeof data.streak === "number") state.streak = data.streak;
  if (typeof data.canShare === "boolean") state.canShare = data.canShare;
  if (typeof data.canPostComment === "boolean") state.canPostComment = data.canPostComment;
  if (data.hasSavedSolve === true) state.savedSolve = true;
}

async function apiGetState(): Promise<void> {
  const generation = viewGeneration;
  const data = await request<StateResponse>(`state?boardId=${encodeURIComponent(venue.id)}`);
  if (!data || generation !== viewGeneration) return;
  applyRemoteState(data);
  syncFooterAndTopBar();
}

async function apiPostLayout(layout: Layout, firstReplayMs: number | null): Promise<boolean> {
  const generation = viewGeneration;
  const data = await request<Partial<StateResponse>>("layout", { layout, firstReplayMs });
  if (!data || generation !== viewGeneration) return false;
  applyRemoteState(data);
  return true;
}

async function apiPostChallenge(saved: SavedLayout, scenarioId: string): Promise<PeerChallenge | null> {
  const generation = viewGeneration;
  const data = await request<{ challenge: PeerChallenge; stats?: PostStats }>("challenge", {
    savedId: saved.id,
    scenarioId,
  });
  if (generation !== viewGeneration) return null;
  if (data?.stats) state.stats = data.stats;
  if (data?.challenge) return data.challenge;
  if (saved.author !== null) return null;
  return { id: `intern-${saved.board}--${scenarioId}`, saved, scenarioId, author: null };
}

async function apiPostCounterFix(challenge: PeerChallenge, revised: Layout): Promise<boolean> {
  const generation = viewGeneration;
  const data = await request<{ ok: boolean; stats?: PostStats }>("counter-fix", {
    challengeId: challenge.id,
    revised,
  });
  if (!data?.ok || generation !== viewGeneration) return false;
  if (data.stats) state.stats = data.stats;
  if (state.activeChallenge?.id === challenge.id) state.activeChallenge = null;
  return true;
}

function apiSendEvent(type: string): void {
  void request("event", { type });
}

async function shareResult(post: boolean): Promise<void> {
  if (state.sharing || !state.canShare || (post && !state.canPostComment)) return;
  state.sharing = true;
  syncDailyControls();
  const generation = viewGeneration;
  const data = await request<{ text: string; url?: string; posted: boolean }>("share", {
    challengeId: state.shareChallenge?.id,
    post,
  });
  if (generation !== viewGeneration) return;
  state.sharing = false;
  if (data) {
    state.shareText = data.posted ? "" : data.text;
    state.shareMessage = data.posted ? "Comment posted." : "Your result is ready to copy.";
    state.commentUrl = data.url?.startsWith("https://www.reddit.com/") ? data.url : null;
  } else {
    state.shareMessage = "Couldn't prepare your result. Try again.";
  }
  syncDailyControls();
  rootEl.querySelector<HTMLElement>("[data-community-actions]:not([hidden])")?.scrollIntoView({ block: "nearest" });
}

async function copyShareResult(): Promise<void> {
  const generation = viewGeneration;
  try {
    await navigator.clipboard.writeText(state.shareText);
    if (generation === viewGeneration) state.shareMessage = "Copied. Paste your result into a comment.";
  } catch {
    rootEl.querySelector<HTMLTextAreaElement>("[data-share-text]")?.select();
    return;
  }
  if (generation === viewGeneration) syncDailyControls();
}

/* ---------- Core Helpers ---------- */

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function groupColor(group: Group): string {
  if (group === "A") return "#1d6b63";
  if (group === "S") return "#c26d1f";
  return "#9e3f2e";
}

function dirRotationDeg(dir: Dir): number {
  if (dir === "N") return 0;
  if (dir === "E") return 90;
  if (dir === "S") return 180;
  return 270;
}

function dirOffsetPx(dir: Dir, amount: number): { dx: number; dy: number } {
  if (dir === "N") return { dx: 0, dy: -amount };
  if (dir === "E") return { dx: amount, dy: 0 };
  if (dir === "S") return { dx: 0, dy: amount };
  return { dx: -amount, dy: 0 };
}

function cellCenter(coord: Coord): { x: number; y: number } {
  const pt = coordToPoint(coord);
  return {
    x: GRID_X + pt.col * CELL + CELL / 2,
    y: GRID_Y + pt.row * CELL + CELL / 2,
  };
}

function findRoomById(board: Board, roomId: string): Room | null {
  return board.rooms.find((r) => r.id === roomId) ?? null;
}

function goalLabel(scenario: Scenario): string {
  return findRoomById(venue, scenario.goalRoom)?.label ?? scenario.goalRoom;
}

function roleLabel(group: Group): string {
  return [venue.main, ...venue.peers].find((scenario) => scenario.group === group)?.roleLabel ?? group;
}

function findScenarioById(board: Board, scenarioId: string): Scenario {
  return board.peers.find((p) => p.id === scenarioId) ?? board.peers[0];
}

function getActiveScenario(): Scenario {
  if (state.mode === "peer_test") {
    return findScenarioById(venue, state.activePeerScenarioId);
  }
  if (state.mode === "counter_fix" && state.targetChallenge) {
    return findScenarioById(venue, state.targetChallenge.scenarioId);
  }
  return venue.main;
}

function getHighlightedScenarios(): Scenario[] {
  if (state.mode === "counter_fix" && state.targetChallenge) {
    return [venue.main, findScenarioById(venue, state.targetChallenge.scenarioId)];
  }
  return [getActiveScenario()];
}

function cancelActiveReplay(): void {
  state.replayToken += 1;
  state.isReplaying = false;
  roomReaction = null;
}

function drawDiorama(highlighted = getHighlightedScenarios()): boolean {
  const canvas = rootEl.querySelector<HTMLCanvasElement>("canvas.diorama-canvas");
  if (!canvas) return false;
  const elapsed = roomReaction ? (performance.now() - roomReaction.startedAt) / ROOM_REACTION_MS : 1;
  const progress = 1 - (1 - Math.min(1, elapsed)) ** 3;
  renderDiorama(canvas, venue, highlighted, roomReaction
    ? { roomId: roomReaction.roomId, progress }
    : undefined);
  return progress < 1;
}

function reactToRoom(result: SimResult): void {
  if (result.roomHit !== "stage" && result.roomHit !== "closet") return;
  const reducedMotion = prefersReducedMotion();
  const reaction = {
    roomId: result.roomHit,
    startedAt: performance.now() - (reducedMotion ? ROOM_REACTION_MS : 0),
  };
  roomReaction = reaction;
  function paint(): void {
    if (roomReaction === reaction && drawDiorama()) requestAnimationFrame(paint);
  }
  paint();
}

/* ---------- SVG Sightline & Miniature Visitor Rendering ---------- */

function svgEl(tag: string, attrs: Record<string, string | number>): SVGElement {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  return node;
}

function clearBoardOverlayDom(): void {
  const svg = rootEl.querySelector("svg.sightline-svg");
  if (svg) {
    for (const name of ["trail", "beams", "visitor", "status"]) {
      const g = svg.querySelector(`[data-layer="${name}"]`);
      if (g) g.innerHTML = "";
    }
  }
  rootEl
    .querySelectorAll(".placard-btn.is-reading, .placard-btn.is-guilty, .placard-btn.is-blocked-guilty")
    .forEach((el) => el.classList.remove("is-reading", "is-guilty", "is-blocked-guilty"));
}

function setPlacardHighlight(
  slots: readonly Coord[],
  cls: "is-reading" | "is-guilty" | "is-blocked-guilty",
): void {
  rootEl.querySelectorAll(`.placard-btn.${cls}`).forEach((el) => el.classList.remove(cls));
  for (const coord of slots) {
    const btn = rootEl.querySelector(`.placard-btn[data-slot="${coord}"]`);
    if (btn) btn.classList.add(cls);
  }
}

function drawDecisionBeams(decision: DecisionEvent, guiltyMode: boolean): void {
  const svg = rootEl.querySelector("svg.sightline-svg");
  if (!svg) return;
  const layer = svg.querySelector(`[data-layer="beams"]`);
  if (!layer) return;
  layer.innerHTML = "";

  const origin = cellCenter(decision.junction);
  const beamColor = guiltyMode ? "#ff8370" : "#ffe08a";
  const casingColor = "rgba(24, 16, 15, 0.84)";

  layer.appendChild(
    svgEl("circle", {
      cx: origin.x,
      cy: origin.y,
      r: guiltyMode ? 11.5 : 10,
      fill: "none",
      stroke: casingColor,
      "stroke-width": guiltyMode ? 5 : 4,
    }),
  );
  layer.appendChild(
    svgEl("circle", {
      cx: origin.x,
      cy: origin.y,
      r: guiltyMode ? 11.5 : 10,
      fill: "none",
      stroke: beamColor,
      "stroke-width": guiltyMode ? 2.6 : 2.2,
    }),
  );

  if (decision.chosenSlot) {
    const target = cellCenter(decision.chosenSlot);
    layer.appendChild(
      svgEl("line", {
        x1: origin.x,
        y1: origin.y,
        x2: target.x,
        y2: target.y,
        class: "sightline-casing",
        stroke: casingColor,
      }),
    );
    layer.appendChild(
      svgEl("line", {
        x1: origin.x,
        y1: origin.y,
        x2: target.x,
        y2: target.y,
        class: guiltyMode ? "sightline-beam--guilty" : "sightline-beam",
        stroke: beamColor,
      }),
    );
    layer.appendChild(
      svgEl("circle", {
        cx: target.x,
        cy: target.y,
        r: guiltyMode ? 21 : 19,
        fill: "none",
        stroke: beamColor,
        "stroke-width": guiltyMode ? 2.8 : 2.2,
      }),
    );
    return;
  }

  if (decision.tiedSlots.length > 0) {
    for (const slot of decision.tiedSlots) {
      const target = cellCenter(slot);
      layer.appendChild(
        svgEl("line", {
          x1: origin.x,
          y1: origin.y,
          x2: target.x,
          y2: target.y,
          class: "sightline-casing",
          stroke: casingColor,
        }),
      );
      layer.appendChild(
        svgEl("line", {
          x1: origin.x,
          y1: origin.y,
          x2: target.x,
          y2: target.y,
          class: "sightline-beam--guilty",
          stroke: "#ff8370",
        }),
      );
      layer.appendChild(
        svgEl("circle", {
          cx: target.x,
          cy: target.y,
          r: 20,
          fill: "none",
          stroke: "#ff8370",
          "stroke-width": 2.6,
        }),
      );
    }
    return;
  }

  layer.appendChild(
    svgEl("circle", {
      cx: origin.x,
      cy: origin.y,
      r: 18,
      fill: "none",
      stroke: "#ff8370",
      "stroke-width": 2.4,
      "stroke-dasharray": "4 3",
    }),
  );
}

function drawWalkTrail(points: readonly { x: number; y: number }[], isFail: boolean): void {
  const svg = rootEl.querySelector("svg.sightline-svg");
  if (!svg) return;
  const layer = svg.querySelector(`[data-layer="trail"]`);
  if (!layer) return;
  layer.innerHTML = "";
  if (points.length < 2) return;

  const ptsStr = points.map((p) => `${p.x},${p.y}`).join(" ");
  layer.appendChild(
    svgEl("polyline", {
      points: ptsStr,
      class: "walk-trail-casing",
      stroke: "rgba(26, 18, 16, 0.78)",
    }),
  );
  layer.appendChild(
    svgEl("polyline", {
      points: ptsStr,
      class: "walk-trail",
      stroke: isFail ? "#ff9885" : "#fff1d2",
    }),
  );
}

function createOrUpdateVisitor(
  x: number,
  y: number,
  heading: Dir,
  group: Group,
  instant: boolean,
): void {
  const svg = rootEl.querySelector("svg.sightline-svg");
  if (!svg) return;
  const layer = svg.querySelector(`[data-layer="visitor"]`);
  if (!layer) return;

  let groupEl = layer.querySelector<SVGGElement>(".visitor-group");
  const color = groupColor(group);
  const coatLight = group === "A" ? "#47b5a5" : "#e89b48";
  const hairColor = group === "A" ? "#3c2529" : "#2e2420";

  if (!groupEl || groupEl.dataset.group !== group) {
    layer.innerHTML = "";
    groupEl = svgEl("g", {
      class: instant ? "visitor-group is-instant" : "visitor-group",
      "data-group": group,
    }) as SVGGElement;

    groupEl.appendChild(
      svgEl("ellipse", {
        cx: 0,
        cy: 4.5,
        rx: 13.5,
        ry: 10.5,
        fill: "rgba(15, 11, 10, 0.44)",
      }),
    );

    const arrowGroup = svgEl("g", { class: "visitor-arrow" });
    arrowGroup.appendChild(
      svgEl("circle", {
        class: "visitor-arm visitor-arm--l",
        cx: -11.5,
        cy: 1,
        r: 3.4,
        fill: coatLight,
        stroke: "#1d1a19",
        "stroke-width": 1.2,
      }),
    );
    arrowGroup.appendChild(
      svgEl("circle", {
        class: "visitor-arm visitor-arm--r",
        cx: 11.5,
        cy: 1,
        r: 3.4,
        fill: coatLight,
        stroke: "#1d1a19",
        "stroke-width": 1.2,
      }),
    );
    arrowGroup.appendChild(
      svgEl("rect", {
        x: -11,
        y: -6.5,
        width: 22,
        height: 13,
        rx: 6.5,
        fill: color,
        stroke: "#fff7e6",
        "stroke-width": 1.8,
      }),
    );
    arrowGroup.appendChild(
      svgEl("path", {
        d: "M 0 -15.5 L 4.4 -9.5 L -4.4 -9.5 Z",
        fill: "#fff5dc",
        stroke: "#1c1918",
        "stroke-width": 1.1,
        "stroke-linejoin": "round",
      }),
    );
    groupEl.appendChild(arrowGroup);

    groupEl.appendChild(
      svgEl("circle", {
        cx: 0,
        cy: -0.5,
        r: 7.4,
        fill: hairColor,
        stroke: "#f6cfa9",
        "stroke-width": 1.5,
      }),
    );
    const textNode = svgEl("text", {
      x: 0,
      y: 3,
      "text-anchor": "middle",
      fill: "#fffdf8",
      "font-size": 9.5,
      "font-weight": 800,
      "font-family": "Avenir Next, SF Pro Display, system-ui, sans-serif",
    });
    textNode.textContent = group;
    groupEl.appendChild(textNode);

    groupEl.style.transform = `translate(${x}px, ${y}px)`;
    layer.appendChild(groupEl);
    const arrowEl = groupEl.querySelector<SVGGElement>(".visitor-arrow");
    if (arrowEl) arrowEl.style.transform = `rotate(${dirRotationDeg(heading)}deg)`;
    if (instant) {
      void groupEl.getBoundingClientRect();
      if (!prefersReducedMotion()) groupEl.classList.remove("is-instant");
    }
    return;
  }

  groupEl.classList.remove("is-shrugging", "is-in-room");
  groupEl.classList.toggle("is-instant", instant || prefersReducedMotion());
  groupEl.style.transform = `translate(${x}px, ${y}px)`;
  const arrowEl = groupEl.querySelector<SVGGElement>(".visitor-arrow");
  if (arrowEl) arrowEl.style.transform = `rotate(${dirRotationDeg(heading)}deg)`;
}

function drawTerminalStatus(
  x: number,
  y: number,
  passed: boolean,
  reason: SimResult["reason"],
): void {
  const svg = rootEl.querySelector("svg.sightline-svg");
  if (!svg) return;
  const layer = svg.querySelector(`[data-layer="status"]`);
  if (!layer) return;
  layer.innerHTML = "";

  const visitorEl = svg.querySelector<SVGGElement>(".visitor-group");
  visitorEl?.classList.toggle("is-shrugging", !passed);
  visitorEl?.classList.toggle("is-in-room", reason === "wrong_room");

  if (passed) {
    layer.appendChild(
      svgEl("circle", {
        cx: x,
        cy: y,
        r: 17.5,
        fill: "none",
        stroke: "#6ce3b0",
        "stroke-width": 2.8,
      }),
    );
    layer.appendChild(
      svgEl("circle", {
        cx: x + 13,
        cy: y - 13,
        r: 8,
        fill: "#1c7c54",
        stroke: "#fffdf8",
        "stroke-width": 1.6,
      }),
    );
    layer.appendChild(
      svgEl("path", {
        d: `M ${x + 9.5} ${y - 13} L ${x + 12} ${y - 10.5} L ${x + 16.5} ${y - 15.2}`,
        fill: "none",
        stroke: "#ffffff",
        "stroke-width": 2.1,
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
      }),
    );
    return;
  }

  layer.appendChild(
    svgEl("circle", {
      cx: x,
      cy: y,
      r: reason === "wrong_room" ? 13 : 17,
      fill: "none",
      stroke: "#ff8370",
      "stroke-width": 2.6,
      "stroke-dasharray": reason === "loop" ? "5 3" : "none",
    }),
  );
  const bx = x + 16 > STAGE_W - 14 ? x - 16 : x + 16;
  const by = y - 16 < 14 ? y + 16 : y - 16;
  layer.appendChild(
    svgEl("circle", {
      cx: bx,
      cy: by,
      r: reason === "wrong_room" ? 7 : 8.2,
      fill: "#c93b2b",
      stroke: "#fff8eb",
      "stroke-width": 1.6,
    }),
  );
  const qText = svgEl("text", {
    x: bx,
    y: by + 3.5,
    "text-anchor": "middle",
    fill: "#ffffff",
    "font-size": 10.5,
    "font-weight": 900,
    "font-family": "Avenir Next, SF Pro Display, system-ui, sans-serif",
  });
  qText.textContent = "?";
  layer.appendChild(qText);
}

function applyGuiltyFreezeFrame(result: SimResult): void {
  if (!result.guiltyDecision) return;
  const dec = result.guiltyDecision;
  drawDecisionBeams(dec, true);
  if (dec.chosenSlot) {
    setPlacardHighlight([dec.chosenSlot], "is-guilty");
  } else if (dec.tiedSlots.length > 0) {
    setPlacardHighlight(dec.tiedSlots, "is-guilty");
  }
}

function replayFailureHint(result: SimResult, nextStep: string): string {
  const decision = result.guiltyDecision;
  if (decision?.blockedSlots.length) return "Swap a matching sign into view.";
  if (decision?.tiedSlots.length) return "Leave one closest matching sign.";
  if (decision?.chosenSlot) return `Red beam = guilty sign. ${nextStep}`;
  return nextStep;
}

function setCallout(tone: CalloutTone, title: string, sub: string): void {
  state.calloutTone = tone;
  state.calloutTitle = title;
  state.calloutSub = sub;
  const strip = rootEl.querySelector<HTMLElement>("[data-callout]");
  if (!strip) return;
  strip.className = `callout-strip callout-strip--${tone}`;
  const titleEl = strip.querySelector<HTMLElement>("[data-callout-title]");
  const subEl = strip.querySelector<HTMLElement>("[data-callout-sub]");
  if (titleEl) titleEl.textContent = title;
  if (subEl) subEl.textContent = sub;
}

function updateCheckBadgesDom(): void {
  const b1 = rootEl.querySelector<HTMLElement>("[data-check-badge='1']");
  const b2 = rootEl.querySelector<HTMLElement>("[data-check-badge='2']");
  const peer = state.targetChallenge
    ? findScenarioById(venue, state.targetChallenge.scenarioId)
    : venue.peers[1];

  const suffix = (s: CheckBadgeState): string =>
    s === "pass" ? " ✓" : s === "fail" ? " ✕" : s === "running" ? " …" : "";

  if (b1) {
    b1.className = `check-badge is-${state.check1State}`;
    b1.textContent = `1/2 ${venue.main.roleLabel}${suffix(state.check1State)}`;
  }
  if (b2) {
    b2.className = `check-badge is-${state.check2State}`;
    b2.textContent = `2/2 ${peer.label}${suffix(state.check2State)}`;
  }
}

function formatLiveDecisionText(layout: Layout, dec: DecisionEvent): string {
  if (dec.chosenSlot) {
    const placard = getPlacardAt(venue, layout, dec.chosenSlot);
    if (placard) {
      return `At ${dec.junction} (+): reads ${placard.group}${dirArrow(placard.dir)} at ${dec.chosenSlot} → turns ${dirArrow(placard.dir)}`;
    }
  }
  if (dec.tiedSlots.length > 0) {
    return `At ${dec.junction} (+): tied signs at ${dec.tiedSlots.join(" & ")}!`;
  }
  return `At ${dec.junction} (+): no matching sign in sight!`;
}

function renderStaticFinalResult(scenario: Scenario, result: SimResult): void {
  clearBoardOverlayDom();
  if (result.steps.length === 0) return;

  const trailPoints = result.steps.map((s) => cellCenter(s.coord));
  const last = result.steps[result.steps.length - 1];
  let finalPt = cellCenter(last.coord);

  if (result.reason === "exit" || result.reason === "wall") {
    const off = dirOffsetPx(last.heading, result.reason === "exit" ? 20 : 14);
    finalPt = { x: finalPt.x + off.dx, y: finalPt.y + off.dy };
    trailPoints.push(finalPt);
  }

  drawWalkTrail(trailPoints, !result.passed);
  createOrUpdateVisitor(finalPt.x, finalPt.y, last.heading, scenario.group, true);
  drawTerminalStatus(finalPt.x, finalPt.y, result.passed, result.reason);
  if (!result.passed) applyGuiltyFreezeFrame(result);
}

async function animateSimResult(
  layout: Layout,
  scenario: Scenario,
  result: SimResult,
  token: number,
): Promise<boolean> {
  clearBoardOverlayDom();
  const steps: readonly TraceStep[] = result.steps;
  if (steps.length === 0) return token === state.replayToken;

  if (prefersReducedMotion()) {
    renderStaticFinalResult(scenario, result);
    reactToRoom(result);
    playSound(result.passed ? "success" : "failure");
    return token === state.replayToken;
  }

  const trailPoints: { x: number; y: number }[] = [];

  for (let i = 0; i < steps.length; i += 1) {
    if (token !== state.replayToken) return false;
    const step = steps[i];
    const pt = cellCenter(step.coord);
    trailPoints.push(pt);

    const incomingHeading: Dir = i === 0 ? scenario.heading : steps[i - 1].heading;
    createOrUpdateVisitor(
      pt.x,
      pt.y,
      step.decision ? incomingHeading : step.heading,
      scenario.group,
      i === 0,
    );
    drawWalkTrail(trailPoints, false);
    playSound("step");

    if (i === 0) {
      setCallout(
        "neutral",
        `${scenario.roleLabel} enters ${scenario.entranceLabel}…`,
        `Heading toward ${findRoomById(venue, scenario.goalRoom)?.label ?? scenario.goalRoom}`,
      );
      await wait(120);
    } else {
      await wait(STEP_WALK_MS);
    }
    if (token !== state.replayToken) return false;

    if (step.decision) {
      const dec = step.decision;
      const isFailDecision = dec.newHeading === null;
      drawDecisionBeams(dec, isFailDecision);
      if (dec.chosenSlot) {
        setPlacardHighlight([dec.chosenSlot], isFailDecision ? "is-guilty" : "is-reading");
      } else if (dec.tiedSlots.length > 0) {
        setPlacardHighlight(dec.tiedSlots, "is-guilty");
      }
      if (dec.newHeading) {
        createOrUpdateVisitor(pt.x, pt.y, dec.newHeading, scenario.group, false);
      }
      setCallout(
        isFailDecision ? "guilty" : "neutral",
        formatLiveDecisionText(layout, dec),
        dec.chosenSlot
          ? `Nearest ${scenario.roleLabel} sign wins at +`
          : "Sightline stopped at junction",
      );
      await wait(JUNCTION_PAUSE_MS);
      if (token !== state.replayToken) return false;

      if (!isFailDecision) {
        setPlacardHighlight([], "is-reading");
        const beamsLayer = rootEl.querySelector(`svg.sightline-svg [data-layer="beams"]`);
        if (beamsLayer) beamsLayer.innerHTML = "";
      }
    }
  }

  const last = steps[steps.length - 1];
  let finalPt = cellCenter(last.coord);
  if (result.reason === "exit" || result.reason === "wall") {
    const off = dirOffsetPx(last.heading, result.reason === "exit" ? 20 : 14);
    finalPt = { x: finalPt.x + off.dx, y: finalPt.y + off.dy };
    trailPoints.push(finalPt);
    createOrUpdateVisitor(finalPt.x, finalPt.y, last.heading, scenario.group, false);
    drawWalkTrail(trailPoints, true);
    await wait(STEP_WALK_MS);
    if (token !== state.replayToken) return false;
  } else if (!result.passed) {
    drawWalkTrail(trailPoints, true);
  }

  drawTerminalStatus(finalPt.x, finalPt.y, result.passed, result.reason);
  reactToRoom(result);
  playSound(result.passed ? "success" : "failure");
  if (!result.passed) applyGuiltyFreezeFrame(result);
  return token === state.replayToken;
}

/* ---------- Mode Transitions ---------- */

function startSoloMode(): void {
  cancelActiveReplay();
  state.mode = "solo";
  state.layout = { ...venue.opening };
  state.baseLayout = { ...venue.opening };
  state.selectedSlot = null;
  state.soloSolved = false;
  state.shareText = "";
  state.shareMessage = "";
  state.commentUrl = null;
  state.createdChallenge = null;
  state.targetChallenge = null;
  state.counterFixSolved = false;
  state.calloutTone = "neutral";
  state.calloutTitle = "Open Doors to see the wrong turn, or swap 2 signs.";
  state.calloutSub = "At +, visitors read the nearest matching sign in sight.";
  render();
}

function nextVenue(): Board {
  const index = boardOrder.indexOf(venue.id);
  return boards[boardOrder[(index + 1) % boardOrder.length]];
}

function openVenue(id: BoardId): void {
  state.archiveOpen = false;
  if (venue.id === id) {
    render();
    return;
  }
  viewGeneration += 1;
  venue = boards[id];
  state.startedAtMs = performance.now();
  state.firstSwapSent = false;
  state.firstReplayMs = null;
  state.peerLayout = makeInternLayout();
  state.peerTarget = null;
  state.activeChallenge = null;
  state.stats = { players: 0, solves: 0, peerBreaks: 0, counterFixes: 0 };
  state.savedSolve = false;
  state.sharing = false;
  state.shareMessage = "";
  state.shareText = "";
  state.commentUrl = null;
  state.shareChallenge = null;
  startSoloMode();
  void apiGetState();
}

function startPeerChallengeMode(): void {
  cancelActiveReplay();
  apiSendEvent("started_peer");
  const target = state.peerLayout;
  state.peerTarget = target;
  state.mode = "peer_test";
  state.soloSolved = false;
  state.counterFixSolved = false;
  state.layout = { ...target.layout };
  state.baseLayout = { ...target.layout };
  state.selectedSlot = null;
  state.activePeerScenarioId = venue.peers[0].id;
  state.peerTestOutcomes = {};
  state.createdChallenge = null;
  state.calloutTone = "neutral";
  const owner = target.author ? `${target.author}'s` : "the Intern's";
  state.calloutTitle = `Test ${owner} passing layout.`;
  state.calloutSub = "Pick a visitor and entrance, then tap Open Doors.";
  render();
}

function startCounterFixMode(challenge: PeerChallenge): void {
  if (challenge.saved.board !== venue.id) return;
  cancelActiveReplay();
  const peer = findScenarioById(venue, challenge.scenarioId);
  state.mode = "counter_fix";
  state.soloSolved = false;
  state.targetChallenge = challenge;
  state.layout = { ...challenge.saved.layout };
  state.baseLayout = { ...challenge.saved.layout };
  state.selectedSlot = null;
  state.counterFixSolved = false;
  state.check1State = "idle";
  state.check2State = "idle";
  state.calloutTone = "warn";
  state.calloutTitle = `1-swap fix: pass ${venue.main.roleLabel} and ${peer.label}.`;
  state.calloutSub = "Tap Watch Break to see the trap, or make 1 swap.";
  render();
}

/* ---------- Interaction Handlers ---------- */

function animatePlacardSwap(first: Coord, second: Coord): number {
  if (prefersReducedMotion()) return 0;

  for (const [from, to] of [[first, second], [second, first]]) {
    const origin = rootEl.querySelector<HTMLElement>(`[data-slot="${from}"]`);
    const target = rootEl.querySelector<HTMLElement>(`[data-slot="${to}"]`);
    const card = target?.querySelector<HTMLElement>(".placard-card");
    if (!origin || !target || !card) continue;
    const start = origin.getBoundingClientRect();
    const end = target.getBoundingClientRect();
    const dx = start.left - end.left;
    const dy = start.top - end.top;
    card.style.setProperty("--swap-from", `translate(${dx}px, ${dy}px)`);
    card.style.setProperty("--swap-lift", `translate(${dx / 2 + Math.sign(dy) * 8}px, ${dy / 2 - Math.sign(dx) * 8}px) scale(1.04)`);
    card.style.animationDuration = `${SWAP_ANIMATION_MS}ms`;
    card.classList.add("is-exchanging");
  }
  return SWAP_ANIMATION_MS;
}

function handlePlacardTap(slot: Coord): void {
  const locked =
    state.mode === "peer_test" ||
    (state.mode === "solo" && state.soloSolved) ||
    (state.mode === "counter_fix" && state.counterFixSolved);
  if (locked) return;

  if (state.isReplaying) {
    cancelActiveReplay();
    clearBoardOverlayDom();
    render();
  }

  const tapped = getPlacardAt(venue, state.layout, slot);

  if (state.selectedSlot === null) {
    state.selectedSlot = slot;
    if (tapped) {
      setCallout(
        "neutral",
        `Selected ${slot} (${tapped.group}${dirArrow(tapped.dir)}) — tap a second sign to swap.`,
        state.mode === "counter_fix"
          ? `Counter-fix budget: ${swapDistance(venue, state.baseLayout, state.layout)}/1 swap used.`
          : "Tap the same sign again to cancel.",
      );
    }
    updateSelectionDom();
    return;
  }

  if (state.selectedSlot === slot) {
    state.selectedSlot = null;
    setCallout(
      "neutral",
      "Selection cleared.",
      state.mode === "counter_fix"
        ? "Choose two signs for your 1-swap counter-fix."
        : "Swap two signs, then tap Open Doors.",
    );
    updateSelectionDom();
    return;
  }

  const fromSlot = state.selectedSlot;
  const candidate = swapSlots(state.layout, fromSlot, slot);

  if (state.mode === "counter_fix") {
    const dist = swapDistance(venue, state.baseLayout, candidate);
    if (dist > 1) {
      state.selectedSlot = null;
      setCallout(
        "warn",
        "1-swap limit reached — tap Undo swap to try another pair.",
        "Counter-fix must keep one swap from the saved layout.",
      );
      updateSelectionDom();
      return;
    }
  }

  roomReaction = null;
  state.layout = candidate;
  state.selectedSlot = null;
  state.check1State = "idle";
  state.check2State = "idle";

  if (state.mode === "solo" && !state.firstSwapSent) {
    state.firstSwapSent = true;
    apiSendEvent("first_swap");
  }

  const dist = swapDistance(venue, state.baseLayout, state.layout);
  if (state.mode === "counter_fix" && dist === 0) {
    setCallout(
      "neutral",
      `Undid swap (${fromSlot} ↔ ${slot}). Back to saved layout.`,
      "Tap two signs for your 1-swap counter-fix.",
    );
  } else {
    setCallout(
      "neutral",
      `Swapped ${fromSlot} ↔ ${slot}. Tap Open Doors to test.`,
      state.mode === "counter_fix"
        ? `Runs both visitors: ${venue.main.roleLabel} → ${getActiveScenario().roleLabel}.`
        : `Swaps: ${dist} · Par: ${analyzeBoard(venue).parSwaps}`,
    );
  }

  render();
  const landingDelay = animatePlacardSwap(fromSlot, slot);
  playSound("swap", landingDelay);
  if (landingDelay > 0) {
    try {
      navigator.vibrate?.(12);
    } catch {
      // Embedded browsers may block vibration.
    }
  }
}

function handleReset(): void {
  cancelActiveReplay();
  state.layout = { ...state.baseLayout };
  state.selectedSlot = null;
  state.soloSolved = false;
  state.counterFixSolved = false;
  state.check1State = "idle";
  state.check2State = "idle";
  state.calloutTone = "neutral";
  state.calloutTitle =
    state.mode === "counter_fix"
      ? "Reverted to exact saved layout (0/1 swap)."
      : "Back to opening layout. Swap 2 signs or Open Doors.";
  state.calloutSub =
    state.mode === "counter_fix"
      ? "Make 1 swap so both visitors reach their rooms."
      : "At +, visitors read the nearest matching sign in sight.";
  render();
}

async function handleOpenDoors(): Promise<void> {
  if (state.isReplaying) return;

  roomReaction = null;
  state.selectedSlot = null;
  state.replayToken += 1;
  const token = state.replayToken;
  state.isReplaying = true;
  render();

  if (state.mode === "solo") {
    const firstReplay = state.firstReplayMs === null;
    if (firstReplay) {
      state.firstReplayMs = Math.max(0, Math.round(performance.now() - state.startedAtMs));
      apiSendEvent("first_replay");
    }
    const result = simulate(venue, state.layout, venue.main);
    const completed = await animateSimResult(state.layout, venue.main, result, token);
    if (!completed) return;

    state.isReplaying = false;

    if (firstReplay && result.roomHit === "closet") apiSendEvent("opening_closet");

    if (result.passed) {
      state.soloSolved = true;
      const swaps = swapDistance(venue, venue.opening, state.layout);
      const par = analyzeBoard(venue).parSwaps;
      state.calloutTone = "pass";
      state.calloutTitle = `${venue.main.roleLabel} reached ${goalLabel(venue.main)} in ${swaps} swap${swaps === 1 ? "" : "s"}!`;
      state.calloutSub = `Par: ${par}. Try a different entrance on a saved layout.`;
      const saved = await apiPostLayout(state.layout, state.firstReplayMs);
      if (token !== state.replayToken) return;
      if (saved) state.savedSolve = true;
      render();
      renderStaticFinalResult(venue.main, result);
    } else {
      state.calloutTone = "guilty";
      state.calloutTitle = result.message;
      state.calloutSub = replayFailureHint(result, "Swap two placards to fix.");
      syncFooterAndTopBar();
      setCallout(state.calloutTone, state.calloutTitle, state.calloutSub);
    }
    return;
  }

  if (state.mode === "peer_test" && state.peerTarget) {
    const scenario = getActiveScenario();
    const saved = state.peerTarget;
    const validation = validateChallenge(venue, saved.layout, scenario.id);
    const peerResult = validation.peerResult ?? simulate(venue, saved.layout, scenario);

    const completed = await animateSimResult(saved.layout, scenario, peerResult, token);
    if (!completed) return;

    state.isReplaying = false;
    state.createdChallenge = null;

    if (peerResult.passed || validation.reason === "peer_passed") {
      state.peerTestOutcomes[scenario.id] = "held";
      const other = venue.peers.find((p) => p.id !== scenario.id);
      state.calloutTone = "pass";
      state.calloutTitle = `Layout held! Try ${other?.label ?? "the other entrance"}.`;
      state.calloutSub = peerResult.message;
    } else if (validation.valid) {
      const submitted = await apiPostChallenge(saved, scenario.id);
      if (token !== state.replayToken) return;
      state.createdChallenge = submitted;
      if (state.createdChallenge) {
        state.peerTestOutcomes[scenario.id] = "saved";
        state.shareChallenge = state.createdChallenge;
      }
      state.calloutTone = "warn";
      state.calloutTitle =
        saved.author === null
          ? "Intern's layout broken! 1-swap counter-fix verified."
          : state.createdChallenge
            ? `Broke ${saved.author}'s layout! 1-swap fix verified.`
            : "Found a break. Open Doors to retry saving it.";
      state.calloutSub = peerResult.message;
    } else {
      state.peerTestOutcomes[scenario.id] = "no_fix";
      state.calloutTone = "guilty";
      state.calloutTitle = "Failed, but no 1-swap counter-fix exists.";
      state.calloutSub = peerResult.message;
    }

    updateMissionBarDom();
    syncFooterAndTopBar();
    setCallout(state.calloutTone, state.calloutTitle, state.calloutSub);
    if (!peerResult.passed) applyGuiltyFreezeFrame(peerResult);
    return;
  }

  if (state.mode === "counter_fix" && state.targetChallenge) {
    const challenge = state.targetChallenge;
    const peerScenario = findScenarioById(venue, challenge.scenarioId);

    state.check1State = "running";
    state.check2State = "idle";
    updateCheckBadgesDom();

    const mainResult = simulate(venue, state.layout, venue.main);
    const ok1 = await animateSimResult(state.layout, venue.main, mainResult, token);
    if (!ok1) return;

    if (!mainResult.passed) {
      state.check1State = "fail";
      state.check2State = "idle";
      state.isReplaying = false;
      updateCheckBadgesDom();
      setCallout(
        "guilty",
        `Check 1/2 failed: ${mainResult.message}`,
        `Swap broke the ${venue.main.roleLabel} route. Undo and try another.`,
      );
      syncFooterAndTopBar();
      return;
    }

    state.check1State = "pass";
    state.check2State = "running";
    updateCheckBadgesDom();
    setCallout(
      "pass",
      `1/2 ${venue.main.roleLabel} ✓ · now testing ${peerScenario.label}…`,
      "Chaining peer replay",
    );

    if (!prefersReducedMotion()) {
      await wait(CHAIN_PAUSE_MS);
      if (token !== state.replayToken) return;
    }

    const peerResult = simulate(venue, state.layout, peerScenario);
    const ok2 = await animateSimResult(state.layout, peerScenario, peerResult, token);
    if (!ok2) return;

    state.isReplaying = false;

    if (!peerResult.passed) {
      state.check2State = "fail";
      updateCheckBadgesDom();
      const dist = swapDistance(venue, challenge.saved.layout, state.layout);
      setCallout(
        "guilty",
        peerResult.message,
        dist === 0
          ? replayFailureHint(peerResult, "Make 1 swap to fix both.")
          : "Still failing Check 2/2 — undo and try another.",
      );
      syncFooterAndTopBar();
      return;
    }

    state.check2State = "pass";
    updateCheckBadgesDom();

    const dist = swapDistance(venue, challenge.saved.layout, state.layout);
    if (dist !== 1) {
      setCallout("warn", "Both passed, but must be exactly 1 swap.", "Reset and try 1 swap.");
      syncFooterAndTopBar();
      return;
    }

    state.counterFixSolved = true;
    rootEl.querySelector(".check-badges")?.classList.add("is-celebrating");
    const saved = await apiPostCounterFix(challenge, state.layout);
    if (token !== state.replayToken) return;

    state.calloutTone = "pass";
    state.calloutTitle = "Both routes clear in 1 swap!";
    const totalFixes = state.stats.counterFixes;
    state.calloutSub = saved
      ? `Saved to this post. ${totalFixes} counter-fix${totalFixes === 1 ? "" : "es"} so far.`
      : "Solved on this device. Replay both routes to retry saving.";
    if (!saved && challenge.author !== null) state.counterFixSolved = false;
    syncFooterAndTopBar();
    setCallout(state.calloutTone, state.calloutTitle, state.calloutSub);
    syncDailyControls();
  }
}

/* ---------- Surgical DOM Updates ---------- */

function updateSelectionDom(): void {
  rootEl.querySelectorAll<HTMLButtonElement>(".placard-btn").forEach((btn) => {
    const slot = btn.dataset.slot;
    if (!slot) return;
    btn.classList.toggle("is-selected", state.selectedSlot === slot);
    btn.setAttribute("aria-pressed", state.selectedSlot === slot ? "true" : "false");
  });
}

function syncFooterAndTopBar(): void {
  const resetBtn = rootEl.querySelector<HTMLButtonElement>('.top-controls button[data-action="reset"]');
  if (resetBtn) resetBtn.disabled = state.isReplaying;

  if ((state.mode === "solo" && state.soloSolved) || (state.mode === "counter_fix" && state.counterFixSolved)) {
    rootEl.querySelectorAll<HTMLButtonElement>(".placard-btn").forEach((btn) => {
      btn.classList.add("is-readonly");
      btn.setAttribute("tabindex", "-1");
    });
  }

  const footer = rootEl.querySelector<HTMLElement>("[data-action-footer]");
  if (footer) {
    footer.innerHTML = renderFooterButtons();
    bindFooterEvents(footer);
  }
  syncDailyControls();
}

function updateMissionBarDom(): void {
  const bar = rootEl.querySelector<HTMLElement>("[data-mission-bar]");
  if (!bar) return;
  bar.innerHTML = renderMissionBarInner();
  bindScenarioTabEvents(bar);
}

/* ---------- Rendering ---------- */

function renderDoorTags(highlighted: readonly Scenario[]): string {
  const allScenarios: Scenario[] = [venue.main, ...venue.peers];
  const highlightedIds = new Set<string>(highlighted.map((s) => s.id));
  const seen = new Set<string>();
  const tags: string[] = [];

  for (const sc of allScenarios) {
    const pt = coordToPoint(sc.start);
    const key = `${sc.start}-${sc.heading}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const activeCls = highlightedIds.has(sc.id) ? ` is-active door-group-${sc.group}` : "";
    const arrow = dirArrow(sc.heading);

    if (sc.heading === "E" && pt.col === 0) {
      const topPct = ((GRID_Y + pt.row * CELL + CELL / 2) / STAGE_H) * 100;
      tags.push(
        `<div class="door-tag door-tag--left${activeCls}" style="top:${topPct.toFixed(2)}%">${escapeHtml(sc.entranceLabel)}${arrow}</div>`,
      );
    } else if (sc.heading === "W" && pt.col === venue.cols - 1) {
      const topPct = ((GRID_Y + pt.row * CELL + CELL / 2) / STAGE_H) * 100;
      const shortLabel = sc.entranceLabel === "Service" ? "Svc" : sc.entranceLabel;
      tags.push(
        `<div class="door-tag door-tag--right${activeCls}" style="top:${topPct.toFixed(2)}%">${arrow}${escapeHtml(shortLabel)}</div>`,
      );
    } else if (sc.heading === "N" && pt.row === venue.rows - 1) {
      const leftPct = ((GRID_X + pt.col * CELL + CELL / 2) / STAGE_W) * 100;
      tags.push(
        `<div class="door-tag door-tag--bottom${activeCls}" style="left:${leftPct.toFixed(2)}%">${arrow} ${escapeHtml(sc.entranceLabel)}</div>`,
      );
    }
  }
  return tags.join("");
}

function renderCoordTicks(): string {
  const parts: string[] = [];
  for (let c = 0; c < venue.cols; c += 1) {
    const letter = String.fromCharCode(65 + c);
    const leftPct = ((GRID_X + c * CELL) / STAGE_W) * 100;
    parts.push(`<div class="coord-col-label" style="left:${leftPct.toFixed(2)}%">${letter}</div>`);
  }
  for (let r = 0; r < venue.rows; r += 1) {
    const topPct = ((GRID_Y + r * CELL) / STAGE_H) * 100;
    if (r !== 3) {
      parts.push(`<div class="coord-row-label" style="top:${topPct.toFixed(2)}%">${r + 1}</div>`);
    }
  }
  return parts.join("");
}

function renderBoardCells(highlighted: readonly Scenario[]): string {
  const roomByCoord = new Map<Coord, Room>(venue.rooms.map((r) => [r.coord, r]));
  const targetRooms = new Set<string>(highlighted.map((s) => s.goalRoom));
  const cells: string[] = [];

  for (let r = 0; r < venue.rows; r += 1) {
    for (let c = 0; c < venue.cols; c += 1) {
      const coord = `${String.fromCharCode(65 + c)}${r + 1}`;
      const ch = venue.grid[r]?.[c] ?? ".";
      const room = roomByCoord.get(coord);
      if (ch === "#") {
        cells.push(`<div class="cell cell--wall" data-coord="${coord}"></div>`);
      } else if (room) {
        const isTarget = targetRooms.has(room.id);
        const kindCls =
          room.kind === "goal"
            ? `cell--room-goal${isTarget ? " is-target-goal" : ""}`
            : "cell--room-hazard";
        cells.push(
          `<div class="cell ${kindCls}" data-coord="${coord}" aria-label="${escapeHtml(room.label)}"><span class="room-label">${escapeHtml(room.label)}</span></div>`,
        );
      } else if (ch === "+") {
        cells.push(`<div class="cell cell--junction" data-coord="${coord}"></div>`);
      } else {
        cells.push(`<div class="cell cell--walk" data-coord="${coord}"></div>`);
      }
    }
  }
  return cells.join("");
}

function renderPlacards(): string {
  const buttons: string[] = [];
  for (const slot of venue.slots) {
    const placard = getPlacardAt(venue, state.layout, slot);
    if (!placard) continue;
    const pt = coordToPoint(slot);
    const leftPct = (pt.col / venue.cols) * 100;
    const topPct = (pt.row / venue.rows) * 100;
    const isSelected = state.selectedSlot === slot;
    const isSwapped =
      state.mode === "counter_fix" && state.layout[slot] !== state.baseLayout[slot];
    const isReadonly =
      state.mode === "peer_test" ||
      (state.mode === "solo" && state.soloSolved) ||
      (state.mode === "counter_fix" && state.counterFixSolved);

    const classes = [
      "placard-btn",
      `is-group-${placard.group}`,
      isSelected ? "is-selected" : "",
      isSwapped ? "is-swapped" : "",
      isReadonly ? "is-readonly" : "",
    ]
      .filter(Boolean)
      .join(" ");

    const groupName = escapeHtml(roleLabel(placard.group));
    buttons.push(`
      <button
        type="button"
        class="${classes}"
        data-slot="${slot}"
        style="left:${leftPct.toFixed(3)}%;top:${topPct.toFixed(3)}%"
        aria-label="${groupName} ${placard.dir} placard at ${slot}"
        aria-pressed="${isSelected ? "true" : "false"}"
        ${isReadonly ? 'tabindex="-1"' : ""}
      >
        <span class="placard-card">
          <span class="placard-bar placard-bar--${placard.group}">
            <span>${placard.group}</span>
            <span class="placard-coord">${slot}</span>
          </span>
          <span class="placard-arrow">${dirArrow(placard.dir)}</span>
        </span>
      </button>
    `);
  }
  return buttons.join("");
}

function renderMissionBarInner(): string {
  if (state.mode === "peer_test") {
    const tabs = venue.peers
      .map((peer) => {
        const isActive = peer.id === state.activePeerScenarioId;
        const outcome = state.peerTestOutcomes[peer.id];
        const tag = outcome === "saved" ? " ★" : outcome === "held" ? " ✓" : outcome === "no_fix" ? " ×" : "";
        return `<button type="button" class="scenario-tab${isActive ? " is-active" : ""}" data-peer-scenario="${peer.id}">${escapeHtml(peer.label)}${tag}</button>`;
      })
      .join("");
    return `<div class="scenario-tabs">${tabs}</div>`;
  }

  if (state.mode === "counter_fix" && state.targetChallenge) {
    const peer = findScenarioById(venue, state.targetChallenge.scenarioId);
    const suffix = (s: CheckBadgeState): string =>
      s === "pass" ? " ✓" : s === "fail" ? " ✕" : s === "running" ? " …" : "";
    return `
      <div class="check-badges">
        <span class="check-badge is-${state.check1State}" data-check-badge="1">1/2 ${escapeHtml(venue.main.roleLabel)}${suffix(state.check1State)}</span>
        <span class="check-badge is-${state.check2State}" data-check-badge="2">2/2 ${escapeHtml(peer.label)}${suffix(state.check2State)}</span>
      </div>
    `;
  }

  return `
    <div class="mission-main">
      <span class="role-chip role-chip--${venue.main.group}">${venue.main.group} · ${escapeHtml(venue.main.roleLabel)}</span>
      <span class="mission-text">Enters ${escapeHtml(venue.main.entranceLabel)} → reach <strong>${escapeHtml(goalLabel(venue.main))}</strong></span>
    </div>
  `;
}

function renderFooterButtons(): string {
  if (state.mode === "solo") {
    const community = state.activeChallenge && !state.isReplaying
      ? `<button type="button" class="btn btn-secondary" data-action="community-fix">Fix Community Challenge</button>`
      : "";
    if (state.soloSolved) {
      return `
        ${community || '<button type="button" class="btn btn-secondary" data-action="reset">Replay</button>'}
        <button type="button" class="btn btn-accent btn-grow" data-action="start-peer">Try Peer Challenge →</button>
      `;
    }
    return `
      ${community}
      <button type="button" class="btn btn-primary btn-grow" data-action="open-doors" ${state.isReplaying ? "disabled" : ""}>
        ${state.isReplaying ? "Walking…" : "Open Doors"}
      </button>
    `;
  }

  if (state.mode === "peer_test") {
    if (state.createdChallenge) {
      return `
        <button type="button" class="btn btn-secondary" data-action="back-solo">Solo</button>
        <button type="button" class="btn btn-accent btn-grow" data-action="start-fix">1-Swap Counter-Fix →</button>
      `;
    }
    return `
      <button type="button" class="btn btn-secondary" data-action="back-solo">Back</button>
      <button type="button" class="btn btn-primary btn-grow" data-action="open-doors" ${state.isReplaying ? "disabled" : ""}>
        ${state.isReplaying ? "Testing…" : "Open Doors"}
      </button>
    `;
  }

  if (state.counterFixSolved) {
    const next = nextVenue();
    const title = next.title.replace(/^The /, "the ");
    return `
      <button type="button" class="btn btn-secondary" data-action="back-peer">Test Peer</button>
      <button type="button" class="btn btn-accent btn-grow next-venue-button" data-action="next-venue">
        <span>Try ${escapeHtml(title)}</span>
        ${next.id === "museum" ? "<small>A wall hides the sign</small>" : ""}
      </button>
    `;
  }

  const usedSwap = swapDistance(venue, state.baseLayout, state.layout) > 0;
  return `
    <button type="button" class="btn btn-secondary" data-action="${usedSwap ? "reset" : "back-peer"}" ${state.isReplaying ? "disabled" : ""}>
      ${usedSwap ? "Undo swap" : "Back"}
    </button>
    <button type="button" class="btn btn-primary btn-grow" data-action="open-doors" ${state.isReplaying ? "disabled" : ""}>
      ${state.isReplaying ? "Checking…" : usedSwap ? "Test Both (2 Checks)" : "Watch Break"}
    </button>
  `;
}

function renderDailyStrip(): string {
  const status = venue.id === today ? "Today" : "Archive venue";
  const streak = state.streak > 0 ? ` · ${state.streak}-day streak` : "";
  const disabled = state.isReplaying ? "disabled" : "";
  const share = canShareResult() && !state.shareText && !state.commentUrl
    ? `<button type="button" class="archive-toggle" data-action="share" ${state.sharing ? "disabled" : ""}>${state.sharing ? "Preparing…" : "Share result"}</button>`
    : "";
  return `
    <span class="daily-progress">${status}${streak}</span>
    <div class="daily-actions">
      ${share}
      <button type="button" class="archive-toggle" data-action="archive" ${disabled}>Venue archive</button>
      <button type="button" class="mute-toggle" data-action="mute" aria-pressed="${!isMuted()}">Sound ${isMuted() ? "off" : "on"}</button>
    </div>`;
}

function canShareResult(): boolean {
  return state.savedSolve && state.canShare && !state.isReplaying &&
    (state.soloSolved || state.counterFixSolved || state.createdChallenge !== null);
}

function renderCommunityActions(): string {
  if (state.isReplaying) return "";
  const comment = state.commentUrl
    ? `<a href="${escapeHtml(state.commentUrl)}" target="_blank" rel="noopener">Open comments</a>`
    : "";
  const shareCard = state.shareText ? `
    <textarea data-share-text readonly aria-label="Result to share">${escapeHtml(state.shareText)}</textarea>
    <button type="button" class="btn btn-secondary" data-action="copy-share">Copy result</button>
    ${state.canPostComment ? `<button type="button" class="btn btn-secondary" data-action="post-comment" ${state.sharing ? "disabled" : ""}>Post comment as me</button>` : ""}
  ` : "";
  return `${shareCard}${comment}${state.shareMessage ? `<span class="share-message" role="status">${escapeHtml(state.shareMessage)}</span>` : ""}`;
}

function syncDailyControls(): void {
  const strip = rootEl.querySelector<HTMLElement>("[data-daily-strip]");
  const community = rootEl.querySelector<HTMLElement>("[data-community-actions]");
  if (strip) {
    strip.innerHTML = renderDailyStrip();
    bindFooterEvents(strip);
  }
  if (community) {
    community.innerHTML = renderCommunityActions();
    community.hidden = !community.innerHTML;
    bindFooterEvents(community);
  }
}

function renderArchive(): void {
  const venues = boardOrder.map((id) => {
    const item = boards[id];
    const active = id === venue.id ? ' aria-current="true"' : "";
    const spotlight = id === today ? "Today" : "";
    return `<li><button type="button" class="archive-item" data-venue="${id}"${active}><span>${escapeHtml(item.title)}</span>${spotlight ? `<small>${spotlight}</small>` : ""}</button></li>`;
  }).join("");
  rootEl.innerHTML = `<div class="play-view"><section class="archive-panel" aria-labelledby="archive-title">
    <header class="top-bar"><h1 id="archive-title" class="board-title">Venue Archive</h1><button type="button" class="icon-btn" data-action="archive">Back</button></header>
    <ul class="archive-list">${venues}</ul>
  </section></div>`;
  bindFooterEvents(rootEl);
  rootEl.querySelectorAll<HTMLButtonElement>("[data-venue]").forEach((button) => {
    button.addEventListener("click", () => openVenue(button.dataset.venue as BoardId));
  });
  rootEl.querySelector<HTMLButtonElement>('[data-action="archive"]')?.focus();
}

function render(): void {
  document.title = `Wrong Way — ${venue.title}`;
  rootEl.setAttribute("aria-label", `Wrong Way — ${venue.title}`);
  if (state.archiveOpen) {
    renderArchive();
    return;
  }
  const analysis = analyzeBoard(venue);
  const highlighted = getHighlightedScenarios();
  const swaps = swapDistance(venue, state.baseLayout, state.layout);

  let modeBadgeHtml = "";
  if (state.mode === "peer_test") {
    const label = state.peerTarget?.author ?? "Intern’s Layout";
    modeBadgeHtml = `<span class="mode-tag mode-tag--peer">${escapeHtml(label)}</span>`;
  } else if (state.mode === "counter_fix") {
    modeBadgeHtml = `<span class="mode-tag mode-tag--fix">1-Swap</span>`;
  }

  let rightControlsHtml = "";
  if (state.mode === "solo") {
    rightControlsHtml = `
      <span class="swap-pill">Swaps: ${swaps} · Par: ${analysis.parSwaps}</span>
      <button type="button" class="icon-btn" data-action="reset" ${state.isReplaying ? "disabled" : ""}>Reset</button>
    `;
  } else if (state.mode === "peer_test") {
    rightControlsHtml = `
      <span class="swap-pill">Peer check</span>
      <button type="button" class="icon-btn" data-action="back-solo">Solo</button>
    `;
  } else {
    rightControlsHtml = `
      <span class="swap-pill${swaps === 1 ? " swap-pill--warn" : ""}">Swap: ${swaps}/1</span>
      <button type="button" class="icon-btn" data-action="reset" ${state.isReplaying ? "disabled" : ""}>Reset</button>
    `;
  }

  rootEl.innerHTML = `
    <div class="play-view">
      <header class="top-bar">
        <div class="title-cluster">
          <h1 class="board-title">${escapeHtml(venue.title)}</h1>
          ${modeBadgeHtml}
        </div>
        <div class="top-controls">
          ${rightControlsHtml}
        </div>
      </header>

      <div class="daily-strip" data-daily-strip></div>

      <div class="mission-bar" data-mission-bar>
        ${renderMissionBarInner()}
      </div>

      <section class="board-stage" aria-label="${escapeHtml(venue.title)} 6 by 5 diorama">
        <canvas class="diorama-canvas" width="${STAGE_W}" height="${STAGE_H}" aria-hidden="true"></canvas>
        ${renderCoordTicks()}
        ${renderDoorTags(highlighted)}
        <div class="board-grid">
          ${renderBoardCells(highlighted)}
        </div>
        <div class="placard-layer">
          ${renderPlacards()}
        </div>
        <svg class="sightline-svg" viewBox="0 0 ${STAGE_W} ${STAGE_H}" aria-hidden="true">
          <g data-layer="trail"></g>
          <g data-layer="beams"></g>
          <g data-layer="visitor"></g>
          <g data-layer="status"></g>
        </svg>
      </section>

      <div class="callout-strip callout-strip--${state.calloutTone}" data-callout role="status" aria-live="polite">
        <span class="callout-dot" aria-hidden="true"></span>
        <div class="callout-body">
          <div class="callout-title" data-callout-title>${escapeHtml(state.calloutTitle)}</div>
          <div class="callout-sub" data-callout-sub>${escapeHtml(state.calloutSub)}</div>
        </div>
      </div>

      <footer class="action-footer" data-action-footer>
        ${renderFooterButtons()}
      </footer>
      <div class="community-actions" data-community-actions hidden></div>
    </div>
  `;

  drawDiorama(highlighted);

  if (!state.isReplaying && !state.soloSolved && !state.counterFixSolved) {
    const startSc = getActiveScenario();
    if (!venue.slots.includes(startSc.start)) {
      const pt = cellCenter(startSc.start);
      createOrUpdateVisitor(pt.x, pt.y, startSc.heading, startSc.group, true);
    }
  }

  rootEl.querySelectorAll<HTMLButtonElement>(".placard-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const slot = btn.dataset.slot;
      if (slot) handlePlacardTap(slot);
    });
  });

  rootEl.querySelectorAll<HTMLButtonElement>(".top-controls [data-action]").forEach((btn) => {
    btn.addEventListener("click", () => handleAction(btn.dataset.action ?? ""));
  });

  const missionBar = rootEl.querySelector<HTMLElement>("[data-mission-bar]");
  if (missionBar) bindScenarioTabEvents(missionBar);

  const footer = rootEl.querySelector<HTMLElement>("[data-action-footer]");
  if (footer) bindFooterEvents(footer);
  syncDailyControls();
}

function bindScenarioTabEvents(container: HTMLElement): void {
  container.querySelectorAll<HTMLButtonElement>("[data-peer-scenario]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (state.isReplaying) return;
      const id = btn.dataset.peerScenario;
      if (!id) return;
      state.activePeerScenarioId = id;
      state.createdChallenge = null;
      const sc = findScenarioById(venue, id);
      state.calloutTone = "neutral";
      state.calloutTitle = `Ready: ${sc.label} → reach ${goalLabel(sc)}.`;
      state.calloutSub = "Tap Open Doors to test this layout.";
      render();
    });
  });
}

function bindFooterEvents(container: HTMLElement): void {
  container.querySelectorAll<HTMLButtonElement>("[data-action]").forEach((btn) => {
    btn.addEventListener("click", () => handleAction(btn.dataset.action ?? ""));
  });
}

function handleAction(action: string): void {
  switch (action) {
    case "open-doors":
      void handleOpenDoors();
      break;
    case "reset":
      handleReset();
      break;
    case "start-peer":
      startPeerChallengeMode();
      break;
    case "start-fix":
      if (state.createdChallenge) startCounterFixMode(state.createdChallenge);
      break;
    case "community-fix":
      if (state.activeChallenge) startCounterFixMode(state.activeChallenge);
      break;
    case "archive":
      if (state.isReplaying) break;
      state.archiveOpen = !state.archiveOpen;
      render();
      if (!state.archiveOpen) rootEl.querySelector<HTMLButtonElement>(".archive-toggle")?.focus();
      break;
    case "mute":
      setMuted(!isMuted());
      if (!isMuted()) playSound("swap");
      syncDailyControls();
      rootEl.querySelector<HTMLButtonElement>(".mute-toggle")?.focus();
      break;
    case "share":
      void shareResult(false);
      break;
    case "post-comment":
      void shareResult(true);
      break;
    case "copy-share":
      void copyShareResult();
      break;
    case "back-solo":
      startSoloMode();
      break;
    case "back-peer":
      startPeerChallengeMode();
      break;
    case "next-venue":
      openVenue(nextVenue().id);
      rootEl.querySelector<HTMLButtonElement>('[data-action="open-doors"]')?.focus();
      break;
    default:
      break;
  }
}

// Instant first render (<100ms), then hydrate peer state from Redis asynchronously
render();
void apiGetState();
