# Prompt para el Agent Toolkit for AWS

Copia todo lo que está dentro del bloque y pégaselo al agente.
Antes de empezar, confirma que el agente está autenticado en la cuenta correcta.

---

```
CONTEXTO

Tengo un juego web estático llamado SEÑAL. Necesito desplegar su backend en AWS.
El código del Lambda ya está escrito y probado; NO hay que modificar su lógica.

Archivos locales que debes leer:
  ~/Escritorio/hackaton-aws-codigo-facilito/backend/lambda-copilot.mjs
  ~/Escritorio/hackaton-aws-codigo-facilito/backend/iam-policy.json

REGIÓN: us-east-2 (Ohio). No la cambies por ningún motivo.

OBJETIVO

Dejar funcionando esta cadena y devolverme la URL pública:
  API Gateway (HTTP API) -> Lambda -> Amazon Bedrock + Amazon Polly

PASOS

1. Crea un rol de IAM llamado "senal-copiloto-rol"
   - Entidad de confianza: lambda.amazonaws.com
   - Adjunta la política gestionada AWSLambdaBasicExecutionRole
   - Añade una política inline llamada "senal-bedrock-polly" con exactamente
     el contenido del archivo iam-policy.json indicado arriba.
     No amplíes los permisos ni uses comodines.

2. Crea una función Lambda llamada "senal-copiloto"
   - Runtime: nodejs22.x
   - Arquitectura: arm64
   - Handler: index.handler
   - Rol de ejecución: senal-copiloto-rol
   - Código: el contenido de lambda-copilot.mjs, empaquetado como index.mjs
     dentro del zip. Súbelo tal cual, sin reformatear ni cambiar la lógica.
   - Memoria: 512 MB
   - Timeout: 15 segundos

3. Configura estas variables de entorno en la Lambda:
     MODEL_ID          = amazon.nova-lite-v1:0
     POLLY_VOICE       = Miguel
     POLLY_ENGINE      = standard
     POLLY_SAMPLE_RATE = 22050
     USE_POLLY         = true

4. Crea una HTTP API en API Gateway llamada "senal-api"
   - Ruta: POST /
   - Integración: Lambda proxy con payload format 2.0, apuntando a senal-copiloto
   - Autorización: ninguna (pública)
   - Añade el permiso de invocación para que API Gateway pueda llamar al Lambda
   - NO habilites la configuración de CORS de API Gateway. La función ya
     devuelve sus propias cabeceras CORS y maneja OPTIONS; si activas CORS en
     la API se duplican las cabeceras y el navegador rechaza la respuesta.

5. Verifica con esta llamada y muéstrame la respuesta completa:

   curl -s -X POST "<URL>" -H 'Content-Type: application/json' \
     -d '{"estado":{"fusibles_recogidos":2,"fusibles_totales":8,
         "salida_abierta":false,"pasos_al_objetivo":14,
         "direccion_objetivo":"a tu izquierda","distancia_enemigo":9.4,
         "direccion_enemigo":"detrás de ti","enemigo_persiguiendo":false,
         "bateria":0.62,"muertes":1,"segundos":95,"nivel_engano":0.37}}'

IMPORTANTE — CÓMO INTERPRETAR EL RESULTADO

Mi cuenta es nueva y Amazon Bedrock está bloqueado a nivel de cuenta: devuelve
"Operation not allowed". Ya abrí un caso de soporte.

ESTO ES ESPERADO Y NO ES UN FALLO QUE DEBAS ARREGLAR.

El Lambda lo maneja solo: si Bedrock falla, genera la frase con un motor de
reglas y Polly le sigue poniendo voz. El despliegue se considera EXITOSO si la
respuesta trae los campos "intencion", "linea" y "audio", sin importar que
"motor" diga "reglas" en vez de "bedrock".

Por lo tanto, NO hagas nada de esto:
  - no cambies la región a us-east-1
  - no pidas acceso a modelos ni cambies el MODEL_ID
  - no modifiques el código del Lambda para quitar la llamada a Bedrock
  - no abras casos de soporte ni toques Service Quotas

Si falta el campo "audio", eso sí es un problema real: revisa que el rol tenga
polly:SynthesizeSpeech y dímelo.

AL TERMINAR, DAME

  1. La URL del endpoint (invoke URL completa, con la ruta)
  2. El ARN del Lambda y el nombre del rol creado
  3. La respuesta completa del curl de verificación
  4. El valor del campo "motor" que devolvió

No crees nada que no esté en esta lista: ni VPC, ni Cognito, ni DynamoDB,
ni CloudFront, ni buckets de S3.
```

---

## Después de que el agente termine

1. Pega la URL en `js/config.js`, en `COPILOT_ENDPOINT`
2. Prueba en local con `python3 serve.py` — la pantalla de inicio debe decir
   **COPILOTO: AWS BEDROCK** en verde
3. `git add -A && git commit -m "copiloto en AWS" && git push`

La URL del endpoint es pública, no es un secreto: puede ir al repo sin problema.
Las credenciales viven en el rol de IAM, nunca en el código.

## Cuando soporte desbloquee Bedrock

No hay que hacer nada. El Lambda intenta Bedrock en cada llamada y solo cae al
motor de reglas si falla. En cuanto la cuenta se habilite, el campo `motor`
pasa a decir `bedrock` por sí solo.
