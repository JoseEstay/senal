# Créditos

## Audio

Los 31 archivos de `assets/audio/` son **versiones procesadas** (recortadas,
normalizadas a −3 dBFS, convertidas a MP3 y con bucles sin costura) de 14
archivos originales de terceros.

> **PENDIENTE: completa las tres columnas de cada fila.** Busca cada sonido en
> tu historial de descargas de Freesound y copia el autor, el enlace y la
> licencia exactos que aparecen en su página.
>
> Freesound usa tres licencias y no dan lo mismo:
> - **CC0** — no exige atribución, pero no puedes decir que es tuyo.
> - **CC BY 4.0** — **obligatorio** nombrar al autor. Sin esto, incumples la licencia.
> - **CC BY-NC 4.0** — atribución obligatoria **y prohibido ganar dinero**.
>   Si algún sonido es BY-NC, anótalo abajo en "Avisos".

| Original | Autor | Enlace | Licencia | Archivos derivados |
|---|---|---|---|---|
| `Ambiente-cueva-1.wav` | | | | `ambiente-cueva.mp3` |
| `ambiente-cueva-2.flac` | | | | `ambiente-cueva-b.mp3` |
| `ambiente-cueva-persona-gritando` | | | | `ambiente-cueva.mp3`, `grito-lejano.mp3` |
| `entity-scream-1.wav` | | | | `entidad-grito-1.mp3` |
| `entity-scream-2.wav` | | | | `entidad-grito-2.mp3` |
| `teeth-cath-1.mp3` | | | | `entidad-castaneteo-1.mp3` … `-4.mp3` |
| `teeth-cath-2.wav` | | | | `entidad-castaneteo-1.mp3` … `-4.mp3` |
| `person-breath-heavy-1.wav` | | | | `entidad-respiracion.mp3`, `jugador-respiracion-fuerte.mp3` |
| `person-breath-after-heavy-1.wav` | | | | `jugador-respiracion-calma.mp3` |
| `cave-gota-1.wav` | | | | `gota-1.mp3` … `-4.mp3` |
| `cave-gota-2.ogg` | | | | `gota-1.mp3` … `-4.mp3` |
| `setp-water-1.wav` | | | | `paso-agua-1.mp3` … `-4.mp3` |
| `metal-walk-1.flac` | | | | `paso-metal-1.mp3` … `-4.mp3` |
| `setp-run-metal-1.aiff` | | | | `paso-metal-run-1.mp3` … `-3.mp3` |

**Sin confirmar:** `paso-seco-1.mp3` … `-4.mp3`. Revisa de cuál de tus
descargas salieron y añádelos a la fila que corresponda. Si no los reconoces,
dilo aquí en vez de atribuirlos mal.

### Avisos

- Sonidos con licencia BY-NC (si los hay): _ninguno detectado todavía_

## Voz

- **Amazon Polly**, voz `Miguel` (es-US, motor estándar), 8000 Hz.
  Generada en tiempo de ejecución; no hay archivos de voz en el repositorio.

## Texto del copiloto

- Con la cuenta de AWS habilitada: **Amazon Bedrock**, modelo
  `amazon.nova-lite-v1:0`.
- Si Bedrock no responde: motor de reglas propio, en `backend/lambda-copilot.mjs`.
- Todos los diálogos, el diseño del engaño y el comportamiento de la entidad
  son originales de este proyecto.

## Código y librerías

- **Three.js r169** — licencia MIT, cargada por CDN (jsDelivr). No se
  redistribuye en este repositorio.
- Todo lo demás (generación del mapa, IA del enemigo, audio posicional,
  copiloto, backend) está escrito para este proyecto.

## Gráficos

- `assets/entidad.png` y `assets/entidad-emisivo.png` — derivados de una imagen
  generada con IA, reprocesada para este juego.
- El resto de lo que ves es geometría y materiales generados por código: no hay
  texturas de terceros.
