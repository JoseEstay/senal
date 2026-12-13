# Marcas de muerte · DynamoDB

> **Estado: sin implementar.** Esto es la especificación para montarlo cuando
> el endpoint del copiloto, el repo y el video estén listos. No lo empieces
> antes: es una función nueva, no un bloqueante.

Cuando mueres, el juego guarda dónde. Cuando entras, ves en el suelo las marcas
de todos los que murieron ahí antes.

## Por qué esta versión y no las notas de texto

Era la idea original —notas entre jugadores— pero las marcas son mejores ahora:

- **Sin texto, sin moderación.** Una nota libre exige filtrar lo que escriben; una posición no.
- **Dos campos.** Celda y contador.
- **El mapa de peligro emerge solo.** Las zonas que asustan son las que estadísticamente matan, y eso no lo diseñas tú.
- **Se entiende sin explicar.** En el video ves una mancha, lees "aquí murieron 4", y ya está.

Suma **DynamoDB** como servicio a la arquitectura, que pesa en el 35 % de uso
de servicios AWS.

---

## 1 · La tabla

Un ítem por celda, con un contador atómico. Así la tabla nunca pasa de
`GRID × GRID` ítems (961 con el mapa actual) y leerla entera es trivial.

| | |
|---|---|
| Nombre | `senal-muertes` |
| Clave de partición | `celda` (String) — formato `"x,z"`, por ejemplo `"14,7"` |
| Modo de capacidad | **On-demand** |
| Atributos | `muertes` (Number), `ultima` (Number, epoch ms) |

No hace falta clave de ordenación ni índices secundarios.

> Sin clave de ordenación porque no guardamos cada muerte por separado: una
> sola fila por celda que se incrementa. Eso evita que la tabla crezca sin
> límite y hace el `Scan` barato para siempre.

---

## 2 · El Lambda

Función nueva, `senal-muertes`, separada de la del copiloto. Node.js 20,
128 MB, timeout 10 s.

```js
// index.mjs
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, UpdateCommand, ScanCommand }
  from '@aws-sdk/lib-dynamodb';

const TABLA = process.env.TABLA || 'senal-muertes';
const db = DynamoDBDocumentClient.from(new DynamoDBClient({}));

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  'Content-Type': 'application/json',
};

const ok = (body) => ({ statusCode: 200, headers: CORS, body: JSON.stringify(body) });

/** "14,7" y nada más: así nadie mete basura en la clave. */
function celdaValida(v) {
  return typeof v === 'string' && /^\d{1,3},\d{1,3}$/.test(v);
}

export const handler = async (event) => {
  const metodo = event?.requestContext?.http?.method || event?.httpMethod;
  if (metodo === 'OPTIONS') return { statusCode: 204, headers: CORS, body: '' };

  try {
    if (metodo === 'POST') {
      const body = typeof event.body === 'string' ? JSON.parse(event.body) : (event.body || {});
      if (!celdaValida(body.celda)) return ok({ guardado: false });
      await db.send(new UpdateCommand({
        TableName: TABLA,
        Key: { celda: body.celda },
        UpdateExpression: 'ADD muertes :uno SET ultima = :ahora',
        ExpressionAttributeValues: { ':uno': 1, ':ahora': Date.now() },
      }));
      return ok({ guardado: true });
    }

    // GET: el mapa entero de marcas. Como hay como mucho un ítem por celda,
    // el Scan está acotado por el tamaño del nivel, no por las partidas.
    const res = await db.send(new ScanCommand({
      TableName: TABLA,
      ProjectionExpression: 'celda, muertes',
      Limit: 1000,
    }));
    const marcas = {};
    for (const it of res.Items || []) marcas[it.celda] = Number(it.muertes) || 0;
    return ok({ marcas });
  } catch (err) {
    console.error(err);
    // Nunca rompemos la partida por esto
    return ok({ marcas: {}, guardado: false });
  }
};
```

**Permisos.** Política en línea sobre el rol de esta Lambda, con el ARN de tu
tabla:

```json
{
  "Version": "2012-10-17",
  "Statement": [{
    "Effect": "Allow",
    "Action": ["dynamodb:UpdateItem", "dynamodb:Scan"],
    "Resource": "arn:aws:dynamodb:us-east-2:TU_ACCOUNT_ID:table/senal-muertes"
  }]
}
```

Solo dos acciones y una sola tabla. Nada de `dynamodb:*` sobre `*`.

---

## 3 · Las rutas

API Gateway HTTP API, puede ser el mismo `senal-api` del copiloto:

| Método | Ruta | Qué hace |
|---|---|---|
| `POST` | `/muerte` | suma 1 a la celda |
| `GET` | `/muertes` | devuelve `{ marcas: { "14,7": 3, ... } }` |

---

## 4 · El cliente

### `config.js`

```js
MUERTES_ENDPOINT: '',   // https://xxxx.execute-api.us-east-2.amazonaws.com
MARCAS_MAX: 6,          // a partir de cuántas muertes la marca sale al máximo
```

Vacío = desactivado, igual que el copiloto. El juego funciona sin esto.

### Al construir el nivel

```js
async cargarMarcas() {
  if (!CONFIG.MUERTES_ENDPOINT) return {};
  try {
    const ctrl = new AbortController();
    setTimeout(() => ctrl.abort(), 3000);
    const r = await fetch(CONFIG.MUERTES_ENDPOINT + '/muertes', { signal: ctrl.signal });
    return r.ok ? (await r.json()).marcas || {} : {};
  } catch { return {}; }
}
```

Con timeout y `try/catch`: si AWS no responde, el nivel arranca igual y sin
marcas. **Nunca bloquees el arranque esperando a la red.**

### Al morir

```js
if (CONFIG.MUERTES_ENDPOINT) {
  const c = worldToCell(this.player.pos.x, this.player.pos.z);
  fetch(CONFIG.MUERTES_ENDPOINT + '/muerte', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ celda: `${c.cx},${c.cz}` }),
  }).catch(() => {});   // si falla, da igual: ya estás muerto
}
```

### Dibujarlas

Una mancha plana en el suelo por celda, todas en un `InstancedMesh`: un solo
draw call. Textura de canvas con un degradado radial rojo oscuro, `y = 0.04`
para que no pelee con el suelo, tamaño y opacidad escalando con el contador
hasta `MARCAS_MAX`.

Y lo que lo vuelve inquietante: **cuando te acercas a menos de 2 metros**, el
HUD muestra la cifra.

```
aquí murieron 4
```

### Dónde encaja con el copiloto

Si pasas el número de muertes cercanas dentro del `estado` que ya mandas a
Bedrock, la entidad puede usarlo:

> *"Cuatro antes que tú se quedaron en este pasillo."*

Es una línea en `construirEstado()` y el modelo hace el resto.

---

## 5 · Prompt para el Agent Toolkit

```
Crea en AWS, región us-east-2, el backend de marcas de muerte de este proyecto.
La especificación está en backend/MARCAS-DE-MUERTE.md.

1. Tabla DynamoDB "senal-muertes":
   - Clave de partición: celda (String)
   - Sin clave de ordenación, sin índices secundarios
   - Modo de capacidad: On-demand

2. Rol de IAM "senal-muertes-rol":
   - AWSLambdaBasicExecutionRole
   - Política en línea con dynamodb:UpdateItem y dynamodb:Scan
     SOLO sobre el ARN de la tabla senal-muertes

3. Función Lambda "senal-muertes":
   - Runtime nodejs20.x, handler index.handler, arm64
   - Código: el bloque index.mjs de backend/MARCAS-DE-MUERTE.md
   - Timeout 10 s, memoria 128 MB
   - Variable de entorno TABLA = senal-muertes
   - Rol: senal-muertes-rol

4. En el API Gateway HTTP API que ya existe, añade:
   - POST /muerte   -> Lambda senal-muertes
   - GET  /muertes  -> Lambda senal-muertes
   - OPTIONS en ambas rutas
   - Permiso de invocación para API Gateway

Al terminar, dime la URL base del API.
No crees nada más: ni S3, ni CloudFront, ni tablas adicionales.
```

---

## 6 · Comprobar

```bash
API='https://xxxx.execute-api.us-east-2.amazonaws.com'

curl -s -X POST "$API/muerte" -H 'Content-Type: application/json' \
  -d '{"celda":"14,7"}'
# {"guardado":true}

curl -s "$API/muertes"
# {"marcas":{"14,7":1}}
```

Repite el POST y el contador tiene que subir a 2.

---

## 7 · Costo

Dentro del Free plan. On-demand cobra por petición: una escritura por muerte y
una lectura por partida. Con cientos de partidas son fracciones de centavo.

Al terminar el hackathon, borra la tabla si no sigues con el proyecto.

---

## 8 · Antes de mostrarlo

**Siembra marcas.** Un mapa sin ellas no demuestra nada. Juega y muere unas
quince veces en sitios distintos, o mete los POST a mano con un bucle, antes de
grabar.

```bash
for c in "5,6" "5,6" "5,6" "12,9" "12,9" "20,14" "8,22" "8,22" "8,22" "8,22"; do
  curl -s -X POST "$API/muerte" -H 'Content-Type: application/json' -d "{\"celda\":\"$c\"}" >/dev/null
done
```

Celdas repetidas a propósito: así unas marcas salen más intensas que otras y se
ve que el contador funciona.
