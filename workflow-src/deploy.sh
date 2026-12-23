#!/usr/bin/env bash
# Regenerate the workflow from workflow-src/, import it into n8n, publish it and restart n8n.
# Usage (from anywhere): bash workflow-src/deploy.sh
set -euo pipefail
cd "$(dirname "$0")/.."

node workflow-src/gen.js
docker exec n8n n8n import:workflow --input=/home/node/exports/lead-crm-workflow.json \
  --projectId="$(sqlite3 n8n_data/database.sqlite "select id from project where type='personal' and name like '%<%' limit 1;")" | tail -1
docker exec n8n n8n publish:workflow --id=WhatsAppLeadCRM1 | tail -1
docker restart n8n >/dev/null
sleep 12
sqlite3 n8n_data/database.sqlite \
  "select 'active=' || active || ' published=' || (versionId = activeVersionId) from workflow_entity where id='WhatsAppLeadCRM1';"
