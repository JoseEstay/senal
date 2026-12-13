# SEÑAL

Juego de terror psicológico en primera persona, en el navegador, con un copiloto de IA que te guía por radio **y te miente cada vez más**.

Hackathon AWS desde Cero · Código Facilito · diciembre 2026
Reto: **Videojuegos** (con copiloto inteligente sobre Amazon Bedrock)

---

## Qué es

Despiertas en un nivel subterráneo. Una voz en la radio dice que puede sacarte: reúne cinco fusibles y te abre la salida. La voz ve el estado real del mapa — dónde estás, dónde está el fusible más cercano, dónde está la cosa que te busca.

Y a medida que avanzas, empieza a mentir. Al principio una de cada siete veces. Al final, siete de cada diez. La mentira más cruel es mandarte justo hacia el enemigo, porque sabe exactamente dónde está.

**El enemigo no es el monstruo. Es la voz que necesitas para avanzar.**

## La regla del miedo

La entidad no te persigue. Te observa.

> **Mientras la miras, se arrastra. En cuanto apartas la vista, corre.**

Eso deja al jugador atrapado entre dos miedos. No puedes mirarla para siempre: se harta y embiste. No puedes dejar de mirarla: se te echa encima. Un agudo va creciendo mientras la observas y sus ojos pasan de rojo apagado a blanco incandescente — ése es el único aviso de que está a punto de saltar.

Y cuando te tiene delante, **secuestra tu radio**. Otra voz, más grave y más lenta, el canal deja de identificarse, y lo que dice sale del estado real de la partida: cuántas veces moriste, cuántos fusibles llevas, cuánta batería te queda, hacia dónde está lo que buscas.

Ahí está el nudo del juego: dos voces en el mismo canal, una que miente para perderte y otra que dice la verdad para aterrarte.

---

## Cómo lo ejecuto ahora mismo

El juego **funciona sin AWS**. Trae un copiloto local que ya miente, para que puedas jugarlo en cinco segundos:

```bash
cd hackaton-aws
python3 -m http.server 8000
# abre http://localhost:8000
```

> Hace falta un servidor: el juego usa módulos ES y abrirlo con `file://` los bloquea.
> Alternativa: `npx serve .`

Controles: **WASD** moverse · **Shift** correr · **F** linterna · **E** recoger · **Esc** soltar el ratón.

---

## Cómo conecto AWS

### 1. Lambda

- Runtime **Node.js 20.x**, handler `lambda-copilot.handler`
- Sube `backend/lambda-copilot.mjs` (renómbralo a `index.mjs` o ajusta el handler)
- Timeout **15 s**, memoria **512 MB**
- Permisos: adjunta `backend/iam-policy.json` al rol de ejecución
- Variables de entorno:

| Variable      | Valor sugerido          |
| ------------- | ----------------------- |
| `MODEL_ID`    | `amazon.nova-lite-v1:0` |
| `POLLY_VOICE` | `Sergio`                |
| `USE_POLLY`   | `true`                  |

> **Antes de probar:** entra a la consola de Bedrock → _Model access_ y habilita el modelo. Si no lo haces, cada llamada devuelve `AccessDeniedException`.
> En algunas regiones el modelo exige un _inference profile_: usa el id con prefijo `us.` (por ejemplo `us.amazon.nova-lite-v1:0`).

### 2. Exponerlo

Lo más rápido es una **Function URL** (Lambda → Configuration → Function URL, auth `NONE`). Para la presentación queda mejor un **API Gateway HTTP API** con una ruta `POST /copiloto`, porque es un servicio más que nombras en la arquitectura.

El Lambda ya responde los `OPTIONS` y manda cabeceras CORS.

### 3. Enchufarlo al juego

En `js/config.js`:

```js
COPILOT_ENDPOINT: 'https://xxxx.execute-api.us-east-1.amazonaws.com/copiloto',
```

Recarga. La pantalla de inicio debe decir `COPILOTO: AWS BEDROCK` en verde.

### 4. Publicar

```bash
# Amplify Hosting: arrastra la carpeta, o conecta el repo de GitHub
# No hay build: es un sitio estático
```

---

## Arquitectura

```
Navegador (Three.js + WebGL)
   │  estado del nivel en JSON
   ▼
API Gateway  ──►  Lambda  ──►  Bedrock   (decide: guiar / mentir / amenazar)
                     │
                     └──────►  Polly     (voz de radio, mp3 en base64)
   ▲
   │  { intencion, linea, confianza, audio }
Navegador  ──►  reproduce la voz y muestra el subtítulo
```

| Servicio            | Papel                                                                     |
| ------------------- | ------------------------------------------------------------------------- |
| **Bedrock**         | El cerebro del copiloto. Recibe el estado real y decide si ayuda o engaña |
| **Polly**           | La voz. Neural, es-ES                                                     |
| **Lambda**          | Orquesta y aísla las credenciales del navegador                           |
| **API Gateway**     | Expone el endpoint con CORS                                               |
| **Amplify Hosting** | Sirve el juego, HTTPS incluido                                            |
| **S3 + CloudFront** | _(opcional)_ caché del audio por hash de frase                            |
| **DynamoDB**        | _(opcional)_ notas que los jugadores se dejan entre partidas              |

### Por qué la salida es estructurada

El Lambda no deja que el modelo escriba prosa libre: usa `toolConfig` de la API Converse con `toolChoice` forzado a una herramienta `responder`. El modelo **solo puede rellenar el esquema**:

```json
{ "intencion": "mentir", "linea": "...", "confianza": 0.9 }
```

Si aun así vuelve algo inesperado, el cliente lo valida, lo sanea y cae a una frase enlatada. Nunca se rompe en pantalla.

Lo mismo con las caídas: si Bedrock tarda más de 4 segundos o falla, el juego usa el copiloto local sin que se note un salto. Si Polly falla, habla el sintetizador del navegador.

---

## Estructura

```
hackaton-aws/
├── index.html              Pantallas, HUD y estilos
├── js/
│   ├── config.js           ⬅ toca aquí para conectar AWS y ajustar dificultad
│   ├── main.js             Bucle principal y estados del juego
│   ├── world.js            Laberinto con semilla, BFS, línea de visión, geometría
│   ├── player.js           Movimiento, colisiones, linterna, ruido
│   ├── enemy.js            Máquina de estados: patrulla/investiga/persigue/pierde
│   ├── copilot.js          El copiloto y su motor de engaño
│   ├── audio.js            Audio procedural, cero archivos
│   └── ui.js               HUD, radio, pantallas
├── assets/
│   ├── entidad.png         Sprite de la criatura (RGBA, fondo transparente)
│   └── entidad-emisivo.png Mapa de emisión: solo lo naranja brilla
└── backend/
    ├── lambda-copilot.mjs  Bedrock + Polly
    └── iam-policy.json     Permisos mínimos
```

### Cambiar el aspecto de la entidad

La criatura es un **billboard**: un plano con textura que solo gira en Y, así que siempre te encara y nunca puedes rodearla. Para cambiarla, reemplaza `assets/entidad.png` y ajusta `ENTITY_ASPECT` en `config.js` (ancho ÷ alto de tu PNG).

El PNG necesita **canal alfa de verdad**, no un fondo blanco. Y conviene sangrar el color hacia las zonas transparentes, o aparece un halo claro alrededor de los bordes finos al generar mipmaps.

`entidad-emisivo.png` es la misma imagen con todo en negro salvo las zonas cálidas. Eso es lo que hace que la cara se vea flotando en la oscuridad total antes de que la alumbres, y lo que se enciende cuando se harta de que la mires.

Si tu sprite fuera **pixel art**, en `enemy.js` hay que activar `THREE.NearestFilter` y `generateMipmaps = false` — está comentado dónde. Con una ilustración, el filtrado lineal por defecto es lo correcto.

---

## Ajustes rápidos

Todo vive en `js/config.js`:

| Si quieres...                            | Cambia                                       |
| ---------------------------------------- | -------------------------------------------- |
| Ver más (está muy oscuro)                | `AMBIENT` o `FLASHLIGHT_INTENSITY`           |
| Que mienta desde el principio            | `DECEPTION_START`                            |
| Que aguante más tu mirada                | `GAZE_PATIENCE` (segundos antes de embestir) |
| Que se arrastre más mientras lo miras    | `ENEMY_SPEED_STALK`                          |
| Un enemigo más agresivo                  | `ENEMY_SPEED_CHASE`, `ENEMY_SIGHT`           |
| Roca más rugosa o más lisa               | `CAVE_SCALE`, `CAVE_DEPTH`                   |
| Menos grano / aberración / interferencia | `#grain`, `#aberr`, `#scan` en `index.html`  |
| Cueva más barata de dibujar              | `CAVE_SUBDIV` a 3                            |
| Partidas más cortas para la demo         | `GRID`, `TOTAL_FUSIBLES`                     |
| Que hable más seguido                    | `COPILOT_COOLDOWN`                           |
| Otro mapa                                | `SEED`                                       |

> Para grabar el video: baja `GRID` a 13 y `TOTAL_FUSIBLES` a 3. Una partida completa
> entra en el minuto y medio, y te queda tiempo para la arquitectura.

---

## La capa de efectos

Todo el post-procesado es **CSS sobre el canvas**, no shaders: cuesta cero GPU 3D y se dispara desde el bucle del juego con una variable y un par de clases.

| Efecto                             | Qué lo dispara                      |
| ---------------------------------- | ----------------------------------- |
| Grano de película                  | siempre, al 5%                      |
| Aberración cromática en los bordes | `--gaze`, la presión de la mirada   |
| Interferencia y barrido de vídeo   | `body.entidad`, mientras ella habla |
| Subtítulo corrompiéndose           | el mismo estado                     |
| Sacudida de cámara                 | la embestida, y la muerte           |
| Fogonazo rojo                      | la muerte                           |

El JS solo hace tres cosas: `ui.setGaze(p)`, `ui.shake()` y `ui.flash()`. El resto vive en `index.html`.

## Sin assets

No hay modelos ni archivos de audio que descargar: la geometría son primitivas de Three.js y todo el sonido se sintetiza con Web Audio API (pasos, latido, gruñido, estática de radio, zumbido ambiental). El repo pesa lo que pesa el código.
