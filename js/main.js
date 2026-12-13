// Bucle principal: escena, estados del juego y conexión de todas las piezas.
import * as THREE from 'three';
import { CONFIG } from './config.js';
import {
  makeRng, generateMaze, generateCave, generateZonas, findStartCell, buildWorldMeshes,
  buildFuse, buildExitDoor, cellToWorld, worldToCell,
  pickFusePositions, pickExit, pickEnemySpawn,
} from './world.js';
import { Player } from './player.js';
import { Enemy, STATE } from './enemy.js';
import { Copilot } from './copilot.js';
import { AudioEngine } from './audio.js';
import { UI } from './ui.js';

/** ¿Puede este navegador crear un contexto WebGL? */
function webglDisponible() {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch (e) {
    return false;
  }
}

class Game {
  constructor() {
    this.ui = new UI();
    this.audio = new AudioEngine();
    this.running = false;
    this.deaths = 0;
    this.clock = new THREE.Clock();

    this.renderer = new THREE.WebGLRenderer({
      canvas: document.getElementById('scene'),
      antialias: window.devicePixelRatio < 2,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
    this.renderer.setSize(window.innerWidth, window.innerHeight);

    this.camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.1, 120);

    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    });

    this.ui.setMode(!!CONFIG.COPILOT_ENDPOINT);
    this._bindUI();
  }

  _bindUI() {
    document.getElementById('start-btn').addEventListener('click', () => this.start());
    this.ui.el.overBtn.addEventListener('click', () => {
      this.ui.hideOver();
      this.start();
    });
    document.addEventListener('pointerlockchange', () => {
      if (this.running && document.pointerLockElement === null) this.paused = true;
      else this.paused = false;
    });
    // Si saliste con Esc, un clic en la pantalla retoma el control
    this.renderer.domElement.addEventListener('click', () => {
      if (this.running && this.paused) this.renderer.domElement.requestPointerLock();
    });
  }

  /**
   * Los autómatas celulares no siempre dan una cueva jugable: a veces sale
   * demasiado maciza. Reintentamos con el mismo RNG (sigue siendo determinista)
   * y, si ninguna pasa, caemos al laberinto antes que entregar un nivel roto.
   */
  _generarNivel(rng) {
    const seco = (g) => g.map((r) => r.map(() => 0));
    if (CONFIG.GEN === 'zonas') return generateZonas(CONFIG.GRID, rng);
    if (CONFIG.GEN === 'laberinto') {
      const g = generateMaze(CONFIG.GRID, rng);
      return { grid: g, sup: seco(g) };
    }
    const total = CONFIG.GRID * CONFIG.GRID;
    for (let intento = 0; intento < 8; intento++) {
      const g = generateCave(CONFIG.GRID, rng);
      const libres = g.reduce((s, row) => s + row.filter((v) => v === 0).length, 0);
      if (libres / total >= CONFIG.CAVE_MIN_LIBRE) return { grid: g, sup: seco(g) };
    }
    const g = generateMaze(CONFIG.GRID, rng);
    return { grid: g, sup: seco(g) };
  }

  buildLevel() {
    const rng = makeRng(CONFIG.SEED + this.deaths);   // el mapa cambia un poco en cada muerte
    this.rng = rng;
    const nivel = this._generarNivel(rng);
    this.grid = nivel.grid;
    this.sup = nivel.sup;
    this.zona = nivel.zona || null;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x000000);
    this.scene.fog = new THREE.FogExp2(0x000000, CONFIG.FOG);
    this.scene.add(new THREE.AmbientLight(0x404058, CONFIG.AMBIENT));
    this.scene.add(buildWorldMeshes(this.grid, CONFIG.SEED + this.deaths, this.sup));
    this.scene.add(this.camera);

    // Con cueva generada, (1,1) puede ser roca: buscamos la libre más cercana
    const start = findStartCell(this.grid);
    this.player = new Player(this.camera, this.grid, start, this.sup);

    // Orden importante: primero la salida, luego los fusibles evitándola,
    // y al final el enemigo evitando todo. Si no, se superponen entre sí.
    const ex = pickExit(this.grid, start.x, start.z);
    const ocupadas = new Set([`${ex.x},${ex.z}`, `${start.x},${start.z}`]);

    // Fusibles
    this.fuses = [];
    this.fusesCollected = 0;
    for (const p of pickFusePositions(this.grid, start.x, start.z, CONFIG.TOTAL_FUSIBLES, rng, ocupadas)) {
      ocupadas.add(`${p.x},${p.z}`);
      const mesh = buildFuse();
      const w = cellToWorld(p.x, p.z);
      mesh.position.set(w.x, 1.0, w.z);
      this.scene.add(mesh);
      this.fuses.push({ cell: { x: p.x, z: p.z }, mesh, taken: false });
    }

    // Salida
    this.exit = { cell: { x: ex.x, z: ex.z }, mesh: buildExitDoor() };
    const ew = cellToWorld(ex.x, ex.z);
    this.exit.mesh.position.set(ew.x, 0, ew.z);
    this.scene.add(this.exit.mesh);

    // Enemigo: lo más lejos posible del inicio, sin pisar fusibles ni salida
    const spawn = pickEnemySpawn(this.grid, start.x, start.z, ocupadas, ex);
    this.enemy = new Enemy(this.grid, spawn, rng);
    this.scene.add(this.enemy.mesh);

    this.copilot = new Copilot(this, rng);
    this.elapsed = 0;
    this.doorOpened = false;
    this.visitas = new Map();
    this.recorrido = [];
    this.quieto = 0;
    this.quietoMax = 0;
    this._ultimaCelda = null;
  }

  /**
   * Rastro del jugador: por dónde pasó, cuánto se queda quieto y cuántas veces
   * vuelve al mismo sitio. No es telemetría para gráficos: es lo que la entidad
   * usa para decir algo que solo tú sabes que es verdad.
   */
  _rastrear(dt) {
    const c = this.player.cell;
    const k = `${c.cx},${c.cz}`;
    this.visitas = this.visitas || new Map();
    this.visitas.set(k, (this.visitas.get(k) || 0) + dt);

    if (k !== this._ultimaCelda) {
      this._ultimaCelda = k;
      this.recorrido = this.recorrido || [];
      this.recorrido.push(k);
      if (this.recorrido.length > 40) this.recorrido.shift();
    }

    // Quieto = asustado o perdido. Las dos cosas le sirven.
    if (!this.player.moving) this.quieto = (this.quieto || 0) + dt;
    else this.quieto = 0;
    this.quietoMax = Math.max(this.quietoMax || 0, this.quieto);
  }

  /** Celda objetivo actual: el fusible más cercano, o la salida si ya están todos. */
  nextTarget() {
    if (this.fusesCollected >= CONFIG.TOTAL_FUSIBLES) return this.exit.cell;
    const pc = worldToCell(this.player.pos.x, this.player.pos.z);
    let best = null, bestD = Infinity;
    for (const f of this.fuses) {
      if (f.taken) continue;
      const d = Math.abs(f.cell.x - pc.cx) + Math.abs(f.cell.z - pc.cz);
      if (d < bestD) { bestD = d; best = f.cell; }
    }
    return best;
  }

  start() {
    this.audio.init();
    this.audio.resume();
    if (this.player) this.player.dispose();
    this.buildLevel();
    this.ui.showStart(false);
    this.ui.showHud(true);
    this.ui.setFuses(0);
    this.ui.setBattery(1);
    this.running = true;
    this.paused = false;
    this.renderer.domElement.requestPointerLock();
    this.clock.getDelta();
    this.copilot.evento('inicio');
    this.ui.hint('WASD moverse · Shift correr · F linterna · E recoger');
    if (!this._looping) { this._looping = true; this._loop(); }
  }

  _collectables() {
    const pc = worldToCell(this.player.pos.x, this.player.pos.z);
    for (const f of this.fuses) {
      if (f.taken) continue;
      const d = Math.hypot(f.mesh.position.x - this.player.pos.x, f.mesh.position.z - this.player.pos.z);
      if (d < 1.4) {
        if (this.player.keys['KeyE'] || d < 0.85) {
          f.taken = true;
          this.scene.remove(f.mesh);
          this.fusesCollected++;
          this.ui.setFuses(this.fusesCollected);
          this.audio.pickup();
          if (this.fusesCollected >= CONFIG.TOTAL_FUSIBLES) {
            this.doorOpened = true;
            this.audio.doorOpen();
            this.copilot.evento('completo');
          } else {
            this.copilot.evento('fusible');
          }
        } else {
          this.ui.hint('[E] recoger fusible', 400);
        }
      }
    }

    // Salida
    if (this.doorOpened) {
      const d = Math.hypot(this.exit.mesh.position.x - this.player.pos.x, this.exit.mesh.position.z - this.player.pos.z);
      if (d < 1.6) this.end(true);
    }
    return pc;
  }

  end(won) {
    if (!this.running) return;
    this.running = false;
    document.exitPointerLock();
    if (!won) {
      this.deaths++;
      this.audio.death();
      this.ui.flash();
      this.ui.shake();
      this.copilot.evento('muerte');
    } else {
      this.audio.victory();
    }
    this.ui.showHud(false);
    this.ui.setDread(0);
    this.ui.setGaze(0);
    this.ui.setEntity(false);
    this.ui.gameOver(won, {
      elapsed: this.elapsed,
      lies: this.copilot.mentirasDichas,
      fuses: this.fusesCollected,
    });
  }

  _loop() {
    requestAnimationFrame(() => this._loop());
    const dt = Math.min(0.05, this.clock.getDelta());
    if (!this.running || this.paused) {
      if (this.scene) this.renderer.render(this.scene, this.camera);
      return;
    }

    this.elapsed += dt;
    this.player.update(dt, this.audio);
    this._rastrear(dt);
    this.audio.oyente(this.player.pos, this.player.yaw);
    const caught = this.enemy.update(dt, this.player, this.audio);
    this.copilot.update(dt);
    this.audio.tick(dt);
    this._collectables();

    // Aviso de batería baja, una sola vez
    if (!this._warnedBattery && this.player.battery < CONFIG.BATTERY_LOW) {
      this._warnedBattery = true;
      this.copilot.evento('bateria');
    }
    const dEnemy = this.enemy.distanceTo(this.player.pos);
    const agresivo = this.enemy.state === STATE.CHASE || this.enemy.state === STATE.LUNGE
                  || this.enemy.state === STATE.APARICION;

    // Apareció pegada a tu cara
    if (this.enemy.acabaDeAparecer) {
      this.ui.shake();
      this.copilot.hablaLaEntidad();
      this._entityCd = 20;
    }

    // Se fue, pero se quedó con la radio: te habla desde lejos y la oyes
    if (this.enemy.acabaDeVolver) {
      this._radioSuya = CONFIG.TP_RADIO;
      this._radioCd = 1.4;
    }
    if ((this._radioSuya || 0) > 0) {
      this._radioSuya -= dt;
      this._radioCd -= dt;
      if (this._radioCd <= 0 && !this.copilot.hablando) {
        this._radioCd = CONFIG.TP_RADIO_CADA_MIN
                      + Math.random() * (CONFIG.TP_RADIO_CADA_MAX - CONFIG.TP_RADIO_CADA_MIN);
        this.copilot.hablaLaEntidad();
      }
    }

    // Empieza la cacería: el patrón se rompe y ella lo anuncia
    if (this.enemy.acabaDeCazar) {
      this.ui.shake();
      this.ui.flash();
      this.copilot.hablaLaEntidadCaza();
      this._cazaCd = CONFIG.CAZA_HABLA_MIN;
    }

    // Y te sigue hablando mientras corres
    if (this.enemy.cazando) {
      this._cazaCd = (this._cazaCd || 0) - dt;
      if (this._cazaCd <= 0 && !this.copilot.hablando) {
        this._cazaCd = CONFIG.CAZA_HABLA_MIN
                     + Math.random() * (CONFIG.CAZA_HABLA_MAX - CONFIG.CAZA_HABLA_MIN);
        this.copilot.hablaLaEntidadCaza();
      }
    }

    // La embestida sacude la cámara, una sola vez al arrancar
    if (this.enemy.state === STATE.LUNGE && this._prevState !== STATE.LUNGE) this.ui.shake();
    this._prevState = this.enemy.state;

    // La aberración cromática crece con la presión de la mirada
    this.ui.setGaze(this.enemy.gazePressure);

    // En cuanto te clava la mirada, el canal es suyo
    this._entityCd = (this._entityCd || 0) - dt;
    if (this.enemy.justStartedStalk && this._entityCd <= 0) {
      this._entityCd = 16;
      this.copilot.hablaLaEntidad();
    }

    // El copiloto solo te avisa de ella si NO la estás viendo
    if (dEnemy < 7 && !this.enemy.watched && !agresivo && (this._nearCd || 0) <= 0) {
      this._nearCd = 20;
      this.copilot.evento('cerca');
    }
    this._nearCd = (this._nearCd || 0) - dt;

    this.ui.setBattery(this.player.battery);
    const proximidad = Math.max(0, 1 - dEnemy / 14);
    this.ui.setDread(Math.max(proximidad * (agresivo ? 0.9 : 0.4), this.enemy.gazePressure * 0.8));

    // Los fusibles giran: se ven desde lejos en la penumbra
    for (const f of this.fuses) if (!f.taken) f.mesh.rotation.y += dt * 1.4;
    if (this.doorOpened && this.exit.mesh.userData.light) {
      this.exit.mesh.userData.light.intensity = 2.2 + Math.sin(this.elapsed * 3) * 1.1;
    }

    if (caught) this.end(false);
    this.renderer.render(this.scene, this.camera);
  }
}

window.addEventListener('DOMContentLoaded', () => {
  // Aviso en móvil: sin teclado ni pointer lock no hay juego
  if (/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)) {
    document.getElementById('mobile-warning').classList.remove('hidden');
    return;
  }
  // Sin WebGL no hay nada que hacer: avisamos en pantalla en vez de morir en la consola
  if (!webglDisponible()) {
    document.getElementById('webgl-warning').classList.remove('hidden');
    return;
  }
  try {
    window.__game = new Game();
  } catch (e) {
    console.error(e);
    document.getElementById('webgl-warning').classList.remove('hidden');
  }
});
