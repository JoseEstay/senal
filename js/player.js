// Jugador en primera persona: movimiento, colisiones contra la grilla, linterna y ruido.
import * as THREE from 'three';
import { CONFIG } from './config.js';
import { isWall, worldToCell, cellToWorld, RUIDO_SUP } from './world.js';

export class Player {
  constructor(camera, grid, startCell, sup = null) {
    this.camera = camera;
    this.grid = grid;
    this.sup = sup;
    const w = cellToWorld(startCell.x, startCell.z);
    this.pos = new THREE.Vector3(w.x, CONFIG.EYE_HEIGHT, w.z);
    // Arrancamos mirando hacia un pasillo abierto, no contra el muro
    this.yaw = 0;
    for (const [dx, dz] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
      if (!isWall(this.grid, startCell.x + dx, startCell.z + dz)) {
        this.yaw = Math.atan2(-dx, -dz);
        break;
      }
    }
    this.pitch = 0;
    this.keys = Object.create(null);
    this.running = false;
    this.noise = 0;          // 0..1, lo que el enemigo "oye"
    this.battery = 1;        // 1..0
    this.bobPhase = 0;
    this.stepAccum = 0;
    this.moving = false;
    this.superficie = 0;

    this.flashlight = new THREE.SpotLight(0xffe9c4, 0, CONFIG.FLASHLIGHT_RANGE, CONFIG.FLASHLIGHT_ANGLE, 0.7, CONFIG.FLASHLIGHT_DECAY);
    this.flashlight.target.position.set(0, 0, -1);
    camera.add(this.flashlight);
    camera.add(this.flashlight.target);
    // Luz tenue pegada al jugador: sin esto los muros laterales son invisibles
    this.glow = new THREE.PointLight(0x8c93ac, CONFIG.GLOW_INTENSITY, 5, 1.6);
    camera.add(this.glow);
    this.flashOn = true;

    this._bindInput();
  }

  _bindInput() {
    this._onKeyDown = (e) => {
      // Escribiendo el apodo o una nota: el teclado no es del jugador
      const t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
      this.keys[e.code] = true;
      if (e.code === 'KeyF') this.flashOn = !this.flashOn;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    };
    this._onKeyUp = (e) => { this.keys[e.code] = false; };
    this._onMouse = (e) => {
      if (document.pointerLockElement === null) return;
      this.yaw -= e.movementX * CONFIG.MOUSE_SENS;
      this.pitch -= e.movementY * CONFIG.MOUSE_SENS;
      const lim = Math.PI / 2 - 0.05;
      this.pitch = Math.max(-lim, Math.min(lim, this.pitch));
    };
    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('mousemove', this._onMouse);
  }

  dispose() {
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    window.removeEventListener('mousemove', this._onMouse);
    // Sin esto, cada reinicio dejaría una linterna extra colgando de la cámara
    this.camera.remove(this.flashlight);
    this.camera.remove(this.flashlight.target);
    this.camera.remove(this.glow);
    this.flashlight.dispose();
    this.glow.dispose();
  }

  get cell() { return worldToCell(this.pos.x, this.pos.z); }

  /** Empuja la posición fuera de cualquier celda-muro que invada el radio del jugador. */
  _resolveCollisions(x, z) {
    const r = CONFIG.PLAYER_RADIUS;
    const { cx, cz } = worldToCell(x, z);
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = cx + dx, nz = cz + dz;
        if (!isWall(this.grid, nx, nz)) continue;
        const w = cellToWorld(nx, nz);
        const half = CONFIG.CELL / 2;
        // Punto más cercano del AABB de la celda al centro del jugador
        const nearX = Math.max(w.x - half, Math.min(x, w.x + half));
        const nearZ = Math.max(w.z - half, Math.min(z, w.z + half));
        const ddx = x - nearX, ddz = z - nearZ;
        const d2 = ddx * ddx + ddz * ddz;
        if (d2 >= r * r) continue;
        const d = Math.sqrt(d2);
        if (d > 1e-6) {
          x = nearX + (ddx / d) * r;
          z = nearZ + (ddz / d) * r;
        } else {
          // Centro exactamente dentro del muro: salimos por el eje menos profundo
          const px = half + r - Math.abs(x - w.x);
          const pz = half + r - Math.abs(z - w.z);
          if (px < pz) x += Math.sign(x - w.x || 1) * px;
          else z += Math.sign(z - w.z || 1) * pz;
        }
      }
    }
    return { x, z };
  }

  update(dt, audio) {
    let fx = 0, fz = 0;
    if (this.keys['KeyW'] || this.keys['ArrowUp']) fz -= 1;
    if (this.keys['KeyS'] || this.keys['ArrowDown']) fz += 1;
    if (this.keys['KeyA'] || this.keys['ArrowLeft']) fx -= 1;
    if (this.keys['KeyD'] || this.keys['ArrowRight']) fx += 1;

    this.running = !!(this.keys['ShiftLeft'] || this.keys['ShiftRight']) && (fx !== 0 || fz !== 0);
    const speed = this.running ? CONFIG.SPEED_RUN : CONFIG.SPEED_WALK;

    const len = Math.hypot(fx, fz);
    this.moving = len > 0;
    if (this.moving) {
      fx /= len; fz /= len;
      const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
      // Con yaw=0 la cámara mira hacia -Z: adelante = (-sin, -cos), derecha = (cos, -sin)
      const dx = (fx * cos + fz * sin) * speed * dt;
      const dz = (fz * cos - fx * sin) * speed * dt;
      const solved = this._resolveCollisions(this.pos.x + dx, this.pos.z + dz);
      this.pos.x = solved.x;
      this.pos.z = solved.z;

      // Pasos: suenan distinto según el suelo que pises
      this.stepAccum += (this.running ? 2.1 : 1.3) * dt;
      if (this.stepAccum >= 1) {
        this.stepAccum = 0;
        if (audio) audio.footstep(this.running, this.superficie);
      }
      this.bobPhase += dt * (this.running ? 11 : 7);
    } else {
      this.bobPhase += dt * 1.5;
    }

    // Ruido que percibe el enemigo. El agua y sobre todo el metal te delatan
    // mucho más lejos: correr por la pasarela es una decisión, no un detalle.
    const c = this.cell;
    this.superficie = (this.sup && this.sup[c.cz] && this.sup[c.cz][c.cx] !== undefined)
      ? this.sup[c.cz][c.cx] : 0;
    const mult = RUIDO_SUP[this.superficie] || 1;
    const target = this.moving ? (this.running ? 1 : 0.35) * mult : 0;
    this.noise += (target - this.noise) * Math.min(1, dt * 6);

    // Batería
    if (this.flashOn) this.battery = Math.max(0, this.battery - dt / CONFIG.BATTERY_SECONDS);

    let intensity = 0;
    if (this.flashOn && this.battery > 0) {
      intensity = CONFIG.FLASHLIGHT_INTENSITY;
      if (this.battery < CONFIG.BATTERY_LOW) {
        // Parpadeo cada vez más agresivo conforme se agota
        const sev = 1 - this.battery / CONFIG.BATTERY_LOW;
        const flick = Math.sin(this.bobPhase * 27) * Math.sin(this.bobPhase * 7.3);
        intensity *= flick > sev * 0.65 - 0.2 ? 1 : 0.12;
      }
    }
    this.flashlight.intensity += (intensity - this.flashlight.intensity) * Math.min(1, dt * 18);

    // Cámara
    const bob = this.moving ? Math.sin(this.bobPhase) * (this.running ? 0.07 : 0.04) : Math.sin(this.bobPhase) * 0.012;
    this.camera.position.set(this.pos.x, this.pos.y + bob, this.pos.z);
    this.camera.rotation.set(0, 0, 0);
    this.camera.rotateY(this.yaw);
    this.camera.rotateX(this.pitch);
  }
}
