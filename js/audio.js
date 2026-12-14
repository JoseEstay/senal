// Audio 100% procedural con Web Audio API. Cero archivos que descargar.
// La voz del copiloto usa SpeechSynthesis del navegador; al conectar AWS se
// reemplaza por el audio de Polly (ver speakFromUrl).

// Muestras reales. Todo lo que falte cae a la versión sintetizada, así que
// el juego nunca se queda mudo ni revienta por un archivo ausente.
const MUESTRAS = {
  ambiente: 'ambiente-cueva.mp3',
  ambienteB: 'ambiente-cueva-b.mp3',
  gritoLejano: 'grito-lejano.mp3',
  gota: ['gota-1.mp3', 'gota-2.mp3', 'gota-3.mp3', 'gota-4.mp3'],
  respiracion: 'entidad-respiracion.mp3',
  grito: ['entidad-grito-1.mp3', 'entidad-grito-2.mp3'],
  castaneteo: ['entidad-castaneteo-1.mp3', 'entidad-castaneteo-2.mp3',
               'entidad-castaneteo-3.mp3', 'entidad-castaneteo-4.mp3'],
  pasoSeco: ['paso-seco-1.mp3', 'paso-seco-2.mp3', 'paso-seco-3.mp3', 'paso-seco-4.mp3'],
  pasoMetal: ['paso-metal-1.mp3', 'paso-metal-2.mp3', 'paso-metal-3.mp3', 'paso-metal-4.mp3'],
  pasoMetalRun: ['paso-metal-run-1.mp3', 'paso-metal-run-2.mp3', 'paso-metal-run-3.mp3'],
  pasoAgua: ['paso-agua-1.mp3', 'paso-agua-2.mp3', 'paso-agua-3.mp3', 'paso-agua-4.mp3'],
  jugadorFuerte: 'jugador-respiracion-fuerte.mp3',
  jugadorCalma: 'jugador-respiracion-calma.mp3',
};
const RUTA_AUDIO = 'assets/audio/';
const MASTER_NORMAL = 0.9;
const MASTER_AGACHADO = 0.3;   // el resto del sonido mientras habla la entidad

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.ready = false;
    this.bufs = new Map();     // nombre de archivo -> AudioBuffer
    this.panico = 0;
    this.calma = 0;
    this.gotaReloj = 4 + Math.random() * 8;
    this.lejanoReloj = 80 + Math.random() * 70;
  }

  /** Carga en segundo plano: el juego arranca con sonido sintetizado y mejora solo. */
  async cargar() {
    if (!this.ctx) return;
    const nombres = [...new Set(Object.values(MUESTRAS).flat())];
    await Promise.all(nombres.map(async (n) => {
      try {
        const res = await fetch(RUTA_AUDIO + n);
        if (!res.ok) return;
        this.bufs.set(n, await this.ctx.decodeAudioData(await res.arrayBuffer()));
      } catch (e) { /* sin muestra: se usa el sintetizador */ }
    }));
    this._arrancarBucles();
  }

  buf(clave) {
    const v = MUESTRAS[clave];
    if (Array.isArray(v)) {
      const vivos = v.map((n) => this.bufs.get(n)).filter(Boolean);
      return vivos.length ? vivos[Math.floor(Math.random() * vivos.length)] : null;
    }
    return this.bufs.get(v) || null;
  }

  /** Dispara una muestra. Devuelve false si no está cargada. */
  sonar(clave, { vol = 1, rate = 1, pan = null, dest = null } = {}) {
    const b = this.buf(clave);
    if (!b || !this.ready) return false;
    const src = this.ctx.createBufferSource();
    src.buffer = b;
    src.playbackRate.value = rate;
    const g = this.ctx.createGain();
    g.gain.value = vol;
    src.connect(g).connect(dest || (pan || this.master));
    src.start();
    return true;
  }

  _bucleFuente(clave, destino, rate = 1) {
    const b = this.buf(clave);
    if (!b) return null;
    const src = this.ctx.createBufferSource();
    src.buffer = b;
    src.loop = true;
    src.playbackRate.value = rate;
    src.connect(destino);
    src.start();
    return src;
  }

  _arrancarBucles() {
    const ctx = this.ctx;

    // Ambiente: dos capas, la segunda más baja para dar textura
    // Capa principal: 97 s con los gritos lejanos dentro. Lo bastante larga
    // para que no se reconozca el bucle durante una partida entera.
    this.ambGain = ctx.createGain();
    this.ambGain.gain.value = 0.55;
    this.ambGain.connect(this.master);
    this._bucleFuente('ambiente', this.ambGain);
    // Capa secundaria, baja y a otra velocidad: su ciclo no coincide con el
    // de la principal, así que la combinación tarda muchísimo en repetirse.
    const gB = ctx.createGain();
    gB.gain.value = 0.17;
    gB.connect(this.master);
    this._bucleFuente('ambienteB', gB, 0.85);

    // Entidad: fuente posicional. Su respiración viene de su dirección real.
    this.panner = ctx.createPanner();
    this.panner.panningModel = 'HRTF';
    this.panner.distanceModel = 'inverse';
    this.panner.refDistance = 3.2;
    this.panner.maxDistance = 40;
    this.panner.rolloffFactor = 1.1;
    this.panner.connect(this.master);

    this.respGain = ctx.createGain();
    this.respGain.gain.value = 0;
    this.respGain.connect(this.panner);
    this.respSrc = this._bucleFuente('respiracion', this.respGain);

    // Respiración del jugador: dos bucles cruzados según el miedo
    this.jFuerteGain = ctx.createGain();
    this.jFuerteGain.gain.value = 0;
    this.jFuerteGain.connect(this.master);
    this._bucleFuente('jugadorFuerte', this.jFuerteGain);

    this.jCalmaGain = ctx.createGain();
    this.jCalmaGain.gain.value = 0;
    this.jCalmaGain.connect(this.master);
    this._bucleFuente('jugadorCalma', this.jCalmaGain);

    this.conMuestras = true;
  }

  /** Dónde está el oyente. El juego lo llama cada fotograma. */
  oyente(pos, yaw) {
    if (!this.ready) return;
    const l = this.ctx.listener;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    if (l.positionX) {
      const t = this.ctx.currentTime;
      l.positionX.setTargetAtTime(pos.x, t, 0.02);
      l.positionY.setTargetAtTime(pos.y, t, 0.02);
      l.positionZ.setTargetAtTime(pos.z, t, 0.02);
      l.forwardX.setTargetAtTime(fx, t, 0.02);
      l.forwardY.setTargetAtTime(0, t, 0.02);
      l.forwardZ.setTargetAtTime(fz, t, 0.02);
      l.upX.setTargetAtTime(0, t, 0.02);
      l.upY.setTargetAtTime(1, t, 0.02);
      l.upZ.setTargetAtTime(0, t, 0.02);
    } else if (l.setPosition) {
      l.setPosition(pos.x, pos.y, pos.z);
      l.setOrientation(fx, 0, fz, 0, 1, 0);
    }
  }

  /** Dónde está la entidad. */
  posEntidad(x, y, z) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    for (const p of [this.panner, this.vozPanner]) {
      if (!p) continue;
      if (p.positionX) {
        p.positionX.setTargetAtTime(x, t, 0.03);
        p.positionY.setTargetAtTime(y, t, 0.03);
        p.positionZ.setTargetAtTime(z, t, 0.03);
      } else if (p.setPosition) {
        p.setPosition(x, y, z);
      }
    }
  }

  /** Baja todo el mundo sonoro mientras habla la entidad, y lo devuelve despacio. */
  agachar(on) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(t);
    this.master.gain.setTargetAtTime(on ? MASTER_AGACHADO : MASTER_NORMAL, t, on ? 0.08 : 0.7);
  }

  /** El grito de la embestida: las dos tomas superpuestas, como pediste. */
  grito() {
    if (!this.ready) return;
    const a = this.bufs.get(MUESTRAS.grito[0]);
    const b = this.bufs.get(MUESTRAS.grito[1]);
    if (!a && !b) { this.growl(); return; }
    const lanzar = (buffer, vol, rate, retraso) => {
      if (!buffer) return;
      const src = this.ctx.createBufferSource();
      src.buffer = buffer;
      src.playbackRate.value = rate;
      const g = this.ctx.createGain();
      g.gain.value = vol;
      src.connect(g).connect(this.panner || this.master);
      src.start(this.ctx.currentTime + retraso);
    };
    lanzar(a, 0.68, 1.0, 0);
    lanzar(b, 0.48, 0.93, 0.06);   // la segunda, un pelo después y más grave
  }

  /** Debe llamarse desde un gesto del usuario (clic), o el navegador bloquea el audio. */
  init() {
    if (this.ready) return;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    this.ctx = new Ctx();
    const ctx = this.ctx;

    // Limitador final: con la entidad más fuerte, evita que el sonido sature.
    this.limitador = ctx.createDynamicsCompressor();
    this.limitador.threshold.value = -6;
    this.limitador.knee.value = 6;
    this.limitador.ratio.value = 12;
    this.limitador.attack.value = 0.003;
    this.limitador.release.value = 0.25;
    this.limitador.connect(ctx.destination);

    // master: todo el mundo sonoro. Se baja cuando la entidad habla.
    this.master = ctx.createGain();
    this.master.gain.value = MASTER_NORMAL;
    this.master.connect(this.limitador);

    // vozBus: la voz de la entidad. No se baja: es lo que tiene que oírse.
    this.vozBus = ctx.createGain();
    this.vozBus.gain.value = 1;
    this.vozBus.connect(this.limitador);

    // La voz de la entidad sale de su cuerpo cuando está cerca.
    this.vozPanner = ctx.createPanner();
    this.vozPanner.panningModel = 'HRTF';
    this.vozPanner.distanceModel = 'inverse';
    this.vozPanner.refDistance = 3;
    this.vozPanner.maxDistance = 40;
    this.vozPanner.rolloffFactor = 1.1;
    this.vozPanner.connect(this.vozBus);
    this.distEntidad = 99;

    // Buffer de ruido reutilizable
    const len = ctx.sampleRate * 2;
    this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

    // --- Zumbido ambiental grave y constante ---
    this.droneGain = ctx.createGain();
    this.droneGain.gain.value = 0.05;
    this.droneGain.connect(this.master);
    const drone = ctx.createOscillator();
    drone.type = 'sine';
    drone.frequency.value = 42;
    const droneLfo = ctx.createOscillator();
    droneLfo.frequency.value = 0.07;
    const droneLfoGain = ctx.createGain();
    droneLfoGain.gain.value = 5;
    droneLfo.connect(droneLfoGain).connect(drone.frequency);
    drone.connect(this.droneGain);
    drone.start(); droneLfo.start();

    // --- Subgrave de presencia ---
    // Antes aquí había ruido filtrado que subía de frecuencia con la cercanía:
    // eso es exactamente cómo se sintetiza una turbina, y sonaba a avión.
    // Ahora la cercanía se nota en el cuerpo (subgrave), en la respiración
    // y en el castañeteo. Nada de barridos de ruido.
    this.subGain = ctx.createGain();
    this.subGain.gain.value = 0;
    this.subGain.connect(this.master);
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.value = 38;
    const subLfo = ctx.createOscillator();
    subLfo.frequency.value = 0.23;
    const subLfoGain = ctx.createGain();
    subLfoGain.gain.value = 3.5;
    subLfo.connect(subLfoGain).connect(sub.frequency);
    sub.connect(this.subGain);
    sub.start(); subLfo.start();

    // Ritmos de respiración y castañeteo (los programa tick())
    this.breathRate = 0; this.breathClock = 0; this.breathIn = true;
    this.clickRate = 0; this.clickClock = 0;

    // --- Estática de radio ---
    this.staticGain = ctx.createGain();
    this.staticGain.gain.value = 0;
    this.staticGain.connect(this.vozBus);
    const staticFilter = ctx.createBiquadFilter();
    staticFilter.type = 'bandpass';
    staticFilter.frequency.value = 1900;
    staticFilter.Q.value = 0.8;
    staticFilter.connect(this.staticGain);
    const staticSrc = ctx.createBufferSource();
    staticSrc.buffer = this.noiseBuf;
    staticSrc.loop = true;
    staticSrc.connect(staticFilter);
    staticSrc.start();

    // --- Latido ---
    this.heartRate = 0;
    this.heartClock = 0;

    this.ready = true;
    this.cargar();   // en segundo plano: no bloquea el arranque
  }

  resume() { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume(); }

  _env(node, peak, attack, decay) {
    const t = this.ctx.currentTime;
    node.gain.cancelScheduledValues(t);
    node.gain.setValueAtTime(0.0001, t);
    node.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t + attack);
    node.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  }

  /**
   * Pasos. superficie: 0 seco, 1 agua, 2 metal.
   * No es adorno: el jugador aprende a reconocer dónde pisa sin mirar al suelo,
   * y eso le dice cuánto se está delatando.
   */
  footstep(running, superficie = 0) {
    if (!this.ready) return;

    // Primero las grabaciones; si no están, el sintetizador de siempre
    const clave = superficie === 1 ? 'pasoAgua'
                : superficie === 2 ? (running ? 'pasoMetalRun' : 'pasoMetal')
                : 'pasoSeco';
    if (this.sonar(clave, {
      vol: running ? 0.95 : 0.55,
      rate: (running ? 1.08 : 0.96) + (Math.random() - 0.5) * 0.12,
    })) return;

    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const g = ctx.createGain();

    if (superficie === 1) {
      // Agua: chapoteo, más agudo y con cola larga
      src.playbackRate.value = 1.1 + Math.random() * 0.5;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 0.7;
      bp.frequency.setValueAtTime(1500, ctx.currentTime);
      bp.frequency.exponentialRampToValueAtTime(600, ctx.currentTime + 0.22);
      src.connect(bp).connect(g).connect(this.master);
      this._env(g, running ? 0.2 : 0.11, 0.006, 0.26);
      src.start(); src.stop(ctx.currentTime + 0.4);
    } else if (superficie === 2) {
      // Metal: resonante, con un tono encima que delata la pasarela
      src.playbackRate.value = 1.3 + Math.random() * 0.4;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 2400 + Math.random() * 900;
      bp.Q.value = 5;
      src.connect(bp).connect(g).connect(this.master);
      this._env(g, running ? 0.17 : 0.095, 0.002, 0.2);
      src.start(); src.stop(ctx.currentTime + 0.35);

      const o = ctx.createOscillator();
      const og = ctx.createGain();
      o.type = 'triangle';
      o.frequency.value = 330 + Math.random() * 180;
      o.connect(og).connect(this.master);
      this._env(og, running ? 0.05 : 0.028, 0.003, 0.3);
      o.start(); o.stop(ctx.currentTime + 0.4);
    } else {
      // Seco: tierra y piedra, apagado
      src.playbackRate.value = 0.8 + Math.random() * 0.4;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = running ? 900 : 520;
      src.connect(lp).connect(g).connect(this.master);
      this._env(g, running ? 0.16 : 0.085, 0.004, 0.1);
      src.start(); src.stop(ctx.currentTime + 0.2);
    }
  }

  pickup() {
    if (!this.ready) return;
    const ctx = this.ctx;
    [660, 880, 1320].forEach((f, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'triangle';
      o.frequency.value = f;
      o.connect(g).connect(this.master);
      const t = ctx.currentTime + i * 0.07;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.1, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
      o.start(t);
      o.stop(t + 0.35);
    });
  }

  growl() {
    if (!this.ready) return;
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(70, ctx.currentTime);
    o.frequency.exponentialRampToValueAtTime(38, ctx.currentTime + 0.9);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 420;
    const g = ctx.createGain();
    o.connect(lp).connect(g).connect(this.master);
    this._env(g, 0.3, 0.05, 1.0);
    o.start();
    o.stop(ctx.currentTime + 1.2);
  }

  death() {
    if (!this.ready) return;
    if (this.respGain) this.respGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.2);
    if (this.jFuerteGain) this.jFuerteGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.3);
    if (this.jCalmaGain) this.jCalmaGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.3);
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(220, ctx.currentTime);
    o.frequency.exponentialRampToValueAtTime(28, ctx.currentTime + 1.6);
    const g = ctx.createGain();
    o.connect(g).connect(this.master);
    this._env(g, 0.42, 0.01, 1.8);
    o.start();
    o.stop(ctx.currentTime + 2);
    this.setDread(100, false);
  }

  victory() {
    if (!this.ready) return;
    const ctx = this.ctx;
    [392, 523, 659, 784].forEach((f, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.value = f;
      o.connect(g).connect(this.master);
      const t = ctx.currentTime + i * 0.16;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.13, t + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.0);
      o.start(t);
      o.stop(t + 1.1);
    });
  }

  doorOpen() {
    if (!this.ready) return;
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(200, ctx.currentTime);
    f.frequency.linearRampToValueAtTime(1200, ctx.currentTime + 1.4);
    const g = ctx.createGain();
    src.connect(f).connect(g).connect(this.master);
    this._env(g, 0.22, 0.2, 1.3);
    src.start();
    src.stop(ctx.currentTime + 1.6);
  }

  /** Respiración húmeda. Lo que oyes cuando la tienes cerca. */
  breath(inhala) {
    if (!this.ready) return;
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.playbackRate.value = 0.55 + Math.random() * 0.2;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 1.1;
    const f0 = inhala ? 300 : 480;
    bp.frequency.setValueAtTime(f0, ctx.currentTime);
    bp.frequency.linearRampToValueAtTime(inhala ? 520 : 260, ctx.currentTime + 0.5);
    const g = ctx.createGain();
    src.connect(bp).connect(g).connect(this.master);
    this._env(g, 0.06, inhala ? 0.22 : 0.1, 0.42);
    src.start();
    src.stop(ctx.currentTime + 0.8);
  }

  /** Castañeteo seco de mandíbulas. Corto, agudo, irregular. */
  click() {
    if (!this.ready) return;
    // Sale por el panner de la entidad: el castañeteo viene de donde ella está
    if (this.sonar('castaneteo', {
      vol: 1.3 + Math.random() * 0.5,
      rate: 0.88 + Math.random() * 0.34,
      pan: this.panner || this.master,
    })) return;
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.playbackRate.value = 1.4 + Math.random() * 1.2;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1900 + Math.random() * 1400;
    const g = ctx.createGain();
    src.connect(hp).connect(g).connect(this.master);
    this._env(g, 0.028 + Math.random() * 0.02, 0.002, 0.016);
    src.start();
    src.stop(ctx.currentTime + 0.05);
  }

  /** Cercanía: subgrave, ritmo de respiración, castañeteo y latido. */
  setDread(distance, chasing) {
    if (!this.ready) return;
    this.distEntidad = distance;
    const near = Math.max(0, 1 - distance / 22);
    this.subGain.gain.setTargetAtTime(
      Math.min(0.1, near * near * (chasing ? 0.11 : 0.06)), this.ctx.currentTime, 0.45);
    this.heartRate = near > 0.25 ? 0.75 + near * 1.9 : 0;
    this.panicoObj = Math.min(1, near * (chasing ? 1.5 : 0.9));

    if (this.conMuestras) {
      // Con grabaciones: la respiración de la entidad sale de su posición
      const t = this.ctx.currentTime;
      this.respGain.gain.setTargetAtTime(Math.min(1.5, near * 2.4), t, 0.3);
      if (this.respSrc) {
        this.respSrc.playbackRate.setTargetAtTime(chasing ? 1.25 : 0.92, t, 0.5);
      }
      this.breathRate = 0;
      this.clickRate = near > 0.32 ? (near - 0.32) * (chasing ? 9 : 4.2) : 0;
    } else {
      this.breathRate = near > 0.12 ? 0.3 + near * (chasing ? 1.5 : 0.75) : 0;
      this.clickRate = near > 0.3 ? (near - 0.3) * (chasing ? 11 : 4.5) : 0;
    }
  }

  /** Programa respiración, castañeteo y latido. Se llama cada frame. */
  tick(dt) {
    if (!this.ready) return;

    if (this.conMuestras) {
      const t = this.ctx.currentTime;

      // Pánico: sube rápido, baja lento. El alivio tarda en llegar.
      const obj = this.panicoObj || 0;
      const vel = obj > this.panico ? 2.5 : 0.35;
      this.panico += (obj - this.panico) * Math.min(1, dt * vel);
      // Al bajar el pánico queda un rato de respiración recuperándose
      if (this.panico > 0.5) this.calma = 1;
      else this.calma = Math.max(0, this.calma - dt / 14);

      this.jFuerteGain.gain.setTargetAtTime(Math.pow(this.panico, 1.4) * 0.8, t, 0.25);
      this.jCalmaGain.gain.setTargetAtTime(this.calma * (1 - this.panico) * 0.55, t, 0.6);

      // Gotas sueltas alrededor del jugador
      this.gotaReloj -= dt;
      if (this.gotaReloj <= 0) {
        this.gotaReloj = 5 + Math.random() * 11;
        const p = this.ctx.createPanner();
        p.panningModel = 'HRTF';
        p.refDistance = 2; p.maxDistance = 30; p.rolloffFactor = 1.6;
        const a = Math.random() * Math.PI * 2, r = 3 + Math.random() * 9;
        const l = this.ctx.listener;
        const lx = l.positionX ? l.positionX.value : 0;
        const lz = l.positionZ ? l.positionZ.value : 0;
        if (p.positionX) {
          p.positionX.value = lx + Math.cos(a) * r;
          p.positionY.value = 2.2;
          p.positionZ.value = lz + Math.sin(a) * r;
        }
        p.connect(this.master);
        this.sonar('gota', { vol: 0.5 + Math.random() * 0.4, rate: 0.85 + Math.random() * 0.4, pan: p });
      }

      // Alguien gritando muy lejos, de vez en cuando
      this.lejanoReloj -= dt;
      if (this.lejanoReloj <= 0) {
        this.lejanoReloj = 95 + Math.random() * 100;
        this.sonar('gritoLejano', { vol: 0.42, rate: 0.93 + Math.random() * 0.14 });
      }
    }

    if (this.breathRate > 0) {
      this.breathClock += dt * this.breathRate;
      if (this.breathClock >= 1) {
        this.breathClock = 0;
        this.breath(this.breathIn);
        this.breathIn = !this.breathIn;
      }
    }

    if (this.clickRate > 0) {
      this.clickClock += dt * this.clickRate;
      if (this.clickClock >= 1) {
        // Irregular a propósito: un ritmo constante deja de inquietar
        this.clickClock = -Math.random() * 0.8;
        this.click();
        if (Math.random() < 0.45) setTimeout(() => this.click(), 40 + Math.random() * 70);
      }
    }

    if (this.heartRate <= 0) return;
    this.heartClock += dt * this.heartRate;
    if (this.heartClock >= 1) {
      this.heartClock = 0;
      const ctx = this.ctx;
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(64, ctx.currentTime);
      o.frequency.exponentialRampToValueAtTime(34, ctx.currentTime + 0.16);
      const g = ctx.createGain();
      o.connect(g).connect(this.master);
      this._env(g, 0.26, 0.012, 0.19);
      o.start();
      o.stop(ctx.currentTime + 0.25);
    }
  }

  radioStatic(on, level = 0.055) {
    if (!this.ready) return;
    this.staticGain.gain.setTargetAtTime(on ? level : 0, this.ctx.currentTime, 0.08);
  }

  /**
   * Voz del copiloto con el sintetizador del navegador.
   * Cuando conectes Polly, usa speakFromUrl() en su lugar.
   */
  speak(text, onEnd, opts = {}) {
    this.callar();
    this.radioStatic(true, opts.static ?? 0.055);
    if (opts.entidad) this.agachar(true);
    let fin = false;
    const finish = () => {
      if (fin) return;
      fin = true;
      if (opts.entidad) this.agachar(false);
      this.radioStatic(false);
      if (onEnd) onEnd();
    };
    if (!('speechSynthesis' in window)) {
      setTimeout(finish, Math.min(6000, 900 + text.length * 55));
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      const voices = window.speechSynthesis.getVoices();
      const es = voices.find((v) => /es(-|_)/i.test(v.lang));
      if (es) u.voice = es;
      u.lang = es ? es.lang : 'es-ES';
      u.rate = opts.rate ?? 0.95;
      u.pitch = opts.pitch ?? 0.7;
      u.onend = finish;
      u.onerror = finish;
      window.speechSynthesis.speak(u);
      // Red de seguridad: algunos navegadores no disparan onend
      setTimeout(() => { if (!window.speechSynthesis.speaking) finish(); }, 1000 + text.length * 90);
    } catch (e) {
      finish();
    }
  }

  /** Corta la voz que esté sonando (Polly o navegador). */
  callar() {
    if (this._voz) {
      const v = this._voz;
      this._voz = null;
      v.onended = v.onerror = null;
      v.pause();
    }
    try { if ('speechSynthesis' in window) window.speechSynthesis.cancel(); } catch { /* nada */ }
  }

  /**
   * Reproduce audio de Polly (base64 mp3 devuelto por el Lambda).
   * onStart(segundos) se llama justo cuando empieza a sonar, con la duración real,
   * para que el subtítulo aparezca y avance al mismo ritmo que la voz.
   */
  speakFromUrl(dataUrl, onEnd, onStart, opts = {}) {
    this.callar();
    const a = new Audio(dataUrl);
    this._voz = a;
    const entidad = !!opts.entidad && this.ready;
    if (entidad) this._vozEnEspacio(a);
    let fin = false;
    const finish = () => {
      if (fin) return;
      fin = true;
      if (this._voz === a) this._voz = null;
      if (entidad) this.agachar(false);
      this.radioStatic(false);
      if (onEnd) onEnd();
    };
    if (entidad) this.agachar(true);
    a.onended = finish;
    a.onerror = finish;
    a.onplaying = () => {
      a.onplaying = null;
      this.radioStatic(true, opts.static ?? 0.03);
      if (onStart) onStart(Number.isFinite(a.duration) ? a.duration : 0);
    };
    a.play().catch(finish);
  }

  /**
   * Mete una voz en el motor de audio: una parte sale del cuerpo de la entidad
   * (posicional, HRTF) y otra por la radio (filtrada). Cerca domina el cuerpo;
   * lejos, la radio. Si el navegador no lo permite, suena tal cual.
   */
  _vozEnEspacio(a) {
    try {
      const ctx = this.ctx;
      const src = ctx.createMediaElementSource(a);
      const cerca = Math.max(0, Math.min(1, 1 - (this.distEntidad - 3) / 14));

      const cuerpo = ctx.createGain();
      cuerpo.gain.value = 0.25 + cerca * 1.35;
      src.connect(cuerpo).connect(this.vozPanner);

      const radio = ctx.createBiquadFilter();
      radio.type = 'bandpass';
      radio.frequency.value = 1400;
      radio.Q.value = 0.7;
      const radioGain = ctx.createGain();
      radioGain.gain.value = 1 - cerca * 0.75;
      src.connect(radio).connect(radioGain).connect(this.vozBus);
    } catch (e) {
      // Ya conectada o no soportado: la voz suena por la salida normal.
    }
  }
}
