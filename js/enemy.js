// LA ENTIDAD.
//
// No te persigue: te observa. La regla que hace todo el terror es ésta:
//   mientras la miras, se arrastra.  En cuanto apartas la vista, corre.
// Así el jugador queda atrapado entre dos miedos: no puede mirarla para
// siempre (se harta y embiste) y no puede dejar de mirarla (se le echa encima).
//
// PATRULLA -> ACECHA (la miras) <-> PERSIGUE (no la miras) -> EMBISTE
//          -> INVESTIGA (te oyó) -> PIERDE -> PATRULLA
import * as THREE from 'three';
import { CONFIG } from './config.js';
import { cellToWorld, worldToCell, findPath, hasLineOfSight, isWall } from './world.js';

// Las texturas se cargan una sola vez y se comparten entre partidas
const _loader = new THREE.TextureLoader();
let _texBase = null, _texEmis = null;
function cargarTexturas() {
  if (!_texBase) {
    _texBase = _loader.load('assets/entidad.png');
    _texEmis = _loader.load('assets/entidad-emisivo.png');
    for (const t of [_texBase, _texEmis]) {
      t.colorSpace = THREE.SRGBColorSpace;
      // Si tu PNG fuera pixel art, aquí irían NearestFilter y
      // generateMipmaps = false. Con una ilustración, lineal es lo correcto.
    }
  }
  return [_texBase, _texEmis];
}

export const STATE = {
  PATROL: 'patrulla',
  INVESTIGATE: 'investiga',
  STALK: 'acecha',
  CHASE: 'persigue',
  LUNGE: 'embiste',
  LOST: 'pierde',
  APARICION: 'aparicion',
};

export class Enemy {
  constructor(grid, startCell, rng) {
    this.grid = grid;
    this.rng = rng;
    const w = cellToWorld(startCell.x, startCell.z);
    this.pos = new THREE.Vector3(w.x, 0, w.z);
    this.state = STATE.PATROL;
    this.path = [];
    this.pathIndex = 0;
    this.patience = 0;
    this.lastSeen = null;
    this.repathTimer = 0;

    this.gazeTimer = 0;      // cuánto llevas mirándola seguido
    this.lungeTimer = 0;     // lo que le queda de embestida
    this.watched = false;    // la estás mirando AHORA
    this.justStartedStalk = false;
    this.swayPhase = rng() * 10;
    this.animT = rng() * 20;
    this.tpTimer = CONFIG.TP_PRIMERO;
    this.aparicionTimer = 0;
    this.acabaDeAparecer = false;
    this.apariciones = 0;     // a la tercera, deja de perdonarte
    this.letal = false;
    this.posPrevia = null;    // dónde estaba antes del PUM: ahí vuelve
    this.cazando = false;     // la cacería final: ya no se va nunca
    this.acabaDeCazar = false;
    this.acabaDeVolver = false;
    this.retirada = 0;        // mientras se retira, te ignora
    this.twitchTimer = 1 + rng() * 3;
    this.twitchX = 0;
    this.twitchDecay = 0;

    this.mesh = this._buildMesh();
    this.mesh.position.copy(this.pos);
  }

  _buildMesh() {
    const g = new THREE.Group();
    const [texBase, texEmis] = cargarTexturas();
    const H = CONFIG.ENTITY_HEIGHT;
    const W = H * CONFIG.ENTITY_ASPECT;

    const mat = new THREE.MeshStandardMaterial({
      map: texBase,
      emissiveMap: texEmis,
      emissive: 0xffffff,
      emissiveIntensity: CONFIG.ENTITY_GLOW_MIN,
      // alphaTest en vez de transparent: así escribe profundidad y la silueta
      // no se recorta mal contra la roca. 0.35 conserva los pelos finos.
      alphaTest: 0.35,
      side: THREE.DoubleSide,
      roughness: 1.0,
      metalness: 0.0,
    });

    // Subdividido para poder deformarlo por vértices: así las patas se
    // mueven sin necesidad de fotogramas dibujados.
    const geo = new THREE.PlaneGeometry(W, H, 6, 16);
    const plano = new THREE.Mesh(geo, mat);
    plano.position.y = H / 2;
    g.add(plano);
    g.userData.plano = plano;
    g.userData.base = Float32Array.from(geo.attributes.position.array);

    // Luz propia: lo que delata su presencia antes de que la alumbres
    const glow = new THREE.PointLight(0xff5a14, 0.4, 6, 2);
    glow.position.y = H * 0.82;
    g.add(glow);

    g.userData.glow = glow;
    g.userData.mat = mat;
    return g;
  }

  /**
   * Deforma la malla por vértices:
   *  - el tercio inferior zancadea (las patas), en fase opuesta izquierda/derecha
   *  - el cuerpo entero serpentea muy despacio, para que nunca esté quieto del todo
   *  - cada pocos segundos pega un espasmo lateral seco
   * Son 119 vértices por fotograma: no se nota en el perfilador.
   */
  _deformar(dt) {
    const plano = this.mesh.userData.plano;
    const base = this.mesh.userData.base;
    if (!plano || !base) return;

    const corriendo = this.state === STATE.CHASE || this.state === STATE.LUNGE;
    const acechando = this.state === STATE.STALK;
    const freq = corriendo ? 9.5 : (acechando ? 1.6 : 3.4);
    const amp = corriendo ? 0.16 : (acechando ? 0.05 : 0.09);
    this.animT += dt * freq;

    // Espasmo: más frecuente mientras te mira fijamente
    this.twitchTimer -= dt;
    if (this.twitchTimer <= 0) {
      this.twitchTimer = acechando ? 0.9 + Math.random() * 2.2 : 2.5 + Math.random() * 5;
      this.twitchX = (Math.random() - 0.5) * (acechando ? 0.22 : 0.12);
      this.twitchDecay = 0.13;
    }
    if (this.twitchDecay > 0) {
      this.twitchDecay -= dt;
      if (this.twitchDecay <= 0) this.twitchX = 0;
    }

    const H = CONFIG.ENTITY_HEIGHT;
    const attr = plano.geometry.attributes.position;
    const arr = attr.array;
    for (let i = 0; i < attr.count; i++) {
      const j = i * 3;
      const bx = base[j], by = base[j + 1];
      const v = (by + H / 2) / H;                     // 0 abajo, 1 arriba
      const patas = Math.max(0, 1 - v / 0.40);        // solo el tercio inferior
      const p2 = patas * patas;
      // bx en la fase: las patas de un lado van al revés que las del otro
      const zancada = Math.sin(this.animT + bx * 3.4 + v * 5.5) * amp * p2;
      const serpenteo = Math.sin(this.animT * 0.12 + v * 2.3) * 0.02 * (1 - v * 0.35);
      arr[j] = bx + zancada + serpenteo + this.twitchX * (0.4 + v * 0.6);
      arr[j + 1] = by + Math.cos(this.animT * 2 + bx * 2.6) * 0.022 * p2;
    }
    attr.needsUpdate = true;
  }

  get cell() { return worldToCell(this.pos.x, this.pos.z); }

  distanceTo(p) { return Math.hypot(p.x - this.pos.x, p.z - this.pos.z); }

  canSee(playerPos) {
    const d = this.distanceTo(playerPos);
    if (d > CONFIG.ENEMY_SIGHT) return false;
    return hasLineOfSight(this.grid, this.pos.x, this.pos.z, playerPos.x, playerPos.z);
  }

  /** ¿El jugador la tiene delante, dentro de su cono de visión y sin muros? */
  isWatchedBy(player) {
    const dx = this.pos.x - player.pos.x, dz = this.pos.z - player.pos.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.001 || d > CONFIG.ENEMY_SIGHT) return false;
    if (!hasLineOfSight(this.grid, this.pos.x, this.pos.z, player.pos.x, player.pos.z)) return false;
    const fX = -Math.sin(player.yaw), fZ = -Math.cos(player.yaw);
    const alineado = (dx / d) * fX + (dz / d) * fZ;
    return alineado > Math.cos(CONFIG.GAZE_ANGLE);
  }

  canHear(playerPos, noise) {
    if (noise < 0.05) return false;
    const range = CONFIG.ENEMY_HEAR_WALK +
      (CONFIG.ENEMY_HEAR_RUN - CONFIG.ENEMY_HEAR_WALK) * Math.max(0, (noise - 0.35) / 0.65);
    return this.distanceTo(playerPos) <= range;
  }

  /** Celda libre más cercana a un punto del mundo, dentro de un radio. */
  _celdaLibreCerca(wx, wz, radio = 2) {
    const c = worldToCell(wx, wz);
    if (!isWall(this.grid, c.cx, c.cz)) return c;
    let best = null, bestD = Infinity;
    for (let dz = -radio; dz <= radio; dz++) {
      for (let dx = -radio; dx <= radio; dx++) {
        const nx = c.cx + dx, nz = c.cz + dz;
        if (isWall(this.grid, nx, nz)) continue;
        const d = dx * dx + dz * dz;
        if (d < bestD) { bestD = d; best = { cx: nx, cz: nz }; }
      }
    }
    return best;
  }

  /**
   * Aparece pegada a tu cara. Se coloca justo delante, fuera del alcance de
   * agarre, y durante la aparición NO puede atraparte: si matara aquí, el
   * jugador aprendería a no explorar, que es lo contrario de lo que queremos.
   */
  _teleportarACara(player, audio) {
    // Probamos varios sitios DELANTE de ti, siempre cerca. Antes, si había
    // pared justo enfrente, se conformaba con "una celda libre" hasta 8 m:
    // aparecía lejos y el susto se perdía. Mejor no aparecer que aparecer lejos.
    const angulos = [0, 0.35, -0.35, 0.7, -0.7, 1.05, -1.05];
    const distancias = [CONFIG.TP_CARA_DIST, CONFIG.TP_CARA_DIST + 0.5, CONFIG.TP_CARA_DIST - 0.3];
    let w = null;

    for (const dd of distancias) {
      for (const off of angulos) {
        const yaw = player.yaw + off;
        const px = player.pos.x - Math.sin(yaw) * dd;
        const pz = player.pos.z - Math.cos(yaw) * dd;
        const c = worldToCell(px, pz);
        if (isWall(this.grid, c.cx, c.cz)) continue;
        const sep = Math.hypot(px - player.pos.x, pz - player.pos.z);
        if (sep < CONFIG.ENEMY_CATCH + 0.3) continue;
        w = { x: px, z: pz };
        break;
      }
      if (w) break;
    }
    if (!w) return false;

    // De aquí salió: aquí vuelve cuando termine el PUM.
    this.posPrevia = { x: this.pos.x, z: this.pos.z };
    this.pos.set(w.x, 0, w.z);
    this.mesh.position.set(w.x, 0, w.z);
    this.state = STATE.APARICION;
    this.aparicionTimer = CONFIG.TP_CARA_TIEMPO;
    this.path = [];
    this.gazeTimer = 0;
    if (audio) { audio.posEntidad(w.x, 1.6, w.z); audio.grito(); }
    return true;
  }

  /**
   * Vuelve de un salto a donde estaba antes del PUM. Sin caminar: si la ves
   * marcharse, no se esfumó. Puedes girarte y encontrarla ahí parada.
   */
  _volverAPosicion(player, audio) {
    const p = this.posPrevia;
    this.posPrevia = null;
    if (p) {
      this.pos.set(p.x, 0, p.z);
      this.mesh.position.set(p.x, 0, p.z);
      if (audio) audio.posEntidad(p.x, 1.6, p.z);
    }
    // Te ignora un rato: si quedara acechando, como la estás mirando volvería
    // a acercarse y el susto no habría terminado nunca.
    this.state = STATE.PATROL;
    this.path = [];
    this.gazeTimer = 0;
    this.retirada = CONFIG.TP_RETIRADA;
    this.acabaDeVolver = true;
  }

  /**
   * El tercer encuentro. No se va: se queda y te caza. Más rápida que tú,
   * sin paciencia que agotar y sin volver a patrullar nunca.
   */
  _empezarCaza(audio) {
    this.cazando = true;
    this.acabaDeCazar = true;
    this.posPrevia = null;
    this.retirada = 0;
    this.state = STATE.CHASE;
    this.path = [];
    if (audio) audio.grito();
  }

  /** 0..1 — cuánto se ha hartado de que la mires. Alimenta el audio y la viñeta. */
  get gazePressure() {
    return Math.max(0, Math.min(1, this.gazeTimer / CONFIG.GAZE_PATIENCE));
  }

  _randomFreeCell() {
    for (let i = 0; i < 200; i++) {
      const x = 1 + Math.floor(this.rng() * (this.grid.length - 2));
      const z = 1 + Math.floor(this.rng() * (this.grid.length - 2));
      if (!isWall(this.grid, x, z)) return { x, z };
    }
    return { x: 1, z: 1 };
  }

  _setTarget(cx, cz) {
    const me = this.cell;
    this.path = findPath(this.grid, me.cx, me.cz, cx, cz);
    this.pathIndex = 0;
  }

  update(dt, player, audio) {
    const sees = this.canSee(player.pos);
    const watched = sees && this.isWatchedBy(player);
    const hears = this.canHear(player.pos, player.noise);
    const prevState = this.state;
    this.watched = watched;
    this.justStartedStalk = false;
    this.acabaDeAparecer = false;
    this.acabaDeCazar = false;
    this.acabaDeVolver = false;

    // --- Aparición en curso: congela todo lo demás ---
    if (this.state === STATE.APARICION) {
      this.aparicionTimer -= dt;
      this.mesh.position.set(this.pos.x, 0, this.pos.z);
      this.mesh.rotation.y = Math.atan2(player.pos.x - this.pos.x, player.pos.z - this.pos.z);
      this._deformar(dt);
      const mat = this.mesh.userData.mat;
      if (mat) mat.emissiveIntensity = CONFIG.ENTITY_GLOW_MAX * 1.6;
      const glow = this.mesh.userData.glow;
      if (glow) glow.intensity = 6;
      if (audio) {
        audio.posEntidad(this.pos.x, 1.6, this.pos.z);
        audio.setDread(this.distanceTo(player.pos), true);
      }
      if (this.aparicionTimer <= 0) {
        if (this.letal) this._empezarCaza(audio);
        else this._volverAPosicion(player, audio);
      }
      return false;   // durante el PUM nunca te atrapa: el susto no mata
    }

    // --- ¿Toca aparecer? ---
    this.tpTimer -= dt;
    // La única condición que importa es que NO la estés mirando: el PUM tiene
    // que ser una sorpresa. Antes exigía además que estuviera patrullando y
    // que no te viera, así que mientras te perseguía no podía ocurrir nunca,
    // que es justo cuando da más miedo.
    const puedeAparecer = !watched && this.lungeTimer <= 0;
    if (CONFIG.TP_ACTIVO && !this.cazando && this.tpTimer <= 0 && puedeAparecer && this.retirada <= 0) {
      this.letal = (this.apariciones + 1) >= CONFIG.TP_MORTAL;
      if (this._teleportarACara(player, audio)) {
        this.tpTimer = CONFIG.TP_ESPERA_MIN + this.rng() * (CONFIG.TP_ESPERA_MAX - CONFIG.TP_ESPERA_MIN);
        this.apariciones++;
        this.acabaDeAparecer = true;
        return false;
      }
      // Sin hueco delante (mirando a una pared): reintenta enseguida, no
      // gastes la espera completa o casi nunca llega a aparecer.
      this.tpTimer = 2.5;
      this.letal = false;
    }

    // --- Retirada: se aleja y te ignora, aunque la mires ---
    if (this.retirada > 0 && !this.cazando) {
      this.retirada -= dt;
      this.state = STATE.PATROL;
      if (!this.path.length || this.pathIndex >= this.path.length) {
        const t = this._randomFreeCell();
        this._setTarget(t.x, t.z);
      }
    }

    // --- Presión de la mirada ---
    if (watched) this.gazeTimer += dt;
    else this.gazeTimer = Math.max(0, this.gazeTimer - dt * (CONFIG.GAZE_PATIENCE / CONFIG.GAZE_RECOVER));

    // --- Embestida en curso: manda sobre todo lo demás ---
    // La cacería va primero: ni se arrastra si la miras, ni te pierde, ni se
    // cansa. Encabeza la cadena y el resto del update la mueve como a un
    // CHASE normal, solo que con CAZA_SPEED.
    if (this.cazando) {
      this.state = STATE.CHASE;
      this.patience = CONFIG.ENEMY_LOSE_PATIENCE;
      this.lastSeen = { x: player.pos.x, z: player.pos.z };
    } else if (this.lungeTimer > 0) {
      this.lungeTimer -= dt;
      this.state = STATE.LUNGE;
      if (this.lungeTimer <= 0) this.gazeTimer = 0;
    } else if (sees) {
      this.lastSeen = { x: player.pos.x, z: player.pos.z };
      this.patience = CONFIG.ENEMY_LOSE_PATIENCE;
      if (watched && this.gazeTimer >= CONFIG.GAZE_PATIENCE) {
        this.lungeTimer = CONFIG.LUNGE_TIME;
        this.state = STATE.LUNGE;
        // La embestida es muda a propósito: el aviso son los ojos y la
        // aberración de la pantalla. Si además suena, dejas de mirar.
      } else if (watched) {
        this.state = STATE.STALK;
      } else {
        this.state = STATE.CHASE;
      }
    } else if (this.state === STATE.STALK || this.state === STATE.CHASE || this.state === STATE.LUNGE) {
      this.patience -= dt;
      if (this.patience <= 0) this.state = STATE.LOST;
    } else if (hears && this.state !== STATE.LOST) {
      this.state = STATE.INVESTIGATE;
      this.lastSeen = { x: player.pos.x, z: player.pos.z };
    }

    if (prevState !== STATE.STALK && this.state === STATE.STALK) this.justStartedStalk = true;

    if (this.state === STATE.LOST && (!this.path.length || this.pathIndex >= this.path.length)) {
      this.state = STATE.PATROL;
      this.path = [];
    }

    // --- Rutas ---
    this.repathTimer -= dt;
    const persiguiendo = this.state === STATE.CHASE || this.state === STATE.LUNGE || this.state === STATE.STALK;
    const sinRuta = !this.path.length || this.pathIndex >= this.path.length;
    if (persiguiendo && this.repathTimer <= 0) {
      const pc = worldToCell(player.pos.x, player.pos.z);
      this._setTarget(pc.cx, pc.cz);
      this.repathTimer = this.state === STATE.STALK ? 1.0 : 0.4;
    } else if (this.state === STATE.INVESTIGATE && (sinRuta || this.repathTimer <= 0)) {
      const lc = worldToCell(this.lastSeen.x, this.lastSeen.z);
      this._setTarget(lc.cx, lc.cz);
      this.repathTimer = 1.2;
      if (sinRuta && this.distanceTo(this.lastSeen) < CONFIG.CELL) this.state = STATE.PATROL;
    } else if (this.state === STATE.PATROL && sinRuta) {
      const t = this._randomFreeCell();
      this._setTarget(t.x, t.z);
    }

    // --- Velocidad según el estado ---
    let speed = CONFIG.ENEMY_SPEED_PATROL;
    if (this.cazando && this.state !== STATE.LUNGE) speed = CONFIG.CAZA_SPEED;
    else if (this.state === STATE.STALK) speed = CONFIG.ENEMY_SPEED_STALK;
    else if (this.state === STATE.CHASE) speed = CONFIG.ENEMY_SPEED_CHASE;
    else if (this.state === STATE.LUNGE) speed = CONFIG.ENEMY_SPEED_LUNGE;

    // --- Remate directo ---
    // La ruta lleva al CENTRO de tu celda, y una celda mide 4 m. Si solo
    // sigue la ruta, llega al centro, se queda a metro y medio de ti y ahí
    // se planta para siempre. Cerca y con visión, va a por ti, no a la celda.
    const dJugador = this.distanceTo(player.pos);
    const remate = (this.cazando || this.state === STATE.CHASE || this.state === STATE.LUNGE)
                && dJugador < CONFIG.CELL * 1.6
                && hasLineOfSight(this.grid, this.pos.x, this.pos.z, player.pos.x, player.pos.z);

    if (remate) {
      const dx = player.pos.x - this.pos.x, dz = player.pos.z - this.pos.z;
      const d = Math.hypot(dx, dz) || 1;
      this.pos.x += (dx / d) * speed * dt;
      this.pos.z += (dz / d) * speed * dt;
    } else if (this.path.length && this.pathIndex < this.path.length) {
      const [tx, tz] = this.path[this.pathIndex];
      const w = cellToWorld(tx, tz);
      const dx = w.x - this.pos.x, dz = w.z - this.pos.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.22) {
        this.pathIndex++;
      } else {
        this.pos.x += (dx / d) * speed * dt;
        this.pos.z += (dz / d) * speed * dt;
      }
    }

    // --- Billboard: SIEMPRE te encara, en cualquier estado ---
    // Solo gira en Y. Nunca se inclina, así que no se tumba cuando miras
    // al suelo. Y como no puedes rodearla, nunca deja de mirarte.
    this.mesh.position.set(this.pos.x, 0, this.pos.z);
    this.mesh.rotation.y = Math.atan2(player.pos.x - this.pos.x, player.pos.z - this.pos.z);

    // Balanceo mínimo: quieta del todo parece un objeto, no una criatura
    this.swayPhase += dt * (this.state === STATE.STALK ? 0.9 : 2.2);
    this.mesh.position.y = Math.sin(this.swayPhase) * 0.035;
    this._deformar(dt);

    // --- Se enciende con la presión de la mirada ---
    const p = this.gazePressure;
    let brillo = CONFIG.ENTITY_GLOW_MIN;
    if (this.state === STATE.STALK) brillo = CONFIG.ENTITY_GLOW_MIN + p * CONFIG.ENTITY_GLOW_MAX;
    else if (this.state === STATE.LUNGE) brillo = CONFIG.ENTITY_GLOW_MAX * 1.4;
    else if (this.state === STATE.CHASE) brillo = CONFIG.ENTITY_GLOW_MAX * 0.5;

    const mat = this.mesh.userData.mat;
    if (mat) mat.emissiveIntensity += (brillo - mat.emissiveIntensity) * Math.min(1, dt * 5);

    const glow = this.mesh.userData.glow;
    if (glow) {
      const target = 0.4 + brillo * 1.5;
      glow.intensity += (target - glow.intensity) * Math.min(1, dt * 5);
    }

    if (audio) {
      audio.posEntidad(this.pos.x, 1.6, this.pos.z);
      audio.setDread(this.distanceTo(player.pos), this.state === STATE.CHASE || this.state === STATE.LUNGE);
    }

    return this.distanceTo(player.pos) <= CONFIG.ENEMY_CATCH;
  }
}
