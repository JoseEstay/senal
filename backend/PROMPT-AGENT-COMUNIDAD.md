# Prompt para el agente · Comunidad de SEÑAL (ranking + notas)

Copia todo lo que está bajo la línea y pégaselo a tu agente.

---

Eres mi asistente de despliegue en AWS. Trabajas en la carpeta
`~/Escritorio/hackaton-aws-codigo-facilito`, cuenta **118645514708**, región
**us-east-2 (Ohio)**. Usa la **AWS CLI local desde la terminal (Bash)**, no las
herramientas MCP para subir archivos: ya sabemos que el MCP corrompe los .zip.

## Qué tienes que hacer

1. Lee estos tres archivos antes de ejecutar nada, para saber qué van a crear:
   - `backend/desplegar-comunidad.sh`
   - `backend/lambda-comunidad.mjs`
   - `backend/iam-policy-comunidad.json`
2. Ejecuta: `bash backend/desplegar-comunidad.sh`
3. Si un paso falla, **detente**, muéstrame el error completo y no improvises
   otra forma de hacerlo. Si es un error de propagación de IAM
   (`The role defined for the function cannot be assumed by Lambda`), espera
   15 segundos y vuelve a ejecutar el script: está hecho para repetirse.
4. Al final, muéstrame la salida de la sección `==> 7 · Pruebas` tal cual.

## Qué crea el script (y nada más)

| Recurso | Nombre |
|---|---|
| Ruta nueva en la API del copiloto | `OPTIONS /` en `senal-api` (`11d1g5oed0`), apuntando a la **misma** integración que `POST /` |
| Tabla DynamoDB | `senal-comunidad` (on-demand, clave `pk`+`sk`, TTL en `expira`) |
| Rol IAM | `senal-comunidad-rol` (ejecución básica + `PutItem`/`Query` solo sobre esa tabla) |
| Lambda | `senal-comunidad` (Node.js 22, arm64, 256 MB, 10 s) |
| Integración y rutas | `ANY /ranking` y `ANY /notas` en `senal-api` |
| Límite de peticiones | 10/s, ráfaga 20, en el stage `$default` |

## Prohibido

- No modifiques el código ni la configuración de la Lambda `senal-copiloto`.
  Solo se le añade un permiso de invocación para `OPTIONS`; eso lo hace el script.
- No borres ni cambies la ruta `POST /`.
- No configures CORS en la API Gateway (la sección "CORS" de la HTTP API debe
  seguir vacía). Las Lambdas ponen sus propias cabeceras CORS.
- No toques Bedrock, Polly, el MODEL_ID ni la región.
- No uses "Add data and auth" de Amplify, ni crees Cognito, RDS/Postgres,
  buckets S3, VPC ni CloudFront.
- No cambies `senal-copiloto-rol` ni su política.
- No crees nada que no esté en la tabla de arriba.

## Resultado esperado

```
--- preflight copiloto (esperado 204)
204
--- preflight notas (esperado 204)
204
--- POST /notas            {"guardado":true}
--- GET /notas             {"notas":[{"apodo":"prueba_cli", ... }]}
--- POST /ranking          {"guardado":true}
--- GET /ranking           {"ranking":[{"apodo":"prueba_cli", ... }]}
--- POST /ranking tramposo {"error":"escapo"}
```

Si el primer preflight no da 204, avísame: significa que el copiloto todavía no
puede llamarse desde el navegador.
