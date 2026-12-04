import { coordToPoint } from "../shared/engine.js";
import type { Board, Coord, Room, Scenario } from "../shared/types.js";

export const DIORAMA_W = 370;
export const DIORAMA_H = 280;
export const DIORAMA_GRID_X = 38;
export const DIORAMA_GRID_Y = 16;
export const DIORAMA_CELL = 48;

interface VenueTheme {
  backdropInner: string;
  backdropOuter: string;
  plinth: string;
  wallTop: string;
  wallTopAlt: string;
  wallFront: string;
  wallRim: string;
  wallSeam: string;
  floorMode: "wood" | "marble" | "tile";
  tileColor?: string;
  carpetColor: string;
  brass: string;
  brassDark: string;
}

const THEMES: Record<string, VenueTheme> = {
  theater: {
    backdropInner: "#37353d",
    backdropOuter: "#1a1c23",
    plinth: "#2a2325",
    wallTop: "#494552",
    wallTopAlt: "#433f4b",
    wallFront: "#26242d",
    wallRim: "rgba(255, 241, 220, 0.14)",
    wallSeam: "rgba(18, 17, 23, 0.55)",
    floorMode: "wood",
    carpetColor: "#7f3542",
    brass: "#d9b46d",
    brassDark: "#6a4f28",
  },
  museum: {
    backdropInner: "#323a44",
    backdropOuter: "#171c23",
    plinth: "#222931",
    wallTop: "#424e5d",
    wallTopAlt: "#3c4755",
    wallFront: "#212933",
    wallRim: "rgba(232, 242, 255, 0.15)",
    wallSeam: "rgba(14, 19, 26, 0.55)",
    floorMode: "marble",
    carpetColor: "#2b5e54",
    brass: "#cfa968",
    brassDark: "#5f4928",
  },
};

function coloredTheme(
  surround: string,
  walls: string,
  trim: string,
  floor: string,
  carpet: string,
): VenueTheme {
  return {
    backdropInner: surround,
    backdropOuter: "#191c23",
    plinth: "#28252a",
    wallTop: walls,
    wallTopAlt: walls,
    wallFront: surround,
    wallRim: "rgba(255, 246, 226, 0.2)",
    wallSeam: "rgba(15, 20, 24, 0.54)",
    floorMode: "tile",
    tileColor: floor,
    carpetColor: carpet,
    brass: trim,
    brassDark: "#5f4928",
  };
}

Object.assign(THEMES, {
  transit: coloredTheme("#263347", "#485c70", "#f0c768", "#94998d", "#344c65"),
  retail: coloredTheme("#2a3440", "#41586a", "#eaba5f", "#c8b99b", "#435f78"),
  clinical: coloredTheme("#27403f", "#416864", "#a5e2c9", "#b9c9bd", "#4a8a83"),
  expo: coloredTheme("#3a3041", "#635069", "#e9c396", "#a8958d", "#793e6e"),
  marine: coloredTheme("#203644", "#31566a", "#9dd4d1", "#779da4", "#305c6c"),
  quiet: coloredTheme("#433432", "#6b5247", "#e7c48b", "#b79877", "#7d4b47"),
  garden: coloredTheme("#2d3b2e", "#546247", "#d6cb85", "#aaa890", "#537251"),
  sport: coloredTheme("#323c31", "#4b5b49", "#efcb74", "#99826d", "#457052"),
});

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function drawWoodFloorTile(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  c: number,
  r: number,
): void {
  const woods = ["#b68058", "#a9734d", "#bc8964", "#9f6845"];
  ctx.fillStyle = "#76513a";
  ctx.fillRect(x, y, DIORAMA_CELL, DIORAMA_CELL);

  const strips = 4;
  const stripH = DIORAMA_CELL / strips;
  for (let s = 0; s < strips; s += 1) {
    const sy = y + s * stripH;
    const splitRatio = (s + c + r) % 2 === 0 ? 0.36 : 0.66;
    const splitX = Math.round(DIORAMA_CELL * splitRatio);

    ctx.fillStyle = woods[(c + r + s) % woods.length];
    ctx.fillRect(x + 0.5, sy + 0.6, splitX - 1.2, stripH - 1.1);

    ctx.fillStyle = woods[(c + r + s + 1) % woods.length];
    ctx.fillRect(x + splitX + 0.5, sy + 0.6, DIORAMA_CELL - splitX - 1, stripH - 1.1);

    // Subtle warm wood grain highlight
    ctx.fillStyle = "rgba(255, 240, 214, 0.08)";
    ctx.fillRect(x + 0.5, sy + 0.6, DIORAMA_CELL - 1, 1.4);
  }
}

function drawMarbleFloorTile(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  c: number,
  r: number,
): void {
  const slabs = ["#e4ddd0", "#dcd4c4", "#e8e2d6", "#d7cfbe"];
  ctx.fillStyle = "#b7ae9c";
  ctx.fillRect(x, y, DIORAMA_CELL, DIORAMA_CELL);

  const half = DIORAMA_CELL / 2;
  for (let dy = 0; dy < 2; dy += 1) {
    for (let dx = 0; dx < 2; dx += 1) {
      const tx = x + dx * half;
      const ty = y + dy * half;
      ctx.fillStyle = slabs[(c + r + dx + dy) % slabs.length];
      ctx.fillRect(tx + 0.6, ty + 0.6, half - 1.2, half - 1.2);
      // Soft polished stone sheen
      ctx.fillStyle = "rgba(255, 255, 255, 0.16)";
      ctx.fillRect(tx + 0.6, ty + 0.6, half - 1.2, 1.5);
    }
  }
}

function drawTileFloor(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  c: number,
  r: number,
  theme: VenueTheme,
): void {
  ctx.fillStyle = theme.tileColor ?? "#b7ae9c";
  ctx.fillRect(x, y, DIORAMA_CELL, DIORAMA_CELL);
  ctx.strokeStyle = "rgba(24, 28, 30, 0.24)";
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, DIORAMA_CELL - 1, DIORAMA_CELL - 1);
  if ((c + r) % 2 === 0) {
    ctx.fillStyle = "rgba(255, 255, 245, 0.08)";
    ctx.fillRect(x + 1, y + 1, DIORAMA_CELL - 2, DIORAMA_CELL - 2);
  }
  ctx.fillStyle = "rgba(255, 255, 245, 0.14)";
  ctx.fillRect(x + 1, y + 1, DIORAMA_CELL - 2, 1.4);
}

function drawBrassJunction(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  theme: VenueTheme,
): void {
  const cx = x + DIORAMA_CELL / 2;
  const cy = y + DIORAMA_CELL / 2;

  // Recessed shadow ring so '+' decision tiles pop immediately
  ctx.beginPath();
  ctx.arc(cx, cy + 1, 13.5, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(24, 18, 14, 0.36)";
  ctx.fill();

  // Outer brass bezel
  const grad = ctx.createRadialGradient(cx - 4, cy - 4, 2, cx, cy, 13);
  grad.addColorStop(0, "#f8e3ab");
  grad.addColorStop(0.65, theme.brass);
  grad.addColorStop(1, "#8d6b39");
  ctx.beginPath();
  ctx.arc(cx, cy, 12.5, 0, Math.PI * 2);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = theme.brassDark;
  ctx.stroke();

  // Inner engraved disc
  ctx.beginPath();
  ctx.arc(cx, cy, 9.2, 0, Math.PI * 2);
  ctx.fillStyle = theme.floorMode === "wood" ? "#5f432b" : theme.wallFront;
  ctx.fill();

  // Crisp inlaid brass '+' compass arms
  ctx.fillStyle = "#fce7b2";
  ctx.fillRect(cx - 6.5, cy - 1.1, 13, 2.2);
  ctx.fillRect(cx - 1.1, cy - 6.5, 2.2, 13);

  // Center rivet dot
  ctx.beginPath();
  ctx.arc(cx, cy, 2, 0, Math.PI * 2);
  ctx.fillStyle = "#fff5d6";
  ctx.fill();
}

function drawWallShadows(
  ctx: CanvasRenderingContext2D,
  board: Board,
): void {
  for (let r = 0; r < board.rows; r += 1) {
    for (let c = 0; c < board.cols; c += 1) {
      if (board.grid[r]?.[c] === "#") continue;
      const x = DIORAMA_GRID_X + c * DIORAMA_CELL;
      const y = DIORAMA_GRID_Y + r * DIORAMA_CELL;

      // Ambient occlusion shadow cast south by northern wall
      if (r > 0 && board.grid[r - 1]?.[c] === "#") {
        const g = ctx.createLinearGradient(x, y, x, y + 10);
        g.addColorStop(0, "rgba(18, 15, 22, 0.44)");
        g.addColorStop(1, "rgba(18, 15, 22, 0)");
        ctx.fillStyle = g;
        ctx.fillRect(x, y, DIORAMA_CELL, 10);
      }
      // Subtle cast shadow from western wall
      if (c > 0 && board.grid[r]?.[c - 1] === "#") {
        const g = ctx.createLinearGradient(x, y, x + 6, y);
        g.addColorStop(0, "rgba(18, 15, 22, 0.28)");
        g.addColorStop(1, "rgba(18, 15, 22, 0)");
        ctx.fillStyle = g;
        ctx.fillRect(x, y, 6, DIORAMA_CELL);
      }
      // Subtle edge shadow from eastern wall
      if (c < board.cols - 1 && board.grid[r]?.[c + 1] === "#") {
        const g = ctx.createLinearGradient(x + DIORAMA_CELL, y, x + DIORAMA_CELL - 5, y);
        g.addColorStop(0, "rgba(18, 15, 22, 0.22)");
        g.addColorStop(1, "rgba(18, 15, 22, 0)");
        ctx.fillStyle = g;
        ctx.fillRect(x + DIORAMA_CELL - 5, y, 5, DIORAMA_CELL);
      }
    }
  }
}

function drawEntranceThresholds(
  ctx: CanvasRenderingContext2D,
  board: Board,
  theme: VenueTheme,
): void {
  const allScenarios: Scenario[] = [board.main, ...board.peers];
  const seen = new Set<string>();
  for (const sc of allScenarios) {
    const key = `${sc.start}-${sc.heading}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const pt = coordToPoint(sc.start);
    const x = DIORAMA_GRID_X + pt.col * DIORAMA_CELL;
    const y = DIORAMA_GRID_Y + pt.row * DIORAMA_CELL;

    if (sc.heading === "E" && pt.col === 0) {
      // Carpet runner at the main West entrance
      if (sc.id === board.main.id) {
        ctx.fillStyle = theme.carpetColor;
        ctx.fillRect(x + 4, y + 10, DIORAMA_CELL - 8, DIORAMA_CELL - 20);
        ctx.strokeStyle = "rgba(255, 221, 158, 0.48)";
        ctx.lineWidth = 1;
        ctx.strokeRect(x + 6, y + 12, DIORAMA_CELL - 12, DIORAMA_CELL - 24);
      }
      ctx.fillStyle = theme.brass;
      ctx.fillRect(x + 1, y + 7, 4, DIORAMA_CELL - 14);
    } else if (sc.heading === "W" && pt.col === board.cols - 1) {
      ctx.fillStyle = theme.brass;
      ctx.fillRect(x + DIORAMA_CELL - 5, y + 7, 4, DIORAMA_CELL - 14);
    } else if (sc.heading === "N" && pt.row === board.rows - 1) {
      ctx.fillStyle = theme.brass;
      ctx.fillRect(x + 8, y + DIORAMA_CELL - 5, DIORAMA_CELL - 16, 4);
    } else if (sc.heading === "S" && pt.row === 0) {
      ctx.fillStyle = theme.brass;
      ctx.fillRect(x + 8, y + 1, DIORAMA_CELL - 16, 4);
    }
  }
}

/* ---------- Modular 1-Tile Diorama Room Props (keyed by room.id) ---------- */

function drawStageProp(
  ctx: CanvasRenderingContext2D, x: number, y: number, active: boolean, reaction: number,
): void {
  // Raised dark mahogany stage floor
  ctx.fillStyle = "#5c2f24";
  ctx.fillRect(x + 2, y + 2, DIORAMA_CELL - 4, DIORAMA_CELL - 10);
  ctx.fillStyle = "#8a4d36";
  ctx.fillRect(x + 4, y + 12, DIORAMA_CELL - 8, DIORAMA_CELL - 22);

  // Scalloped crimson velvet proscenium curtains along north wall
  const pleats = 8;
  const pw = (DIORAMA_CELL - 6) / pleats;
  for (let i = 0; i < pleats; i += 1) {
    const isSide = i < 2 || i >= pleats - 2;
    const h = isSide ? 18 : 11;
    ctx.fillStyle = i % 2 === 0 ? "#91233d" : "#b8324e";
    roundRectPath(ctx, x + 3 + i * pw, y + 2, pw - 0.5, h, 2);
    ctx.fill();
  }
  // Golden valance rod
  ctx.fillStyle = "#e3bb69";
  ctx.fillRect(x + 3, y + 2, DIORAMA_CELL - 6, 2.5);

  // Warm glowing footlights along stage apron
  const lightY = y + DIORAMA_CELL - 12;
  if (reaction > 0) {
    const spotlight = ctx.createLinearGradient(x, y + 7, x, lightY);
    spotlight.addColorStop(0, `rgba(255, 236, 176, ${0.7 * reaction})`);
    spotlight.addColorStop(1, `rgba(255, 206, 119, ${0.28 * reaction})`);
    ctx.fillStyle = spotlight;
    ctx.beginPath();
    ctx.moveTo(x + 23, y + 7);
    ctx.lineTo(x + 5, lightY);
    ctx.lineTo(x + 43, lightY);
    ctx.lineTo(x + 27, y + 7);
    ctx.closePath();
    ctx.fill();
  }
  const radius = (active ? 8 : 5.5) + reaction * 3;
  for (const offset of [10, 19, 29, 38]) {
    const glow = ctx.createRadialGradient(x + offset, lightY, 1, x + offset, lightY, radius);
    glow.addColorStop(0, "rgba(255, 234, 158, 0.95)");
    glow.addColorStop(1, "rgba(255, 196, 92, 0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(x + offset, lightY, radius, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.arc(x + offset, lightY, 2, 0, Math.PI * 2);
    ctx.fillStyle = "#fff1b8";
    ctx.fill();
  }
}

function drawClosetProp(ctx: CanvasRenderingContext2D, x: number, y: number, reaction: number): void {
  // Utility speckled concrete linoleum floor
  ctx.fillStyle = "#8f7a68";
  ctx.fillRect(x + 2, y + 2, DIORAMA_CELL - 4, DIORAMA_CELL - 4);
  ctx.strokeStyle = "rgba(182, 70, 53, 0.55)";
  ctx.lineWidth = 1.2;
  ctx.strokeRect(x + 2.5, y + 2.5, DIORAMA_CELL - 5, DIORAMA_CELL - 5);

  // Janitor locker along the top edge, clear of the visitor and result badge.
  ctx.fillStyle = "rgba(22, 16, 14, 0.35)";
  ctx.fillRect(x + 17, y + 13, 12, 3);
  ctx.fillStyle = "#4d6b68";
  ctx.fillRect(x + 17, y + 4, 12, 10);
  ctx.fillStyle = "#769893";
  ctx.fillRect(x + 17, y + 3, 12, 4);
  ctx.fillStyle = "#2b3e3d";
  ctx.fillRect(x + 19, y + 8, 8, 1.5);
  ctx.fillRect(x + 19, y + 11, 8, 1.5);

  // Steel mop bucket with shimmering water (lower right)
  ctx.beginPath();
  ctx.ellipse(x + 39, y + 35, 7, 5, 0, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(20, 15, 14, 0.32)";
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x + 39, y + 32, 6, 0, Math.PI * 2);
  ctx.fillStyle = "#5f8a8e";
  ctx.fill();
  ctx.lineWidth = 1.3;
  ctx.strokeStyle = "#b8d5ce";
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x + 39, y + 32, 3.8, 0, Math.PI * 2);
  ctx.fillStyle = "#2d5157";
  ctx.fill();

  // Angled wooden straw broom (left side)
  ctx.save();
  ctx.translate(x + 8, y + 19);
  ctx.rotate(-0.12);
  ctx.translate(0, 13);
  ctx.rotate(1.12 * reaction);
  ctx.translate(0, -13);
  ctx.fillStyle = "#e2b485";
  ctx.fillRect(-1.5, -14, 3, 24);
  ctx.fillStyle = "#efc76f";
  ctx.beginPath();
  ctx.moveTo(-6, 8);
  ctx.lineTo(6, 8);
  ctx.lineTo(8, 15);
  ctx.lineTo(-8, 15);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#916434";
  ctx.fillRect(-5.5, 8, 11, 2);
  ctx.fillRect(-3, 12, 1, 3);
  ctx.fillRect(2, 12, 1, 3);
  ctx.restore();
}

function drawGreenroomProp(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  // Soft sage carpet
  ctx.fillStyle = "#5f746a";
  roundRectPath(ctx, x + 4, y + 4, DIORAMA_CELL - 8, DIORAMA_CELL - 12, 4);
  ctx.fill();

  // Dressing table & Hollywood mirror (upper right)
  ctx.fillStyle = "#6c4b3c";
  ctx.fillRect(x + 24, y + 7, 19, 10);
  ctx.fillStyle = "#d9d2c7";
  ctx.fillRect(x + 26, y + 4, 15, 5);
  for (const bx of [28, 33.5, 39]) {
    ctx.beginPath();
    ctx.arc(x + bx, y + 6.5, 1.5, 0, Math.PI * 2);
    ctx.fillStyle = "#ffe094";
    ctx.fill();
  }

  // Velvet lounge armchair (left)
  ctx.fillStyle = "rgba(20, 16, 15, 0.3)";
  roundRectPath(ctx, x + 8, y + 17, 14, 13, 3);
  ctx.fill();
  ctx.fillStyle = "#9b5c62";
  roundRectPath(ctx, x + 7, y + 14, 14, 13, 3);
  ctx.fill();
  ctx.fillStyle = "#bd7a80";
  roundRectPath(ctx, x + 9, y + 17, 10, 8, 2);
  ctx.fill();
}

function drawGalleryProp(ctx: CanvasRenderingContext2D, x: number, y: number, active: boolean): void {
  // Deep emerald museum carpet
  ctx.fillStyle = "#2c6157";
  roundRectPath(ctx, x + 4, y + 5, DIORAMA_CELL - 8, DIORAMA_CELL - 13, 3);
  ctx.fill();

  // Gilded painting mounted on north wall
  ctx.fillStyle = "#d6ad5a";
  ctx.fillRect(x + 12, y + 3, 24, 9);
  ctx.fillStyle = "#243b4a";
  ctx.fillRect(x + 14, y + 5, 20, 5);
  ctx.fillStyle = "#e8b668";
  ctx.beginPath();
  ctx.arc(x + 20, y + 7.5, 1.5, 0, Math.PI * 2);
  ctx.fill();

  // Warm museum spotlight over marble pedestal
  const cx = x + DIORAMA_CELL / 2;
  const cy = y + 23;
  const glow = ctx.createRadialGradient(cx, cy, 2, cx, cy, active ? 15 : 11);
  glow.addColorStop(0, "rgba(255, 243, 204, 0.45)");
  glow.addColorStop(1, "rgba(255, 243, 204, 0)");
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, cy, active ? 15 : 11, 0, Math.PI * 2);
  ctx.fill();

  // Marble sculpture plinth + bust
  ctx.fillStyle = "rgba(18, 22, 24, 0.32)";
  ctx.fillRect(cx - 7, cy - 3, 14, 11);
  ctx.fillStyle = "#ebe6da";
  ctx.fillRect(cx - 6, cy - 6, 12, 10);
  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.arc(cx, cy - 3, 3.6, 0, Math.PI * 2);
  ctx.fill();
}

function drawWorkshopProp(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  // Clean studio floor mat
  ctx.fillStyle = "#6c7672";
  roundRectPath(ctx, x + 4, y + 4, DIORAMA_CELL - 8, DIORAMA_CELL - 12, 3);
  ctx.fill();

  // Birch carpenter workbench
  ctx.fillStyle = "rgba(18, 16, 14, 0.32)";
  ctx.fillRect(x + 8, y + 10, 32, 13);
  ctx.fillStyle = "#b58458";
  ctx.fillRect(x + 7, y + 6, 32, 12);
  ctx.fillStyle = "#d9ad80";
  ctx.fillRect(x + 7, y + 6, 32, 6);

  // Miniature tools + red toolbox on bench
  ctx.fillStyle = "#b03d2e";
  ctx.fillRect(x + 10, y + 8, 9, 5);
  ctx.fillStyle = "#c9d4db";
  ctx.fillRect(x + 24, y + 9, 10, 2.2);
  ctx.fillStyle = "#7a5332";
  ctx.fillRect(x + 27, y + 13, 8, 2.2);

  // Small work stool
  ctx.beginPath();
  ctx.arc(x + 24, y + 26, 4.5, 0, Math.PI * 2);
  ctx.fillStyle = "#946642";
  ctx.fill();
}

function drawStorageProp(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  // Utility concrete floor + subtle caution strip
  ctx.fillStyle = "#7c7369";
  ctx.fillRect(x + 2, y + 2, DIORAMA_CELL - 4, DIORAMA_CELL - 4);
  ctx.strokeStyle = "rgba(182, 70, 53, 0.55)";
  ctx.lineWidth = 1.2;
  ctx.strokeRect(x + 2.5, y + 2.5, DIORAMA_CELL - 5, DIORAMA_CELL - 5);

  // Two stacked wooden shipping crates
  ctx.fillStyle = "rgba(20, 15, 13, 0.35)";
  ctx.fillRect(x + 7, y + 10, 17, 17);
  ctx.fillStyle = "#a5794d";
  ctx.fillRect(x + 6, y + 7, 16, 15);
  ctx.fillStyle = "#c79a6c";
  ctx.fillRect(x + 6, y + 7, 16, 8);
  ctx.strokeStyle = "#72502f";
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 7, y + 8, 14, 13);

  ctx.fillStyle = "#8d6540";
  ctx.fillRect(x + 25, y + 13, 15, 13);
  ctx.fillStyle = "#b3875b";
  ctx.fillRect(x + 25, y + 13, 15, 6);
  ctx.strokeRect(x + 26, y + 14, 13, 11);
}

function miniBlock(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  top: string,
  front: string,
): void {
  ctx.fillStyle = "#0004";
  ctx.fillRect(x + 1, y + 2, w, h + 3);
  ctx.fillStyle = front;
  ctx.fillRect(x, y, w, h + 3);
  ctx.fillStyle = top;
  ctx.fillRect(x, y, w, h);
}

function drawVenueProp(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  prop: Room["prop"],
  theme: VenueTheme,
): void {
  ctx.fillStyle = theme.carpetColor;
  roundRectPath(ctx, x + 3, y + 4, 42, 35, 4);
  ctx.fill();
  ctx.strokeStyle = "#fff4";
  ctx.lineWidth = 1;
  ctx.stroke();

  switch (prop) {
    case "gate": {
      for (const dx of [7, 32]) {
        miniBlock(ctx, x + dx, y + 9, 9, 21, "#b0c1c8", "#394855");
        ctx.fillStyle = "#53d9a8";
        ctx.fillRect(x + dx + 2, y + 11, 4, 3);
      }
      ctx.fillStyle = "#e8c76d";
      ctx.fillRect(x + 15, y + 18, 18, 3);
      ctx.fillStyle = "#fff3";
      ctx.fillRect(x + 18, y + 26, 12, 2);
      break;
    }
    case "desk": {
      miniBlock(ctx, x + 6, y + 9, 36, 15, "#cab085", "#78634e");
      miniBlock(ctx, x + 22, y + 5, 12, 7, "#36516a", "#293039");
      ctx.fillStyle = "#bde6e3";
      ctx.fillRect(x + 24, y + 6, 8, 3);
      ctx.fillStyle = "#f7f2d8";
      ctx.fillRect(x + 10, y + 12, 6, 7);
      miniBlock(ctx, x + 20, y + 29, 10, 5, "#b48065", "#735445");
      break;
    }
    case "shelf": {
      miniBlock(ctx, x + 6, y + 8, 36, 22, "#7a563e", "#4e3429");
      const spines = ["#c79a59", "#af685f", "#87b2aa", "#cec4aa"];
      for (let row = 0; row < 2; row += 1) {
        for (let i = 0; i < 7; i += 1) {
          ctx.fillStyle = spines[(i + row) % spines.length];
          ctx.fillRect(x + 9 + i * 4.2, y + 10 + row * 10, 3, 7 - i % 3);
        }
      }
      break;
    }
    case "crate":
      drawStorageProp(ctx, x, y);
      break;
    case "cot": {
      miniBlock(ctx, x + 9, y + 6, 23, 29, "#f5f3de", "#899b9a");
      miniBlock(ctx, x + 11, y + 8, 19, 7, "#fffdf1", "#d8ded3");
      ctx.fillStyle = "#a5d0c7";
      ctx.fillRect(x + 11, y + 20, 19, 14);
      ctx.fillStyle = "#e1ece9";
      ctx.fillRect(x + 35, y + 9, 6, 12);
      ctx.fillStyle = "#be6359";
      ctx.fillRect(x + 36, y + 13, 4, 2);
      ctx.fillRect(x + 37, y + 12, 2, 4);
      break;
    }
    case "display": {
      miniBlock(ctx, x + 13, y + 10, 22, 20, "#ebe1c7", "#a49283");
      miniBlock(ctx, x + 18, y + 8, 12, 14, "#568d93", "#36636d");
      ctx.fillStyle = "#e1d79a";
      ctx.beginPath();
      ctx.arc(x + 24, y + 13, 3.4, 0, Math.PI * 2);
      ctx.fill();
      miniBlock(ctx, x + 7, y + 30, 8, 3, "#dfc38a", "#8b7148");
      break;
    }
    case "track": {
      ctx.fillStyle = "#38434b";
      ctx.fillRect(x + 10, y + 5, 28, 33);
      ctx.fillStyle = "#908270";
      for (let offset = 9; offset < 36; offset += 6) {
        ctx.fillRect(x + 12, y + offset, 24, 2.5);
      }
      ctx.fillStyle = "#c7ccd0";
      for (const dx of [15, 30]) ctx.fillRect(x + dx, y + 5, 2.6, 33);
      ctx.fillStyle = "#f8d965";
      ctx.fillRect(x + 7, y + 5, 1.5, 33);
      break;
    }
    case "tank": {
      miniBlock(ctx, x + 7, y + 6, 34, 25, "#63bcba", "#365b64");
      ctx.fillStyle = "#14798b";
      ctx.fillRect(x + 9, y + 8, 30, 21);
      ctx.fillStyle = "#d8f1db";
      ctx.fillRect(x + 10, y + 9, 27, 1.4);
      for (const [dx, dy, color] of [[14, 17, "#ffe58d"], [26, 23, "#f6a078"]] as const) {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.ellipse(x + dx + 3, y + dy, 4, 2.5, 0, 0, Math.PI * 2);
        ctx.moveTo(x + dx, y + dy);
        ctx.lineTo(x + dx - 4, y + dy - 2.5);
        ctx.lineTo(x + dx - 4, y + dy + 2.5);
        ctx.closePath();
        ctx.fill();
      }
      break;
    }
    case "plant": {
      const cy = y + 23;
      for (const offset of [13, 33]) {
        const cx = x + offset;
        ctx.fillStyle = "#a67a55";
        ctx.beginPath();
        ctx.arc(cx, cy + 2, 8, 0, Math.PI * 2);
        ctx.fill();
        for (const angle of [0, Math.PI / 2, Math.PI, Math.PI * 1.5]) {
          ctx.fillStyle = angle < 2 ? "#91bd67" : "#4c985d";
          ctx.beginPath();
          ctx.ellipse(cx + 4 * Math.cos(angle), cy + 4 * Math.sin(angle), 7, 3.2, angle, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      break;
    }
    case "locker": {
      for (const dx of [7, 19, 31]) {
        miniBlock(ctx, x + dx, y + 6, 10, 26, "#829a9f", "#495f6c");
        ctx.fillStyle = "#344c59";
        ctx.fillRect(x + dx + 2, y + 11, 6, 1.5);
        ctx.fillRect(x + dx + 6, y + 24, 1.5, 3);
      }
      break;
    }
    case "seats": {
      for (const dy of [9, 24]) {
        for (const dx of [8, 20, 32]) {
          miniBlock(ctx, x + dx, y + dy, 9, 8, "#c87c70", "#6e4347");
          ctx.fillStyle = "#e6a695";
          ctx.fillRect(x + dx, y + dy, 9, 2);
        }
      }
      break;
    }
    case "bench": {
      miniBlock(ctx, x + 6, y + 10, 36, 18, "#b88153", "#735038");
      for (const dy of [11, 16, 21]) {
        ctx.fillStyle = "#d6ae81";
        ctx.fillRect(x + 8, y + dy, 32, 2);
      }
      ctx.fillStyle = "#4b473d";
      for (const dx of [10, 35]) ctx.fillRect(x + dx, y + 28, 3, 6);
      break;
    }
  }
}

function drawRoomStamp(
  ctx: CanvasRenderingContext2D,
  room: Room,
  isTarget: boolean,
  theme: VenueTheme,
  reaction: number,
): void {
  const pt = coordToPoint(room.coord);
  const x = DIORAMA_GRID_X + pt.col * DIORAMA_CELL;
  const y = DIORAMA_GRID_Y + pt.row * DIORAMA_CELL;

  if (room.id === "stage") {
    drawStageProp(ctx, x, y, isTarget, reaction);
  } else if (room.id === "closet") {
    drawClosetProp(ctx, x, y, reaction);
  } else if (room.id === "greenroom") {
    drawGreenroomProp(ctx, x, y);
  } else if (room.id === "gallery") {
    drawGalleryProp(ctx, x, y, isTarget);
  } else if (room.id === "workshop") {
    drawWorkshopProp(ctx, x, y);
  } else if (room.id === "storage") {
    drawStorageProp(ctx, x, y);
  } else if (room.prop) {
    drawVenueProp(ctx, x, y, room.prop, theme);
  }

  // Subtle target room floor halo so player instantly spots the active goal room
  if (isTarget && room.kind === "goal") {
    ctx.strokeStyle = "rgba(130, 238, 206, 0.72)";
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 1.5, y + 1.5, DIORAMA_CELL - 3, DIORAMA_CELL - 3);
  }
}

function drawRaisedWalls(
  ctx: CanvasRenderingContext2D,
  board: Board,
  theme: VenueTheme,
): void {
  const frontH = 11;
  for (let r = 0; r < board.rows; r += 1) {
    for (let c = 0; c < board.cols; c += 1) {
      if (board.grid[r]?.[c] !== "#") continue;
      const x = DIORAMA_GRID_X + c * DIORAMA_CELL;
      const y = DIORAMA_GRID_Y + r * DIORAMA_CELL;
      const hasWallSouth = r < board.rows - 1 && board.grid[r + 1]?.[c] === "#";

      // Lit roof top face
      ctx.fillStyle = (c + r) % 2 === 0 ? theme.wallTop : theme.wallTopAlt;
      ctx.fillRect(x, y, DIORAMA_CELL, hasWallSouth ? DIORAMA_CELL : DIORAMA_CELL - frontH);

      // Shaded vertical south wall elevation when overlooking a room/hall or edge
      if (!hasWallSouth) {
        ctx.fillStyle = theme.wallFront;
        ctx.fillRect(x, y + DIORAMA_CELL - frontH, DIORAMA_CELL, frontH);
        // Subtle cornice molding highlight
        ctx.fillStyle = theme.wallRim;
        ctx.fillRect(x, y + DIORAMA_CELL - frontH - 1.5, DIORAMA_CELL, 1.5);
      }

      // Top highlight lip along north edge of wall blocks
      if (r === 0 || board.grid[r - 1]?.[c] !== "#") {
        ctx.fillStyle = theme.wallRim;
        ctx.fillRect(x, y, DIORAMA_CELL, 1.6);
      }

      // Clean architectural masonry block seam
      ctx.strokeStyle = theme.wallSeam;
      ctx.lineWidth = 0.8;
      ctx.strokeRect(x + 0.4, y + 0.4, DIORAMA_CELL - 0.8, DIORAMA_CELL - 0.8);
    }
  }
}

export function renderDiorama(
  canvas: HTMLCanvasElement,
  board: Board,
  highlighted: readonly Scenario[],
  reaction?: { roomId: string; progress: number },
): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const targetW = Math.round(DIORAMA_W * dpr);
  const targetH = Math.round(DIORAMA_H * dpr);
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, DIORAMA_W, DIORAMA_H);

  const theme = THEMES[board.theme ?? board.id] ?? THEMES.theater;

  // 1. Studio vignette surround
  const bg = ctx.createRadialGradient(
    DIORAMA_W * 0.5,
    DIORAMA_H * 0.44,
    24,
    DIORAMA_W * 0.5,
    DIORAMA_H * 0.5,
    DIORAMA_W * 0.62,
  );
  bg.addColorStop(0, theme.backdropInner);
  bg.addColorStop(1, theme.backdropOuter);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, DIORAMA_W, DIORAMA_H);

  // 2. Architectural model wooden/stone plinth with soft drop shadow
  const boardW = board.cols * DIORAMA_CELL;
  const boardH = board.rows * DIORAMA_CELL;

  ctx.save();
  ctx.shadowColor = "rgba(0, 0, 0, 0.55)";
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 5;
  ctx.fillStyle = theme.plinth;
  roundRectPath(ctx, DIORAMA_GRID_X - 4, DIORAMA_GRID_Y - 3, boardW + 8, boardH + 9, 6);
  ctx.fill();
  ctx.restore();

  // Outer brass-trimmed frame edge
  ctx.strokeStyle = "rgba(220, 194, 152, 0.25)";
  ctx.lineWidth = 1;
  roundRectPath(ctx, DIORAMA_GRID_X - 3.5, DIORAMA_GRID_Y - 2.5, boardW + 7, boardH + 8, 5.5);
  ctx.stroke();

  // 3. Draw walkable floors & inlaid '+' brass compass junctions
  const roomCoords = new Set<Coord>(board.rooms.map((rm) => rm.coord));
  for (let r = 0; r < board.rows; r += 1) {
    for (let c = 0; c < board.cols; c += 1) {
      const ch = board.grid[r]?.[c] ?? ".";
      if (ch === "#") continue;
      const x = DIORAMA_GRID_X + c * DIORAMA_CELL;
      const y = DIORAMA_GRID_Y + r * DIORAMA_CELL;
      if (theme.floorMode === "wood") {
        drawWoodFloorTile(ctx, x, y, c, r);
      } else if (theme.floorMode === "marble") {
        drawMarbleFloorTile(ctx, x, y, c, r);
      } else {
        drawTileFloor(ctx, x, y, c, r, theme);
      }
      const coord = `${String.fromCharCode(65 + c)}${r + 1}`;
      if (ch === "+" && !roomCoords.has(coord)) {
        drawBrassJunction(ctx, x, y, theme);
      }
    }
  }

  // 4. Entrance red-carpet runners & brass door sills
  drawEntranceThresholds(ctx, board, theme);

  // 5. Modular room diorama props (Stage, Closet, Greenroom, Gallery, Workshop, Storage)
  const targetRooms = new Set<string>(highlighted.map((s) => s.goalRoom));
  for (const room of board.rooms) {
    drawRoomStamp(ctx, room, targetRooms.has(room.id), theme, reaction?.roomId === room.id ? reaction.progress : 0);
  }

  // 6. Soft wall-base ambient occlusion shadows cast onto floors/props
  drawWallShadows(ctx, board);

  // 7. Raised 2.5D architectural wall blocks (front facade + lit top roof)
  drawRaisedWalls(ctx, board, theme);
}
