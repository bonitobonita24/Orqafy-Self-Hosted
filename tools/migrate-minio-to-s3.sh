#!/usr/bin/env bash
# One-shot dev migration: copy all objects from MinIO to Versity S3 gateway, then verify.
# Secrets are read from .env.dev and passed to the container by variable name only.
# NOTE: historical helper — MinIO is no longer in the dev compose; re-using this script needs a MinIO container running.
set -euo pipefail
cd "$(dirname "$0")/.."

RCLONE_IMAGE="${RCLONE_IMAGE:-rclone/rclone:1.76.0}"
NETWORK="${NETWORK:-orqafy_dev_net}"

set -a
# shellcheck disable=SC1091
. ./.env.dev
set +a

export RCLONE_CONFIG_SRC_TYPE=s3 RCLONE_CONFIG_SRC_PROVIDER=Minio
export RCLONE_CONFIG_SRC_ENDPOINT=http://minio:9000
export RCLONE_CONFIG_SRC_ACCESS_KEY_ID="$MINIO_ROOT_USER"
export RCLONE_CONFIG_SRC_SECRET_ACCESS_KEY="$MINIO_ROOT_PASSWORD"
export RCLONE_CONFIG_DST_TYPE=s3 RCLONE_CONFIG_DST_PROVIDER=Other
export RCLONE_CONFIG_DST_ENDPOINT=http://s3:7070
export RCLONE_CONFIG_DST_ACCESS_KEY_ID="$S3_ACCESS_KEY"
export RCLONE_CONFIG_DST_SECRET_ACCESS_KEY="$S3_SECRET_KEY"

rc() {
  docker run --rm --network "$NETWORK" \
    -e RCLONE_CONFIG_SRC_TYPE -e RCLONE_CONFIG_SRC_PROVIDER -e RCLONE_CONFIG_SRC_ENDPOINT \
    -e RCLONE_CONFIG_SRC_ACCESS_KEY_ID -e RCLONE_CONFIG_SRC_SECRET_ACCESS_KEY \
    -e RCLONE_CONFIG_DST_TYPE -e RCLONE_CONFIG_DST_PROVIDER -e RCLONE_CONFIG_DST_ENDPOINT \
    -e RCLONE_CONFIG_DST_ACCESS_KEY_ID -e RCLONE_CONFIG_DST_SECRET_ACCESS_KEY \
    "$RCLONE_IMAGE" "$@"
}

rc version | head -1
rc sync "src:$S3_BUCKET" "dst:$S3_BUCKET" -v
rc check "src:$S3_BUCKET" "dst:$S3_BUCKET"
echo "src:"; rc size "src:$S3_BUCKET"
echo "dst:"; rc size "dst:$S3_BUCKET"
