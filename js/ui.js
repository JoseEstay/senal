// HUD, pantallas y subtítulos de la radio.
import { CONFIG } from './config.js';

export class UI {
  constructor() {
    this.el = {
      start: document.getElementById('start'),
      hud: document.getElementById('hud'),
      fuses: document.getElementById('fuses'),
      battery: document.getElementById('battery-fill'),
      radio: document.getElementById('radio'),
      radioText: document.getElementById('radio-text'),
      radioTag: document.getElementById('radio-tag'),
      over: document.getElementById('over'),
      overTitle: document.getElementById('over-title'),
      overText: document.getElementById('over-text'),
      overBtn: document.getElementById('over-btn'),
      vignette: document.getElementById('vignette'),
      hint: document.getElementById('hint'),
      mode: document.getElementById('mode'),
      flash: document.getElementById('flash'),
      scene: document.getElementById('scene'),
    };
    this._radioTimer = null;
    this._typeTimer = null;
  }

  /** Presión de la mirada (0..1) -> aberración cromática en los bordes. */
  setGaze(p) {
    document.documentElement.style.setProperty('--gaze', p.toFixed(3));
  }

  /** Sacudida de cámara. Se reinicia aunque ya estuviera corriendo. */
  shake() {
    const s = this.el.scene;
    if (!s) return;
    s.classList.remove('shake');
    void s.offsetWidth;          // fuerza reflow para poder relanzar la animación
    s.classList.add('shake');
    setTimeout(() => s.classList.remove('shake'), 520);
  }

  /** Fogonazo rojo. */
  flash() {
    const f = this.el.flash;
    if (!f) return;
    f.classList.remove('on');
    void f.offsetWidth;
    f.classList.add('on');
    setTimeout(() => f.classList.remove('on'), 1250);
  }

  /** Interferencia de vídeo mientras la entidad tiene el canal. */
  setEntity(on) {
    document.body.classList.toggle('entidad', !!on);
  }

  setMode(online) {
    if (!this.el.mode) return;
    this.el.mode.textContent = online ? 'COPILOTO: AWS · LAMBDA + POLLY' : 'COPILOTO: LOCAL';
    this.el.mode.style.color = online ? '#7fe3a0' : '#8a8a95';
  }

  showStart(show) { this.el.start.classList.toggle('hidden', !show); }
  showHud(show) { this.el.hud.classList.toggle('hidden', !show); }

  setFuses(n) {
    this.el.fuses.textContent = `${n} / ${CONFIG.TOTAL_FUSIBLES}`;
  }

  setBattery(v) {
    this.el.battery.style.width = `${Math.max(0, v * 100).toFixed(1)}%`;
    this.el.battery.style.background = v < CONFIG.BATTERY_LOW ? '#c0392b' : '#d8c98a';
  }

  /** Intensidad del viñeteado rojo según cercanía del enemigo. */
  setDread(v) {
    this.el.vignette.style.opacity = Math.min(0.85, v).toFixed(3);
  }

  hint(text, ms = 2200) {
    this.el.hint.textContent = text;
    this.el.hint.classList.remove('hidden');
    clearTimeout(this._hintTimer);
    this._hintTimer = setTimeout(() => this.el.hint.classList.add('hidden'), ms);
  }

  /** Subtítulo de radio con efecto de tecleo. */
  /**
   * Muestra una línea en la radio. Si se pasa duracion (segundos de audio), el
   * texto se escribe al mismo ritmo que la voz y se queda hasta que termina.
   */
  radio(text, intencion = 'guiar', duracion = 0) {
    clearTimeout(this._radioTimer);
    clearInterval(this._typeTimer);
    this.el.radio.classList.remove('hidden');
    this.el.radio.dataset.intent = intencion;
    this.setEntity(intencion === 'entidad');
    // Cuando habla la entidad, el canal deja de identificarse
    this.el.radioTag.textContent = intencion === 'entidad' ? '— — —' : 'RADIO';
    this.el.radioText.textContent = '';
    // Sin duración conocida: unos 75 ms por letra, el ritmo de una voz hablada.
    const total = duracion > 0 ? duracion * 1000 : text.length * 75;
    const paso = Math.max(15, Math.min(120, (total * 0.92) / Math.max(1, text.length)));
    let i = 0;
    this._typeTimer = setInterval(() => {
      this.el.radioText.textContent = text.slice(0, ++i);
      if (i >= text.length) {
        clearInterval(this._typeTimer);
        this._radioTimer = setTimeout(() => {
          this.el.radio.classList.add('hidden');
          this.setEntity(false);
        }, 1800);
      }
    }, paso);
  }

  gameOver(won, stats) {
    this.el.over.classList.remove('hidden');
    this.el.overTitle.textContent = won ? 'SALISTE' : 'TE ALCANZÓ';
    this.el.overTitle.style.color = won ? '#9fe6b4' : '#c0392b';
    const mins = Math.floor(stats.elapsed / 60);
    const secs = Math.round(stats.elapsed % 60);
    this.el.overText.innerHTML = won
      ? `Tiempo: ${mins}m ${secs}s · Mentiras que te creíste: ${stats.lies}`
      : `Sobreviviste ${mins}m ${secs}s · Fusibles: ${stats.fuses}/${CONFIG.TOTAL_FUSIBLES}`;
    this.el.overBtn.textContent = won ? 'Jugar de nuevo' : 'Volver a intentarlo';
  }

  hideOver() { this.el.over.classList.add('hidden'); }

  /** Nota de otro jugador, encontrada en el suelo. textContent: la escribió un desconocido. */
  notaSuelo(texto, autor, ms = 5200) {
    const caja = document.getElementById('nota-suelo');
    if (!caja) return;
    document.getElementById('nota-suelo-texto').textContent = texto;
    document.getElementById('nota-suelo-autor').textContent = autor;
    caja.classList.add('on');
    clearTimeout(this._notaTimer);
    this._notaTimer = setTimeout(() => caja.classList.remove('on'), ms);
  }
}
