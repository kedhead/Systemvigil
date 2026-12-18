#!/usr/bin/env bash
# Build and deploy the uptime/notification worker to Cloud Run, then schedule it.
# Usage: PROJECT=systemvigil-61416 APP_URL=https://... ./scripts/deploy-worker.sh
set -euo pipefail
PROJECT=${PROJECT:-systemvigil-61416}
REGION=${REGION:-us-central1}
APP_URL=${APP_URL:?set APP_URL to the App Hosting URL}
# App Hosting backend that customer custom domains are linked to.
APPHOSTING_BACKEND=${APPHOSTING_BACKEND:-projects/$PROJECT/locations/us-east4/backends/systemvigil}
gcloud config set project "$PROJECT"
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com cloudscheduler.googleapis.com secretmanager.googleapis.com
gcloud artifacts repositories describe systemvigil --location "$REGION" >/dev/null 2>&1 || \
  gcloud artifacts repositories create systemvigil --repository-format docker --location "$REGION"
gcloud builds submit --config apps/worker/cloudbuild.yaml .

if ! gcloud secrets describe worker-secret >/dev/null 2>&1; then
  openssl rand -hex 32 | gcloud secrets create worker-secret --data-file=-
fi
SECRETS="WORKER_SECRET=worker-secret:latest"
gcloud secrets describe resend-api-key >/dev/null 2>&1 && SECRETS="$SECRETS,RESEND_API_KEY=resend-api-key:latest"
# Optional: each is added once its secret exists (README, Billing and Text messages).
for pair in STRIPE_SECRET_KEY=stripe-secret-key TWILIO_ACCOUNT_SID=twilio-account-sid TWILIO_AUTH_TOKEN=twilio-auth-token TWILIO_MESSAGING_SERVICE_SID=twilio-messaging-service-sid; do
  gcloud secrets describe "${pair#*=}" >/dev/null 2>&1 && SECRETS="$SECRETS,${pair%%=*}=${pair#*=}:latest"
done

gcloud run deploy systemvigil-worker \
  --image "$REGION-docker.pkg.dev/$PROJECT/systemvigil/worker:latest" \
  --region "$REGION" --no-allow-unauthenticated --min-instances 0 --max-instances 2 \
  --set-env-vars "APP_URL=$APP_URL,FIREBASE_PROJECT_ID=$PROJECT,APPHOSTING_BACKEND=$APPHOSTING_BACKEND" \
  --set-secrets "$SECRETS"

# Let the worker link customer domains to App Hosting.
gcloud services enable firebaseapphosting.googleapis.com
RUN_SA=$(gcloud run services describe systemvigil-worker --region "$REGION" --format 'value(spec.template.spec.serviceAccountName)')
[ -n "$RUN_SA" ] || RUN_SA="$(gcloud projects describe "$PROJECT" --format 'value(projectNumber)')-compute@developer.gserviceaccount.com"
gcloud projects add-iam-policy-binding "$PROJECT" --member "serviceAccount:$RUN_SA" --role roles/firebaseapphosting.admin --condition None >/dev/null

URL=$(gcloud run services describe systemvigil-worker --region "$REGION" --format 'value(status.url)')
SA="scheduler-invoker@$PROJECT.iam.gserviceaccount.com"
gcloud iam service-accounts describe "$SA" >/dev/null 2>&1 || gcloud iam service-accounts create scheduler-invoker
gcloud run services add-iam-policy-binding systemvigil-worker --region "$REGION" --member "serviceAccount:$SA" --role roles/run.invoker
SECRET=$(gcloud secrets versions access latest --secret worker-secret)
for job in "tick|* * * * *" "rollup|*/5 * * * *"; do
  NAME=${job%%|*}; CRON=${job#*|}
  gcloud scheduler jobs delete "worker-$NAME" --location "$REGION" --quiet 2>/dev/null || true
  gcloud scheduler jobs create http "worker-$NAME" --location "$REGION" --schedule "$CRON" \
    --uri "$URL/$NAME" --http-method POST --headers "x-worker-secret=$SECRET" \
    --oidc-service-account-email "$SA" --oidc-token-audience "$URL"
done
echo "Worker deployed at $URL"
