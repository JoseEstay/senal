// SEÑAL · comunidad: ranking de quién llegó más lejos + notas que dejan los muertos.
// Una sola tabla DynamoDB (senal-comunidad), clave pk + sk:
//
//   pk = "RANKING"          sk = "<escapo>#<fusibles>#<99999-tiempo>#<ts>#<rnd>"
//        → Query descendente = escapados primero, luego más fusibles, luego menos tiempo.
//
//   pk = "NOTAS#<semilla>"  sk = "<ts>#<rnd>"
//        → la semilla es CONFIG.SEED + muertes: todos los que van en la misma
//          vida juegan el mismo mapa, así que la celda (x, z) significa lo mismo.
//        → las notas caducan solas a los 30 días (TTL sobre "expira").
//
// Rutas (HTTP API, payload 2.0):
//   GET  /ranking                → { ranking: [...] }  (top 10)
//   POST /ranking  {apodo, fusibles, escapo, tiempo}
//   GET  /notas?semilla=N        → { notas: [...] }    (últimas 40 de ese mapa)
//   POST /notas    {apodo, semilla, x, z, texto}

import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, PutCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';

const TABLA = process.env.TABLA || 'senal-comunidad';
const SEMILLA_BASE = Number(process.env.SEMILLA_BASE || 20261214);
const GRID = Number(process.env.GRID || 31);
const TOTAL_FUSIBLES = Number(process.env.TOTAL_FUSIBLES || 8);
const DIAS_NOTA = 30;

let db = DynamoDBDocumentClient.from(new DynamoDBClient({}));
export function _usarDb(fake) { db = fake; }   // solo para pruebas locales

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  'Content-Type': 'application/json',
};
const resp = (code, body) => ({ statusCode: code, headers: CORS, body: JSON.stringify(body) });

// ---------- Validación ----------

const PROHIBIDAS = [
  'http', 'www.', '.com', 'puta', 'puto', 'maric', 'weon culiao', 'culiao', 'concha',
  'nigg', 'negro de mierda', 'sudaca', 'retrasad', 'mongol', 'violar', 'suicid', 'matate', 'mátate',
];

/** Quita caracteres de control, colapsa espacios y recorta. */
export function limpiar(s, max) {
  if (typeof s !== 'string') return '';
  return s.replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮]/g, '')
          .replace(/\s+/g, ' ').trim().slice(0, max);
}

export function apodoValido(a) {
  return /^[A-Za-z0-9ÁÉÍÓÚÜÑáéíóúüñ_\- ]{3,16}$/.test(a);
}

export function textoAceptable(t) {
  if (t.length < 2) return false;
  const bajo = t.toLowerCase();
  return !PROHIBIDAS.some((p) => bajo.includes(p));
}

const entero = (v) => (Number.isInteger(v) ? v : (typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : NaN));
const rnd = () => Math.random().toString(36).slice(2, 8);
const pad = (n, w) => String(n).padStart(w, '0');

// ---------- Ranking ----------

async function guardarRanking(b) {
  const apodo = limpiar(b.apodo, 16);
  const fusibles = entero(b.fusibles);
  const tiempo = entero(b.tiempo);           // segundos de la partida
  const escapo = b.escapo === true;

  if (!apodoValido(apodo) || !textoAceptable(apodo)) return resp(400, { error: 'apodo' });
  if (!(fusibles >= 0 && fusibles <= TOTAL_FUSIBLES)) return resp(400, { error: 'fusibles' });
  // Cotas de cordura: nadie junta 8 fusibles en 40 s, ni juega 2 horas una partida.
  if (!(tiempo >= 20 && tiempo <= 7200)) return resp(400, { error: 'tiempo' });
  if (escapo && fusibles !== TOTAL_FUSIBLES) return resp(400, { error: 'escapo' });
  if (fusibles === TOTAL_FUSIBLES && tiempo < 90) return resp(400, { error: 'tiempo' });

  const ts = Date.now();
  await db.send(new PutCommand({
    TableName: TABLA,
    Item: {
      pk: 'RANKING',
      sk: `${escapo ? 1 : 0}#${pad(fusibles, 2)}#${pad(99999 - tiempo, 5)}#${ts}#${rnd()}`,
      apodo, fusibles, tiempo, escapo, ts,
    },
  }));
  return resp(200, { guardado: true });
}

async function leerRanking() {
  const r = await db.send(new QueryCommand({
    TableName: TABLA,
    KeyConditionExpression: 'pk = :p',
    ExpressionAttributeValues: { ':p': 'RANKING' },
    ScanIndexForward: false,
    Limit: 10,
  }));
  const ranking = (r.Items || []).map(({ apodo, fusibles, tiempo, escapo, ts }) => ({ apodo, fusibles, tiempo, escapo, ts }));
  return resp(200, { ranking });
}

// ---------- Notas ----------

function semillaValida(s) {
  return Number.isInteger(s) && s >= SEMILLA_BASE && s < SEMILLA_BASE + 500;
}

async function guardarNota(b) {
  const apodo = limpiar(b.apodo, 16);
  const texto = limpiar(b.texto, 120);
  const semilla = entero(b.semilla);
  const x = entero(b.x);
  const z = entero(b.z);

  if (!apodoValido(apodo) || !textoAceptable(apodo)) return resp(400, { error: 'apodo' });
  if (!textoAceptable(texto)) return resp(400, { error: 'texto' });
  if (!semillaValida(semilla)) return resp(400, { error: 'semilla' });
  if (!(x >= 0 && x < GRID && z >= 0 && z < GRID)) return resp(400, { error: 'celda' });

  const ts = Date.now();
  await db.send(new PutCommand({
    TableName: TABLA,
    Item: {
      pk: `NOTAS#${semilla}`,
      sk: `${ts}#${rnd()}`,
      apodo, texto, x, z, ts,
      expira: Math.floor(ts / 1000) + DIAS_NOTA * 86400,
    },
  }));
  return resp(200, { guardado: true });
}

async function leerNotas(qs) {
  const semilla = entero(qs?.semilla);
  if (!semillaValida(semilla)) return resp(400, { error: 'semilla' });
  const r = await db.send(new QueryCommand({
    TableName: TABLA,
    KeyConditionExpression: 'pk = :p',
    ExpressionAttributeValues: { ':p': `NOTAS#${semilla}` },
    ScanIndexForward: false,
    Limit: 40,
  }));
  const notas = (r.Items || []).map(({ apodo, texto, x, z, ts }) => ({ apodo, texto, x, z, ts }));
  return resp(200, { notas });
}

// ---------- Handler ----------

export const handler = async (event) => {
  const metodo = event?.requestContext?.http?.method || event?.httpMethod || 'GET';
  const ruta = (event?.rawPath || event?.path || '/').replace(/\/+$/, '') || '/';
  if (metodo === 'OPTIONS') return { statusCode: 204, headers: CORS, body: '' };

  let body = {};
  if (metodo === 'POST') {
    try { body = typeof event.body === 'string' ? JSON.parse(event.body || '{}') : (event.body || {}); }
    catch { return resp(400, { error: 'json' }); }
  }

  try {
    if (ruta.endsWith('/ranking')) return metodo === 'POST' ? await guardarRanking(body) : await leerRanking();
    if (ruta.endsWith('/notas')) return metodo === 'POST' ? await guardarNota(body) : await leerNotas(event.queryStringParameters);
    return resp(404, { error: 'ruta' });
  } catch (err) {
    console.error('comunidad', err);
    return resp(500, { error: 'interno' });
  }
};
