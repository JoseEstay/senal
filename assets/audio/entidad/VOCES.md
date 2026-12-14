# Voz de la entidad

Grabaciones de la entidad, una frase por archivo. El juego las busca aquí por su código:
`assets/audio/entidad/<código>.mp3`. La tabla de códigos y textos está en `js/copilot.js`, en `VOZ_ENTIDAD`.

- **El copiloto** habla con **Amazon Polly** (voz Miguel), a través de la Lambda.
- **La entidad** usa estas grabaciones. Si falta un archivo o no carga, esa frase la dice Polly en modo entidad, y sin red, la voz del navegador.

Para cambiar una frase: graba el audio nuevo, guárdalo aquí con el mismo nombre y cambia el texto en `VOZ_ENTIDAD` para que el subtítulo coincida.

| Código | Frase | Archivo | Duración |
|---|---|---|---|
| e01 | Sigue mirándome. | `e01.mp3` | 1.2 s |
| e02 | No parpadees. | `e02.mp3` | 1.3 s |
| e03 | Esta radio no es tuya. | `e03.mp3` | 1.5 s |
| e04 | Te estuve esperando. | `e04.mp3` | 1.3 s |
| e05 | Quédate quieto. Así. | `e05.mp3` | 2.4 s |
| e06 | Otra vez llegas hasta aquí. | `e06.mp3` | 1.7 s |
| e07 | Es tu primera vez. Se nota. | `e07.mp3` | 2.6 s |
| e08 | Esos fusibles no te van a servir. | `e08.mp3` | 2.2 s |
| e09 | Todavía no tienes nada. | `e09.mp3` | 1.6 s |
| e10 | Yo también sé dónde está lo que buscas. | `e10.mp3` | 2.4 s |
| e11 | Tu luz se apaga. La mía no. | `e11.mp3` | 2.1 s |
| e12 | Apaga esa linterna. | `e12.mp3` | 1.7 s |
| e13 | ¿De verdad le crees a esa voz? | `e13.mp3` | 2.1 s |
| e14 | Estás dando vueltas. Lo veo. | `e14.mp3` | 1.5 s |
| e15 | Sé hacia dónde vas. | `e15.mp3` | 1.7 s |
| e16 | Ya estuviste aquí. | `e16.mp3` | 1.1 s |
| e17 | Este pasillo es nuevo para ti. | `e17.mp3` | 1.8 s |
| e18 | Te quedaste quieto antes. Te vi. | `e18.mp3` | 2.6 s |
| e19 | No dejas de moverte. | `e19.mp3` | 1.7 s |
| c01 | Corre. Me gusta cuando corren. | `c01.mp3` | 2.6 s |
| c02 | Ya no me voy a ir. | **falta** (la dice Polly) | — |
| c03 | Te di dos oportunidades. | `c03.mp3` | 2.1 s |
| c04 | Estoy detrás de ti. Siempre estuve. | `c04.mp3` | 2.8 s |
| c05 | No mires atrás. Peor para ti. | `c05.mp3` | 2.7 s |
| c06 | Tu luz se apaga. Falta poco. | `c06.mp3` | 2.7 s |
| c07 | Esa linterna me dice dónde estás. | `c07.mp3` | 2.3 s |
| c08 | Suelta esos fusibles. No vas a usarlos. | `c08.mp3` | 3.2 s |
| c09 | No tienes nada. Ni siquiera tiempo. | `c09.mp3` | 2.8 s |
| c10 | La salida está abierta. No vas a llegar. | `c10.mp3` | 3.0 s |
| c11 | No hay salida todavía. Lo sabes. | `c11.mp3` | 2.5 s |
| c12 | Ya corriste por aquí. Te estoy esperando más adelante. | `c12.mp3` | 3.7 s |
| c13 | Este pasillo no va a ninguna parte. | `c13.mp3` | 2.0 s |
| c14 | Otra vez. Siempre acabas aquí. | `c14.mp3` | 1.1 s |
| c15 | La primera vez siempre es la más corta. | `c15.mp3` | 2.7 s |

Las frases e01–e19 suenan cuando aparece en tu cara y cuando se queda con la radio. Las c01–c15 suenan mientras te persigue.

Origen: una sola grabación cortada por frase, normalizada a −17 LUFS, MP3 mono de 96 kbps.
