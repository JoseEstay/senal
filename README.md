# SEÑAL

Juego de terror psicológico en primera persona, en el navegador, con un copiloto de IA que te guía por radio **y te miente cada vez más**.

**Hackathon AWS desde Cero** · Código Facilito · diciembre 2026
Reto: **4 · Videojuegos**, con un copiloto de IA en el centro (**1 · Copilotos inteligentes**)

- **Demo en línea:** https://senal-reto-4.amplify.app/
- **Repositorio:** https://github.com/JoseEstay/senal

---

## Qué es

Despiertas en un nivel subterráneo. Una voz en la radio dice que puede sacarte: reúne **ocho fusibles** y te abre la salida. La voz ve el estado real del mapa — dónde estás, dónde está el fusible más cercano, dónde está la cosa que te busca.

Y a medida que avanzas, empieza a mentir. Al principio una de cada siete veces. Al final, siete de cada diez. La mentira más cruel es mandarte justo hacia el enemigo, porque sabe exactamente dónde está.

**El enemigo no es el monstruo. Es la voz que necesitas para avanzar.**

## La regla del miedo

La entidad no te persigue. Te observa.

> **Mientras la miras, se arrastra. En cuanto apartas la vista, corre.**

Eso deja al jugador atrapado entre dos miedos. No puedes mirarla para siempre: se harta y embiste. No puedes dejar de mirarla: se te echa encima. Sus ojos pasan de rojo apagado a blanco incandescente mientras la observas — ése es el único aviso de que está a punto de saltar.

### Las tres apariciones

En cuanto apartas la vista, puede **teletransportarse delante de tu cara**. Un golpe, un grito, y vuelve exactamente al sitio donde estaba. Pero se queda con tu radio: durante medio minuto es ella la que te habla, desde lejos.

La segunda vez, igual.

La tercera no vuelve. Te caza, más rápida que tú corriendo, y no deja de hablarte mientras huyes.

El jugador no sabe que son tres. Solo aprende que esa calma significa algo.

### Las dos voces

Cuando te tiene delante, **secuestra tu radio**. Otra voz, grabada e inhumana, el canal deja de identificarse, y lo que dice sale del estado real de la partida: cuántas veces moriste, cuántos fusibles llevas, cuánta batería te queda, si estás dando vueltas, si ya pasaste por ahí.

Ahí está el nudo: dos voces en el mismo canal, una que miente para perderte y otra que dice la verdad para aterrarte.

### Los que cayeron antes

Al morir puedes **dejar una nota en el lugar exacto donde caíste**. El próximo jugador que pase por ahí ve una mancha en el suelo y lee lo que dejaste: un aviso, una pista o una mentira. Desde la pantalla de inicio se ve también **quién llegó más lejos**.

Las notas también pueden mentir. Así, la desconfianza que el juego te enseña con la radio pasa a los otros jugadores.

---

## Los retos que resuelve

**Reto 1 · Copilotos inteligentes.** El copiloto no es un chatbot pegado al juego: recibe el estado real del nivel (posición, ruta al objetivo, distancia y dirección del enemigo, batería, muertes, patrón de movimiento) y decide en cada llamada si **guiar, mentir o amenazar**. Su salida es un esquema fijo validado, no prosa libre.

**Reto 4 · Videojuegos.** Juego 3D completo en el navegador, con inicio y final, generación de nivel por semilla, IA de enemigo con máquina de estados, audio posicional, pathfinding, y una capa social persistente: notas entre jugadores y ranking.

---

## Arquitectura

```
Navegador (Three.js + WebGL)  ──  servido por AWS Amplify Hosting (HTTPS)
   │
   ▼
API Gateway · HTTP API senal-api  (límite: 10 peticiones/s, ráfaga 20)
   │
   ├── POST /  (+ OPTIONS / para CORS)  ──►  Lambda senal-copiloto  ──►  Bedrock  guiar / mentir / amenazar
   │                                    │
   │                                    └──►  Polly    voz de radio, MP3 en base64
   │
   └── GET·POST /ranking, /notas  ──►  Lambda senal-comunidad  ──►  DynamoDB  senal-comunidad
```

| Servicio            | Papel                                     | Recurso                                  |
| ------------------- | ----------------------------------------- | ---------------------------------------- |
| **Amplify Hosting** | Sirve el juego, HTTPS incluido            | `senal-reto-4`                           |
| **API Gateway**     | Expone el endpoint público                | HTTP API `senal-api`                     |
| **Lambda**          | Copiloto: orquesta Bedrock y Polly        | `senal-copiloto` · Node 22 · arm64       |
| **Lambda**          | Comunidad: valida y guarda notas y ranking | `senal-comunidad` · Node 22 · arm64      |
| **DynamoDB**        | Notas de los muertos y ranking            | tabla `senal-comunidad`, on-demand, TTL  |
| **Bedrock**         | El cerebro del copiloto                   | `amazon.nova-lite-v1:0`                  |
| **Polly**           | La voz                                    | `Miguel`, es-US, estándar, 22050 Hz, SSML |
| **IAM**             | Permisos acotados, sin llaves en el código | un rol por Lambda                        |
| **CloudWatch**      | Logs de las funciones                     | `/aws/lambda/senal-*`                    |

Región: **us-east-2 (Ohio)**.

### La voz

En us-east-2 no hay voces neurales en español: solo el motor estándar. Para que no suene a robot, el Lambda pide el audio a **22050 Hz** (a 8000 Hz sonaba a teléfono) y le pasa el texto en **SSML**: respiraciones suaves entre frases (`auto-breaths`), voz suave (`phonation="soft"`), velocidad casi normal y una pausa breve tras cada frase. Las líneas tienen entre 15 y 35 palabras, y el copiloto interviene cada 9 s como mínimo (`COPILOT_COOLDOWN`).

**Dos voces, dos caminos:**

- **La radio (copiloto) habla siempre con Polly, voz Miguel.** El Lambda elige la línea (con Bedrock o, hoy, con el motor de reglas) y Polly la convierte en audio. También tiene un modo voz (`{ "texto": "...", "estilo": "radio" | "entidad" }`) que solo pasa el texto por Polly; el juego lo usa para los avisos (fusible, batería, muerte).
- **La entidad habla con grabaciones locales**, sin llamar a AWS: 33 frases grabadas y procesadas en [`assets/audio/entidad/`](assets/audio/entidad/VOCES.md). El juego elige el clip según el estado de la partida y lo reproduce en 3D desde la posición de la criatura, mientras baja el resto del sonido. Polly en esta región solo ofrece voces estándar y yo quería una voz inhumana. Si falta un clip (hoy, «Ya no me voy a ir.»), esa frase la dice Polly en modo entidad.

El subtítulo aparece cuando empieza el audio y se escribe al ritmo de su duración real, así que lo que lees es lo que oyes. Si Polly no responde, la misma línea la dice la voz del navegador.

### Por qué la salida es estructurada

El Lambda no deja que el modelo escriba prosa libre: usa `toolConfig` de la API Converse con `toolChoice` forzado a una herramienta `responder`. El modelo **solo puede rellenar el esquema**:

```json
{ "intencion": "mentir", "linea": "...", "confianza": 0.9 }
```

La respuesta se valida dos veces: el Lambda la sanea y la recorta antes de pasarla a Polly, y el navegador la vuelve a validar al recibirla. Si algo llega roto, se descarta y entra el respaldo. Nunca se rompe en pantalla.

### Tres niveles de degradación

El juego nunca se queda mudo:

1. **Bedrock responde** → línea generada por el modelo. El campo `motor` dice `bedrock`.
2. **Bedrock falla** → el Lambda genera la línea con un motor de reglas que usa el mismo estado, y **Polly le sigue poniendo voz**. El campo `motor` dice `reglas`.
3. **El endpoint no responde o tarda más de 4 s** → copiloto local en el navegador, con la voz del sintetizador. El juego es jugable sin AWS.

### La comunidad, en una tabla

Una sola tabla DynamoDB con clave `pk` + `sk`, sin índices secundarios:

| `pk`             | `sk`                                      | Qué guarda                       |
| ---------------- | ----------------------------------------- | -------------------------------- |
| `RANKING`        | `escapó # fusibles # (99999 − tiempo) # …` | una partida terminada            |
| `NOTAS#<semilla>` | `marca de tiempo # …`                     | una nota, con su celda `x`, `z`  |

- **El ranking sale de una sola consulta**, sin ordenar en el servidor. La clave ya va en orden: primero quien escapó, después quien juntó más fusibles, y en empate el más rápido.
- **Cada nota queda ligada al mapa.** El mapa depende de una semilla y cambia en cada muerte, así que una celda solo significa lo mismo para quien juega con la misma semilla.
- **Las notas caducan solas a los 30 días** gracias al TTL de DynamoDB. La tabla no crece sin límite.
- **El servidor no se fía del cliente.** Valida el apodo, filtra enlaces e insultos, recorta las notas a 120 caracteres y rechaza puntajes imposibles (escapar sin los 8 fusibles, o juntarlos en menos de 90 s).
- **Permisos mínimos.** El rol de la Lambda solo puede hacer `PutItem` y `Query` sobre esa tabla, además de escribir sus logs.

### Permisos del copiloto

El rol `senal-copiloto-rol` ([`backend/iam-policy.json`](backend/iam-policy.json)) solo puede invocar **un modelo** (`amazon.nova-lite-v1:0` en us-east-2), pedir voz a Polly (que no admite restringir por recurso) y escribir en su propio grupo de logs.

Si la API no responde, el juego sigue: solo desaparecen las notas y la lista.

## Estado del despliegue

La cadena **API Gateway → Lambda → Polly está desplegada y funcionando**, igual que la comunidad (**Lambda → DynamoDB**).

Bedrock está pendiente de la verificación de cuenta nueva de AWS: la cuenta devuelve `Operation not allowed` a nivel de plano de datos, incluso desde la consola. Hay un caso de soporte abierto. Mientras tanto el copiloto corre en el nivel 2 de la lista de arriba — miente igual, con voz de Polly. En cuanto AWS habilite la cuenta, el Lambda pasa a usar Bedrock solo, sin cambiar una línea.

---

## Cómo ejecutarlo

```bash
git clone https://github.com/JoseEstay/senal.git
cd senal
python3 serve.py          # http://localhost:8000
```

> Hace falta un servidor: el juego usa módulos ES y `file://` los bloquea.
> `serve.py` sirve sin caché, para que los cambios se vean al recargar.

Controles: **WASD** moverse · **Shift** correr · **F** linterna · **E** recoger · **Esc** soltar el ratón.

Para jugar sin AWS, deja `COPILOT_ENDPOINT` vacío en `js/config.js`.

## Cómo reproducir el despliegue

El paso a paso manual está en [`backend/DESPLIEGUE.md`](backend/DESPLIEGUE.md), y el orden recomendado en [`backend/ORDEN-DESPLIEGUE-AWS.pdf`](backend/ORDEN-DESPLIEGUE-AWS.pdf).

Para hacerlo de una vez, con el rol de IAM ya creado:

```bash
bash backend/desplegar.sh
```

Crea la Lambda y la HTTP API, y te imprime el endpoint para pegar en `js/config.js`.

La comunidad (tabla, rol, Lambda y rutas) se despliega aparte, con un script que se puede repetir sin romper nada:

```bash
bash backend/desplegar-comunidad.sh
```

También hay prompts listos para un agente de IA: [`backend/PROMPT-AGENT-TOOLKIT.md`](backend/PROMPT-AGENT-TOOLKIT.md) para el copiloto y [`backend/PROMPT-AGENT-COMUNIDAD.md`](backend/PROMPT-AGENT-COMUNIDAD.md) para la comunidad.

---

## Estructura

```
senal/
├── index.html              Pantallas, HUD, estilos y capa de efectos CSS
├── amplify.yml             Sitio estático: sin build
├── amplify.jsonc           La misma configuración para Amplify Gen 3
├── .amplifyignore          Deja fuera de la web backend/, serve.py y los .md
├── serve.py                Servidor local sin caché
├── CREDITOS.md             Atribución del audio de terceros
├── js/
│   ├── config.js           ⬅ endpoint de AWS y toda la dificultad
│   ├── main.js             Bucle principal y estados del juego
│   ├── world.js            Generación por zonas, BFS, línea de visión, geometría
│   ├── player.js           Movimiento, colisiones, linterna, ruido por superficie
│   ├── enemy.js            Máquina de estados y teletransporte
│   ├── copilot.js          El copiloto y su motor de engaño
│   ├── comunidad.js        Apodo, ranking y notas de los muertos
│   ├── audio.js            31 muestras + síntesis de respaldo, audio posicional
│   └── ui.js               HUD, radio, pantallas
├── assets/
│   ├── entidad.png         Sprite de la criatura (RGBA)
│   ├── entidad-emisivo.png Mapa de emisión: solo lo cálido brilla
│   └── audio/              31 MP3: ambiente, entidad, pasos, gotas
└── backend/
    ├── lambda-copilot.mjs  Bedrock + Polly + motor de respaldo
    ├── iam-policy.json     Permisos mínimos del copiloto
    ├── desplegar.sh        Despliegue del copiloto
    ├── lambda-comunidad.mjs Notas y ranking sobre DynamoDB
    ├── iam-policy-comunidad.json  Solo PutItem y Query sobre la tabla
    ├── desplegar-comunidad.sh     Despliegue de la comunidad (repetible)
    ├── DESPLIEGUE.md       Paso a paso manual
    ├── ORDEN-DESPLIEGUE-AWS.pdf   Orden recomendado del despliegue
    ├── PROMPT-AGENT-TOOLKIT.md    Prompt para desplegar el copiloto con un agente
    ├── PROMPT-AGENT-COMUNIDAD.md  Prompt para desplegar la comunidad con un agente
    └── MARCAS-DE-MUERTE.md Primera idea de la comunidad (reemplazada por las notas)
```

## El mundo

El nivel se genera por **zonas**: salas y cuartos conectados con un árbol de expansión mínima más aristas extra, para que haya bucles y no un laberinto de pasillo único. La semilla base está fija en `config.js` y avanza una posición con cada muerte. Así, **todos los jugadores recorren la misma cueva en su primera vida, la misma en la segunda**, y así sucesivamente. Por eso las notas de otros jugadores caen en el sitio correcto, y por eso la demo es reproducible.

La roca se deforma con ruido fBm de tres octavas y lleva oclusión ambiental falsa calculada desde la apertura de cada celda. Hay tres superficies — seca, agua y metal — y cada una cambia el sonido de tus pasos **y cuánto ruido haces**. El metal te delata.

## Ajustes rápidos

Todo vive en `js/config.js`:

| Si quieres...                              | Cambia                             |
| ------------------------------------------ | ---------------------------------- |
| Ver más (está muy oscuro)                  | `AMBIENT` o `FLASHLIGHT_INTENSITY` |
| Que mienta desde el principio              | `DECEPTION_START`                  |
| Que aguante más tu mirada                  | `GAZE_PATIENCE`                    |
| Que se arrastre más mientras lo miras      | `ENEMY_SPEED_STALK`                |
| Más o menos apariciones antes de la mortal | `TP_MORTAL`                        |
| Roca más rugosa o más lisa                 | `CAVE_SCALE`, `CAVE_DEPTH`         |
| Partidas más cortas para la demo           | `GRID`, `TOTAL_FUSIBLES`           |
| Que hable más seguido                      | `COPILOT_COOLDOWN`                 |
| Otro mapa                                  | `SEED`                             |
| Jugar sin notas ni ranking                 | `COMUNIDAD_ACTIVA: false`          |

> Para grabar el video: baja `GRID` a 19 y `TOTAL_FUSIBLES` a 3. Una partida
> completa entra en minuto y medio, y te queda tiempo para la arquitectura.
> Hazlo solo en local: con otro tamaño de mapa las notas guardadas caen en otro
> sitio, y el servidor exige 8 fusibles para dar por buena una huida.

## La capa de efectos

Todo el post-procesado es **CSS sobre el canvas**, no shaders: cuesta cero GPU 3D y se dispara desde el bucle del juego con una variable y un par de clases.

| Efecto                             | Qué lo dispara                      |
| ---------------------------------- | ----------------------------------- |
| Grano de película                  | siempre, al 5%                      |
| Aberración cromática en los bordes | `--gaze`, la presión de la mirada   |
| Interferencia y barrido de vídeo   | `body.entidad`, mientras ella habla |
| Subtítulo corrompiéndose           | el mismo estado                     |
| Sacudida de cámara                 | la aparición, y la muerte           |
| Fogonazo rojo                      | la muerte                           |

El JS solo hace tres cosas: `ui.setGaze(p)`, `ui.shake()` y `ui.flash()`. El resto vive en `index.html`.

## Audio

31 muestras de ambiente y efectos en `assets/audio/`, normalizadas a −3 dBFS y con bucles sin costura, más 33 frases grabadas de la entidad en `assets/audio/entidad/`. La entidad suena por un `PannerNode` con HRTF, así que la oyes **dónde está**, no solo que está. Si una muestra falta, hay síntesis procedural de respaldo para cada sonido.

La atribución de los originales está en [`CREDITOS.md`](CREDITOS.md).

## Dependencias

**Three.js r169**, por CDN. No hay `package.json`, ni build, ni `node_modules`. El resto del código es de este proyecto.
