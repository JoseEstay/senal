#!/usr/bin/env bash
# SEÑAL · comunidad (ranking + notas de los muertos).
# Crea: tabla DynamoDB, rol IAM, Lambda senal-comunidad y sus rutas en la API senal-api.
# Arregla además el preflight CORS del copiloto (ruta OPTIONS /).
# Se puede ejecutar más de una vez: si algo ya existe, lo salta o lo actualiza.
# Uso:  bash backend/desplegar-comunidad.sh
set -euo pipefail

REGION=us-east-2
CUENTA=118645514708
API_ID=11d1g5oed0
TABLA=senal-comunidad
FUNCION=senal-comunidad
ROL=senal-comunidad-rol
FUNCION_COPILOTO=senal-copiloto

export AWS_DEFAULT_REGION="$REGION"
cd "$(dirname "$0")"

echo "==> 0 · Credenciales"
CUENTA_REAL=$(aws sts get-caller-identity --query Account --output text)
if [ "$CUENTA_REAL" != "$CUENTA" ]; then
  echo "ERROR: estás en la cuenta $CUENTA_REAL, se esperaba $CUENTA. No sigo." >&2
  exit 1
fi

# ---------------------------------------------------------------------------
echo "==> 1 · Preflight CORS del copiloto (ruta OPTIONS /)"
INTEG_COPILOTO=$(aws apigatewayv2 get-routes --api-id "$API_ID" \
  --query "Items[?RouteKey=='POST /'].Target" --output text | sed 's#integrations/##')
if [ -z "$INTEG_COPILOTO" ] || [ "$INTEG_COPILOTO" = "None" ]; then
  echo "ERROR: no encuentro la ruta 'POST /' del copiloto. No sigo." >&2
  exit 1
fi
if aws apigatewayv2 get-routes --api-id "$API_ID" --query "Items[?RouteKey=='OPTIONS /'].RouteId" --output text | grep -q .; then
  echo "    ya existe"
else
  aws apigatewayv2 create-route --api-id "$API_ID" --route-key 'OPTIONS /' \
    --target "integrations/$INTEG_COPILOTO" --query RouteId --output text
fi
# El permiso original del copiloto puede estar limitado a POST: añadimos OPTIONS.
aws lambda add-permission --function-name "$FUNCION_COPILOTO" \
  --statement-id apigw-options-raiz --action lambda:InvokeFunction \
  --principal apigateway.amazonaws.com \
  --source-arn "arn:aws:execute-api:${REGION}:${CUENTA}:${API_ID}/*/OPTIONS/" \
  >/dev/null 2>&1 && echo "    permiso OPTIONS añadido" || echo "    permiso OPTIONS ya existía"

# ---------------------------------------------------------------------------
echo "==> 2 · Tabla DynamoDB $TABLA"
if aws dynamodb describe-table --table-name "$TABLA" >/dev/null 2>&1; then
  echo "    ya existe"
else
  aws dynamodb create-table --table-name "$TABLA" \
    --attribute-definitions AttributeName=pk,AttributeType=S AttributeName=sk,AttributeType=S \
    --key-schema AttributeName=pk,KeyType=HASH AttributeName=sk,KeyType=RANGE \
    --billing-mode PAY_PER_REQUEST \
    --tags Key=proyecto,Value=senal >/dev/null
  aws dynamodb wait table-exists --table-name "$TABLA"
  echo "    creada"
fi
aws dynamodb update-time-to-live --table-name "$TABLA" \
  --time-to-live-specification "Enabled=true,AttributeName=expira" >/dev/null 2>&1 \
  && echo "    TTL activado (expira)" || echo "    TTL ya estaba activo"

# ---------------------------------------------------------------------------
echo "==> 3 · Rol IAM $ROL"
if aws iam get-role --role-name "$ROL" >/dev/null 2>&1; then
  echo "    ya existe"
else
  aws iam create-role --role-name "$ROL" --assume-role-policy-document '{
    "Version":"2012-10-17",
    "Statement":[{"Effect":"Allow","Principal":{"Service":"lambda.amazonaws.com"},"Action":"sts:AssumeRole"}]
  }' >/dev/null
  aws iam attach-role-policy --role-name "$ROL" \
    --policy-arn arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole
  echo "    creado; esperando 12 s a que IAM lo propague"
  sleep 12
fi
aws iam put-role-policy --role-name "$ROL" --policy-name senal-comunidad-dynamo \
  --policy-document file://iam-policy-comunidad.json
echo "    política senal-comunidad-dynamo aplicada (solo PutItem y Query sobre $TABLA)"

# ---------------------------------------------------------------------------
echo "==> 4 · Lambda $FUNCION"
rm -f comunidad.zip index.mjs
cp lambda-comunidad.mjs index.mjs
zip -q comunidad.zip index.mjs
rm -f index.mjs
ENTORNO="Variables={TABLA=$TABLA,SEMILLA_BASE=20261214,GRID=31,TOTAL_FUSIBLES=8}"

if aws lambda get-function --function-name "$FUNCION" >/dev/null 2>&1; then
  aws lambda update-function-code --function-name "$FUNCION" --zip-file fileb://comunidad.zip >/dev/null
  aws lambda wait function-updated --function-name "$FUNCION"
  aws lambda update-function-configuration --function-name "$FUNCION" --runtime nodejs22.x --environment "$ENTORNO" >/dev/null
  echo "    código actualizado"
else
  aws lambda create-function --function-name "$FUNCION" \
    --runtime nodejs22.x --architectures arm64 \
    --handler index.handler --memory-size 256 --timeout 10 \
    --role "arn:aws:iam::${CUENTA}:role/${ROL}" \
    --environment "$ENTORNO" \
    --zip-file fileb://comunidad.zip >/dev/null
  echo "    creada"
fi
aws lambda wait function-active-v2 --function-name "$FUNCION"
rm -f comunidad.zip

# ---------------------------------------------------------------------------
echo "==> 5 · Rutas en la API $API_ID"
FUNC_ARN="arn:aws:lambda:${REGION}:${CUENTA}:function:${FUNCION}"
INTEG=$(aws apigatewayv2 get-integrations --api-id "$API_ID" \
  --query "Items[?IntegrationUri=='${FUNC_ARN}'].IntegrationId | [0]" --output text)
if [ -z "$INTEG" ] || [ "$INTEG" = "None" ]; then
  INTEG=$(aws apigatewayv2 create-integration --api-id "$API_ID" \
    --integration-type AWS_PROXY --integration-uri "$FUNC_ARN" \
    --payload-format-version 2.0 --query IntegrationId --output text)
  echo "    integración $INTEG creada"
fi
for RUTA in 'ANY /ranking' 'ANY /notas'; do
  if aws apigatewayv2 get-routes --api-id "$API_ID" --query "Items[?RouteKey=='$RUTA'].RouteId" --output text | grep -q .; then
    echo "    $RUTA ya existe"
  else
    aws apigatewayv2 create-route --api-id "$API_ID" --route-key "$RUTA" \
      --target "integrations/$INTEG" >/dev/null
    echo "    $RUTA creada"
  fi
done
aws lambda add-permission --function-name "$FUNCION" \
  --statement-id apigw-comunidad --action lambda:InvokeFunction \
  --principal apigateway.amazonaws.com \
  --source-arn "arn:aws:execute-api:${REGION}:${CUENTA}:${API_ID}/*/*/*" \
  >/dev/null 2>&1 && echo "    permiso de invocación añadido" || echo "    permiso ya existía"

# ---------------------------------------------------------------------------
echo "==> 6 · Límite de peticiones (10/s, ráfaga 20) en el stage \$default"
aws apigatewayv2 update-stage --api-id "$API_ID" --stage-name '$default' \
  --default-route-settings ThrottlingBurstLimit=20,ThrottlingRateLimit=10 >/dev/null
echo "    aplicado"

# ---------------------------------------------------------------------------
echo "==> 7 · Pruebas"
URL="https://${API_ID}.execute-api.${REGION}.amazonaws.com"
sleep 3
echo "--- preflight copiloto (esperado 204)"
curl -s -o /dev/null -w "%{http_code}\n" -X OPTIONS "$URL/" \
  -H "Origin: https://senal-reto-4.amplify.app" \
  -H "Access-Control-Request-Method: POST" -H "Access-Control-Request-Headers: content-type"
echo "--- preflight notas (esperado 204)"
curl -s -o /dev/null -w "%{http_code}\n" -X OPTIONS "$URL/notas" \
  -H "Origin: https://senal-reto-4.amplify.app" \
  -H "Access-Control-Request-Method: POST" -H "Access-Control-Request-Headers: content-type"
echo "--- POST /notas (esperado {\"guardado\":true})"
curl -s -X POST "$URL/notas" -H 'Content-Type: application/json' \
  -d '{"apodo":"prueba_cli","semilla":20261214,"x":5,"z":7,"texto":"no sigas la radio"}'; echo
echo "--- GET /notas?semilla=20261214"
curl -s "$URL/notas?semilla=20261214"; echo
echo "--- POST /ranking (esperado {\"guardado\":true})"
curl -s -X POST "$URL/ranking" -H 'Content-Type: application/json' \
  -d '{"apodo":"prueba_cli","fusibles":3,"escapo":false,"tiempo":240}'; echo
echo "--- GET /ranking"
curl -s "$URL/ranking"; echo
echo "--- POST /ranking tramposo (esperado error 'escapo')"
curl -s -X POST "$URL/ranking" -H 'Content-Type: application/json' \
  -d '{"apodo":"tramposo","fusibles":2,"escapo":true,"tiempo":300}'; echo

echo
echo "Listo. Los datos de prueba (prueba_cli) se pueden borrar desde la consola de DynamoDB"
echo "> senal-comunidad > Explore items."
