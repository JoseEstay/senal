# Créditos

## Audio

Todos los efectos de sonido vienen de [Freesound](https://freesound.org) y se
usan **procesados** (recortados, normalizados, convertidos a MP3 y, en los
ambientes, con bucles sin costura). Gracias a sus autores.

| Archivo original | Sonido en Freesound | Autor | Archivos del juego |
|---|---|---|---|
| `Ambiente-cueva-1.wav` | Granulation with ChucK No 1 | [gis_sweden](https://freesound.org/people/gis_sweden/) | `ambiente-cueva.mp3` |
| `ambiente-cueva-2.flac` | Ghost Transition | [qubodup](https://freesound.org/people/qubodup/) (Iwan Gabovitch) | `ambiente-cueva-b.mp3` |
| `ambiente-cueva-persona-gritando` | [AMBDsgn_Madness Prison.Ambience.Laughter.Screams…](https://freesound.org/people/newlocknew/sounds/841640/) | [newlocknew](https://freesound.org/people/newlocknew/) — CC BY-NC 4.0 | `ambiente-cueva.mp3`, `grito-lejano.mp3` |
| `entity-scream-1.wav`, `entity-scream-2.wav` | Screw Scream.wav · z scream 26 mph 35 c.wav | [staticpony1](https://freesound.org/people/staticpony1/) · [ERH](https://freesound.org/people/ERH/) | `entidad-grito-1.mp3`, `entidad-grito-2.mp3` |
| `teeth-cath-1.mp3` | Real Teeth chattering back and front | [williethewolf](https://freesound.org/people/williethewolf/) | `entidad-castaneteo-*.mp3` |
| `teeth-cath-2.wav` | [20080103.teeth.chatter.02.faster.wav](https://freesound.org/people/dobroide/sounds/46284/) | [dobroide](https://freesound.org/people/dobroide/) — CC BY 4.0 | `entidad-castaneteo-*.mp3` |
| `person-breath-heavy-1.wav` | HeavyBreath-03 | [swifty433](https://freesound.org/people/swifty433/) | `entidad-respiracion.mp3`, `jugador-respiracion-fuerte.mp3` |
| `person-breath-after-heavy-1.wav` | Breathing - Slow, Distraught, Tired | [TomchikRec](https://freesound.org/people/TomchikRec/) | `jugador-respiracion-calma.mp3` |
| `entity-breath-1.wav` | 26-Breathing Industrial Game | [SpankMyFilth](https://freesound.org/people/SpankMyFilth/) | *descargado; revisar si llegó a usarse* |
| `cave-gota-1.wav` | Sonido de agua en cueva - Sound of water in cave | [_hugobarbero_](https://freesound.org/people/_hugobarbero_/) | `gota-*.mp3` |
| `cave-gota-2.ogg` | Ambiance_Atmosphere_Cave_Loop_Stereo.ogg | [Nox_Sound](https://freesound.org/people/Nox_Sound/) | `gota-*.mp3` |
| `setp-water-1.wav` | Footsteps, Puddles, C.wav | [InspectorJ](https://freesound.org/people/InspectorJ/) | `paso-agua-*.mp3` |
| `metal-walk-1.flac` | Metal Footsteps | [SoftDistortionFX](https://freesound.org/people/SoftDistortionFX/) | `paso-metal-*.mp3` |
| `setp-run-metal-1.aiff` | FX_030908 running on metal .aiff | [martian](https://freesound.org/people/martian/) | `paso-metal-run-*.mp3` |
| `paso-seco-1.wav` | Footsteps Dirt | [DuranBurrus](https://freesound.org/people/DuranBurrus/) | `paso-seco-*.mp3` |

Cada sonido conserva la licencia Creative Commons con que su autor lo publicó en
Freesound (CC0, CC BY o CC BY-NC); se puede consultar en la página de cada uno.
Este proyecto no tiene fines comerciales. **Aviso:** el ambiente de newlocknew
es CC BY-NC 4.0 (sin uso comercial); si el juego se monetizara, habría que reemplazarlo.

## Voz

- **Copiloto:** **Amazon Polly**, voz `Miguel` (es-US, motor estándar), 8000 Hz.
  Generada en tiempo de ejecución.
- **Entidad:** `assets/audio/entidad/*.mp3`. Voz sintética generada con
  [WevoLabs](https://wevolabs.com) y procesada con el cambiador de voz de
  [audio-lab.net](https://audio-lab.net/voice-changer/); cortada y normalizada para
  este proyecto. Textos originales de este proyecto.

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
