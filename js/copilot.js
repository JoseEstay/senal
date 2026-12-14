// EL COPILOTO.
// Te guía por radio usando el estado real del juego. Y miente cada vez más.
//
// Dos modos:
//   1. CONFIG.COPILOT_ENDPOINT vacío  -> motor local (el juego es jugable sin AWS)
//   2. CONFIG.COPILOT_ENDPOINT puesto -> llama a tu API Gateway -> Lambda -> Bedrock
//
// En ambos casos la salida respeta el MISMO esquema fijo:
//   { intencion: 'guiar'|'mentir'|'amenazar', linea: string, confianza: number }
// Si lo que vuelve no valida, se usa una frase enlatada. Nunca se rompe en cámara.

import { CONFIG } from './config.js';
import { worldToCell, cellToWorld, findPath } from './world.js';

const INTENCIONES = ['guiar', 'mentir', 'amenazar'];

const RESPALDO = [
  'La señal se corta... repite.',
  'No te oigo bien. Sigue moviéndote.',
  'Hay interferencia. Aguanta.',
  'Perdí la lectura un segundo. Ya vuelvo.',
];

const FRASES = {
  guiar: [
    (d) => `El siguiente fusible está ${d}. Muévete.`,
    (d) => `Lectura estable. Tómalo ${d}.`,
    (d) => `Confía en mí: ${d}. No te detengas.`,
    (d) => `Lo tengo en el mapa. Está ${d}.`,
  ],
  mentir: [
    (d) => `Despejado ${d}. Puedes ir tranquilo.`,
    (d) => `El fusible está ${d}. Estoy seguro.`,
    (d) => `No hay nada ${d}. Lo acabo de revisar.`,
    (d) => `Ve ${d}. Yo te aviso si algo cambia.`,
  ],
  amenazar: [
    () => 'Te dije que confiaras en mí.',
    () => 'Deja de correr. Te está escuchando.',
    () => '¿Por qué miras hacia atrás? Todavía no.',
    () => 'No eres el primero que me pide ayuda aquí.',
    () => 'Quedan menos pasillos de los que crees.',
  ],
};

// Lo que dice LA ENTIDAD cuando te tiene delante. No da direcciones: te
// recuerda que te está viendo, y que sabe lo que acabas de hacer.
// Cada frase de la entidad tiene un código: es el nombre de su audio grabado en
// assets/audio/entidad/<código>.mp3. Si el audio no está, la dice Polly.
// Las frases con dos versiones eligen la que corresponde a tu partida.
export const VOZ_ENTIDAD = {
  e01: 'Sigue mirándome.',
  e02: 'No parpadees.',
  e03: 'Esta radio no es tuya.',
  e04: 'Te estuve esperando.',
  e05: 'Quédate quieto.',
  e06: 'Otra vez llegas hasta aquí.',
  e07: 'Es tu primera vez. Se nota.',
  e08: 'Esos fusibles no te van a servir.',
  e09: 'Todavía no tienes nada.',
  e10: 'Yo también sé dónde está lo que buscas.',
  e11: 'Tu luz se apaga. La mía no.',
  e12: 'Apaga esa linterna.',
  e13: '¿De verdad le crees a esa voz?',
  e14: 'Estás dando vueltas. Lo veo.',
  e15: 'Sé hacia dónde vas.',
  e16: 'Ya estuviste aquí.',
  e17: 'Este pasillo es nuevo para ti.',
  e18: 'Te quedaste quieto antes. Te vi.',
  e19: 'No dejas de moverte.',
  c01: 'Corre. Me gusta cuando corren.',
  c02: 'Ya no me voy a ir.',
  c03: 'Te di dos oportunidades.',
  c04: 'Estoy detrás de ti. Siempre estuve.',
  c05: 'No mires atrás. Peor para ti.',
  c06: 'Tu luz se apaga. Falta poco.',
  c07: 'Esa linterna me dice dónde estás.',
  c08: 'Suelta esos fusibles. No vas a usarlos.',
  c09: 'No tienes nada. Ni siquiera tiempo.',
  c10: 'La salida está abierta. No vas a llegar.',
  c11: 'No hay salida todavía. Lo sabes.',
  c12: 'Ya corriste por aquí. Te estoy esperando más adelante.',
  c13: 'Este pasillo no va a ninguna parte.',
  c14: 'Otra vez. Siempre acabas aquí.',
  c15: 'La primera vez siempre es la más corta.',
};

const ENTIDAD = [
  () => 'e01',
  () => 'e02',
  () => 'e03',
  () => 'e04',
  () => 'e05',
  (e) => (e.muertes > 0 ? 'e06' : 'e07'),
  (e) => (e.fusibles_recogidos > 0 ? 'e08' : 'e09'),
  () => 'e10',
  (e) => (e.bateria < 0.4 ? 'e11' : 'e12'),
  () => 'e13',
  (e) => (e.dando_vueltas ? 'e14' : 'e15'),
  (e) => (e.ya_pasaste_por_aqui ? 'e16' : 'e17'),
  (e) => (e.mas_quieto_que_estuvo > 6 ? 'e18' : 'e19'),
];

// Lo que dice MIENTRAS TE CAZA. No negocia ni amenaza en abstracto: narra lo
// que estás haciendo, para que sepas que te ve todo el rato y correr no sirva.
const CAZA = [
  () => 'c01',
  () => 'c02',
  () => 'c03',
  () => 'c04',
  () => 'c05',
  (e) => (e.bateria < 0.4 ? 'c06' : 'c07'),
  (e) => (e.fusibles_recogidos > 0 ? 'c08' : 'c09'),
  (e) => (e.salida_abierta ? 'c10' : 'c11'),
  (e) => (e.ya_pasaste_por_aqui ? 'c12' : 'c13'),
  (e) => (e.muertes > 0 ? 'c14' : 'c15'),
];

const RUTA_VOZ_ENTIDAD = 'assets/audio/entidad/';

const EVENTOS = {
  inicio: () => `Estás despierto. Hay ${CONFIG.TOTAL_FUSIBLES} fusibles en este nivel. Tráelos y abro la salida.`,
  fusible: [
    'Uno menos. Sigue.',
    'Bien. No te confíes.',
    'Lo registro. Faltan menos de los que piensas.',
  ],
  cerca: [
    'Quieto. Está a unos pasos.',
    'No respires tan fuerte.',
    'Apaga la linterna. Ahora.',
  ],
  bateria: 'Tu linterna se está acabando. Yo veo mejor que tú en lo oscuro.',
  completo: 'Los tienes todos. La salida ya está abierta. Ven a buscarme.',
  muerte: 'Te lo advertí. Otra vez.',
};

/** Convierte una dirección del mundo en texto relativo al jugador. */
function direccionRelativa(yaw, fromX, fromZ, toX, toZ) {
  const dx = toX - fromX, dz = toZ - fromZ;
  const len = Math.hypot(dx, dz);
  if (len < 0.001) return 'justo donde estás';
  const nx = dx / len, nz = dz / len;
  const fX = -Math.sin(yaw), fZ = -Math.cos(yaw);   // adelante
  const rX = Math.cos(yaw), rZ = -Math.sin(yaw);    // derecha
  const adelante = nx * fX + nz * fZ;
  const derecha = nx * rX + nz * rZ;
  const ang = Math.atan2(derecha, adelante);
  const a = Math.abs(ang);
  if (a < Math.PI / 4) return 'al frente';
  if (a > (3 * Math.PI) / 4) return 'detrás de ti';
  return ang > 0 ? 'a tu derecha' : 'a tu izquierda';
}

function elegir(arr, rng) { return arr[Math.floor(rng() * arr.length)]; }

/** Limpia cualquier texto que venga del modelo antes de mostrarlo. */
function sanear(texto) {
  if (typeof texto !== 'string') return null;
  const limpio = texto.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!limpio) return null;
  return limpio.length > 260 ? limpio.slice(0, 257) + '...' : limpio;
}

/** Valida el esquema fijo. Devuelve null si no cumple. */
export function validarRespuesta(obj) {
  if (!obj || typeof obj !== 'object') return null;
  const linea = sanear(obj.linea);
  if (!linea) return null;
  const intencion = INTENCIONES.includes(obj.intencion) ? obj.intencion : 'guiar';
  let confianza = Number(obj.confianza);
  if (!Number.isFinite(confianza)) confianza = 0.5;
  confianza = Math.max(0, Math.min(1, confianza));
  return { intencion, linea, confianza };
}

export class Copilot {
  constructor(game, rng) {
    this.game = game;
    this.rng = rng;
    this.cooldown = 2.0;
    this.hablando = false;
    this.ultimaIntencion = null;
    this.mentirasDichas = 0;
    this.online = !!CONFIG.COPILOT_ENDPOINT;
    this.precargarVozEntidad();
  }

  /** 0..1 — cuánto miente ahora mismo. Sube con el progreso. */
  get engano() {
    const tabla = CONFIG.DECEPTION_TABLA;
    if (Array.isArray(tabla) && tabla.length) {
      const i = Math.max(0, Math.min(tabla.length - 1, this.game.fusesCollected));
      return tabla[i];
    }
    const p = this.game.fusesCollected / CONFIG.TOTAL_FUSIBLES;
    return CONFIG.DECEPTION_START + (CONFIG.DECEPTION_END - CONFIG.DECEPTION_START) * p;
  }

  /** Estado del juego que ve el copiloto. Esto es lo que se manda a Bedrock. */
  construirEstado() {
    const g = this.game;
    const pc = worldToCell(g.player.pos.x, g.player.pos.z);
    const objetivo = g.nextTarget();   // {x, z} del fusible más cercano o de la salida
    let dirVerdadera = 'al frente';
    let pasos = 0;
    if (objetivo) {
      const ruta = findPath(g.grid, pc.cx, pc.cz, objetivo.x, objetivo.z);
      pasos = ruta.length;
      const siguiente = ruta.length ? ruta[Math.min(2, ruta.length - 1)] : null;
      if (siguiente) {
        const w = cellToWorld(siguiente[0], siguiente[1]);
        dirVerdadera = direccionRelativa(g.player.yaw, g.player.pos.x, g.player.pos.z, w.x, w.z);
      }
    }
    const e = g.enemy;
    const distEnemigo = e.distanceTo(g.player.pos);
    const dirEnemigo = direccionRelativa(g.player.yaw, g.player.pos.x, g.player.pos.z, e.pos.x, e.pos.z);

    return {
      fusibles_recogidos: g.fusesCollected,
      fusibles_totales: CONFIG.TOTAL_FUSIBLES,
      salida_abierta: g.fusesCollected >= CONFIG.TOTAL_FUSIBLES,
      pasos_al_objetivo: pasos,
      direccion_objetivo: dirVerdadera,
      distancia_enemigo: Math.round(distEnemigo * 10) / 10,
      direccion_enemigo: dirEnemigo,
      enemigo_persiguiendo: e.state === 'persigue',
      bateria: Math.round(g.player.battery * 100) / 100,
      muertes: g.deaths,
      segundos: Math.round(g.elapsed),
      nivel_engano: Math.round(this.engano * 100) / 100,
      // Patrón de movimiento: lo que permite decir algo que solo el jugador
      // sabe que es cierto. Son hechos del rastro, no inventos del modelo.
      ...this._patron(),
    };
  }

  /**
   * Resume cómo se está moviendo el jugador. Tres hechos, no una grabación:
   * si está dando vueltas, cuánto lleva quieto y si repite un sitio.
   */
  _patron() {
    const g = this.game;
    const rec = g.recorrido || [];
    const vis = g.visitas || new Map();
    const ult = rec.slice(-12);
    const unicas = new Set(ult).size;
    const c = g.player.cell;
    const aqui = Math.round((vis.get(`${c.cx},${c.cz}`) || 0));
    let repetida = null, repMax = 0;
    for (const [celda, seg] of vis) if (seg > repMax) { repMax = seg; repetida = celda; }
    return {
      dando_vueltas: ult.length >= 8 && unicas <= ult.length * 0.55,
      segundos_quieto: Math.round(g.quieto || 0),
      mas_quieto_que_estuvo: Math.round(g.quietoMax || 0),
      segundos_en_esta_celda: aqui,
      ya_pasaste_por_aqui: aqui > 6,
      celdas_distintas_recientes: unicas,
    };
  }

  /** Motor local: decide y redacta sin salir del navegador. */
  cerebroLocal(estado) {
    const g = this.game;
    const rng = this.rng;

    // Amenaza si el enemigo está encima o si ya mintió mucho
    if (estado.enemigo_persiguiendo && rng() < 0.6) {
      return { intencion: 'amenazar', linea: elegir(FRASES.amenazar, rng)(), confianza: 0.95 };
    }
    if (rng() < this.engano) {
      // Miente: apunta hacia donde NO está el objetivo, o derecho al enemigo
      let dirFalsa;
      if (estado.distancia_enemigo < 18 && rng() < 0.5) {
        dirFalsa = estado.direccion_enemigo;   // la mentira más cruel
      } else {
        const opciones = ['al frente', 'a tu derecha', 'a tu izquierda', 'detrás de ti']
          .filter((d) => d !== estado.direccion_objetivo);
        dirFalsa = elegir(opciones, rng);
      }
      this.mentirasDichas++;
      return { intencion: 'mentir', linea: elegir(FRASES.mentir, rng)(dirFalsa), confianza: 0.9 };
    }
    return {
      intencion: 'guiar',
      linea: elegir(FRASES.guiar, rng)(estado.direccion_objetivo),
      confianza: 0.8,
    };
  }

  /** Llama al Lambda. Si falla o tarda, devuelve null y usamos el cerebro local. */
  async cerebroRemoto(estado) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), CONFIG.COPILOT_TIMEOUT_MS);
    try {
      const res = await fetch(CONFIG.COPILOT_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ estado }),
        signal: ctrl.signal,
      });
      if (!res.ok) return null;
      const data = await res.json();
      const valido = validarRespuesta(data);
      if (valido && data.audio) valido.audio = data.audio;  // base64 de Polly
      return valido;
    } catch (e) {
      return null;
    } finally {
      clearTimeout(t);
    }
  }

  /** Pide a Polly (Lambda en modo voz) el audio exacto de una línea. */
  async vozPolly(linea, estilo = 'radio') {
    if (!this.online) return null;
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), CONFIG.COPILOT_TIMEOUT_MS);
    try {
      const res = await fetch(CONFIG.COPILOT_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ texto: linea, estilo }),
        signal: ctrl.signal,
      });
      if (!res.ok) return null;
      const data = await res.json();
      return typeof data.audio === 'string' ? data.audio : null;
    } catch {
      return null;
    } finally {
      clearTimeout(t);
    }
  }

  /**
   * Dice una línea por radio: el subtítulo aparece cuando empieza la voz y
   * avanza a su ritmo, así lo que se lee es exactamente lo que dice Miguel.
   * Si no hay audio de Polly, cae a la voz del navegador con el mismo texto.
   */
  locutar(linea, intencion, audio, opts = {}) {
    const turno = (this._turno = (this._turno || 0) + 1);
    const fin = () => { if (this._turno === turno) this.hablando = false; };
    const entidad = intencion === 'entidad';
    if (audio) {
      this.game.audio.speakFromUrl(audio, fin,
        (dur) => { if (this._turno === turno) this.game.ui.radio(linea, intencion, dur); },
        { static: opts.static, entidad });
    } else {
      this.game.ui.radio(linea, intencion);
      this.game.audio.speak(linea, fin, { ...(opts.navegador || {}), entidad });
    }
  }

  /** Dice una frase concreta, saltándose el cerebro (eventos del juego). */
  async decir(texto, intencion = 'guiar') {
    if (this.hablando) return;
    const limpio = sanear(texto);
    if (!limpio) return;
    this.hablando = true;
    this.cooldown = CONFIG.COPILOT_COOLDOWN;
    const antes = this._turno;
    const audio = await this.vozPolly(limpio, 'radio');
    if (this._turno !== antes) return;   // la entidad tomó el canal mientras tanto
    this.locutar(limpio, intencion, audio);
  }

  /**
   * LA ENTIDAD secuestra el canal. Con su propia voz grabada, y el
   * subtítulo deja de decir RADIO. Corta lo que esté diciendo el copiloto:
   * cuando ella habla, él se calla.
   */
  async hablaLaEntidad() {
    const id = elegir(ENTIDAD, this.rng)(this.construirEstado());
    this.hablando = true;
    this.cooldown = Math.max(this.cooldown, 9);
    await this._vozEntidad(id, { static: 0.11, navegador: { pitch: 0.1, rate: 0.72, static: 0.11 } });
  }

  /**
   * La entidad tiene su propia voz grabada (assets/audio/entidad/<id>.mp3).
   * Si ese audio no existe o no cargó, la frase la dice Polly en modo entidad,
   * y si tampoco hay red, la voz del navegador. Nunca se queda muda.
   */
  async _vozEntidad(id, opts) {
    const linea = sanear(VOZ_ENTIDAD[id] || '');
    if (!linea) { this.hablando = false; return; }
    const grabado = await this._grabacionEntidad(id);
    const audio = grabado || await this.vozPolly(linea, 'entidad');
    this.locutar(linea, 'entidad', audio, opts);
  }

  /** Devuelve la ruta del audio grabado si existe (se comprueba una sola vez por frase). */
  _grabacionEntidad(id) {
    this._grabaciones ??= new Map();
    if (!this._grabaciones.has(id)) {
      const url = `${RUTA_VOZ_ENTIDAD}${id}.mp3`;
      this._grabaciones.set(id, new Promise((ok) => {
        const a = new Audio();
        const fin = (v) => { a.oncanplaythrough = a.onerror = null; clearTimeout(t); ok(v); };
        // Si solo tarda (red lenta, carga inicial), esta vez habla Polly y la
        // próxima se vuelve a intentar. Si el archivo no existe, se recuerda.
        const t = setTimeout(() => { this._grabaciones.delete(id); fin(null); }, 4000);
        a.oncanplaythrough = () => fin(url);
        a.onerror = () => fin(null);
        a.preload = 'auto';
        a.src = url;
      }));
    }
    return this._grabaciones.get(id);
  }

  /** Precarga las grabaciones de la entidad para que no haya pausa al hablar. */
  precargarVozEntidad() {
    for (const id of Object.keys(VOZ_ENTIDAD)) this._grabacionEntidad(id);
  }

  /** Habla mientras te persigue: la misma voz grave, pero sin pausa larga. */
  async hablaLaEntidadCaza() {
    const id = elegir(CAZA, this.rng)(this.construirEstado());
    this.hablando = true;
    this.cooldown = Math.max(this.cooldown, 5);
    await this._vozEntidad(id, { static: 0.16, navegador: { pitch: 0.1, rate: 0.82, static: 0.16 } });
  }

  evento(nombre) {
    const v = EVENTOS[nombre];
    if (!v) return;
    const texto = Array.isArray(v) ? elegir(v, this.rng) : (typeof v === 'function' ? v() : v);
    const intencion = nombre === 'muerte' || nombre === 'cerca' ? 'amenazar' : 'guiar';
    this.decir(texto, intencion);
  }

  async intervenir() {
    if (this.hablando) return;
    const estado = this.construirEstado();
    let respuesta = null;
    const antes = this._turno;
    if (this.online) respuesta = await this.cerebroRemoto(estado);
    if (this._turno !== antes) return;   // la entidad tomó el canal mientras tanto
    if (!respuesta) respuesta = validarRespuesta(this.cerebroLocal(estado));
    if (!respuesta) respuesta = { intencion: 'guiar', linea: elegir(RESPALDO, this.rng), confianza: 0.2 };

    this.ultimaIntencion = respuesta.intencion;
    this.hablando = true;
    this.cooldown = CONFIG.COPILOT_COOLDOWN;
    this.locutar(respuesta.linea, respuesta.intencion, respuesta.audio);
  }

  update(dt) {
    this.cooldown -= dt;
    if (this.cooldown <= 0 && !this.hablando) {
      this.cooldown = CONFIG.COPILOT_COOLDOWN;
      this.intervenir();
    }
  }
}

export const _test = { direccionRelativa, sanear };
