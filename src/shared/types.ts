export type BoardId =
  | "theater" | "museum" | "airport" | "furniture" | "hospital" | "convention"
  | "subway" | "aquarium" | "library" | "hotel" | "stadium" | "greenhouse"
  | "ferry" | "campus";
export type Dir = "N" | "E" | "S" | "W";
export type Group = "A" | "S" | "M";
export type Coord = string; // "A1".."F5" (col A-F = 0-5, row 1-5 = 0-4)

export type VenueTheme = "transit" | "retail" | "clinical" | "expo" | "marine" | "quiet" | "garden" | "sport";
export type RoomProp = "gate" | "desk" | "shelf" | "crate" | "cot" | "display" | "track" | "tank" | "plant" | "locker" | "seats" | "bench";

export interface Point {
  col: number;
  row: number;
}

export interface Placard {
  id: string;
  group: Group;
  dir: Dir;
}

export type Layout = Readonly<Record<Coord, string>>; // slot Coord -> Placard.id

export interface Room {
  coord: Coord;
  id: string;
  label: string;
  kind: "goal" | "hazard";
  prop?: RoomProp;
}

export interface Scenario {
  id: string;
  label: string;
  roleLabel: string;
  entranceLabel: string;
  group: Group;
  start: Coord;
  heading: Dir;
  goalRoom: string;
}

export interface Board {
  id: BoardId;
  title: string;
  subtitle: string;
  theme?: VenueTheme;
  cols: 6;
  rows: 5;
  grid: readonly string[]; // 5 rows x 6 chars: '#' wall, '+' junction, '.' walkable
  slots: readonly Coord[];
  placards: readonly Placard[];
  opening: Layout;
  internLayout: Layout;
  rooms: readonly Room[];
  main: Scenario;
  peers: readonly [Scenario, Scenario];
}

export type OutcomeReason =
  | "goal"
  | "wrong_room"
  | "wall"
  | "exit"
  | "no_sign"
  | "tied_signs"
  | "loop";

export interface DecisionEvent {
  junction: Coord;
  sightline: readonly Coord[];
  chosenSlot: Coord | null;
  chosenPlacardId: string | null;
  tiedSlots: readonly Coord[];
  blockedSlots: readonly Coord[];
  newHeading: Dir | null;
  distance: number | null;
}

export interface TraceStep {
  coord: Coord;
  heading: Dir;
  decision?: DecisionEvent;
}

export interface SimResult {
  passed: boolean;
  reason: OutcomeReason;
  message: string;
  roomHit?: string;
  steps: readonly TraceStep[];
  guiltyDecision: DecisionEvent | null;
}

export interface SavedLayout {
  id: string;
  board: BoardId;
  layout: Layout;
  swapsFromOpening: number;
  author: string | null; // null = Intern's Layout
}

export interface PeerChallenge {
  id: string;
  saved: SavedLayout;
  scenarioId: string;
  author: string | null; // null = Intern's example
}

export interface ChallengeValidation {
  valid: boolean;
  reason?:
    | "invalid_layout"
    | "unknown_scenario"
    | "main_failed"
    | "peer_passed"
    | "no_one_swap_fix";
  mainResult?: SimResult;
  peerResult?: SimResult;
  counterFixes: readonly Layout[];
}

export interface BoardAnalysis {
  totalLayouts: number;
  mainSolutionCount: number;
  parSwaps: number;
}
