#!/usr/bin/env bash
# Despliega el copiloto de SEÑAL: Lambda + HTTP API.
# El rol de IAM ya tiene que existir (senal-copiloto-rol).
# Uso:  bash desplegar.sh
set -euo pipefail

REGION=us-east-2
CUENTA=118645514708
FUNCION=senal-copiloto
ROL="arn:aws:iam::${CUENTA}:role/senal-copiloto-rol"

cd "$(dirname "$0")"

echo "==> Comprobando credenciales"
aws sts get-caller-identity --region "$REGION" --output text --query Account

echo "==> Empaquetando"
rm -f funcion.zip index.mjs
cp lambda-copilot.mjs index.mjs
zip -q funcion.zip index.mjs
rm -f index.mjs
unzip -l funcion.zip | tail -3

echo "==> Creando la Lambda"
aws lambda create-function \
  --function-name "$FUNCION" \
  --runtime nodejs22.x \
  --architectures arm64 \
  --handler index.handler \
  --role "$ROL" \
  --zip-file fileb://funcion.zip \
  --memory-size 512 \
  --timeout 15 \
  --environment 'Variables={MODEL_ID=amazon.nova-lite-v1:0,POLLY_VOICE=Miguel,POLLY_ENGINE=standard,POLLY_SAMPLE_RATE=22050,USE_POLLY=true}' \
  --region "$REGION" \
  --output text --query 'FunctionArn'

echo "==> Esperando a que quede activa"
aws lambda wait function-active --function-name "$FUNCION" --region "$REGION"

echo "==> Creando la HTTP API"
API_ID=$(aws apigatewayv2 create-api \
  --name senal-api \
  --protocol-type HTTP \
  --target "arn:aws:lambda:${REGION}:${CUENTA}:function:${FUNCION}" \
  --region "$REGION" \
  --output text --query 'ApiId')
echo "    ApiId: $API_ID"

echo "==> Dando permiso de invocación a API Gateway"
aws lambda add-permission \
  --function-name "$FUNCION" \
  --statement-id apigw-invoke \
  --action lambda:InvokeFunction \
  --principal apigateway.amazonaws.com \
  --source-arn "arn:aws:execute-api:${REGION}:${CUENTA}:${API_ID}/*/*" \
  --region "$REGION" >/dev/null

ENDPOINT="https://${API_ID}.execute-api.${REGION}.amazonaws.com"

echo "==> Probando (puede tardar unos segundos la primera vez)"
sleep 5
RESP=$(curl -s -X POST "$ENDPOINT" -H 'Content-Type: application/json' \
  -d '{"estado":{"fusibles_recogidos":2,"fusibles_totales":8,
      "salida_abierta":false,"pasos_al_objetivo":14,
      "direccion_objetivo":"a tu izquierda","distancia_enemigo":9.4,
      "direccion_enemigo":"detrás de ti","enemigo_persiguiendo":false,
      "bateria":0.62,"muertes":1,"segundos":95,"nivel_engano":0.37}}')

echo
echo "--------------------------------------------------"
echo "ENDPOINT:  $ENDPOINT"
echo "--------------------------------------------------"
echo "$RESP" | head -c 400
echo
echo "--------------------------------------------------"
echo "$RESP" | grep -q '"audio"' \
  && echo "OK · Polly respondió (hay audio)" \
  || echo "AVISO · sin campo audio: revisa polly:SynthesizeSpeech en el rol"
echo "$RESP" | grep -q '"motor":"bedrock"' \
  && echo "OK · Bedrock activo" \
  || echo "Esperado · motor de reglas (Bedrock sigue bloqueado)"
echo
echo "Pon esta URL en js/config.js -> COPILOT_ENDPOINT:"
echo "  $ENDPOINT"
