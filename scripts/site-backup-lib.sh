# shellcheck shell=bash
# Shared by scripts/site-backup.sh and scripts/site-restore.sh. Sourced, not run.
#
# Both have to agree on where the backup lives and how it is encrypted; let them
# disagree and you find out on the day you need it.
#
# Everything on Google Drive goes through an rclone `crypt` remote, set up here
# through environment variables and not in rclone.conf: the dumps hold member
# data, orders and door logs, and the configuration holds every secret of the
# site, while Drive is readable for everyone on that shared drive. Names stay
# readable (only the content is encrypted), so you can see in Drive which nights
# are there.

# shellcheck source=scripts/db-stack.sh
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/db-stack.sh"

# One directory per server, so that dev and production never write into each
# other's mirror of the bucket. On a rebuilt server with another name you point
# this at the old directory.
BACKUP_REMOTE="${BACKUP_REMOTE:-drive vtk:Archive/website/$(hostname -s)}"
# Outside the repository on purpose: the passphrase must not be in the .env that
# is itself part of the backup.
BACKUP_KEY_FILE="${BACKUP_KEY_FILE:-$HOME/.config/vtk-backup/passphrase}"

KEY_CHECK_FILE="key-check.txt"
KEY_CHECK_TEXT="vtk site backup"

log() { printf '[%s] %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*"; }

# shellcheck disable=SC2034  # used by the scripts that source this
RCLONE_OPTS=(
  --fast-list
  --retries=3
  --low-level-retries=10
  --drive-chunk-size=64M
  --drive-acknowledge-abuse
  --stats=1m
  --stats-one-line
  --stats-log-level=NOTICE
)

# Defines the remote `vtkbackup:`, the decrypted view on $BACKUP_REMOTE.
setup_backup_remote() {
  command -v rclone >/dev/null 2>&1 || die "rclone is not installed or not in PATH."
  [ -s "$BACKUP_KEY_FILE" ] || die "No passphrase in $BACKUP_KEY_FILE.
First time on this server: 'scripts/site-backup.sh --init'.
Restoring on a new server: put the existing passphrase in that file (chmod 600)."

  local obscured
  obscured="$(tr -d '\r\n' <"$BACKUP_KEY_FILE" | rclone obscure -)"
  export RCLONE_CONFIG_VTKBACKUP_TYPE=crypt
  # A directory below, so the README that is not encrypted can sit next to it.
  export RCLONE_CONFIG_VTKBACKUP_REMOTE="$BACKUP_REMOTE/encrypted"
  export RCLONE_CONFIG_VTKBACKUP_PASSWORD="$obscured"
  export RCLONE_CONFIG_VTKBACKUP_FILENAME_ENCRYPTION=off
  export RCLONE_CONFIG_VTKBACKUP_DIRECTORY_NAME_ENCRYPTION=false
}

# Is this the passphrase the existing backup was written with? Without this
# check a lost and regenerated passphrase goes unnoticed: the new files are fine,
# the old ones can no longer be read by anyone.
check_backup_key() {
  local listing
  listing="$(rclone lsf vtkbackup: --files-only)" || die "Cannot read $BACKUP_REMOTE."
  if ! grep -qxF "$KEY_CHECK_FILE" <<<"$listing"; then
    return 1
  fi
  [ "$(rclone cat "vtkbackup:$KEY_CHECK_FILE" 2>/dev/null || true)" = "$KEY_CHECK_TEXT" ] ||
    die "The passphrase in $BACKUP_KEY_FILE is not the one $BACKUP_REMOTE was encrypted with."
}

# Defines the remote `vtkbucket:` and sets S3_BUCKET_NAME (for the caller), with the same
# configuration the site itself runs on (Admin > IT, else the environment).
setup_bucket_remote() {
  local setting config cid
  setting="$(psql_q "select value from \"Setting\" where key = 's3.config'")" ||
    die "Cannot read the S3 configuration from the database."
  if [ "$STACK" = "deploy" ]; then
    cid="$(compose ps -q web)"
    [ -n "$cid" ] || die "The web container is not running; it is needed to decrypt the S3 configuration."
    config="$(S3_SETTING_JSON="$setting" docker exec -i -e S3_SETTING_JSON "$cid" node - \
      <"$ROOT_DIR/scripts/s3-config.cjs")" || die "Cannot determine the S3 configuration."
  else
    config="$(S3_SETTING_JSON="$setting" node --env-file="$ROOT_DIR/.env" "$ROOT_DIR/scripts/s3-config.cjs")" ||
      die "Cannot determine the S3 configuration."
  fi

  local endpoint access secret region path_style
  # shellcheck disable=SC2034
  {
    read -r endpoint
    read -r access
    read -r secret
    read -r S3_BUCKET_NAME
    read -r region
    read -r path_style
  } <<<"$config"
  export RCLONE_CONFIG_VTKBUCKET_TYPE=s3
  export RCLONE_CONFIG_VTKBUCKET_PROVIDER=Other
  export RCLONE_CONFIG_VTKBUCKET_ENDPOINT="$endpoint"
  export RCLONE_CONFIG_VTKBUCKET_ACCESS_KEY_ID="$access"
  export RCLONE_CONFIG_VTKBUCKET_SECRET_ACCESS_KEY="$secret"
  export RCLONE_CONFIG_VTKBUCKET_REGION="$region"
  export RCLONE_CONFIG_VTKBUCKET_FORCE_PATH_STYLE="$path_style"
  # Never try to create the bucket: a typo in the name must fail, not give an
  # empty bucket.
  export RCLONE_CONFIG_VTKBUCKET_NO_CHECK_BUCKET=true
}

# `date -d` is GNU, `date -v` is BSD (a laptop).
days_ago() {
  date -d "$1 days ago" +%Y-%m-%d 2>/dev/null || date -v "-$1d" +%Y-%m-%d
}

RUN_PATTERN='^[0-9]{4}-[0-9]{2}-[0-9]{2}_[0-9]{6}$'

# The complete runs on Drive, oldest first.
remote_runs() {
  rclone lsf vtkbackup:runs --dirs-only | tr -d '/' | { grep -E "$RUN_PATTERN" || true; } | sort
}

# The names in bucket-removed/, oldest first; nothing when there are none yet.
# Not `rclone | grep -q`: grep stops reading, rclone dies of SIGPIPE, and with
# pipefail that reads as "there is nothing there".
removed_runs() {
  local top
  top="$(rclone lsf vtkbackup: --dirs-only)" || return 1
  if grep -x 'bucket-removed/' <<<"$top" >/dev/null; then
    rclone lsf vtkbackup:bucket-removed --dirs-only | tr -d '/' | { grep -E "$RUN_PATTERN" || true; } | sort
  fi
}

# Reads run names (oldest first) and prints the ones that may go: older than
# <daily cutoff>, except the first run of every month until <monthly cutoff>.
# The newest run is never printed, whatever its age.
runs_to_prune() {
  awk -v daily="$1" -v monthly="$2" '
    { runs[NR] = $0 }
    END {
      for (i = 1; i < NR; i++) {
        day = substr(runs[i], 1, 10)
        month = substr(runs[i], 1, 7)
        first = !(month in seen)
        seen[month] = 1
        if (day >= daily) continue
        if (first && day >= monthly) continue
        print runs[i]
      }
    }'
}
