#!/usr/bin/env bash
#
# Nightly off-site backup of everything on the website except the photo albums,
# to Google Drive, encrypted. The photo albums have scripts/immich-backup.sh.
#
#   STACK=deploy scripts/site-backup.sh --init   once per server: the passphrase
#   STACK=deploy scripts/site-backup.sh          the backup itself
#
# In the crontab of the server:
#
#   30 1 * * * cd /home/it/vtk-website-new && STACK=deploy scripts/site-backup.sh >> /home/it/site-backup.log 2>&1
#
# 01:30 and not later: the nightly cleanup of the bucket starts at 03:00, and so
# does the photo backup. Not between 02:00 and 03:00 either, because that hour
# does not exist once a year.
#
# What goes to $BACKUP_REMOTE/encrypted:
#   runs/<date>/            all databases (vtk, umami, vaultwarden), the files of
#                           the password vault, and the configuration (.env)
#   bucket/                 mirror of the S3 bucket
#   bucket-removed/<date>/  what that run no longer found in the bucket, or found
#                           replaced
#
# Getting it back: scripts/site-restore.sh and docs/backups.md.
set -euo pipefail
umask 077

# shellcheck source=scripts/site-backup-lib.sh
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/site-backup-lib.sh"

# See "Back-ups van de site" in docs/design-decisions.md before you raise these:
# what someone asked us to delete stays in here for exactly this long.
KEEP_DAILY_DAYS="${KEEP_DAILY_DAYS:-30}"
KEEP_MONTHLY_DAYS="${KEEP_MONTHLY_DAYS:-185}"
# On the disk of the server itself, for a quick restore.
LOCAL_KEEP="${LOCAL_KEEP:-14}"
HEARTBEAT_URL="${SITE_BACKUP_HEARTBEAT_URL:-}"
if [ -z "$HEARTBEAT_URL" ] && [ -f "$ROOT_DIR/.env" ]; then
  HEARTBEAT_URL="$(sed -n 's/^SITE_BACKUP_HEARTBEAT_URL=//p' "$ROOT_DIR/.env" | tail -n 1 | tr -d "\"'\r")"
fi

case "${1:-}" in
  "") ;;
  --init)
    [ ! -e "$BACKUP_KEY_FILE" ] || die "$BACKUP_KEY_FILE already exists; not touching it."
    mkdir -p "$(dirname "$BACKUP_KEY_FILE")"
    openssl rand -base64 32 >"$BACKUP_KEY_FILE"
    cat <<EOF

Passphrase written to $BACKUP_KEY_FILE:

  $(cat "$BACKUP_KEY_FILE")

Store it NOW in a place that survives this server and the password vault, which
runs on this server: on paper in the safe, or in another password manager.
Without this passphrase nobody can read the backups, us included.
EOF
    exit 0
    ;;
  *) die "Unknown option: $1 (only --init exists)" ;;
esac

# The first run takes hours (the whole bucket); the next night must not start a
# second one beside it. A laptop without flock does without.
if command -v flock >/dev/null 2>&1; then
  exec 9>"${TMPDIR:-/tmp}/vtk-site-backup.lock"
  flock -n 9 || die "Another site backup is still running."
fi

log "Site backup of the $STACK stack to $BACKUP_REMOTE"
setup_backup_remote
require_postgres

rclone mkdir vtkbackup:runs
if ! check_backup_key; then
  # No check file yet. Fine for a new backup, but not next to existing runs.
  existing="$(remote_runs)"
  [ -z "$existing" ] || die "$BACKUP_REMOTE has backups but no $KEY_CHECK_FILE; check which passphrase they use."
  printf '%s' "$KEY_CHECK_TEXT" | rclone rcat "vtkbackup:$KEY_CHECK_FILE"
fi

# ---------------------------------------------------------------------------
# 1. Databases, vault files and configuration, first onto the local disk
# ---------------------------------------------------------------------------
stamp="$(date +%Y-%m-%d_%H%M%S)"
run="$BACKUP_DIR/$stamp"
BACKUP_STAMP="$stamp" KEEP="$LOCAL_KEEP" "$ROOT_DIR/scripts/db-backup.sh"

# The vault database alone is not enough: the attachments and the key that signs
# its sessions are files.
vault_cid="$(compose ps -q vaultwarden 2>/dev/null || true)"
if [ -n "$vault_cid" ]; then
  docker exec "$vault_cid" tar -C /data --exclude=./icon_cache --exclude=./tmp -czf - . \
    </dev/null >"$run/vaultwarden-data.tar.gz"
fi

# BETTER_AUTH_SECRET is in .env, and without it every encrypted setting in the
# database (S3, Google, vault, payments) is unreadable after a restore.
config="$(mktemp -d)"
trap 'rm -rf "$config"' EXIT
for file in .env infra/docker-compose.yml infra/immich/.env infra/price-browser/.env; do
  if [ -f "$ROOT_DIR/$file" ]; then
    mkdir -p "$config/$(dirname "$file")"
    cp -L "$ROOT_DIR/$file" "$config/$file"
  fi
done
if [ -r /etc/caddy/Caddyfile ]; then cp /etc/caddy/Caddyfile "$config/Caddyfile"; fi
crontab -l >"$config/crontab.txt" 2>/dev/null || true
tar -C "$config" -czf "$run/config.tar.gz" .

# A dump belongs to the code of that day: restoring it under older code breaks.
echo "commit:   $(git -C "$ROOT_DIR" rev-parse HEAD 2>/dev/null || echo unknown)" >>"$run/manifest.txt"

# ---------------------------------------------------------------------------
# 2. To Google Drive. Under a temporary name until it is all there and verified,
#    so that half an upload never looks like a backup.
# ---------------------------------------------------------------------------
log "Uploading run $stamp"
rclone copy "$run" "vtkbackup:runs/incomplete-$stamp" "${RCLONE_OPTS[@]}"
rclone cryptcheck "$run" "vtkbackup:runs/incomplete-$stamp" --one-way
rclone moveto "vtkbackup:runs/incomplete-$stamp" "vtkbackup:runs/$stamp"
log "Run $stamp is on Drive and verified"

# ---------------------------------------------------------------------------
# 3. The bucket, after the databases: a file the dump refers to is then always
#    in the mirror or in bucket-removed/.
# ---------------------------------------------------------------------------
setup_bucket_remote
bucket_listing="$(rclone lsf "vtkbucket:$S3_BUCKET_NAME" --max-depth 1)" ||
  die "Cannot read bucket $S3_BUCKET_NAME."
# An empty bucket is a wrong configuration, not a site without files. Going on
# would move the whole mirror to bucket-removed/.
[ -n "$bucket_listing" ] || die "Bucket $S3_BUCKET_NAME is empty; refusing to mirror that."

log "Mirroring bucket $S3_BUCKET_NAME"
# --use-server-modtime saves one request per object; keys are random and never
# change content, so the upload time is the right thing to compare.
rclone sync "vtkbucket:$S3_BUCKET_NAME" vtkbackup:bucket "${RCLONE_OPTS[@]}" \
  --use-server-modtime \
  --backup-dir "vtkbackup:bucket-removed/$stamp"

# ---------------------------------------------------------------------------
# 4. Retention. Only reached when everything above succeeded, so a broken backup
#    never eats the good ones.
# ---------------------------------------------------------------------------
monthly_cutoff="$(days_ago "$KEEP_MONTHLY_DAYS")"
prune="$(remote_runs | runs_to_prune "$(days_ago "$KEEP_DAILY_DAYS")" "$monthly_cutoff")"
while read -r old; do
  [ -n "$old" ] || continue
  log "Removing run $old"
  rclone purge "vtkbackup:runs/$old"
done <<<"$prune"

# Left behind by a run that was interrupted.
leftovers="$(rclone lsf vtkbackup:runs --dirs-only | tr -d '/' | { grep '^incomplete-' || true; })"
while read -r old; do
  [ -n "$old" ] || continue
  rclone purge "vtkbackup:runs/$old"
done <<<"$leftovers"

# Removed files stay as long as the oldest dump that can still refer to them.
removed="$(removed_runs)"
while read -r old; do
  [ -n "$old" ] || continue
  if [[ "$old" < "$monthly_cutoff" ]]; then
    log "Removing bucket-removed/$old"
    rclone purge "vtkbackup:bucket-removed/$old"
  fi
done <<<"$removed"

# Not encrypted, for whoever finds this directory in Drive in a few years.
rclone rcat "$BACKUP_REMOTE/README.txt" <<'EOF'
Nightly backup of the VTK website (databases, uploaded files, configuration),
written by scripts/site-backup.sh in the repository VTKLeuven/vtk-website-new.

The .bin files in encrypted/ are encrypted with rclone crypt; you need the passphrase of IT.
How to restore: docs/backups.md in that repository. Do not rename, move or
delete anything in here.
EOF

if [ -n "$HEARTBEAT_URL" ]; then
  curl -fsS --retry 3 --max-time 30 "$HEARTBEAT_URL" >/dev/null || log "Warning: heartbeat failed."
fi
log "Site backup finished successfully."
