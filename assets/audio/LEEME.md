# Audio

## Estado

**Ya montado** (31 clips, 1 MB): ambiente en dos capas, gotas, respiración de la
entidad, sus dos gritos, su castañeteo de mandíbulas, pasos en seco / agua /
metal / metal corriendo, y la respiración del jugador agitada y calmándose.

Las grabaciones venían largas y con muchas tomas dentro (86 s de pisadas, 91 s
de metal), así que cada golpe se detectó por su envolvente de energía, se
recortó, se normalizó a −3 dBFS y se exportó a MP3 mono. Los bucles llevan
fundido cruzado para que no se oiga el salto al repetir.

**Todavía sintetizados**, por orden de lo que más ganaría con una grabación real:

> **Decisión de diseño: la entidad no tiene pasos y no los va a tener.**
> Si hiciera ruido al moverse, el jugador podría rastrearla sin mirarla, y eso
> compite con la mecánica de la mirada. Al moverse en silencio, la respiración
> queda como única pista sonora: te dice *que* está, no *dónde* exactamente.

| Archivo | Por qué importa |
|---|---|
| `entidad-grunido.mp3` | cuando empieza a perseguirte |
| `puerta.mp3` | la salida abriéndose |
| `fusible.mp3` | recoger un fusible |
| `radio-estatica.mp3` (bucle) · `radio-clic.mp3` | la radio |
| `derrumbe-1.mp3`, `-2.mp3` · `estructura.mp3` | sustos de fondo |
| `victoria.mp3` · `latido.mp3` | final y latido |

---

# Qué archivos hacen falta

Suelta los archivos en esta carpeta **con estos nombres exactos**. El juego los
carga solos. Cualquiera que falte cae a la versión sintetizada actual, así que
puedes ir añadiéndolos de a poco sin romper nada.

## Formato

| | |
|---|---|
| Formato | **MP3**, 44.1 kHz, 128–160 kbps |
| Canales | **mono** para todo lo que suena en un lugar (entidad, pasos, gotas) · **estéreo** solo para el ambiente de fondo |
| Silencio inicial | **ninguno** — recórtalo, o el sonido llega tarde |
| Normalizado | sí, a −3 dBFS |
| Peso total | por debajo de **5 MB** entre todos |

El mono no es un capricho: los sonidos espaciales se posicionan en 3D y un
archivo estéreo no se puede colocar en el espacio.

## Prioridad

Si no alcanzas a conseguirlo todo, ve en este orden. Los cinco primeros son los
que más cambian la sensación del juego.

1. `entidad-grito.mp3`
2. `ambiente-cueva.mp3`
3. los tres `paso-*-1.mp3`
4. `entidad-respiracion.mp3`
5. `gota-1.mp3`

---

## La entidad

| Archivo | Duración | Cuándo suena |
|---|---|---|
| `entidad-respiracion.mp3` | 4–8 s, **en bucle** | siempre que está cerca; acelera con la cercanía |
| `entidad-castaneteo-1.mp3` … `-4.mp3` | 100–300 ms | mandíbulas, a intervalos irregulares |
| `entidad-grunido.mp3` | 1–2 s | cuando empieza a perseguirte |
| `entidad-grito.mp3` | 1–2 s | **la embestida**. El susto principal del juego |
| `entidad-paso-1.mp3` … `-3.mp3` | 200–400 ms | sus pisadas |

Las pisadas de la entidad no existen todavía: ahora se mueve en silencio. Con
ellas vas a poder **oírla acercarse sin verla**, que es la mitad del terror.

Cuatro variaciones de castañeteo importan más de lo que parece: un clip repetido
se reconoce al tercer uso y deja de asustar.

## Ambiente

| Archivo | Duración | Cuándo suena |
|---|---|---|
| `ambiente-cueva.mp3` | 30–60 s, **bucle sin costura**, estéreo | de fondo, siempre |
| `gota-1.mp3` … `-4.mp3` | 0.5–1 s | gotas sueltas, en puntos aleatorios del mapa |
| `derrumbe-1.mp3`, `-2.mp3` | 1–3 s | piedras cayendo a lo lejos, de vez en cuando |
| `estructura.mp3` | 2–4 s | crujido de la roca o del metal |

El bucle del ambiente tiene que cerrar sin salto audible. Si lo cortas mal, se
oye un clic cada vuelta y arruina la inmersión.

## Pasos del jugador

| Archivo | Duración |
|---|---|
| `paso-seco-1.mp3` … `-4.mp3` | 200–350 ms |
| `paso-agua-1.mp3` … `-4.mp3` | 250–450 ms |
| `paso-metal-1.mp3` … `-4.mp3` | 200–400 ms |

Cada superficie ya multiplica el ruido que oye la entidad (seco ×1.0, agua ×1.35,
metal ×1.7). Que suenen distinto es lo que le dice al jugador cuánto se está
delatando **sin mirar al suelo**.

## Objetos y radio

| Archivo | Duración | Cuándo |
|---|---|---|
| `fusible.mp3` | ~1 s | recoger un fusible |
| `puerta.mp3` | 2–3 s | la salida se abre |
| `radio-estatica.mp3` | 3–5 s, **bucle** | de fondo mientras alguien habla |
| `radio-clic.mp3` | ~200 ms | al abrirse el canal |
| `muerte.mp3` | 2–3 s | te atrapa |
| `victoria.mp3` | 3–4 s | escapas |
| `latido.mp3` | ~600 ms | un solo latido; el ritmo lo pone el código |

---

## Licencias

El repo es público y es parte de la entrega, así que **cada archivo tiene que
ser tuyo o de licencia libre**. Fuentes fiables:

| Sitio | Licencia |
|---|---|
| **Pixabay Audio** | libre, sin atribución |
| **Freesound** | revisa archivo por archivo: busca **CC0** |
| **Soniss GDC Bundle** | libre, también para uso comercial |
| **Zapsplat** | libre con atribución |

Apunta de dónde sacaste cada uno en `CREDITOS.md`. Si grabas tú —respirar cerca
del micro, chasquear la lengua, pisar en una bañera con agua— no hay nada que
justificar, y suena más propio.

## Lo que NO hace falta

- La voz del copiloto y la de la entidad: las genera **Amazon Polly**
- Música: este juego funciona mejor sin ella
