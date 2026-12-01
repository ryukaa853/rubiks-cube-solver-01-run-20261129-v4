// rubiks-cube-solver-01-run-20261129-v4: a Kociemba two-phase solver, written from
// scratch in this session (December 2026) for the make.fun Rubik's Cube solver bounty.
//
// The algorithm is Herbert Kociemba's two-phase algorithm: phase 1 drives the cube
// into the subgroup <U, D, R2, F2, L2, B2> (correct corner/edge orientation, middle
// slice edges in the middle layer), phase 2 solves inside that subgroup. Search is
// iterative-deepening A* over Kociemba coordinates with pruning tables built by BFS.
// Deterministic: the search is bounded by a node count, never by the wall clock, so
// two runs write identical bytes.
//
// Coordinate data (the six face turns as cubie permutations) follows the standard
// cubejs 1.3.2 model (MIT) that the kit documents in its cube.mjs header; every line
// of code around it — coordinates, move tables, pruning tables, search — is written
// here, in this session, for this entry.

export const FACES = 'URFDLB';

// Corners URF UFL ULB UBR DFR DLF DBL DRB (0..7); edges UR UF UL UB DR DF DL DB
// FR FL BL BR (0..11). A cubie state is cp[8], co[8], ep[12], eo[12].
const C = (cp, co, ep, eo) => ({ cp, co, ep, eo });

// The six quarter-turn face moves as cubie permutations (cubejs's Cube.moves).
// Each entry: for corner/edge slot `to`, which cubie comes `from`, and the
// orientation added. Applying a face turn three times gives the inverse; twice
// gives the half turn.
const FACE_TURNS = [
  // U
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // R
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // F
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  // D
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // L
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // B
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

export function solvedCube() {
  return C([0, 1, 2, 3, 4, 5, 6, 7], [0, 0, 0, 0, 0, 0, 0, 0],
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
}

export function cloneCube(c) {
  return C(c.cp.slice(), c.co.slice(), c.ep.slice(), c.eo.slice());
}

/** Apply one face quarter-turn (0..5) to cube c, in place. */
export function applyFace(c, face) {
  const t = FACE_TURNS[face];
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let to = 0; to < 8; to++) { cp[to] = c.cp[t.cp[to]]; co[to] = (c.co[t.cp[to]] + t.co[to]) % 3; }
  for (let to = 0; to < 12; to++) { ep[to] = c.ep[t.ep[to]]; eo[to] = (c.eo[t.ep[to]] + t.eo[to]) % 2; }
  c.cp = cp; c.co = co; c.ep = ep; c.eo = eo;
  return c;
}

/** Apply move m (0..17: face*3 + power, power 0 quarter, 1 half, 2 inverse) in place. */
export function applyMove(c, m) {
  const face = (m / 3) | 0;
  const times = (m % 3) + 1;
  for (let k = 0; k < times; k++) applyFace(c, face);
  return c;
}

export function isSolved(c) {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}

export const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

/** Parse a 54-letter facelet string (Kociemba order U R F D L B) into a cube, or null. */
export function cubeFromFacelets(s) {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const f = (face, n) => 9 * FACES.indexOf(face) + n - 1;
  const CORNER_FACELET = [
    [f('U', 9), f('R', 1), f('F', 3)], [f('U', 7), f('F', 1), f('L', 3)],
    [f('U', 1), f('L', 1), f('B', 3)], [f('U', 3), f('B', 1), f('R', 3)],
    [f('D', 3), f('F', 9), f('R', 7)], [f('D', 1), f('L', 9), f('F', 7)],
    [f('D', 7), f('B', 9), f('L', 7)], [f('D', 9), f('R', 9), f('B', 7)],
  ];
  const EDGE_FACELET = [
    [f('U', 6), f('R', 2)], [f('U', 8), f('F', 2)], [f('U', 4), f('L', 2)], [f('U', 2), f('B', 2)],
    [f('D', 6), f('R', 8)], [f('D', 2), f('F', 8)], [f('D', 4), f('L', 8)], [f('D', 8), f('B', 8)],
    [f('F', 6), f('R', 4)], [f('F', 4), f('L', 6)], [f('B', 6), f('L', 4)], [f('B', 4), f('R', 6)],
  ];
  const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
  const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];
  const c = solvedCube();
  const seenC = new Set();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    c.cp[i] = j;
    c.co[i] = ori;
  }
  const seenE = new Set();
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]];
    const b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) {
      j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a);
      o = 1;
    }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    c.ep[i] = j;
    c.eo[i] = o;
  }
  return c;
}

// ------------------------------------------------------------------ combinatorics

const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
const CNK = (() => {
  const t = Array.from({ length: 13 }, () => new Array(13).fill(0));
  for (let n = 0; n <= 12; n++) { t[n][0] = 1; t[n][n] = 1; for (let k = 1; k < n; k++) t[n][k] = t[n - 1][k - 1] + t[n - 1][k]; }
  return t;
})();

/** Lehmer-code rank of a permutation p (array of distinct 0..n-1). */
function permRank(p) {
  let r = 0;
  const n = p.length;
  for (let i = 0; i < n; i++) {
    let smaller = 0;
    for (let j = i + 1; j < n; j++) if (p[j] < p[i]) smaller++;
    r += smaller * FACT[n - 1 - i];
  }
  return r;
}

/** Inverse of permRank: the permutation of 0..n-1 with Lehmer rank r. */
function permUnrank(r, n) {
  const pool = Array.from({ length: n }, (_, i) => i);
  const out = new Array(n);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const k = (r / f) | 0;
    r -= k * f;
    out[i] = pool.splice(k, 1)[0];
  }
  return out;
}

/**
 * Rank of "which slots hold the tracked items, and in which order": positions is
 * the sorted list of slot indices holding tracked items, order is the tracked item
 * in each of those slots (as values 0..k-1). Returns combRank * k! + permRank.
 * The combination rank is the standard lexicographic one: sum over the j-th
 * tracked slot (0-based) of C(slot, j+1).
 */
function subsetPermRank(positions, order) {
  let comb = 0;
  for (let j = 0; j < positions.length; j++) comb += CNK[positions[j]][j + 1];
  return comb * FACT[positions.length] + permRank(order);
}

/** Inverse of subsetPermRank: returns { positions, order } for index i, k items in n slots. */
function subsetPermUnrank(i, k, n) {
  const perm = permUnrank(i % FACT[k], k);
  let comb = (i / FACT[k]) | 0;
  const positions = new Array(k);
  let remaining = k;
  for (let slot = n - 1; slot >= 0 && remaining > 0; slot--) {
    const c = CNK[slot][remaining];
    if (comb >= c) { positions[remaining - 1] = slot; comb -= c; remaining--; }
  }
  return { positions, order: perm };
}

// ------------------------------------------------------------------ coordinates
//
// twist: corner orientation as a base-3 number over co[0..6] (2187).
// flip:  edge orientation as a base-2 number over eo[0..10] (2048).
// slice: the 4 middle-slice edges (FR FL BL BR = 8..11): their 4 slots among 12
//         (495) combined with their order in those slots (24) -> 11880.
// cornerPerm: the full corner permutation, Lehmer rank (40320).
// urToDf:  the 6 edges UR..DF (0..5) among the 8 UD slots (0..7): combination
//         rank (28) times their order's Lehmer rank (720), 20160 values; defined
//         only once phase 1 has put the middle edges in the middle layer.
// urToUl / ubToDf: edges 0..2 / 3..5 among all 12 slots, subset-perm rank (1320
//         each); tracked through phase 1 so urToDf can be rebuilt at phase 2.
// parity: corner permutation parity (0 even, 1 odd).

export function twistOf(c) {
  let v = 0;
  for (let i = 0; i <= 6; i++) v = 3 * v + c.co[i];
  return v;
}
export function flipOf(c) {
  let v = 0;
  for (let i = 0; i <= 10; i++) v = 2 * v + c.eo[i];
  return v;
}
export function sliceOf(c) {
  const positions = [];
  const order = [];
  for (let slot = 0; slot < 12; slot++) {
    if (c.ep[slot] >= 8) { positions.push(slot); order.push(c.ep[slot] - 8); }
  }
  return subsetPermRank(positions, order);
}
export function cornerPermOf(c) { return permRank(c.cp); }
export function parityOf(c) {
  let s = 0;
  for (let i = 7; i >= 1; i--) for (let j = i - 1; j >= 0; j--) if (c.cp[j] > c.cp[i]) s++;
  return s % 2;
}
function subsetPermOf(c, lo, hi) {
  const positions = [];
  const order = [];
  for (let slot = 0; slot < 12; slot++) {
    if (c.ep[slot] >= lo && c.ep[slot] <= hi) { positions.push(slot); order.push(c.ep[slot] - lo); }
  }
  return subsetPermRank(positions, order);
}
export function urToUlOf(c) { return subsetPermOf(c, 0, 2); }
export function ubToDfOf(c) { return subsetPermOf(c, 3, 5); }

/**
 * The phase-2 edge coordinate: the 6 edges UR..DF (0..5) among the 8 UD slots
 * (0..7) — combination rank (28) times the Lehmer rank of their order (720),
 * 20160 values. It is only meaningful once phase 1 has put the middle edges in
 * the middle layer, which is exactly when the 6 tracked edges all sit in UD
 * slots; under phase-2 moves they never leave those slots.
 */
export function urToDfOf(c) { return subsetPermOf(c, 0, 5); }
export function setUrToDf(c, v) {
  const { positions, order } = subsetPermUnrank(v, 6, 12);
  const rest = [6, 7, 8, 9, 10, 11];
  let r = 0;
  for (let slot = 0; slot < 12; slot++) {
    const k = positions.indexOf(slot);
    c.ep[slot] = k >= 0 ? order[k] : rest[r++];
  }
  return c;
}

/** Rebuild the phase-2 edge coordinate (20160) from the two 1320 coordinates. */
export function mergeUdPerm(urToUl, ubToDf) {
  const slots = new Array(12).fill(-1);
  const a = subsetPermUnrank(urToUl, 3, 12);
  const b = subsetPermUnrank(ubToDf, 3, 12);
  for (let j = 0; j < 3; j++) slots[a.positions[j]] = a.order[j];
  for (let j = 0; j < 3; j++) slots[b.positions[j]] = b.order[j] + 3;
  // After phase 1 the tracked edges sit exactly in UD slots 0..7.
  const positions = [];
  const order = [];
  for (let slot = 0; slot < 12; slot++) {
    if (slots[slot] >= 0 && slots[slot] <= 5) { positions.push(slot); order.push(slots[slot]); }
  }
  return subsetPermRank(positions, order);
}

// Setters: build a cube whose coordinate has the given index (other parts solved).
export function setTwist(c, v) {
  let parity = 0;
  for (let i = 6; i >= 0; i--) { c.co[i] = v % 3; v = (v / 3) | 0; parity += c.co[i]; }
  c.co[7] = (3 - (parity % 3)) % 3;
  return c;
}
export function setFlip(c, v) {
  let parity = 0;
  for (let i = 10; i >= 0; i--) { c.eo[i] = v % 2; v = (v / 2) | 0; parity += c.eo[i]; }
  c.eo[11] = (2 - (parity % 2)) % 2;
  return c;
}
export function setSlice(c, v) {
  const { positions, order } = subsetPermUnrank(v, 4, 12);
  const rest = [0, 1, 2, 3, 4, 5, 6, 7];
  let r = 0;
  for (let slot = 0; slot < 12; slot++) {
    const k = positions.indexOf(slot);
    c.ep[slot] = k >= 0 ? order[k] + 8 : rest[r++];
  }
  return c;
}
export function setCornerPerm(c, v) {
  c.cp = permUnrank(v, 8);
  return c;
}
export function setUrToUl(c, v) {
  const { positions, order } = subsetPermUnrank(v, 3, 12);
  const rest = [3, 4, 5, 6, 7, 8, 9, 10, 11];
  let r = 0;
  for (let slot = 0; slot < 12; slot++) {
    const k = positions.indexOf(slot);
    c.ep[slot] = k >= 0 ? order[k] : rest[r++];
  }
  return c;
}
export function setUbToDf(c, v) {
  const { positions, order } = subsetPermUnrank(v, 3, 12);
  const rest = [0, 1, 2, 6, 7, 8, 9, 10, 11];
  let r = 0;
  for (let slot = 0; slot < 12; slot++) {
    const k = positions.indexOf(slot);
    c.ep[slot] = k >= 0 ? order[k] + 3 : rest[r++];
  }
  return c;
}

// ------------------------------------------------------------------ move tables
//
// Each move table maps (coordinate, move 0..17) to the coordinate after the move,
// built by setting a cube to the coordinate and applying the move for real.

const N_TWIST = 2187;
const N_FLIP = 2048;
const N_SLICE = 11880;
const N_SLICE_POS = 495;
const N_SLICE_PERM = 24;
const N_CPERM = 40320;
const N_URTODF = 20160;
const N_URTOUL = 1320;
const N_UBTODF = 1320;

/** Phase 2's moves: U, U2, U', R2, F2, D, D2, D', L2, B2. */
const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
const MOVE2_INDEX = new Int8Array(18).fill(-1);
MOVES2.forEach((m, i) => { MOVE2_INDEX[m] = i; });
const IN_MOVES2 = new Uint8Array(18);
for (const m of MOVES2) IN_MOVES2[m] = 1;

/** Moves allowed after a move of face `last` (6 = start): never the same face twice, and opposite faces only in the order U D, R L, F B. */
function allowedNext(moves) {
  return Array.from({ length: 7 }, (_, last) => {
    const out = [];
    for (const m of moves) {
      const face = (m / 3) | 0;
      if (last === 6 || (face !== last && face !== last - 3)) out.push(m);
    }
    return out;
  });
}
const ALL_MOVES = Array.from({ length: 18 }, (_, m) => m);
const NEXT1 = allowedNext(ALL_MOVES);
const NEXT2 = allowedNext(MOVES2);

function buildMoveTable(size, set, get) {
  const table = new Int32Array(size * 18);
  for (let i = 0; i < size; i++) {
    // Reset the cube fully before setting the coordinate: set() only writes the
    // parts its coordinate owns, so start from solved every time.
    const c = solvedCube();
    set(c, i);
    for (let face = 0; face < 6; face++) {
      for (let k = 0; k < 3; k++) {
        applyFace(c, face);
        table[i * 18 + face * 3 + k] = get(c);
      }
      applyFace(c, face); // fourth quarter turn restores the face
    }
  }
  return table;
}

/** Set a cube's slice-edge order (slots 8..11) to permutation rank v. */
function setSlicePerm(c, v) {
  const p = permUnrank(v, 4);
  for (let slot = 0; slot < 8; slot++) c.ep[slot] = slot;
  for (let k = 0; k < 4; k++) c.ep[8 + k] = p[k] + 8;
  return c;
}

const T = {};

export function initTables() {
  if (T.ready) return T;
  T.twistMove = buildMoveTable(N_TWIST, setTwist, twistOf);
  T.flipMove = buildMoveTable(N_FLIP, setFlip, flipOf);
  T.sliceMove = buildMoveTable(N_SLICE, setSlice, sliceOf);
  T.cpermMove = buildMoveTable(N_CPERM, setCornerPerm, cornerPermOf);
  T.urToDfMove = buildMoveTable(N_URTODF, setUrToDf, urToDfOf);
  T.urToUlMove = buildMoveTable(N_URTOUL, setUrToUl, urToUlOf);
  T.ubToDfMove = buildMoveTable(N_UBTODF, setUbToDf, ubToDfOf);
  // Phase-2-only small table: slice permutation (24) under phase-2 moves.
  T.slicePermMove = new Int32Array(N_SLICE_PERM * 10);
  for (let i = 0; i < N_SLICE_PERM; i++) {
    const cube = setSlicePerm(solvedCube(), i);
    for (let mi = 0; mi < 10; mi++) {
      const probe = cloneCube(cube);
      applyMove(probe, MOVES2[mi]);
      T.slicePermMove[i * 10 + mi] = sliceOf(probe) % N_SLICE_PERM;
    }
  }

  // Pruning tables by queue BFS from the solved projection. Note the solved
  // index is not 0 for the phase-1 tables: the solved slice position (middle
  // edges in slots 8..11) has combination rank 494, so BFS starts at 494.
  const bfs = (size, moves, next, start = 0) => {
    const table = new Uint8Array(size).fill(255);
    table[start] = 0;
    const queue = new Int32Array(size);
    let head = 0, tail = 0;
    queue[tail++] = start;
    while (head < tail) {
      const cur = queue[head++];
      const d = table[cur];
      for (let k = 0; k < moves.length; k++) {
        const j = next(cur, moves[k]);
        if (table[j] === 255) { table[j] = d + 1; queue[tail++] = j; }
      }
    }
    return table;
  };
  // Phase 1: (twist, slicePos) and (flip, slicePos); solved slicePos is 494.
  T.p1TwistSlice = bfs(N_TWIST * N_SLICE_POS, ALL_MOVES, (i, m) => {
    const slicePos = i % N_SLICE_POS;
    const twist = (i / N_SLICE_POS) | 0;
    return T.twistMove[twist * 18 + m] * N_SLICE_POS + ((T.sliceMove[slicePos * N_SLICE_PERM * 18 + m] / N_SLICE_PERM) | 0);
  }, N_SLICE_POS - 1);
  T.p1FlipSlice = bfs(N_FLIP * N_SLICE_POS, ALL_MOVES, (i, m) => {
    const slicePos = i % N_SLICE_POS;
    const flip = (i / N_SLICE_POS) | 0;
    return T.flipMove[flip * 18 + m] * N_SLICE_POS + ((T.sliceMove[slicePos * N_SLICE_PERM * 18 + m] / N_SLICE_PERM) | 0);
  }, N_SLICE_POS - 1);
  // Phase 1, third pairwise table: (twist, flip). dist1 takes the max of the
  // three pairwise projections, which prunes strictly more than any two.
  // Specialized tight BFS loop (4.48M states x 18 moves) to keep init fast.
  {
    const size = N_TWIST * N_FLIP;
    const table = new Uint8Array(size).fill(255);
    table[0] = 0;
    const queue = new Int32Array(size);
    let head = 0, tail = 0;
    queue[tail++] = 0;
    while (head < tail) {
      const cur = queue[head++];
      const d = table[cur];
      const flip = cur % N_FLIP;
      const twist = (cur / N_FLIP) | 0;
      const tBase = twist * 18;
      const fBase = flip * 18;
      for (let m = 0; m < 18; m++) {
        const j = T.twistMove[tBase + m] * N_FLIP + T.flipMove[fBase + m];
        if (table[j] === 255) { table[j] = d + 1; queue[tail++] = j; }
      }
    }
    T.p1TwistFlip = table;
  }
  const p2nextCorner = (i, m) => {
    const parity = i % 2;
    const slicePerm = ((i / 2) | 0) % N_SLICE_PERM;
    const cperm = ((i / 2 / N_SLICE_PERM) | 0);
    const mi = MOVE2_INDEX[m];
    const parity2 = parity ^ (m % 3 === 1 ? 0 : 1);
    return (T.cpermMove[cperm * 18 + m] * N_SLICE_PERM + T.slicePermMove[slicePerm * 10 + mi]) * 2 + parity2;
  };
  const p2nextEdge = (i, m) => {
    const parity = i % 2;
    const slicePerm = ((i / 2) | 0) % N_SLICE_PERM;
    const urToDf = ((i / 2 / N_SLICE_PERM) | 0);
    const mi = MOVE2_INDEX[m];
    const parity2 = parity ^ (m % 3 === 1 ? 0 : 1);
    return (T.urToDfMove[urToDf * 18 + m] * N_SLICE_PERM + T.slicePermMove[slicePerm * 10 + mi]) * 2 + parity2;
  };
  T.p2Corner = bfs(N_CPERM * N_SLICE_PERM * 2, MOVES2, p2nextCorner);
  T.p2Edge = bfs(N_URTODF * N_SLICE_PERM * 2, MOVES2, p2nextEdge);
  T.ready = true;
  return T;
}

// ------------------------------------------------------------------ the search

/**
 * Solve one cube. Returns { moves: number[] | null, nodes } — the shortest
 * solution found within `maxLength` moves and `nodes` search nodes. The node
 * budget is the only limit: no wall clock is read anywhere, so the result is
 * identical on every run.
 */
export function solveCube(cube, { maxLength = 22, nodes = Infinity } = {}) {
  const t = initTables();
  const flip0 = flipOf(cube);
  const twist0 = twistOf(cube);
  const slice0 = (sliceOf(cube) / N_SLICE_PERM) | 0;
  const sliceFull0 = sliceOf(cube);
  const cperm0 = cornerPermOf(cube);
  const urToUl0 = urToUlOf(cube);
  const ubToDf0 = ubToDfOf(cube);
  const parity0 = parityOf(cube);

  const path = new Int8Array(64);
  let best = null;
  let bestLen = maxLength + 1;
  let spent = 0;
  let stop = false;

  // The max of the three pairwise phase-1 projections, with early exit: once a
  // table already exceeds `limit`, the max does too, so the rest need not load
  // (the 4.5M-entry twist/flip table is the cache-hostile one). Callers only
  // ever compare the result to `limit` (prune) or to 0, so the early return is
  // exact for those comparisons.
  const dist1 = (flip, twist, slicePos, limit) => {
    let d = t.p1FlipSlice[flip * N_SLICE_POS + slicePos];
    if (d > limit) return d;
    const d2 = t.p1TwistSlice[twist * N_SLICE_POS + slicePos];
    if (d2 > d) d = d2;
    if (d > limit) return d;
    const d3 = t.p1TwistFlip[twist * N_FLIP + flip];
    if (d3 > d) d = d3;
    return d;
  };
  const dist2 = (cperm, urToDf, slicePerm, parity) =>
    Math.max(
      t.p2Corner[(cperm * N_SLICE_PERM + slicePerm) * 2 + parity],
      t.p2Edge[(urToDf * N_SLICE_PERM + slicePerm) * 2 + parity],
    );

  function phase2(depth, togo, cperm, urToDf, slicePerm, parity, lastFace) {
    if (++spent > nodes) { stop = true; return false; }
    if (togo === 0) return dist2(cperm, urToDf, slicePerm, parity) === 0;
    if (dist2(cperm, urToDf, slicePerm, parity) > togo) return false;
    const next = NEXT2[lastFace];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      const mi = MOVE2_INDEX[m];
      path[depth] = m;
      if (phase2(depth + 1, togo - 1,
        t.cpermMove[cperm * 18 + m],
        t.urToDfMove[urToDf * 18 + m],
        t.slicePermMove[slicePerm * 10 + mi],
        parity ^ (m % 3 === 1 ? 0 : 1),
        (m / 3) | 0)) return true;
      if (stop) return false;
    }
    return false;
  }

  function startPhase2(d1) {
    let cperm = cperm0;
    let slice = sliceFull0; // full 11880 coordinate: its % 24 is the true slice permutation
    let parity = parity0;
    let urToUl = urToUl0;
    let ubToDf = ubToDf0;
    for (let i = 0; i < d1; i++) {
      const m = path[i];
      cperm = t.cpermMove[cperm * 18 + m];
      slice = t.sliceMove[slice * 18 + m];
      parity ^= (m % 3 === 1 ? 0 : 1);
      urToUl = t.urToUlMove[urToUl * 18 + m];
      ubToDf = t.ubToDfMove[ubToDf * 18 + m];
    }
    const udPerm = mergeUdPerm(urToUl, ubToDf);
    const lastFace = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
    const d2min = dist2(cperm, udPerm, slice % N_SLICE_PERM, parity);
    for (let d2 = d2min; d1 + d2 < bestLen; d2++) {
      if (phase2(d1, d2, cperm, udPerm, slice % N_SLICE_PERM, parity, lastFace)) {
        best = Array.from(path.subarray(0, d1 + d2));
        bestLen = d1 + d2;
        return;
      }
      if (stop) return;
    }
  }

  function phase1(depth, togo, flip, twist, slicePos, lastFace) {
    if (++spent > nodes) { stop = true; return; }
    if (togo === 0) {
      if (dist1(flip, twist, slicePos, 0) === 0 && (depth === 0 || !IN_MOVES2[path[depth - 1]])) startPhase2(depth);
      return;
    }
    if (dist1(flip, twist, slicePos, togo) > togo) return;
    const next = NEXT1[lastFace];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      phase1(depth + 1, togo - 1,
        t.flipMove[flip * 18 + m],
        t.twistMove[twist * 18 + m],
        (t.sliceMove[slicePos * N_SLICE_PERM * 18 + m] / N_SLICE_PERM) | 0,
        (m / 3) | 0);
      if (stop) return;
    }
  }

  for (let d1 = 0; d1 < bestLen && !stop; d1++) phase1(0, d1, flip0, twist0, slice0, 6);
  return { moves: best, nodes: Math.min(spent, nodes) };
}

// ------------------------------------------------------------------ targeted search
//
// solveTargeted(cube, total): look for a solution of exactly `total` moves, split
// by split (d1 phase-1 moves, d2 = total - d1 phase-2 moves). Unlike solveCube,
// which enumerates phase-1 depths in order and tries every phase-2 depth below
// the best, this spends every node on the one total that matters: each phase-1
// solution of length d1 is tested with a phase-2 search of exactly d2 moves.
// Splits are tried nearest first to the typical phase-1 depth (11), so the
// cheapest splits are not buried behind unlikely ones.

export function solveTargeted(cube, total, { nodes = Infinity, center = 11, splitList = null } = {}) {
  const t = initTables();
  const flip0 = flipOf(cube);
  const twist0 = twistOf(cube);
  const slice0 = (sliceOf(cube) / N_SLICE_PERM) | 0;
  const sliceFull0 = sliceOf(cube);
  const cperm0 = cornerPermOf(cube);
  const urToUl0 = urToUlOf(cube);
  const ubToDf0 = ubToDfOf(cube);
  const parity0 = parityOf(cube);

  const path = new Int8Array(64);
  let spent = 0;
  let stop = false;
  let found = null;

  // The max of the three pairwise phase-1 projections, with early exit: once a
  // table already exceeds `limit`, the max does too, so the rest need not load
  // (the 4.5M-entry twist/flip table is the cache-hostile one). Callers only
  // ever compare the result to `limit` (prune) or to 0, so the early return is
  // exact for those comparisons.
  const dist1 = (flip, twist, slicePos, limit) => {
    let d = t.p1FlipSlice[flip * N_SLICE_POS + slicePos];
    if (d > limit) return d;
    const d2 = t.p1TwistSlice[twist * N_SLICE_POS + slicePos];
    if (d2 > d) d = d2;
    if (d > limit) return d;
    const d3 = t.p1TwistFlip[twist * N_FLIP + flip];
    if (d3 > d) d = d3;
    return d;
  };
  const dist2 = (cperm, urToDf, slicePerm, parity) =>
    Math.max(
      t.p2Corner[(cperm * N_SLICE_PERM + slicePerm) * 2 + parity],
      t.p2Edge[(urToDf * N_SLICE_PERM + slicePerm) * 2 + parity],
    );

  function phase2exact(depth, togo, cperm, urToDf, slicePerm, parity, lastFace) {
    if (++spent > nodes) { stop = true; return false; }
    if (togo === 0) return dist2(cperm, urToDf, slicePerm, parity) === 0;
    if (dist2(cperm, urToDf, slicePerm, parity) > togo) return false;
    const next = NEXT2[lastFace];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      const mi = MOVE2_INDEX[m];
      path[depth] = m;
      if (phase2exact(depth + 1, togo - 1,
        t.cpermMove[cperm * 18 + m],
        t.urToDfMove[urToDf * 18 + m],
        t.slicePermMove[slicePerm * 10 + mi],
        parity ^ (m % 3 === 1 ? 0 : 1),
        (m / 3) | 0)) return true;
      if (stop) return false;
    }
    return false;
  }

  function tryPhase2(d1, d2) {
    let cperm = cperm0;
    let slice = sliceFull0;
    let parity = parity0;
    let urToUl = urToUl0;
    let ubToDf = ubToDf0;
    for (let i = 0; i < d1; i++) {
      const m = path[i];
      cperm = t.cpermMove[cperm * 18 + m];
      slice = t.sliceMove[slice * 18 + m];
      parity ^= (m % 3 === 1 ? 0 : 1);
      urToUl = t.urToUlMove[urToUl * 18 + m];
      ubToDf = t.ubToDfMove[ubToDf * 18 + m];
    }
    if (dist2(cperm, mergeUdPerm(urToUl, ubToDf), slice % N_SLICE_PERM, parity) > d2) return false;
    const lastFace = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
    return phase2exact(d1, d2, cperm, mergeUdPerm(urToUl, ubToDf), slice % N_SLICE_PERM, parity, lastFace);
  }

  function phase1exact(depth, togo, flip, twist, slicePos, lastFace) {
    if (++spent > nodes) { stop = true; return; }
    if (found) return;
    if (togo === 0) {
      if (dist1(flip, twist, slicePos, 0) === 0 && (depth === 0 || !IN_MOVES2[path[depth - 1]])) {
        if (tryPhase2(depth, total - depth)) found = Array.from(path.subarray(0, total));
      }
      return;
    }
    if (dist1(flip, twist, slicePos, togo) > togo) return;
    const next = NEXT1[lastFace];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      phase1exact(depth + 1, togo - 1,
        t.flipMove[flip * 18 + m],
        t.twistMove[twist * 18 + m],
        (t.sliceMove[slicePos * N_SLICE_PERM * 18 + m] / N_SLICE_PERM) | 0,
        (m / 3) | 0);
      if (stop || found) return;
    }
  }

  const d1lo = Math.max(0, total - 12);
  const d1hi = Math.min(total - 4, 16);
  const splits = splitList ?? (() => {
    const list = [];
    for (let d = 0; d <= Math.max(center - d1lo, d1hi - center); d++) {
      if (center - d >= d1lo) list.push(center - d);
      if (center + d <= d1hi && d !== 0) list.push(center + d);
    }
    return list;
  })();
  for (const d1 of splits) {
    if (found || stop) break;
    phase1exact(0, d1, flip0, twist0, slice0, 6);
  }
  return { moves: found, nodes: Math.min(spent, nodes) };
}
