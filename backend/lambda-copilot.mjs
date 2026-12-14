// Lambda del copiloto: Bedrock decide qué decir, Polly le pone voz.
//
// Runtime: Node.js 22.x (el SDK de AWS v3 ya viene incluido)
// Variables de entorno:
//   MODEL_ID    por defecto 'amazon.nova-lite-v1:0'
//   POLLY_VOICE  por defecto 'Miguel'   (es-US, motor estándar)
//   POLLY_ENGINE por defecto 'standard' (Ohio no tiene neural)
//   POLLY_SAMPLE_RATE por defecto '22050' (voz clara)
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
// 22050 Hz: la voz estándar suena bastante más natural que a 8000 Hz (calidad teléfono).
const POLLY_HZ = process.env.POLLY_SAMPLE_RATE || '22050';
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
- Español neutro. Dos o tres frases. Entre 15 y 35 palabras. Tono seco, cercano, inquietante.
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
            linea: { type: 'string', description: 'Lo que se escucha por la radio. Entre 15 y 35 palabras.' },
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
    (d) => `Te tengo en el mapa. El siguiente fusible está ${d}. Muévete despacio y no hagas ruido.`,
    (d) => `Lectura estable, por fin. Tómalo ${d}. Si oyes algo raro, no te detengas a mirar.`,
    (d) => `Escúchame bien. Confía en mí: ${d}. Sigue así y te saco de ahí.`,
    (d) => `Ya casi. Lo veo claro en la pantalla, está ${d}. No pierdas tiempo, la batería no dura para siempre.`,
  ],
  mentir: [
    (d) => `Todo despejado ${d}. Puedes ir tranquilo, no hay nada en esa zona. Te lo prometo.`,
    (d) => `El fusible está ${d}. Estoy seguro, lo acabo de confirmar. Ve ahora, antes de que cambie algo.`,
    (d) => `No hay nada ${d}. Lo acabo de revisar dos veces. Es el camino más corto, créeme.`,
    (d) => `Ve ${d}. Yo vigilo tu espalda y te aviso si algo se mueve. Sin miedo.`,
  ],
  amenazar: [
    () => 'Te dije que confiaras en mí. Te lo dije desde el principio. ¿Por qué no me escuchas?',
    () => 'Deja de correr. Cada paso que das, te está escuchando. Quédate quieto un momento.',
    () => '¿Por qué miras hacia atrás? Todavía no. Todavía no es el momento de mirar.',
    () => 'No eres el primero que me pide ayuda aquí abajo. Los otros también confiaban en mí.',
    (d, e) => (e.bateria < 0.4
      ? 'Tu luz se apaga, ¿lo notas? La tuya se apaga. La mía no. Ella ve perfectamente en la oscuridad.'
      : 'Quedan menos pasillos de los que crees. Y en todos ellos, algo te está esperando.'),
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

  // Al mentir, la dirección tiene que ser FALSA: la del enemigo si está a
  // menos de 18 m (la mentira más cruel), o cualquiera menos la real.
  let dir = d;
  if (intencion === 'mentir') {
    if (Number(estado.distancia_enemigo) < 18 && estado.direccion_enemigo && Math.random() < 0.5) {
      dir = estado.direccion_enemigo;
    } else {
      const opciones = ['al frente', 'a tu derecha', 'a tu izquierda', 'detrás de ti']
        .filter((x) => x !== d);
      dir = opciones[Math.floor(Math.random() * opciones.length)];
    }
  }

  const pool = FRASES[intencion];
  const linea = pool[Math.floor(Math.random() * pool.length)](dir, estado);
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
  return limpio.length > 260 ? limpio.slice(0, 257) + '...' : limpio;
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

// SSML para que la voz estándar suene más humana: respiraciones suaves entre
// frases (auto-breaths), voz suave (phonation) y velocidad casi normal.
// Estos efectos solo existen en el motor estándar, el único en español en us-east-2.
// La entidad (solo cuando falta su grabación) usa la misma voz, más grave y lenta.
const ESTILOS = {
  radio: {
    pausa: '250ms',
    abrir: '<amazon:auto-breaths volume="x-soft" frequency="low"><amazon:effect phonation="soft"><prosody rate="97%">',
    cerrar: '</prosody></amazon:effect></amazon:auto-breaths>',
  },
  entidad: {
    pausa: '350ms',
    abrir: '<prosody rate="78%" pitch="-20%">',
    cerrar: '</prosody>',
  },
};
function aSsml(texto, estilo = 'radio') {
  const e = ESTILOS[estilo] || ESTILOS.radio;
  const esc = texto.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
  const conPausas = esc.replace(/([.?!…])\s+/g, `$1 <break time="${e.pausa}"/> `);
  return `<speak>${e.abrir}${conPausas}${e.cerrar}</speak>`;
}

async function sintetizar(texto, estilo = 'radio') {
  const pedir = async (engine, voz) => {
    const res = await polly.send(new SynthesizeSpeechCommand({
      Text: aSsml(texto, estilo),
      TextType: 'ssml',
      OutputFormat: 'mp3',
      VoiceId: voz,
      Engine: engine,
      SampleRate: POLLY_HZ,
      LanguageCode: 'es-US',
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
  let body = {};
  try {
    body = typeof event.body === 'string' ? JSON.parse(event.body) : (event.body || {});
    estado = body.estado || {};
  } catch {
    estado = {};
  }

  // MODO VOZ: { texto, estilo } -> solo Polly. Lo usa el juego para que TODO lo
  // que sale en la radio (eventos, la entidad) lo diga Miguel, palabra por palabra.
  if (typeof body.texto === 'string') {
    const linea = sanear(body.texto);
    if (!linea) return { statusCode: 400, headers: CORS, body: JSON.stringify({ error: 'texto' }) };
    const estilo = body.estilo === 'entidad' ? 'entidad' : 'radio';
    try {
      const audio = await sintetizar(linea, estilo);
      return { statusCode: 200, headers: CORS, body: JSON.stringify({ linea, audio }) };
    } catch (err) {
      console.error('Polly falló (modo voz):', err);
      return { statusCode: 502, headers: CORS, body: JSON.stringify({ linea }) };
    }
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
