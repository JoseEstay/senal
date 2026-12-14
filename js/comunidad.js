// Comunidad: ranking de quién llegó más lejos y notas que dejan los muertos.
// Habla con la Lambda senal-comunidad (rutas /ranking y /notas de la misma API).
// Si la API no responde, todo falla en silencio: el juego no depende de esto.
import { CONFIG } from './config.js';

const BASE = (CONFIG.COMUNIDAD_ENDPOINT || '').replace(/\/+$/, '');
const TIMEOUT_MS = 4000;
const CLAVE_APODO = 'senal.apodo';

export const comunidadActiva = () => !!BASE && CONFIG.COMUNIDAD_ACTIVA !== false;

async function pedir(ruta, opciones = {}) {
  if (!comunidadActiva()) return null;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${BASE}${ruta}`, { ...opciones, signal: ctrl.signal });
    const json = await res.json().catch(() => null);
    return res.ok ? json : { error: json?.error || `http ${res.status}` };
  } catch (e) {
    return null;                         // sin red, CORS o timeout
  } finally {
    clearTimeout(t);
  }
}

const post = (ruta, cuerpo) => pedir(ruta, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(cuerpo),
});

// ---------- Apodo ----------

/** Mismo filtro que el servidor, para avisar antes de enviar. */
export function apodoValido(a) {
  return /^[A-Za-z0-9ÁÉÍÓÚÜÑáéíóúüñ_\- ]{3,16}$/.test(a);
}

export function apodoGuardado() {
  try { return localStorage.getItem(CLAVE_APODO) || ''; } catch { return ''; }
}

export function guardarApodo(a) {
  try { localStorage.setItem(CLAVE_APODO, a); } catch { /* sin almacenamiento: da igual */ }
}

export function apodoAlAzar() {
  return `Minero-${Math.floor(100 + Math.random() * 900)}`;
}

// ---------- API ----------

export async function leerRanking() {
  const r = await pedir('/ranking');
  return Array.isArray(r?.ranking) ? r.ranking : null;
}

export async function enviarPuntaje({ apodo, fusibles, escapo, tiempo }) {
  if (!apodoValido(apodo) || tiempo < 20) return null;
  return post('/ranking', { apodo, fusibles, escapo, tiempo: Math.round(tiempo) });
}

export async function leerNotas(semilla) {
  const r = await pedir(`/notas?semilla=${encodeURIComponent(semilla)}`);
  return Array.isArray(r?.notas) ? r.notas : [];
}

export async function dejarNota({ apodo, semilla, x, z, texto }) {
  return post('/notas', { apodo, semilla, x, z, texto });
}

// ---------- Pintar el ranking (sin innerHTML: los apodos los escribe la gente) ----------

export function pintarRanking(ol, ranking, apodoPropio = '') {
  if (!ol) return;
  ol.replaceChildren();
  if (!ranking) {
    ol.dataset.estado = 'sin-conexion';
    return;
  }
  if (!ranking.length) {
    ol.dataset.estado = 'vacio';
    return;
  }
  delete ol.dataset.estado;
  for (const r of ranking) {
    const li = document.createElement('li');
    if (apodoPropio && r.apodo === apodoPropio) li.classList.add('tuyo');
    const nombre = document.createElement('span');
    nombre.className = 'r-nombre';
    nombre.textContent = r.apodo;
    const dato = document.createElement('span');
    dato.className = 'r-dato';
    const m = Math.floor(r.tiempo / 60), s = String(r.tiempo % 60).padStart(2, '0');
    dato.textContent = r.escapo
      ? `SALIÓ · ${m}:${s}`
      : `${r.fusibles}/${CONFIG.TOTAL_FUSIBLES} · ${m}:${s}`;
    li.append(nombre, dato);
    ol.append(li);
  }
}
