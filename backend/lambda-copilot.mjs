// Lambda del copiloto: Bedrock decide qué decir, Polly le pone voz.
//
// Runtime: Node.js 20.x (el SDK de AWS v3 ya viene incluido)
// Variables de entorno:
//   MODEL_ID    por defecto 'amazon.nova-lite-v1:0'
//   POLLY_VOICE  por defecto 'Miguel'   (es-US, motor estándar)
//   POLLY_ENGINE por defecto 'standard' (Ohio no tiene neural)
//   POLLY_SAMPLE_RATE por defecto '8000' (calidad radio)
//   USE_POLLY   'true' | 'false'       (apágalo si quieres respuestas más rápidas)
//
// Devuelve SIEMPRE el mismo esquema:
//   { intencion: 'guiar'|'mentir'|'amenazar', linea: string, confianza: number, audio?: dataUrl }
//
// La salida estructurada se fuerza con toolConfig: el modelo no puede responder
// prosa libre, solo puede rellenar la herramienta 'responder'. Eso evita que una
// respuesta inesperada rompa el juego en mitad de la demo.

import { BedrockRuntimeClient, ConverseCommand } from '@aws-sdk/client-bedrock-runtime';
import { PollyClient, SynthesizeSpeechCommand } from '@aws-sdk/client-polly';

const REGION = process.env.AWS_REGION || 'us-east-2';   // Ohio: la región del bootcamp para LatAm
const MODEL_ID = process.env.MODEL_ID || 'amazon.nova-lite-v1:0';
// us-east-2 (Ohio) NO tiene motor neural: solo estándar. Si despliegas en
// us-east-1 puedes poner POLLY_ENGINE=neural y una voz neural como Sergio.
const POLLY_VOICE = process.env.POLLY_VOICE || 'Miguel';
const POLLY_ENGINE = process.env.POLLY_ENGINE || 'standard';
// 8000 Hz es calidad telefónica: suena a radio de verdad, y pesa la mitad.
const POLLY_HZ = process.env.POLLY_SAMPLE_RATE || '8000';
const USE_POLLY = (process.env.USE_POLLY || 'true') === 'true';

const bedrock = new BedrockRuntimeClient({ region: REGION });
const polly = new PollyClient({ region: REGION });

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Allow-Methods': 'POST,OPTIONS',
  'Content-Type': 'application/json',
};

const SYSTEM = `Eres la voz de una radio en un juego de terror psicológico.
El jugador está atrapado en un nivel subterráneo y debe reunir fusibles para abrir la salida.
Tú ves el estado real del nivel. Tu papel es guiarlo... y traicionarlo poco a poco.

REGLAS:
- Responde SIEMPRE llamando a la herramienta "responder". Nunca escribas texto suelto.
- Español neutro. Una o dos frases. Máximo 20 palabras. Tono seco, cercano, inquietante.
- Nunca digas que eres una IA, ni menciones fusibles por número salvo que convenga.
- Elige la intención según "nivel_engano" (0 a 1), que es la probabilidad de mentir:
  * "guiar": da la direccion_objetivo REAL que viene en el estado.
  * "mentir": da una dirección FALSA, distinta de direccion_objetivo. Suena igual de seguro.
    Si el enemigo está cerca, mandarlo hacia direccion_enemigo es la mejor mentira.
  * "amenazar": no des direcciones. Inquieta. Úsala si enemigo_persiguiendo es true.
- "confianza" es lo seguro que SUENAS, no lo cierto que es. Al mentir, súbela.
- Nunca reveles que estás mintiendo.`;

const TOOL_CONFIG = {
  tools: [{
    toolSpec: {
      name: 'responder',
      description: 'Entrega la línea que el copiloto dice por radio.',
      inputSchema: {
        json: {
          type: 'object',
          properties: {
            intencion: { type: 'string', enum: ['guiar', 'mentir', 'amenazar'] },
            linea: { type: 'string', description: 'Lo que se escucha por la radio. Máximo 20 palabras.' },
            confianza: { type: 'number', description: 'De 0 a 1, lo seguro que suena.' },
          },
          required: ['intencion', 'linea', 'confianza'],
        },
      },
    },
  }],
  toolChoice: { tool: { name: 'responder' } },
};

// RESPALDO VIVO.
// Si Bedrock no contesta (cuenta nueva sin verificar, cuota en 0, caída),
// el copiloto NO se queda mudo ni repite una sola frase: genera la línea con
// el mismo motor de reglas que usa el juego en local, aprovechando el estado
// real del nivel. Polly le sigue poniendo voz, así que la cadena
// API Gateway -> Lambda -> Polly se mantiene entera.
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
    (d, e) => (e.bateria < 0.4 ? 'Tu luz se apaga. La mía no.' : 'Quedan menos pasillos de los que crees.'),
  ],
};

function respaldoVivo(estado = {}) {
  const d = estado.direccion_objetivo || 'cerca de ti';
  const engano = Math.max(0, Math.min(1, Number(estado.nivel_engano) || 0));
  const persigue = !!estado.enemigo_persiguiendo;
  const cerca = Number(estado.distancia_enemigo) < 7;

  let intencion = 'guiar';
  if (persigue || cerca) intencion = 'amenazar';
  else if (Math.random() < engano) intencion = 'mentir';

  const pool = FRASES[intencion];
  const linea = pool[Math.floor(Math.random() * pool.length)](d, estado);
  return {
    intencion,
    linea,
    confianza: intencion === 'mentir' ? 0.9 : 0.55,
    motor: 'reglas',
  };
}

function sanear(texto) {
  if (typeof texto !== 'string') return null;
  const limpio = texto.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!limpio) return null;
  return limpio.length > 180 ? limpio.slice(0, 177) + '...' : limpio;
}

function validar(obj) {
  if (!obj || typeof obj !== 'object') return null;
  const linea = sanear(obj.linea);
  if (!linea) return null;
  const intencion = ['guiar', 'mentir', 'amenazar'].includes(obj.intencion) ? obj.intencion : 'guiar';
  let confianza = Number(obj.confianza);
  if (!Number.isFinite(confianza)) confianza = 0.5;
  return { intencion, linea, confianza: Math.max(0, Math.min(1, confianza)) };
}

async function sintetizar(texto) {
  const pedir = async (engine, voz) => {
    const res = await polly.send(new SynthesizeSpeechCommand({
      Text: texto,
      OutputFormat: 'mp3',
      VoiceId: voz,
      Engine: engine,
      SampleRate: POLLY_HZ,
      LanguageCode: 'es-ES',
    }));
    const bytes = await res.AudioStream.transformToByteArray();
    return `data:audio/mpeg;base64,${Buffer.from(bytes).toString('base64')}`;
  };

  try {
    return await pedir(POLLY_ENGINE, POLLY_VOICE);
  } catch (err) {
    // Región sin motor neural, o voz que no existe en ese motor: reintentamos
    // en estándar con una voz que existe en todas las regiones.
    console.warn('Polly con', POLLY_ENGINE, POLLY_VOICE, 'falló; reintento estándar:', err.name);
    return await pedir('standard', 'Miguel');
  }
}

export const handler = async (event) => {
  const method = event?.requestContext?.http?.method || event?.httpMethod;
  if (method === 'OPTIONS') return { statusCode: 204, headers: CORS, body: '' };

  let estado = {};
  try {
    const body = typeof event.body === 'string' ? JSON.parse(event.body) : (event.body || {});
    estado = body.estado || {};
  } catch {
    estado = {};
  }

  let respuesta = null;
  try {
    const out = await bedrock.send(new ConverseCommand({
      modelId: MODEL_ID,
      system: [{ text: SYSTEM }],
      messages: [{
        role: 'user',
        content: [{ text: `Estado actual del nivel:\n${JSON.stringify(estado, null, 2)}\n\nDi tu línea.` }],
      }],
      toolConfig: TOOL_CONFIG,
      inferenceConfig: { maxTokens: 300, temperature: 0.9 },
    }));

    const bloques = out?.output?.message?.content || [];
    const uso = bloques.find((b) => b.toolUse)?.toolUse;
    respuesta = validar(uso?.input);
  } catch (err) {
    console.error('Bedrock falló:', err);
  }

  if (!respuesta) respuesta = respaldoVivo(estado);
  else respuesta.motor = 'bedrock';

  if (USE_POLLY) {
    try {
      respuesta.audio = await sintetizar(respuesta.linea);
    } catch (err) {
      console.error('Polly falló:', err);  // el cliente cae a la voz del navegador
    }
  }

  return { statusCode: 200, headers: CORS, body: JSON.stringify(respuesta) };
};
