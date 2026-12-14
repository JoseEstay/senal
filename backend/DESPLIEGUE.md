# Desplegar el copiloto, a mano

Guía alineada con el **Bootcamp AWS desde cero** de Código Facilito: misma
región, mismo modelo y mismo orden que las clases 2, 4, 6 y 7.

Tiempo: unos 60-75 minutos la primera vez.

---

## Antes de empezar: dos datos que te van a ahorrar horas

**Tu región es `us-east-2` (Ohio), no `us-east-1`.** El registro nuevo de AWS
asigna la región según tu dirección, y desde Latinoamérica queda en Ohio.
Cambiar la dirección después no la cambia. Si creas la Lambda en una región y
el modelo está en otra, obtienes `AccessDeniedException` y pierdes media hora
buscando un problema de permisos que no existe.

Confírmala en **AWS Settings → Project → Additional info**. Ahí también está tu
account ID.

**Nova Lite no necesita formulario.** A diferencia de otros modelos, se activa
en la primera llamada. La suscripción de Marketplace corre sola en segundo
plano y puede tardar hasta 15 minutos. Si la primera llamada da **503**, espera
un par de minutos y reintenta: es el modelo activándose, no un error tuyo.

---

## Paso 1 · Presupuesto primero

Antes de crear nada que cobre. Clase 2.

1. Consola → busca **Budgets** → *Create budget*
2. Tipo **Cost budget**, periodo **Monthly**
3. Importe: **USD 10** (vas a gastar centavos, pero el aviso te salva de un bucle)
4. Alerta al **80 %** del importe, con tu correo
5. *Create budget*

Tienes USD 100 en créditos y el plan gratuito dura 6 meses o hasta agotarlos,
lo que ocurra primero. Para dimensionar: con Nova Lite a 0,06 / 0,24 USD por
millón de tokens de entrada/salida, **caben cerca de 980.000 llamadas en esos
USD 100**. Tu juego hace una cada 14 segundos.

---

## Paso 2 · Activar Nova Lite desde el Playground

Esto hace dos cosas a la vez: activa el modelo y te da **USD 20 extra** en
créditos por probar el playground.

1. Consola → **Amazon Bedrock** → confirma arriba a la derecha que dice **Ohio / us-east-2**
2. Menú lateral → **Playgrounds** → *Chat / Text*
3. *Select model* → **Amazon** → **Nova Lite** → *Apply*
4. Escribe cualquier cosa y envía
5. Si responde, el modelo está activo

> Si aquí ya falla, no sigas montando la Lambda: arregla esto primero.
> Baja al anexo de errores.

---

## Paso 3 · El rol de IAM

La clase 7 lo deja claro: **ninguna llave pegada en el código**. En la nube, un
rol de IAM; en local, `aws login`. El Lambda no lleva credenciales: toma los
permisos de su rol.

1. Consola → **IAM** → *Roles* → *Create role*
2. *Trusted entity type*: **AWS service** → *Use case*: **Lambda** → *Next*
3. Busca y marca **AWSLambdaBasicExecutionRole** → *Next*
4. Nombre: `senal-copiloto-rol` → *Create role*
5. Abre el rol recién creado → *Add permissions* → **Create inline policy**
6. Pestaña **JSON** → borra lo que haya y pega el contenido de
   `backend/iam-policy.json` → *Next*
7. Nombre: `senal-bedrock-polly` → *Create policy*

Son solo dos acciones: `bedrock:InvokeModel`, limitada a Nova Lite en
us-east-2, y `polly:SynthesizeSpeech`, más permiso para escribir sus propios
logs. Nada más. Un rol con permisos de más es un riesgo que
no necesitas.

---

## Paso 4 · La función Lambda

Clase 4: serverless, se paga solo por el tiempo de ejecución.

1. Consola → **Lambda** → confirma la región **us-east-2** → *Create function*
2. **Author from scratch**
   - Function name: `senal-copiloto`
   - Runtime: **Node.js 22.x**
   - Architecture: `arm64` (más barato y va igual)
3. Despliega *Change default execution role* → **Use an existing role** →
   elige `senal-copiloto-rol`
4. *Create function*

### Pegar el código

5. En el editor, **renombra `index.mjs`** si hace falta y pega dentro el
   contenido completo de `backend/lambda-copilot.mjs`
6. Botón **Deploy** (o `Ctrl+S`)

> El handler tiene que quedar `index.handler`. Si dejas el archivo con el
> nombre `lambda-copilot.mjs`, cambia el handler en *Runtime settings* a
> `lambda-copilot.handler`. Un desajuste aquí da
> `Cannot find module 'index'`.

### Configuración

7. Pestaña **Configuration** → *General configuration* → *Edit*
   - Memory: **512 MB**
   - Timeout: **15 sec**
   - *Save*
8. *Configuration* → **Environment variables** → *Edit* → añade tres:

| Clave | Valor |
|---|---|
| `MODEL_ID` | `amazon.nova-lite-v1:0` |
| `POLLY_VOICE` | `Miguel` |
| `POLLY_ENGINE` | `standard` |
| `POLLY_SAMPLE_RATE` | `8000` |
| `USE_POLLY` | `true` |

> **Ohio no tiene el motor neural de Polly.** En la consola de Polly en
> us-east-2 verás *Neural*, *Long-Form* y *Generativo* en gris: solo
> *Estándar* está disponible. Por eso la voz es `Miguel` (es-US estándar) y
> no `Sergio`, que es neural. El Lambda además reintenta en estándar si el
> motor configurado falla, así que no se rompe aunque te equivoques.
>
> Los 8000 Hz son a propósito: es calidad telefónica, y suena a radio de
> verdad. Súbelo a `16000` si lo quieres más limpio.

### Probar la Lambda sola

9. Pestaña **Test** → *Create new event* → nombre `prueba` → pega:

```json
{
  "body": "{\"estado\":{\"fusibles_recogidos\":2,\"fusibles_totales\":5,\"salida_abierta\":false,\"pasos_al_objetivo\":14,\"direccion_objetivo\":\"a tu izquierda\",\"distancia_enemigo\":9.4,\"direccion_enemigo\":\"detrás de ti\",\"enemigo_persiguiendo\":false,\"bateria\":0.62,\"muertes\":1,\"segundos\":95,\"nivel_engano\":0.37}}"
}
```

10. *Test*. Tiene que devolver `statusCode: 200` y un body con `intencion`,
    `linea` y `confianza`.

Si `linea` dice *"La señal se corta... aguanta."*, Bedrock falló y el Lambda
usó su frase de respaldo. Mira **CloudWatch Logs** (pestaña *Monitor* → *View
CloudWatch logs*) y busca `Bedrock falló`. El error real está ahí.

---

## Paso 5 · Exponerlo con API Gateway

Clase 4: Lambda se activa con eventos, y una petición HTTP por API Gateway es
uno de ellos.

1. En la Lambda → pestaña **Configuration** → *Triggers* → *Add trigger*
2. Source: **API Gateway**
3. *Create a new API* → tipo **HTTP API**
4. Security: **Open**
5. *Add*

AWS crea la API y el permiso de invocación solos. En la tarjeta del trigger
aparece el **API endpoint**: algo como

```
https://abc123xyz.execute-api.us-east-2.amazonaws.com/default/senal-copiloto
```

Ésa es tu URL. Cópiala.

> **Alternativa aún más corta:** *Configuration* → **Function URL** → *Create*
> → Auth type **NONE**, marca *Configure CORS*. Te da una URL directa sin API
> Gateway. Funciona igual, pero para la presentación conviene API Gateway: es
> un servicio más que nombras en la arquitectura, y el criterio de "uso de
> servicios AWS" pesa el 35 %.

### Probar de punta a punta

```bash
ENDPOINT='https://...tu-url...'

curl -s -X POST "$ENDPOINT" \
  -H 'Content-Type: application/json' \
  -d '{"estado":{"fusibles_recogidos":2,"fusibles_totales":5,
       "salida_abierta":false,"pasos_al_objetivo":14,
       "direccion_objetivo":"a tu izquierda","distancia_enemigo":9.4,
       "direccion_enemigo":"detrás de ti","enemigo_persiguiendo":false,
       "bateria":0.62,"muertes":1,"segundos":95,"nivel_engano":0.37}}' \
  | head -c 400
```

Esperado:

```json
{"intencion":"mentir","linea":"Despejado a tu derecha. Puedes ir tranquilo.","confianza":0.9,"audio":"data:audio/mpeg;base64,..."}
```

Si vienen `intencion` y `linea` pero **no** `audio`: Bedrock funciona y Polly
no. Revisa `polly:SynthesizeSpeech` en el rol. El juego sigue jugable — usa la
voz del navegador.

---

## Paso 6 · Enchufarlo al juego

En `js/config.js`:

```js
COPILOT_ENDPOINT: 'https://abc123xyz.execute-api.us-east-2.amazonaws.com/default/senal-copiloto',
```

Recarga con `python3 serve.py`. La pantalla de inicio debe decir
**COPILOTO: AWS BEDROCK** en verde. Si sigue en LOCAL, abre la pestaña
*Network* del navegador y mira qué devuelve la petición.

---

## Paso 7 · Publicar el frontend

Dos caminos, los dos vistos en el bootcamp.

### A · Amplify Hosting (clase BONUS) — el más rápido

1. Consola → **AWS Amplify** → *Deploy an app*
2. **GitHub** → autoriza → elige tu repo y la rama
3. Build settings: **sin comandos de build**, carpeta de salida la raíz (`/`)
4. *Save and deploy*

En 2-3 minutos tienes una URL `https://main.xxxx.amplifyapp.com` con HTTPS.
Cada `git push` vuelve a desplegar solo.

### B · S3 + CloudFront (clase 6)

1. **S3** → *Create bucket* en us-east-2, nombre único, **sin acceso público**
2. Sube todos los archivos manteniendo las carpetas (`js/`, `assets/`)
3. **CloudFront** → *Create distribution* → origen el bucket →
   *Origin access control* → crea OAC y aplica la política que te ofrece
4. Default root object: `index.html`

Es más trabajo, pero es literalmente el flujo que enseñaron en la clase 6: S3
guarda, CloudFront distribuye y nada queda expuesto públicamente en el bucket.

---

## Anexo · Si Bedrock no responde

Tabla de la clase 7, que es la que vas a necesitar.

| Error | Qué pasa | Qué hacer |
|---|---|---|
| `ExpiredToken` | venció la sesión local | `aws login` otra vez |
| `AccessDeniedException` | región o permisos | que sea **us-east-2** y que el rol tenga `bedrock:InvokeModel` |
| `ValidationException: invalid model identifier` | el ID está mal escrito | `amazon.nova-lite-v1:0`, sin espacios |
| **503** en la primera llamada | el modelo se está activando | espera un par de minutos y reintenta |
| `ThrottlingException: Too many requests` **con uso 0** | cuenta nueva con la cuota de Bedrock en 0 | ver abajo |
| **Error 400 · `Operation not allowed`** | bloqueo antifraude de cuenta nueva en el plano de datos de Bedrock | ver abajo — **no se arregla desde la consola** |

### Cuenta nueva bloqueada: cuota en 0 u `Operation not allowed`

Son **el mismo problema con dos caras**. AWS restringe el plano de datos de
Bedrock en cuentas recién creadas hasta terminar una verificación interna.
Según el momento, verás:

- `ThrottlingException: Too many requests` con uso cero, o
- **Error 400 · `Operation not allowed`** en el Workbench o vía SDK

Lo delata que falla **incluso como usuario root y en la consola**, y que el
contador de tokens queda en `– in / – out`: la petición nunca llegó al modelo.
No es tu rol de IAM, no es la región y no es el acceso al modelo: Nova Lite no
tiene formulario. **No se arregla desde la consola.** Solo soporte lo levanta.

Es el que más despista, porque el mensaje dice que hiciste demasiadas
peticiones cuando no has hecho ninguna.

1. Consola → **Service Quotas** → región **us-east-2**
2. **Amazon Bedrock** → busca las cuotas de Nova Lite
3. Mira *On-demand model inference requests per minute* y la de tokens por minuto
4. Si el valor aplicado es **0**, la cuenta está en verificación

Entonces abre un caso de soporte — es gratis. **Support Center** →
*Create case* → *Account and billing*:

> **Subject:** New account blocked on Amazon Bedrock data plane (us-east-2)
>
> Hello, I'm a student taking an AWS bootcamp and I need Amazon Bedrock for a
> hackathon submission. Every inference attempt fails, including from the
> Bedrock console Workbench, with "Error 400 - Operation not allowed"
> (ValidationException). Region: us-east-2. Model: amazon.nova-lite-v1:0. My
> usage is zero and the token counter never increments, so the request does not
> reach the model. This looks like the new-account restriction on the Bedrock
> data plane rather than an IAM or model-access issue. Could you please complete
> the account verification for Amazon Bedrock and enable inference? Expected
> usage is very low: a few requests per minute. Thank you.

No hace falta poner el ID de la cuenta, y **nunca** pongas claves en un caso de
soporte.

> Si esto te pasa el día 13, no te bloquees: el juego funciona con el copiloto
> local. Graba la demo con lo que tengas y deja el endpoint para cuando soporte
> responda.

---

## Qué queda creado

| Servicio | Recurso | Costo esperado |
|---|---|---|
| IAM | rol `senal-copiloto-rol` | gratis |
| Lambda | `senal-copiloto` | céntimos |
| API Gateway | HTTP API | céntimos |
| Bedrock | Nova Lite por tokens | ~USD 0,0001 por llamada |
| Polly | voz neural por caracteres | céntimos |
| Amplify | hosting estático | dentro del plan |

Todo está en el Free plan del registro nuevo. Cuando termine el hackathon,
borra la Lambda, la API y la distribución si no las vas a usar: la clase 7 lo
pone como punto de la lista de control de gasto, y recursos olvidados es el
error más común.
