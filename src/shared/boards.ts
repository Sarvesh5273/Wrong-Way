import type {
  Board, BoardId, Coord, Dir, Group, Layout, Room, Scenario, VenueTheme,
} from "./types.js";

const theaterBoard: Board = {
  id: "theater",
  title: "The Theater",
  subtitle: "Swap two placards, then open the doors.",
  cols: 6,
  rows: 5,
  grid: [
    "####.#",
    "#.#.+.",
    "#.....",
    ".+..+.",
    "#.##.#",
  ],
  slots: ["C4", "D4", "E3", "F2", "D2", "B3"],
  placards: [
    { id: "p0", group: "A", dir: "N" },
    { id: "p1", group: "S", dir: "S" },
    { id: "p2", group: "A", dir: "E" },
    { id: "p3", group: "S", dir: "W" },
    { id: "p4", group: "S", dir: "E" },
    { id: "p5", group: "S", dir: "N" },
  ],
  opening: {
    C4: "p0",
    D4: "p1",
    E3: "p2",
    F2: "p3",
    D2: "p4",
    B3: "p5",
  },
  internLayout: {
    C4: "p2",
    D4: "p1",
    E3: "p0",
    F2: "p3",
    D2: "p4",
    B3: "p5",
  },
  rooms: [
    { coord: "E1", id: "stage", label: "Stage", kind: "goal" },
    { coord: "B2", id: "closet", label: "Closet", kind: "hazard" },
    { coord: "E5", id: "greenroom", label: "Greenroom", kind: "goal" },
  ],
  main: {
    id: "main",
    label: "Audience · West",
    roleLabel: "Audience",
    entranceLabel: "West",
    group: "A",
    start: "A4",
    heading: "E",
    goalRoom: "stage",
  },
  peers: [
    {
      id: "service-speaker",
      label: "Speaker · Service",
      roleLabel: "Speaker",
      entranceLabel: "Service",
      group: "S",
      start: "F4",
      heading: "W",
      goalRoom: "greenroom",
    },
    {
      id: "lobby-speaker",
      label: "Speaker · Lobby",
      roleLabel: "Speaker",
      entranceLabel: "Lobby",
      group: "S",
      start: "B5",
      heading: "N",
      goalRoom: "greenroom",
    },
  ],
};

const museumBoard: Board = {
  id: "museum",
  title: "The Museum",
  subtitle: "Bring a hidden placard into view, then open the doors.",
  cols: 6,
  rows: 5,
  grid: [
    "#.##.#",
    ".+.#+.",
    "#.##.#",
    ".+..+.",
    "#.##.#",
  ],
  slots: ["E1", "D4", "B3", "E3", "C2", "A4"],
  placards: [
    { id: "p0", group: "M", dir: "E" },
    { id: "p1", group: "A", dir: "W" },
    { id: "p2", group: "A", dir: "N" },
    { id: "p3", group: "M", dir: "S" },
    { id: "p4", group: "A", dir: "S" },
    { id: "p5", group: "M", dir: "W" },
  ],
  opening: {
    E1: "p0",
    D4: "p1",
    B3: "p2",
    E3: "p3",
    C2: "p4",
    A4: "p5",
  },
  internLayout: {
    E1: "p4",
    D4: "p1",
    B3: "p2",
    E3: "p3",
    C2: "p0",
    A4: "p5",
  },
  rooms: [
    { coord: "B1", id: "gallery", label: "Gallery", kind: "goal" },
    { coord: "E5", id: "workshop", label: "Workshop", kind: "goal" },
    { coord: "B5", id: "storage", label: "Storage", kind: "hazard" },
  ],
  main: {
    id: "main",
    label: "Audience · East",
    roleLabel: "Audience",
    entranceLabel: "East",
    group: "A",
    start: "F2",
    heading: "W",
    goalRoom: "gallery",
  },
  peers: [
    {
      id: "service-maker",
      label: "Maker · Service",
      roleLabel: "Maker",
      entranceLabel: "Service",
      group: "M",
      start: "F4",
      heading: "W",
      goalRoom: "workshop",
    },
    {
      id: "west-maker",
      label: "Maker · West",
      roleLabel: "Maker",
      entranceLabel: "West",
      group: "M",
      start: "A4",
      heading: "E",
      goalRoom: "workshop",
    },
  ],
};

interface Entrance {
  start: Coord;
  heading: Dir;
  label: string;
}

interface VenueDefinition {
  id: BoardId;
  title: string;
  subtitle: string;
  theme: VenueTheme;
  grid: Board["grid"];
  slots: readonly Coord[];
  signs: readonly (readonly [Group, Dir])[];
  opening: readonly number[];
  intern: readonly number[];
  rooms: readonly [Room, Room, Room];
  roles: readonly [string, string];
  entrances: readonly [Entrance, Entrance, Entrance];
}

function makeVenue(definition: VenueDefinition): Board {
  const {
    id, title, subtitle, theme, grid, slots, signs, opening, intern, rooms, roles, entrances,
  } = definition;
  const placards = signs.map(([group, dir], index) => ({ id: `p${index}`, group, dir }));
  const peerGroup = placards.find((sign) => sign.group !== "A")!.group;

  function place(order: readonly number[]): Layout {
    return Object.fromEntries(slots.map((slot, index) => [slot, placards[order[index]].id]));
  }

  function scenario(
    id: string,
    entrance: Entrance,
    group: Group,
    roleLabel: string,
    goalRoom: string,
  ): Scenario {
    return {
      id,
      label: `${roleLabel} · ${entrance.label}`,
      roleLabel,
      entranceLabel: entrance.label,
      group,
      start: entrance.start,
      heading: entrance.heading,
      goalRoom,
    };
  }

  return {
    id, title, subtitle, theme, grid, slots, placards, rooms,
    cols: 6,
    rows: 5,
    opening: place(opening),
    internLayout: place(intern),
    main: scenario("main", entrances[0], "A", roles[0], rooms[0].id),
    peers: [
      scenario("side", entrances[1], peerGroup, roles[1], rooms[1].id),
      scenario("service", entrances[2], peerGroup, roles[1], rooms[1].id),
    ],
  };
}

export const boards: Readonly<Record<BoardId, Board>> = {
  theater: theaterBoard,
  museum: museumBoard,
  airport: makeVenue({
    id: "airport", title: "The Airport", theme: "transit",
    subtitle: "Get arrivals to their gate before they follow the baggage signs.",
    grid: ["##.#..", "#++...", ".+..+#", "#.#.+.", "..###+"],
    slots: ["D2", "E2", "C3", "D3", "B4", "B5"],
    signs: [["A", "E"], ["A", "N"], ["A", "W"], ["S", "E"], ["S", "S"], ["S", "N"]],
    opening: [0, 2, 5, 4, 3, 1],
    intern: [0, 1, 5, 4, 3, 2],
    rooms: [
      { coord: "E1", id: "gate", label: "Gate 3", kind: "goal", prop: "gate" },
      { coord: "C1", id: "crew", label: "Crew", kind: "goal", prop: "desk" },
      { coord: "D4", id: "baggage", label: "Baggage", kind: "hazard", prop: "crate" },
    ],
    roles: ["Arrivals", "Staff"],
    entrances: [
      { start: "F4", heading: "W", label: "Arrivals" },
      { start: "A3", heading: "E", label: "Ramp" },
      { start: "F2", heading: "W", label: "Terminal" },
    ],
  }),
  furniture: makeVenue({
    id: "furniture", title: "Furniture Maze", theme: "retail",
    subtitle: "Break the showroom loop and find the checkout.",
    grid: ["#+.+#.", "..+...", "+....#", "#.++..", "....##"],
    slots: ["D2", "E2", "B3", "C3", "D3", "B4"],
    signs: [["A", "S"], ["A", "W"], ["A", "N"], ["S", "N"], ["S", "S"], ["S", "E"]],
    opening: [0, 1, 5, 4, 2, 3],
    intern: [3, 2, 5, 4, 1, 0],
    rooms: [
      { coord: "C5", id: "checkout", label: "Checkout", kind: "goal", prop: "desk" },
      { coord: "C1", id: "stockroom", label: "Stockroom", kind: "goal", prop: "shelf" },
      { coord: "F4", id: "flatpacks", label: "Flatpacks", kind: "hazard", prop: "crate" },
    ],
    roles: ["Aisle shopper", "Stocker"],
    entrances: [
      { start: "D5", heading: "N", label: "Showroom" },
      { start: "B5", heading: "N", label: "Loading" },
      { start: "F2", heading: "W", label: "Returns" },
    ],
  }),
  hospital: makeVenue({
    id: "hospital", title: "Hospital ER", theme: "clinical",
    subtitle: "Find a sign the arrivals can read from their corridor.",
    grid: ["....++", ".+...#", "..+#.#", "#.+...", "#.+..."],
    slots: ["C1", "D2", "E3", "D4", "D5", "F5"],
    signs: [["A", "E"], ["A", "W"], ["A", "N"], ["M", "W"], ["M", "E"], ["M", "N"]],
    opening: [4, 5, 1, 2, 0, 3],
    intern: [1, 5, 4, 2, 0, 3],
    rooms: [
      { coord: "A3", id: "triage", label: "Triage", kind: "goal", prop: "cot" },
      { coord: "B1", id: "medbay", label: "Med Bay", kind: "goal", prop: "desk" },
      { coord: "B4", id: "laundry", label: "Laundry", kind: "hazard", prop: "crate" },
    ],
    roles: ["Arrivals", "Medic"],
    entrances: [
      { start: "F4", heading: "W", label: "Walk-in" },
      { start: "E5", heading: "N", label: "Ambulance" },
      { start: "A2", heading: "E", label: "Staff Door" },
    ],
  }),
  convention: makeVenue({
    id: "convention", title: "Comic Expo", theme: "expo",
    subtitle: "Two equally close signs compete for attendees on the concourse.",
    grid: ["####..", "#..++#", ".+..+.", "...+.+", "....##"],
    slots: ["E1", "C2", "C3", "D3", "A4", "C4"],
    signs: [["A", "N"], ["A", "W"], ["A", "S"], ["S", "E"], ["S", "S"], ["S", "W"]],
    opening: [3, 2, 1, 0, 4, 5],
    intern: [3, 1, 2, 4, 0, 5],
    rooms: [
      { coord: "B2", id: "hall", label: "Hall A", kind: "goal", prop: "display" },
      { coord: "E4", id: "lounge", label: "Lounge", kind: "goal", prop: "seats" },
      { coord: "B5", id: "props", label: "Prop Room", kind: "hazard", prop: "crate" },
    ],
    roles: ["Attendee", "Speaker"],
    entrances: [
      { start: "D5", heading: "N", label: "Concourse" },
      { start: "F3", heading: "W", label: "West Hall" },
      { start: "A3", heading: "E", label: "Artist Alley" },
    ],
  }),
  subway: makeVenue({
    id: "subway", title: "Subway Hub", theme: "transit",
    subtitle: "The arrivals need the platform, even if the nearest arrow says otherwise.",
    grid: [".##..#", ".+..++", "......", "......", ".+.##."],
    slots: ["D2", "B3", "E3", "F3", "B4", "F4"],
    signs: [["A", "N"], ["A", "W"], ["A", "E"], ["M", "N"], ["M", "E"], ["M", "S"]],
    opening: [1, 2, 3, 4, 0, 5],
    intern: [0, 2, 3, 1, 4, 5],
    rooms: [
      { coord: "E1", id: "platform", label: "Platform", kind: "goal", prop: "track" },
      { coord: "C5", id: "control", label: "Control", kind: "goal", prop: "desk" },
      { coord: "C2", id: "lostfound", label: "Lost+Found", kind: "hazard", prop: "shelf" },
    ],
    roles: ["Arrivals", "Maintainer"],
    entrances: [
      { start: "F5", heading: "N", label: "Street" },
      { start: "A2", heading: "E", label: "Service" },
      { start: "A5", heading: "E", label: "Tunnel" },
    ],
  }),
  aquarium: makeVenue({
    id: "aquarium", title: "The Aquarium", theme: "marine",
    subtitle: "Keep the reef route clear of the pump room.",
    grid: ["..#.+.", ".+..+.", "......", ".++...", "......"],
    slots: ["D2", "C3", "E3", "D4", "B5", "E5"],
    signs: [["A", "S"], ["A", "E"], ["A", "W"], ["M", "W"], ["M", "N"], ["M", "E"]],
    opening: [0, 3, 2, 4, 5, 1],
    intern: [2, 3, 5, 4, 1, 0],
    rooms: [
      { coord: "C2", id: "reef", label: "Reef", kind: "goal", prop: "tank" },
      { coord: "B1", id: "feedprep", label: "Feed Prep", kind: "goal", prop: "crate" },
      { coord: "D1", id: "pumps", label: "Pumps", kind: "hazard", prop: "track" },
    ],
    roles: ["Aquarium guest", "Marine keeper"],
    entrances: [
      { start: "F1", heading: "W", label: "Lobby" },
      { start: "A4", heading: "E", label: "Delivery" },
      { start: "C5", heading: "N", label: "Quarantine" },
    ],
  }),
  library: makeVenue({
    id: "library", title: "The Library", theme: "quiet",
    subtitle: "Trace the aisle turns to stop sending readers in circles.",
    grid: [".#....", "+..+++", "+...+.", "#.+.+.", "##...."],
    slots: ["C1", "F1", "B2", "C2", "D5", "E5"],
    signs: [["A", "S"], ["A", "N"], ["A", "W"], ["S", "N"], ["S", "S"], ["S", "W"]],
    opening: [3, 2, 4, 0, 5, 1],
    intern: [0, 3, 1, 2, 5, 4],
    rooms: [
      { coord: "A1", id: "stacks", label: "Stacks", kind: "goal", prop: "shelf" },
      { coord: "E1", id: "desk", label: "Staff Desk", kind: "goal", prop: "desk" },
      { coord: "B3", id: "returns", label: "Returns", kind: "hazard", prop: "crate" },
    ],
    roles: ["Adult reader", "Staff"],
    entrances: [
      { start: "F5", heading: "N", label: "Reading Hall" },
      { start: "F4", heading: "W", label: "Annex" },
      { start: "F3", heading: "W", label: "Staff Door" },
    ],
  }),
  hotel: makeVenue({
    id: "hotel", title: "The Hotel", theme: "quiet",
    subtitle: "Guests check in at reception. Staff take the service route.",
    grid: [".+....", "+...#.", "+.+..+", "+.+..+", "##.#.."],
    slots: ["F1", "B2", "C2", "F2", "E3", "E4"],
    signs: [["A", "E"], ["A", "N"], ["A", "W"], ["S", "W"], ["S", "S"], ["S", "N"]],
    opening: [1, 0, 4, 3, 5, 2],
    intern: [4, 0, 1, 2, 5, 3],
    rooms: [
      { coord: "C1", id: "reception", label: "Check-in", kind: "goal", prop: "desk" },
      { coord: "B4", id: "service", label: "Service", kind: "goal", prop: "shelf" },
      { coord: "D3", id: "linen", label: "Linen", kind: "hazard", prop: "cot" },
    ],
    roles: ["Arriving guest", "Staff"],
    entrances: [
      { start: "F5", heading: "N", label: "Front Door" },
      { start: "A1", heading: "E", label: "Loading" },
      { start: "C5", heading: "N", label: "Kitchen" },
    ],
  }),
  stadium: makeVenue({
    id: "stadium", title: "The Stadium", theme: "sport",
    subtitle: "Spot the sign hidden on the other side of the stands.",
    grid: [".+....", "#..#.+", "......", ".+.+..", "#.+.#+"],
    slots: ["C1", "D1", "E1", "B3", "C4", "F4"],
    signs: [["A", "E"], ["A", "W"], ["A", "N"], ["S", "E"], ["S", "S"], ["S", "W"]],
    opening: [2, 1, 5, 0, 3, 4],
    intern: [1, 0, 5, 2, 3, 4],
    rooms: [
      { coord: "A1", id: "awayend", label: "Away End", kind: "goal", prop: "seats" },
      { coord: "E4", id: "kit", label: "Kit Room", kind: "goal", prop: "locker" },
      { coord: "B5", id: "mascot", label: "Mascot", kind: "hazard", prop: "display" },
    ],
    roles: ["Away fan", "Staff"],
    entrances: [
      { start: "A4", heading: "E", label: "Turnstiles" },
      { start: "D5", heading: "N", label: "Tunnel" },
      { start: "F1", heading: "W", label: "Press Box" },
    ],
  }),
  greenhouse: makeVenue({
    id: "greenhouse", title: "The Greenhouse", theme: "garden",
    subtitle: "The orchid path looks open until the visitor meets a wall.",
    grid: [".+.+..", ".+###.", "+...++", "+...+.", "##.#.."],
    slots: ["C1", "B3", "D3", "C4", "D4", "E5"],
    signs: [["A", "N"], ["A", "E"], ["A", "S"], ["S", "W"], ["S", "S"], ["S", "N"]],
    opening: [0, 1, 3, 2, 4, 5],
    intern: [1, 0, 3, 2, 4, 5],
    rooms: [
      { coord: "E1", id: "orchids", label: "Orchids", kind: "goal", prop: "plant" },
      { coord: "C3", id: "potting", label: "Potting", kind: "goal", prop: "bench" },
      { coord: "F2", id: "compost", label: "Compost", kind: "hazard", prop: "crate" },
    ],
    roles: ["Arborist", "Staff"],
    entrances: [
      { start: "A2", heading: "E", label: "Garden Gate" },
      { start: "F4", heading: "W", label: "Pot Yard" },
      { start: "F5", heading: "N", label: "Nursery" },
    ],
  }),
  ferry: makeVenue({
    id: "ferry", title: "The Ferry", theme: "marine",
    subtitle: "Stop arrivals from walking right back off the ferry.",
    grid: ["+.+...", "..++..", "..+.+.", "+#...#", "......"],
    slots: ["E1", "B2", "A3", "F3", "C4", "D5"],
    signs: [["A", "E"], ["A", "N"], ["A", "S"], ["S", "W"], ["S", "S"], ["S", "N"]],
    opening: [2, 0, 4, 1, 3, 5],
    intern: [1, 4, 0, 2, 3, 5],
    rooms: [
      { coord: "E4", id: "deck", label: "Deck", kind: "goal", prop: "bench" },
      { coord: "A2", id: "bridge", label: "Bridge", kind: "goal", prop: "desk" },
      { coord: "B1", id: "freight", label: "Freight", kind: "hazard", prop: "crate" },
    ],
    roles: ["Arrivals", "Sailor"],
    entrances: [
      { start: "C5", heading: "N", label: "Gangway" },
      { start: "F2", heading: "W", label: "Crew Ramp" },
      { start: "F1", heading: "W", label: "Bow" },
    ],
  }),
  campus: makeVenue({
    id: "campus", title: "Campus Open Day", theme: "expo",
    subtitle: "Get applicants to admissions while mentors still have a lab route.",
    grid: [".+....", "+..##.", ".++.##", "..+..#", "+..+##"],
    slots: ["D1", "E1", "C2", "A3", "B4", "D4"],
    signs: [["A", "N"], ["A", "E"], ["A", "S"], ["M", "E"], ["M", "N"], ["M", "W"]],
    opening: [1, 3, 2, 4, 0, 5],
    intern: [0, 3, 5, 1, 4, 2],
    rooms: [
      { coord: "D3", id: "admissions", label: "Admissions", kind: "goal", prop: "desk" },
      { coord: "F1", id: "lab", label: "Lab", kind: "goal", prop: "bench" },
      { coord: "E4", id: "boiler", label: "Boiler", kind: "hazard", prop: "locker" },
    ],
    roles: ["Applicant", "Mentor"],
    entrances: [
      { start: "B5", heading: "N", label: "Main Quad" },
      { start: "C5", heading: "N", label: "Student Union" },
      { start: "A1", heading: "E", label: "Staff Gate" },
    ],
  }),
};

export const boardOrder: readonly BoardId[] = [
  "theater", "museum", "airport", "furniture", "hospital", "convention", "subway",
  "aquarium", "library", "hotel", "stadium", "greenhouse", "ferry", "campus",
];

const dayMs = 24 * 60 * 60 * 1000;
export const DAILY_START = Date.UTC(2026, 11, 8);

export function utcDayKey(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function dailyBoardId(now: Date = new Date()): BoardId {
  const dayOffset = Math.max(0, Math.floor((now.getTime() - DAILY_START) / dayMs));
  return boardOrder[dayOffset % boardOrder.length];
}
