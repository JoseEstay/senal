# SEÑAL

Juego de terror psicológico en primera persona, en el navegador, con un copiloto de IA que te guía por radio **y te miente cada vez más**.

**Hackathon AWS desde Cero** · Código Facilito · diciembre 2026
Retos: **1 · Copilotos inteligentes** + **4 · Videojuegos**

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

Cuando llevas un rato tranquilo y no la ves, **se teletransporta delante de tu cara**. Se queda un segundo, y se va lejos.

La segunda vez, igual.

La tercera te mata sin aviso.

El jugador no sabe que son tres. Solo aprende que esa calma significa algo.

### Las dos voces

Cuando te tiene delante, **secuestra tu radio**. Otra voz, más grave y más lenta, el canal deja de identificarse, y lo que dice sale del estado real de la partida: cuántas veces moriste, cuántos fusibles llevas, cuánta batería te queda, si estás dando vueltas, si ya pasaste por ahí.

Ahí está el nudo: dos voces en el mismo canal, una que miente para perderte y otra que dice la verdad para aterrarte.

---

## Los retos que resuelve

**Reto 1 · Copilotos inteligentes.** El copiloto no es un chatbot pegado al juego: recibe el estado real del nivel (posición, ruta al objetivo, distancia y dirección del enemigo, batería, muertes, patrón de movimiento) y decide en cada llamada si **guiar, mentir o amenazar**. Su salida es un esquema fijo validado, no prosa libre.

**Reto 4 · Videojuegos.** Juego 3D completo en el navegador, con inicio y final, generación de nivel por semilla, IA de enemigo con máquina de estados, audio posicional y pathfinding.

---

## Arquitectura

```
Navegador (Three.js + WebGL)  ──  servido por AWS Amplify Hosting
   │  estado del nivel en JSON
   ▼
API Gateway (HTTP API)  ──►  Lambda  ──►  Bedrock   guiar / mentir / amenazar
                                │
                                └──►  Polly     voz de radio, MP3 en base64
   ▲
   │  { intencion, linea, confianza, motor, audio }
Navegador  ──►  reproduce la voz y escribe el subtítulo
```

| Servicio            | Papel                                     | Recurso                                  |
| ------------------- | ----------------------------------------- | ---------------------------------------- |
| **Amplify Hosting** | Sirve el juego, HTTPS incluido            | `senal-reto-4`                           |
| **API Gateway**     | Expone el endpoint público                | HTTP API `senal-api`                     |
| **Lambda**          | Orquesta y aísla las credenciales         | `senal-copiloto` · Node 20 · arm64       |
| **Bedrock**         | El cerebro del copiloto                   | `amazon.nova-lite-v1:0`                  |
| **Polly**           | La voz                                    | `Miguel`, es-US, motor estándar, 8000 Hz |
| **IAM**             | Permisos mínimos, sin llaves en el código | rol `senal-copiloto-rol`                 |
| **CloudWatch**      | Logs de la función                        | `/aws/lambda/senal-copiloto`             |

Región: **us-east-2 (Ohio)**.

### Por qué los 8000 Hz

Es calidad telefónica, a propósito. La ficción es una radio, y el motor estándar de Polly suena más plano que el neural. Para una IA que va a traicionarte, una voz cálida sería un error.

### Por qué la salida es estructurada

El Lambda no deja que el modelo escriba prosa libre: usa `toolConfig` de la API Converse con `toolChoice` forzado a una herramienta `responder`. El modelo **solo puede rellenar el esquema**:

```json
{ "intencion": "mentir", "linea": "...", "confianza": 0.9 }
```

Si vuelve algo inesperado, el cliente lo valida, lo sanea y lo recorta. Nunca se rompe en pantalla.

### Tres niveles de degradación

El juego nunca se queda mudo:

1. **Bedrock responde** → línea generada por el modelo. El campo `motor` dice `bedrock`.
2. **Bedrock falla** → el Lambda genera la línea con un motor de reglas que usa el mismo estado, y **Polly le sigue poniendo voz**. El campo `motor` dice `reglas`.
3. **El endpoint no responde o tarda más de 4 s** → copiloto local en el navegador, con la voz del sintetizador. El juego es jugable sin AWS.

## Estado del despliegue

La cadena **API Gateway → Lambda → Polly está desplegada y funcionando**.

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

También hay un prompt listo para un agente de IA en [`backend/PROMPT-AGENT-TOOLKIT.md`](backend/PROMPT-AGENT-TOOLKIT.md).

---

## Estructura

```
senal/
├── index.html              Pantallas, HUD, estilos y capa de efectos CSS
├── amplify.yml             Sitio estático: sin build
├── serve.py                Servidor local sin caché
├── CREDITOS.md             Atribución del audio de terceros
├── js/
│   ├── config.js           ⬅ endpoint de AWS y toda la dificultad
│   ├── main.js             Bucle principal y estados del juego
│   ├── world.js            Generación por zonas, BFS, línea de visión, geometría
│   ├── player.js           Movimiento, colisiones, linterna, ruido por superficie
│   ├── enemy.js            Máquina de estados y teletransporte
│   ├── copilot.js          El copiloto y su motor de engaño
│   ├── audio.js            31 muestras + síntesis de respaldo, audio posicional
│   └── ui.js               HUD, radio, pantallas
├── assets/
│   ├── entidad.png         Sprite de la criatura (RGBA)
│   ├── entidad-emisivo.png Mapa de emisión: solo lo cálido brilla
│   └── audio/              31 MP3: ambiente, entidad, pasos, gotas
└── backend/
    ├── lambda-copilot.mjs  Bedrock + Polly + motor de respaldo
    ├── iam-policy.json     Permisos mínimos
    ├── desplegar.sh        Despliegue en un comando
    ├── DESPLIEGUE.md       Paso a paso manual
    └── MARCAS-DE-MUERTE.md Especificación de DynamoDB (sin implementar)
```

## El mundo

El nivel se genera por **zonas**: salas y cuartos conectados con un árbol de expansión mínima más aristas extra, para que haya bucles y no un laberinto de pasillo único. La semilla está fija en `config.js`, así que **el mapa es siempre el mismo**: la demo es reproducible.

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

> Para grabar el video: baja `GRID` a 19 y `TOTAL_FUSIBLES` a 3. Una partida
> completa entra en minuto y medio, y te queda tiempo para la arquitectura.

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

31 muestras en `assets/audio/`, normalizadas a −3 dBFS y con bucles sin costura. La entidad suena por un `PannerNode` con HRTF, así que la oyes **dónde está**, no solo que está. Si una muestra falta, hay síntesis procedural de respaldo para cada sonido.

La atribución de los originales está en [`CREDITOS.md`](CREDITOS.md).

## Dependencias

**Three.js r169**, por CDN. No hay `package.json`, ni build, ni `node_modules`. El resto del código es de este proyecto.
