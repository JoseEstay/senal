// Configuración central del juego.
// COPILOT_ENDPOINT apunta a la HTTP API (senal-api) -> Lambda senal-copiloto -> Bedrock + Polly.
// Es una URL pública, no un secreto: las credenciales viven en el rol de IAM.
// Si se deja vacío, el copiloto funciona 100% local y el juego es jugable igual.

export const CONFIG = {
  // --- Backend del copiloto (AWS) ---
  COPILOT_ENDPOINT: 'https://11d1g5oed0.execute-api.us-east-2.amazonaws.com/',
  // Ranking y notas de los muertos: misma API, rutas /ranking y /notas (Lambda senal-comunidad).
  COMUNIDAD_ENDPOINT: 'https://11d1g5oed0.execute-api.us-east-2.amazonaws.com/',
  COMUNIDAD_ACTIVA: true,
  NOTA_DIST: 1.9,          // metros a los que se lee una nota en el suelo
  COPILOT_TIMEOUT_MS: 4000,

  // --- Mundo ---
  SEED: 20261214,          // semilla fija: el mapa es siempre el mismo (demo reproducible)
  GRID: 31,                // tamaño de la grilla. 31 = ~3,4 min de recorrido mínimo
  CELL: 4,                 // metros por celda
  WALL_H: 3.2,
  TOTAL_FUSIBLES: 8,

  // --- Jugador ---
  SPEED_WALK: 2.6,
  SPEED_RUN: 5.4,         // igual que CAZA_SPEED: en recta, la cacería no te gana
  PLAYER_RADIUS: 0.42,
  EYE_HEIGHT: 1.65,
  MOUSE_SENS: 0.0022,

  // --- Linterna ---
  BATTERY_SECONDS: 420,       // 7 minutos de batería
  BATTERY_LOW: 0.25,          // bajo este % empieza a fallar
  FLASHLIGHT_INTENSITY: 10,   // sube o baja esto si la linterna te queda oscura o quemada
  FLASHLIGHT_DECAY: 0.9,      // 0 = sin caída con la distancia, 2 = caída física real
  FLASHLIGHT_RANGE: 13,       // metros hasta los que llega el haz
  FLASHLIGHT_ANGLE: Math.PI / 4.8,  // apertura del cono (medio ángulo)
  GLOW_INTENSITY: 0.5,        // luz tenue pegada a ti: deja leer los muros de al lado
  AMBIENT: 0.2,               // luz ambiente: súbela si no ves NADA, bájala para más terror
  FOG: 0.078,                 // densidad de niebla: más alto = ves menos lejos

  // --- Generación del nivel ---
  GEN: 'zonas',            // 'zonas' = salas+túneles+bucles | 'cueva' = autómatas | 'laberinto'
  CAVE_FILL: 0.40,         // roca inicial. Medido: 0.40 da 35% libre de media.
                           // 0.45 deja la cueva demasiado maciza (20%)
  CAVE_ITERS: 4,           // pasadas de suavizado
  CAVE_MIN_LIBRE: 0.22,    // si sale más maciza que esto, se regenera

  // --- Cueva ---
  CAVE_SUBDIV: 5,          // subdivisiones por celda (más = roca más detallada, más triángulos)
  CAVE_DEPTH: 1.15,        // cuánto se hunde la roca hacia dentro del muro
  CAVE_FLOOR: 0.5,         // cuánto se hunde el suelo
  CAVE_CEIL: 1.5,          // cuánto sube el techo
  CAVE_SCALE: 0.34,        // frecuencia del ruido: más alto = roca más rugosa

  // --- Enemigo ---
  ENEMY_SPEED_PATROL: 1.4,
  ENEMY_SPEED_STALK: 0.42,   // lo que se arrastra MIENTRAS lo miras
  ENEMY_SPEED_CHASE: 3.6,    // lo que corre cuando dejas de mirarlo
  ENEMY_SPEED_LUNGE: 5.2,    // la embestida cuando se harta de que lo mires
  ENEMY_SIGHT: 18,         // metros de visión en línea recta
  ENEMY_CATCH: 1.1,        // distancia a la que te atrapa
  ENEMY_HEAR_WALK: 7,      // metros a los que te oye caminando
  ENEMY_HEAR_RUN: 20,      // metros a los que te oye corriendo
  ENEMY_LOSE_PATIENCE: 7,  // segundos persiguiendo sin verte antes de rendirse

  // --- Sprite de la entidad ---
  ENTITY_HEIGHT: 3.0,       // metros de alto. El techo está a 3.2: casi lo roza
  ENTITY_ASPECT: 0.45,      // el PNG real es 0.485; estrecharlo la hace más larguirucha
  ENTITY_GLOW_MIN: 0.55,    // brillo de la entidad en reposo
  ENTITY_GLOW_MAX: 3.2,     // brillo cuando se harta de que la mires

  // --- Teletransporte ---
  // Aparece pegada a tu cara, te deja verla, y se va lejos a observarte.
  // Nunca te mata durante la aparición: si matara, sería injusto y el jugador
  // dejaría de explorar. El objetivo es que te sientas vigilado, no castigado.
  TP_ACTIVO: true,
  TP_PRIMERO: 22,          // segundos antes de que pueda pasar por primera vez
  TP_ESPERA_MIN: 28,       // espera mínima entre apariciones
  TP_ESPERA_MAX: 55,
  TP_CARA_DIST: 1.7,       // a cuántos metros de tu cara aparece: llena la pantalla
  TP_CARA_TIEMPO: 0.8,     // cuánto dura el PUM antes de volver a su sitio
  TP_RETIRADA: 7,          // segundos que te ignora tras volver: así se va de verdad
  TP_MORTAL: 3,            // en qué encuentro deja de perdonarte y te caza

  // --- Tras el PUM se queda con la radio y te habla desde lejos ---
  TP_RADIO: 32,            // segundos que el canal es suyo
  TP_RADIO_CADA_MIN: 7,
  TP_RADIO_CADA_MAX: 12,

  // --- La cacería (el tercer encuentro) ---
  CAZA_SPEED: 5.4,         // igual que SPEED_RUN: en recta van parejos;
                           // cada giro o choque contra la roca se lo regalas.
  CAZA_HABLA_MIN: 4,       // cada cuánto te habla mientras te persigue
  CAZA_HABLA_MAX: 7.5,

  // --- Mirada ---
  GAZE_ANGLE: Math.PI / 4.5,  // cuánto cuenta como "lo estás mirando"
  GAZE_PATIENCE: 7,           // segundos que aguanta tu mirada antes de embestir
  GAZE_RECOVER: 2.5,          // segundos que tarda en calmarse si apartas la vista
  LUNGE_TIME: 2.2,            // cuánto dura la embestida

  // --- Copiloto ---
  COPILOT_COOLDOWN: 9,     // segundos mínimos entre intervenciones espontáneas
  DECEPTION_START: 0.15,   // probabilidad de mentir al inicio
  DECEPTION_END: 0.7,      // probabilidad de mentir con todos los fusibles
  // Probabilidad de mentir según los fusibles que llevas (índice = fusibles).
  // Si existe, manda sobre DECEPTION_START/END.
  DECEPTION_TABLA: [0.20, 0.30, 0.45, 0.50, 0.55, 0.65, 0.86, 0.95, 1.00],
};
