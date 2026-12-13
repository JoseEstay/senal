// Generación del laberinto, geometría y utilidades de grilla.
import * as THREE from 'three';
import { CONFIG } from './config.js';

// --- RNG determinista (mulberry32) ---
export function makeRng(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Laberinto por backtracking recursivo.
 * grid[z][x] === 1 -> muro, 0 -> pasillo. El borde siempre es muro.
 */
export function generateMaze(size, rng) {
  const grid = [];
  for (let z = 0; z < size; z++) grid.push(new Array(size).fill(1));

  const stack = [[1, 1]];
  grid[1][1] = 0;
  const dirs = [[0, -2], [2, 0], [0, 2], [-2, 0]];

  while (stack.length) {
    const [cx, cz] = stack[stack.length - 1];
    const options = [];
    for (const [dx, dz] of dirs) {
      const nx = cx + dx, nz = cz + dz;
      if (nx > 0 && nz > 0 && nx < size - 1 && nz < size - 1 && grid[nz][nx] === 1) {
        options.push([nx, nz, cx + dx / 2, cz + dz / 2]);
      }
    }
    if (!options.length) { stack.pop(); continue; }
    const [nx, nz, wx, wz] = options[Math.floor(rng() * options.length)];
    grid[wz][wx] = 0;
    grid[nz][nx] = 0;
    stack.push([nx, nz]);
  }

  // Abrimos algunos muros extra: los bucles evitan callejones frustrantes
  // y le dan al enemigo rutas alternativas para aparecer por detrás.
  const extra = Math.floor(size * 1.2);
  for (let i = 0; i < extra; i++) {
    const x = 1 + Math.floor(rng() * (size - 2));
    const z = 1 + Math.floor(rng() * (size - 2));
    if (grid[z][x] !== 1) continue;
    const horiz = grid[z][x - 1] === 0 && grid[z][x + 1] === 0;
    const vert = grid[z - 1] && grid[z + 1] && grid[z - 1][x] === 0 && grid[z + 1][x] === 0;
    if (horiz || vert) grid[z][x] = 0;
  }

  return grid;
}

/**
 * Cueva por autómatas celulares (regla 4-5) + conservación de la región mayor.
 *
 * Da cámaras abiertas e irregulares en vez de pasillos de una celda. Usa el
 * RNG con semilla, no Math.random, para que el mapa siga siendo reproducible.
 */
export function generateCave(size, rng, opts = {}) {
  const relleno = opts.relleno ?? CONFIG.CAVE_FILL;
  const pasadas = opts.pasadas ?? CONFIG.CAVE_ITERS;

  let grid = [];
  for (let z = 0; z < size; z++) {
    const row = new Array(size);
    for (let x = 0; x < size; x++) {
      // El borde siempre es roca
      row[x] = (x === 0 || z === 0 || x === size - 1 || z === size - 1)
        ? 1 : (rng() < relleno ? 1 : 0);
    }
    grid.push(row);
  }

  for (let i = 0; i < pasadas; i++) {
    const next = grid.map((r) => r.slice());
    for (let z = 1; z < size - 1; z++) {
      for (let x = 1; x < size - 1; x++) {
        let muros = 0;
        for (let dz = -1; dz <= 1; dz++) {
          for (let dx = -1; dx <= 1; dx++) {
            // Fuera de la grilla cuenta como muro: cierra los bordes
            muros += isWall(grid, x + dx, z + dz) ? 1 : 0;
          }
        }
        next[z][x] = (grid[z][x] === 1 && muros >= 4) || muros >= 5 ? 1 : 0;
      }
    }
    grid = next;
  }

  return conservarRegionMayor(grid);
}

/**
 * Rellena todas las cavidades menos la más grande.
 * Es lo que garantiza que no haya un fusible encerrado en una sala aislada,
 * y a diferencia de un paseo aleatorio no puede quedarse colgado.
 */
export function conservarRegionMayor(grid) {
  const size = grid.length;
  const visto = grid.map((r) => r.map(() => false));
  let mejor = null;

  for (let z = 1; z < size - 1; z++) {
    for (let x = 1; x < size - 1; x++) {
      if (grid[z][x] !== 0 || visto[z][x]) continue;
      const region = [];
      const cola = [[x, z]];
      visto[z][x] = true;
      let head = 0;
      while (head < cola.length) {
        const [cx, cz] = cola[head++];
        region.push([cx, cz]);
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = cx + dx, nz = cz + dz;
          if (nx < 0 || nz < 0 || nx >= size || nz >= size) continue;
          if (grid[nz][nx] !== 0 || visto[nz][nx]) continue;
          visto[nz][nx] = true;
          cola.push([nx, nz]);
        }
      }
      if (!mejor || region.length > mejor.length) mejor = region;
    }
  }

  const out = grid.map((r) => r.map(() => 1));
  if (mejor) for (const [x, z] of mejor) out[z][x] = 0;
  return out;
}

// Tipos de celda. El grid sigue siendo 0 = libre, 1 = roca; esto es la capa
// de "qué es cada sitio", para el aspecto, el sonido y el diseño.
export const ZONA = { ROCA: 0, TUNEL: 1, SALA: 2, CUARTO: 3 };
export const SUP = { SECO: 0, AGUA: 1, METAL: 2 };

/** Multiplicador de ruido por superficie: correr sobre metal te delata lejísimos. */
export const RUIDO_SUP = [1.0, 1.35, 1.7];

/**
 * Nivel por zonas conectadas con bucles.
 *
 * Coloca salas, cuartos y túneles, los une con un árbol de recubrimiento
 * mínimo y luego AÑADE aristas extra. Esas aristas extra son los bucles:
 * sin ellas cada sala sería un callejón y quedarte acorralado sería cuestión
 * de mala suerte, no de mala decisión.
 */
export function generateZonas(size, rng) {
  const grid = [], zona = [], sup = [];
  for (let z = 0; z < size; z++) {
    grid.push(new Array(size).fill(1));
    zona.push(new Array(size).fill(ZONA.ROCA));
    sup.push(new Array(size).fill(SUP.SECO));
  }

  const salas = [];
  const cabe = (x0, z0, w, h, pad = 2) => {
    if (x0 - pad < 1 || z0 - pad < 1 || x0 + w + pad > size - 1 || z0 + h + pad > size - 1) return false;
    return salas.every((s) => x0 + w + pad <= s.x || s.x + s.w + pad <= x0 ||
                              z0 + h + pad <= s.z || s.z + s.h + pad <= z0);
  };
  const colocar = (tipo, minW, maxW, intentos) => {
    for (let i = 0; i < intentos; i++) {
      const w = minW + Math.floor(rng() * (maxW - minW + 1));
      const h = minW + Math.floor(rng() * (maxW - minW + 1));
      const x = 1 + Math.floor(rng() * (size - w - 2));
      const z = 1 + Math.floor(rng() * (size - h - 2));
      if (!cabe(x, z, w, h)) continue;
      salas.push({ x, z, w, h, tipo, cx: x + (w >> 1), cz: z + (h >> 1) });
      return true;
    }
    return false;
  };

  // El número de zonas escala con el mapa: si no, al agrandarlo solo creces
  // en roca y túneles largos y vacíos.
  const nSalas = Math.max(2, Math.min(6, Math.round(size / 8)));
  const nCuartos = Math.max(4, Math.min(12, Math.round(size / 3.4)));
  // Salas grandes: las arenas donde puedes rodear a la entidad
  for (let i = 0; i < nSalas; i++) colocar(ZONA.SALA, 5, 8, 80);
  // Cuartos laterales: refugio y ratonera a la vez
  for (let i = 0; i < nCuartos; i++) colocar(ZONA.CUARTO, 2, 3, 80);

  for (const s of salas) {
    for (let z = s.z; z < s.z + s.h; z++) {
      for (let x = s.x; x < s.x + s.w; x++) { grid[z][x] = 0; zona[z][x] = s.tipo; }
    }
  }

  // --- Grafo: árbol mínimo + aristas extra (los bucles) ---
  const dist = (a, b) => Math.abs(a.cx - b.cx) + Math.abs(a.cz - b.cz);
  const dentro = [0], fuera = salas.map((_, i) => i).slice(1);
  const aristas = [];
  while (fuera.length) {
    let mejor = null;
    for (const a of dentro) {
      for (const b of fuera) {
        const d = dist(salas[a], salas[b]);
        if (!mejor || d < mejor.d) mejor = { a, b, d };
      }
    }
    aristas.push([mejor.a, mejor.b]);
    dentro.push(mejor.b);
    fuera.splice(fuera.indexOf(mejor.b), 1);
  }
  // Aristas extra entre pares cercanos que aún no estén unidos
  const yaUnidos = new Set(aristas.map(([a, b]) => `${Math.min(a, b)}-${Math.max(a, b)}`));
  const candidatas = [];
  for (let a = 0; a < salas.length; a++) {
    for (let b = a + 1; b < salas.length; b++) {
      if (yaUnidos.has(`${a}-${b}`)) continue;
      candidatas.push({ a, b, d: dist(salas[a], salas[b]) });
    }
  }
  candidatas.sort((p, q) => p.d - q.d);
  const extra = Math.max(2, Math.round(salas.length * 0.55));
  for (let i = 0; i < Math.min(extra, candidatas.length); i++) {
    aristas.push([candidatas[i].a, candidatas[i].b]);
  }

  // --- Túneles en L ---
  const cavar = (x, z, tipo) => {
    if (x < 1 || z < 1 || x >= size - 1 || z >= size - 1) return;
    grid[z][x] = 0;
    if (zona[z][x] === ZONA.ROCA) zona[z][x] = tipo;
  };
  for (const [ia, ib] of aristas) {
    const A = salas[ia], B = salas[ib];
    const primeroEnX = rng() < 0.5;
    const ancho = rng() < 0.25 ? 1 : 0;   // algún tramo de dos celdas
    const tramoX = (xa, xb, zz) => {
      for (let x = Math.min(xa, xb); x <= Math.max(xa, xb); x++) {
        cavar(x, zz, ZONA.TUNEL);
        if (ancho) cavar(x, zz + 1, ZONA.TUNEL);
      }
    };
    const tramoZ = (za, zb, xx) => {
      for (let z = Math.min(za, zb); z <= Math.max(za, zb); z++) {
        cavar(xx, z, ZONA.TUNEL);
        if (ancho) cavar(xx + 1, z, ZONA.TUNEL);
      }
    };
    if (primeroEnX) { tramoX(A.cx, B.cx, A.cz); tramoZ(A.cz, B.cz, B.cx); }
    else { tramoZ(A.cz, B.cz, A.cx); tramoX(A.cx, B.cx, B.cz); }
  }

  // --- Pilares en las salas: rompen la línea de visión ---
  // Ocupan celda entera, así que entran en las colisiones sin código extra.
  for (const s of salas) {
    if (s.tipo !== ZONA.SALA) continue;
    for (let z = s.z + 1; z < s.z + s.h - 1; z++) {
      for (let x = s.x + 1; x < s.x + s.w - 1; x++) {
        if ((x - s.x) % 2 === 0 && (z - s.z) % 2 === 0 && rng() < 0.62) {
          grid[z][x] = 1; zona[z][x] = ZONA.ROCA;
        }
      }
    }
  }

  // --- Superficies ---
  // Una sala entera encharcada, y algunos túneles con pasarela metálica.
  const encharcada = salas.filter((s) => s.tipo === ZONA.SALA)[salas.length > 1 ? 1 : 0];
  for (let z = 0; z < size; z++) {
    for (let x = 0; x < size; x++) {
      if (grid[z][x] !== 0) continue;
      if (encharcada && x >= encharcada.x && x < encharcada.x + encharcada.w &&
          z >= encharcada.z && z < encharcada.z + encharcada.h) {
        sup[z][x] = SUP.AGUA;
      } else if (zona[z][x] === ZONA.TUNEL && fbm(x * 0.33, 0, z * 0.33, 4242) > 0.56) {
        sup[z][x] = SUP.METAL;
      }
    }
  }

  // Los pilares pueden haber aislado algo: nos quedamos con lo conectado
  const limpio = conservarRegionMayor(grid);
  for (let z = 0; z < size; z++) {
    for (let x = 0; x < size; x++) if (limpio[z][x] === 1) { zona[z][x] = ZONA.ROCA; sup[z][x] = SUP.SECO; }
  }
  return { grid: limpio, zona, sup, salas };
}

/** Celda libre más cercana a una esquina: ahí despierta el jugador. */
export function findStartCell(grid) {
  const size = grid.length;
  let best = null, bestD = Infinity;
  for (let z = 1; z < size - 1; z++) {
    for (let x = 1; x < size - 1; x++) {
      if (grid[z][x] !== 0) continue;
      const d = x + z;
      if (d < bestD) { bestD = d; best = { x, z }; }
    }
  }
  return best || { x: 1, z: 1 };
}

export function isWall(grid, cx, cz) {
  if (cz < 0 || cz >= grid.length || cx < 0 || cx >= grid.length) return true;
  return grid[cz][cx] === 1;
}

export function cellToWorld(cx, cz) {
  const half = (CONFIG.GRID * CONFIG.CELL) / 2;
  return { x: cx * CONFIG.CELL - half + CONFIG.CELL / 2, z: cz * CONFIG.CELL - half + CONFIG.CELL / 2 };
}

export function worldToCell(x, z) {
  const half = (CONFIG.GRID * CONFIG.CELL) / 2;
  return {
    cx: Math.floor((x + half) / CONFIG.CELL),
    cz: Math.floor((z + half) / CONFIG.CELL),
  };
}

/** Distancias BFS desde una celda a todas las demás. -1 = inalcanzable. */
export function bfsDistances(grid, startX, startZ) {
  const size = grid.length;
  const dist = [];
  for (let z = 0; z < size; z++) dist.push(new Array(size).fill(-1));
  if (isWall(grid, startX, startZ)) return dist;
  dist[startZ][startX] = 0;
  const queue = [[startX, startZ]];
  let head = 0;
  while (head < queue.length) {
    const [x, z] = queue[head++];
    const d = dist[z][x];
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, nz = z + dz;
      if (isWall(grid, nx, nz) || dist[nz][nx] !== -1) continue;
      dist[nz][nx] = d + 1;
      queue.push([nx, nz]);
    }
  }
  return dist;
}

/** Camino más corto entre dos celdas como lista de [x,z]. Vacío si no hay ruta. */
export function findPath(grid, fromX, fromZ, toX, toZ) {
  if (isWall(grid, fromX, fromZ) || isWall(grid, toX, toZ)) return [];
  const dist = bfsDistances(grid, toX, toZ);
  if (dist[fromZ][fromX] === -1) return [];
  const path = [];
  let x = fromX, z = fromZ;
  let guard = 0;
  while (!(x === toX && z === toZ) && guard++ < 10000) {
    let best = null, bestD = dist[z][x];
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, nz = z + dz;
      if (isWall(grid, nx, nz)) continue;
      const d = dist[nz][nx];
      if (d !== -1 && d < bestD) { bestD = d; best = [nx, nz]; }
    }
    if (!best) break;
    x = best[0]; z = best[1];
    path.push([x, z]);
  }
  return path;
}

/** ¿Hay línea de visión directa entre dos puntos del mundo? (DDA sobre la grilla) */
export function hasLineOfSight(grid, ax, az, bx, bz) {
  const steps = Math.ceil(Math.hypot(bx - ax, bz - az) / (CONFIG.CELL * 0.25));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const { cx, cz } = worldToCell(ax + (bx - ax) * t, az + (bz - az) * t);
    if (isWall(grid, cx, cz)) return false;
  }
  return true;
}

/**
 * Celdas libres ordenadas por lejanía al inicio, priorizando callejones sin salida.
 * `excluir` es un Set de claves "x,z" que no se pueden usar (salida, spawn del enemigo...).
 */
export function pickFusePositions(grid, startX, startZ, count, rng, excluir = new Set()) {
  const dist = bfsDistances(grid, startX, startZ);
  const candidates = [];
  for (let z = 1; z < grid.length - 1; z++) {
    for (let x = 1; x < grid.length - 1; x++) {
      if (grid[z][x] !== 0 || dist[z][x] < 6) continue;
      if (excluir.has(`${x},${z}`)) continue;
      let exits = 0;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (!isWall(grid, x + dx, z + dz)) exits++;
      }
      candidates.push({ x, z, d: dist[z][x], deadEnd: exits === 1 });
    }
  }
  candidates.sort((a, b) => (b.deadEnd - a.deadEnd) || (b.d - a.d));

  // Elegimos manteniendo separación para que no salgan todos en el mismo rincón
  const chosen = [];
  const minSep = Math.max(4, Math.floor(grid.length / 4));
  for (const c of candidates) {
    if (chosen.length >= count) break;
    if (chosen.every((o) => Math.abs(o.x - c.x) + Math.abs(o.z - c.z) >= minSep)) chosen.push(c);
  }
  // Relleno por si la separación fue demasiado exigente
  for (const c of candidates) {
    if (chosen.length >= count) break;
    if (!chosen.includes(c)) chosen.push(c);
  }
  // Mezcla estable para que el orden de "más cercano" no sea siempre igual
  for (let i = chosen.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [chosen[i], chosen[j]] = [chosen[j], chosen[i]];
  }
  return chosen.slice(0, count);
}

/** Celda libre más lejana del inicio: ahí va la salida. */
export function pickExit(grid, startX, startZ) {
  const dist = bfsDistances(grid, startX, startZ);
  let best = { x: startX, z: startZ, d: -1 };
  for (let z = 1; z < grid.length - 1; z++) {
    for (let x = 1; x < grid.length - 1; x++) {
      if (grid[z][x] === 0 && dist[z][x] > best.d) best = { x, z, d: dist[z][x] };
    }
  }
  return best;
}

/**
 * Dónde aparece el enemigo: lejos del jugador, pero nunca encima de un
 * fusible ni de la salida (si no, el objeto queda dentro de él y es injugable).
 */
export function pickEnemySpawn(grid, startX, startZ, excluir = new Set(), exit = null) {
  const dist = bfsDistances(grid, startX, startZ);
  const distExit = exit ? bfsDistances(grid, exit.x, exit.z) : null;
  // Lo queremos lejos de ti, pero no montado sobre la salida: si nace ahí,
  // el final de la partida se vuelve una lotería en vez de una persecución.
  const separacion = Math.max(3, Math.floor(grid.length / 3));

  const buscar = (minSep) => {
    let best = null;
    for (let z = 1; z < grid.length - 1; z++) {
      for (let x = 1; x < grid.length - 1; x++) {
        if (grid[z][x] !== 0 || excluir.has(`${x},${z}`)) continue;
        const d = dist[z][x];
        if (d === -1) continue;
        if (distExit && distExit[z][x] !== -1 && distExit[z][x] < minSep) continue;
        if (!best || d > best.d) best = { x, z, d };
      }
    }
    return best;
  };

  // Si la separación es demasiado exigente para este mapa, la vamos relajando
  for (let sep = separacion; sep >= 0; sep -= 2) {
    const r = buscar(sep);
    if (r) return r;
  }
  return { x: startX, z: startZ, d: 0 };
}

// ---------------------------------------------------------------------------
// Construcción de la geometría
// ---------------------------------------------------------------------------

// --- Ruido de valor 3D, determinista y continuo en el espacio del mundo ---
function hash3(x, y, z, seed) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^
          Math.imul(z | 0, 1274126177) ^ Math.imul(seed | 0, 1013904223);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function suave(t) { return t * t * (3 - 2 * t); }

function ruido3(x, y, z, seed) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = suave(x - xi), yf = suave(y - yi), zf = suave(z - zi);
  let acc = 0;
  for (let dz = 0; dz <= 1; dz++) {
    for (let dy = 0; dy <= 1; dy++) {
      for (let dx = 0; dx <= 1; dx++) {
        const w = (dx ? xf : 1 - xf) * (dy ? yf : 1 - yf) * (dz ? zf : 1 - zf);
        acc += w * hash3(xi + dx, yi + dy, zi + dz, seed);
      }
    }
  }
  return acc;
}

/** Tres octavas: la primera da la forma de la caverna, las otras la rugosidad. */
function fbm(x, y, z, seed) {
  return ruido3(x, y, z, seed) * 0.6
       + ruido3(x * 2.3, y * 2.3, z * 2.3, seed + 7) * 0.27
       + ruido3(x * 4.7, y * 4.7, z * 4.7, seed + 19) * 0.13;
}

/** Desvanece el desplazamiento hacia los bordes que NO continúan en otra cara. */
function desvanecer(t, fijar0, fijar1) {
  let f = 1;
  const borde = 0.38;
  if (fijar0 && t < borde) f *= suave(t / borde);
  if (fijar1 && t > 1 - borde) f *= suave((1 - t) / borde);
  return f;
}

/**
 * Emite un cuadrilátero subdividido y desplazado hacia `dir` (que siempre
 * apunta HACIA DENTRO de la roca, nunca hacia el pasillo). Así la superficie
 * visible jamás invade el espacio jugable y las colisiones siguen siendo las
 * de la grilla.
 */
/** Apertura por celda (0 = rincón cerrado, 1 = espacio abierto). Base de la oclusión. */
function calcularAperturas(grid) {
  const N = grid.length;
  const ap = [];
  for (let z = 0; z < N; z++) {
    const fila = new Float32Array(N);
    for (let x = 0; x < N; x++) {
      let libres = 0;
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) if (!isWall(grid, x + dx, z + dz)) libres++;
      }
      fila[x] = libres / 9;
    }
    ap.push(fila);
  }
  return ap;
}

/** Apertura interpolada: sin esto la oclusión sale a cuadros del tamaño de la celda. */
function aperturaEn(ap, wx, wz) {
  const half = (CONFIG.GRID * CONFIG.CELL) / 2;
  const fx = (wx + half) / CONFIG.CELL - 0.5;
  const fz = (wz + half) / CONFIG.CELL - 0.5;
  const x0 = Math.floor(fx), z0 = Math.floor(fz);
  const tx = fx - x0, tz = fz - z0;
  const g = (x, z) => (z >= 0 && z < ap.length && x >= 0 && x < ap.length) ? ap[z][x] : 0;
  return g(x0, z0) * (1 - tx) * (1 - tz) + g(x0 + 1, z0) * tx * (1 - tz)
       + g(x0, z0 + 1) * (1 - tx) * tz + g(x0 + 1, z0 + 1) * tx * tz;
}

const ROCA_CLARA = [0.195, 0.178, 0.148];
const ROCA_OSCURA = [0.082, 0.075, 0.066];
const ROCA_HUMEDA = [0.070, 0.094, 0.082];

function colorRoca(wx, wy, wz, seed, ao) {
  const manchas = fbm(wx * 0.10, wy * 0.10, wz * 0.10, seed + 313);
  const grano = fbm(wx * 0.55, wy * 0.55, wz * 0.55, seed + 717);
  const t = Math.max(0, Math.min(1, manchas * 1.7 - 0.25));
  const humedad = Math.max(0, Math.min(1, (manchas - 0.60) * 3.5)) * 0.65;
  const g = (0.82 + grano * 0.36) * ao;
  const out = [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    const base = ROCA_OSCURA[k] + (ROCA_CLARA[k] - ROCA_OSCURA[k]) * t;
    out[k] = (base + (ROCA_HUMEDA[k] - base) * humedad) * g;
  }
  return out;
}

function emitirCara(pos, col, origen, uVec, vVec, dir, amp, fijar, seed, tipo, ap, tinte) {
  const S = CONFIG.CAVE_SUBDIV;
  const E = CONFIG.CAVE_SCALE;
  const pts = [], cols = [];
  for (let j = 0; j <= S; j++) {
    const v = j / S;
    for (let i = 0; i <= S; i++) {
      const u = i / S;
      const bx = origen[0] + uVec[0] * u + vVec[0] * v;
      const by = origen[1] + uVec[1] * u + vVec[1] * v;
      const bz = origen[2] + uVec[2] * u + vVec[2] * v;
      const f = desvanecer(u, fijar.u0, fijar.u1) * desvanecer(v, fijar.v0, fijar.v1);
      const d = amp * fbm(bx * E, by * E, bz * E, seed) * f;
      const px = bx + dir[0] * d, py = by + dir[1] * d, pz = bz + dir[2] * d;
      pts.push([px, py, pz]);

      // Oclusión falsa: los rincones cerrados y las juntas se oscurecen.
      // Es lo que más hace que la roca deje de parecer cartón.
      let ao = 0.34 + 0.66 * aperturaEn(ap, px, pz);
      if (tipo === 'pared') {
        const altura = py / CONFIG.WALL_H;
        ao *= 0.52 + 0.48 * Math.min(1, altura * 2.2);   // oscuro contra el suelo
        ao *= 1 - 0.3 * Math.max(0, altura - 0.75) * 4;  // y contra el techo
      } else if (tipo === 'techo') {
        ao *= 0.5;
      } else {
        ao *= 0.9 + 0.1 * f;                             // el suelo junto al muro, más oscuro
      }
      const c = colorRoca(px, py, pz, seed, Math.max(0.05, ao));
      if (tinte) { c[0] *= tinte[0]; c[1] *= tinte[1]; c[2] *= tinte[2]; }
      cols.push(c);
    }
  }
  const idx = (i, j) => pts[j * (S + 1) + i];
  const cdx = (i, j) => cols[j * (S + 1) + i];
  const tri = (a, b, c, ca, cb, cc) => {
    pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    col.push(ca[0], ca[1], ca[2], cb[0], cb[1], cb[2], cc[0], cc[1], cc[2]);
  };
  for (let j = 0; j < S; j++) {
    for (let i = 0; i < S; i++) {
      tri(idx(i, j), idx(i + 1, j), idx(i + 1, j + 1), cdx(i, j), cdx(i + 1, j), cdx(i + 1, j + 1));
      tri(idx(i, j), idx(i + 1, j + 1), idx(i, j + 1), cdx(i, j), cdx(i + 1, j + 1), cdx(i, j + 1));
    }
  }
}

/**
 * Estalactitas y estalagmitas en un solo InstancedMesh: una llamada de dibujo
 * para todas. Las del techo nunca bajan de 2 m para que no te atraviesen la
 * cabeza, y las del suelo solo nacen en rincones, donde no sueles caminar.
 */
export function buildEstalactitas(grid, seed) {
  const rng = makeRng(seed + 9001);
  const H = CONFIG.WALL_H;
  const piezas = [];

  for (let z = 1; z < grid.length - 1; z++) {
    for (let x = 1; x < grid.length - 1; x++) {
      if (isWall(grid, x, z)) continue;
      const w = cellToWorld(x, z);
      let murosAlrededor = 0;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (isWall(grid, x + dx, z + dz)) murosAlrededor++;
      }

      // Del techo
      if (rng() < 0.42) {
        const n = 1 + (rng() < 0.3 ? 1 : 0);
        for (let i = 0; i < n; i++) {
          const largo = 0.35 + rng() * 0.72;              // máx 1.07: deja 2.1 m libres
          piezas.push({
            x: w.x + (rng() - 0.5) * CONFIG.CELL * 0.7,
            z: w.z + (rng() - 0.5) * CONFIG.CELL * 0.7,
            y: H - largo / 2 + 0.25,
            r: 0.07 + rng() * 0.13, h: largo, abajo: true,
          });
        }
      }

      // Del suelo, solo en rincones
      if (murosAlrededor >= 2 && rng() < 0.5) {
        const largo = 0.25 + rng() * 0.5;
        piezas.push({
          x: w.x + (rng() - 0.5) * CONFIG.CELL * 0.55,
          z: w.z + (rng() - 0.5) * CONFIG.CELL * 0.55,
          y: largo / 2 - 0.18,
          r: 0.08 + rng() * 0.14, h: largo, abajo: false,
        });
      }
    }
  }

  if (!piezas.length) return new THREE.Group();

  const geo = new THREE.ConeGeometry(1, 1, 5);
  const mat = new THREE.MeshStandardMaterial({
    color: 0x2b2620, roughness: 1.0, metalness: 0.0, flatShading: true,
  });
  const malla = new THREE.InstancedMesh(geo, mat, piezas.length);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const ejeX = new THREE.Vector3(1, 0, 0);
  const posV = new THREE.Vector3();
  const escV = new THREE.Vector3();

  piezas.forEach((p, i) => {
    q.setFromAxisAngle(ejeX, p.abajo ? Math.PI : 0);
    posV.set(p.x, p.y, p.z);
    escV.set(p.r, p.h, p.r);
    m.compose(posV, q, escV);
    malla.setMatrixAt(i, m);
  });
  malla.instanceMatrix.needsUpdate = true;
  return malla;
}

/** Construye la cueva: paredes, suelo y techo como una sola malla de roca. */
export function buildWorldMeshes(grid, seed = 1, sup = null) {
  const group = new THREE.Group();
  const C = CONFIG.CELL, H = CONFIG.WALL_H, half = C / 2;
  const libre = (x, z) => !isWall(grid, x, z);
  const pos = [], col = [];
  const ap = calcularAperturas(grid);
  // El agua oscurece y azulea; el metal apaga el marrón de la roca.
  const TINTES = [null, [0.52, 0.76, 0.86], [0.80, 0.84, 0.95]];
  const tinteDe = (x, z) => (sup && sup[z] ? TINTES[sup[z][x]] : null);

  for (let cz = 0; cz < CONFIG.GRID; cz++) {
    for (let cx = 0; cx < CONFIG.GRID; cx++) {
      if (!libre(cx, cz)) continue;
      const w = cellToWorld(cx, cz);

      // Pared al +X
      if (isWall(grid, cx + 1, cz)) {
        emitirCara(pos, col, [w.x + half, 0, w.z - half], [0, 0, C], [0, H, 0], [1, 0, 0],
          CONFIG.CAVE_DEPTH, {
            u0: !(libre(cx, cz - 1) && isWall(grid, cx + 1, cz - 1)),
            u1: !(libre(cx, cz + 1) && isWall(grid, cx + 1, cz + 1)),
            v0: true, v1: true,
          }, seed, 'pared', ap);
      }
      // Pared al -X
      if (isWall(grid, cx - 1, cz)) {
        emitirCara(pos, col, [w.x - half, 0, w.z + half], [0, 0, -C], [0, H, 0], [-1, 0, 0],
          CONFIG.CAVE_DEPTH, {
            u0: !(libre(cx, cz + 1) && isWall(grid, cx - 1, cz + 1)),
            u1: !(libre(cx, cz - 1) && isWall(grid, cx - 1, cz - 1)),
            v0: true, v1: true,
          }, seed, 'pared', ap);
      }
      // Pared al +Z
      if (isWall(grid, cx, cz + 1)) {
        emitirCara(pos, col, [w.x + half, 0, w.z + half], [-C, 0, 0], [0, H, 0], [0, 0, 1],
          CONFIG.CAVE_DEPTH, {
            u0: !(libre(cx + 1, cz) && isWall(grid, cx + 1, cz + 1)),
            u1: !(libre(cx - 1, cz) && isWall(grid, cx - 1, cz + 1)),
            v0: true, v1: true,
          }, seed, 'pared', ap);
      }
      // Pared al -Z
      if (isWall(grid, cx, cz - 1)) {
        emitirCara(pos, col, [w.x - half, 0, w.z - half], [C, 0, 0], [0, H, 0], [0, 0, -1],
          CONFIG.CAVE_DEPTH, {
            u0: !(libre(cx - 1, cz) && isWall(grid, cx - 1, cz - 1)),
            u1: !(libre(cx + 1, cz) && isWall(grid, cx + 1, cz - 1)),
            v0: true, v1: true,
          }, seed, 'pared', ap);
      }

      // Suelo: se hunde
      emitirCara(pos, col, [w.x - half, 0, w.z + half], [C, 0, 0], [0, 0, -C], [0, -1, 0],
        CONFIG.CAVE_FLOOR, {
          u0: !libre(cx - 1, cz), u1: !libre(cx + 1, cz),
          v0: !libre(cx, cz + 1), v1: !libre(cx, cz - 1),
        }, seed + 101, 'suelo', ap, tinteDe(cx, cz));

      // Techo: se eleva
      emitirCara(pos, col, [w.x - half, H, w.z - half], [C, 0, 0], [0, 0, C], [0, 1, 0],
        CONFIG.CAVE_CEIL, {
          u0: !libre(cx - 1, cz), u1: !libre(cx + 1, cz),
          v0: !libre(cx, cz - 1), v1: !libre(cx, cz + 1),
        }, seed + 211, 'techo', ap);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 1.0, metalness: 0.0, flatShading: true,
  });
  group.add(new THREE.Mesh(geo, mat));
  group.add(buildEstalactitas(grid, seed));
  return group;
}

export function buildFuse() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(0.1, 0.1, 0.42, 10),
    new THREE.MeshStandardMaterial({ color: 0xd8d2c0, roughness: 0.6, emissive: 0x332200, emissiveIntensity: 0.4 })
  );
  const cap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.12, 0.12, 0.09, 10),
    new THREE.MeshStandardMaterial({ color: 0xc8a24a, roughness: 0.3, metalness: 0.8 })
  );
  cap.position.y = 0.23;
  const cap2 = cap.clone();
  cap2.position.y = -0.23;
  g.add(body, cap, cap2);
  const glow = new THREE.PointLight(0xffb64a, 1.6, 5, 2);
  g.add(glow);
  g.position.y = 1.0;
  return g;
}

/** Cartel EXIT dibujado en un canvas: sin archivos y siempre nítido. */
function texturaExit() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const x = c.getContext('2d');
  x.fillStyle = '#04130b';
  x.fillRect(0, 0, 256, 128);
  x.strokeStyle = '#1d4a31';
  x.lineWidth = 6;
  x.strokeRect(5, 5, 246, 118);
  x.font = 'bold 76px ui-monospace, Menlo, Consolas, monospace';
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.shadowColor = '#5bff9f';
  x.shadowBlur = 30;
  x.fillStyle = '#9dffc6';
  x.fillText('EXIT', 128, 66);
  x.fillText('EXIT', 128, 66);   // dos pasadas: el halo se refuerza
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function buildExitDoor() {
  const g = new THREE.Group();
  const frame = new THREE.Mesh(
    new THREE.BoxGeometry(CONFIG.CELL * 0.9, CONFIG.WALL_H * 0.92, 0.22),
    new THREE.MeshStandardMaterial({ color: 0x1d2420, roughness: 0.95 })
  );
  frame.position.y = CONFIG.WALL_H * 0.46;

  // El cartel es MeshBasicMaterial: brilla aunque no lo alumbres. En una cueva
  // a oscuras es el único punto verde, y se lee desde el otro extremo.
  const cartel = new THREE.Mesh(
    new THREE.PlaneGeometry(1.9, 0.95),
    new THREE.MeshBasicMaterial({ map: texturaExit() })
  );
  // Un plano por cara, cada uno mirando hacia fuera. Con DoubleSide el texto
  // se vería del revés desde el otro lado.
  cartel.position.y = CONFIG.WALL_H * 0.72;
  cartel.position.z = 0.14;
  const cartel2 = cartel.clone();
  cartel2.position.z = -0.14;
  cartel2.rotation.y = Math.PI;

  const light = new THREE.PointLight(0x4dff9b, 1.6, 9, 2);
  light.position.y = CONFIG.WALL_H * 0.72;
  g.add(frame, cartel, cartel2, light);
  g.userData.light = light;
  return g;
}
