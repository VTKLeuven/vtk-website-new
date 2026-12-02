#!/usr/bin/env bash
#
# Get something back from the backups that scripts/site-backup.sh writes.
#
#   scripts/site-restore.sh list              which nights are on Drive
#   scripts/site-restore.sh fetch <run>       download one night (or 'latest')
#   scripts/site-restore.sh file <key>        download one file of the bucket
#   scripts/site-restore.sh bucket <run>      put files that are missing from the
#                                             bucket back, as of that night
#
# `fetch` and `file` only write to backups/. `bucket` only adds what is missing:
# it never overwrites or deletes anything, and asks first (FORCE=1 skips that).
# Loading a database is a separate step, with scripts/db-restore.sh.
set -euo pipefail
umask 077

# shellcheck source=scripts/site-backup-lib.sh
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/site-backup-lib.sh"

usage() {
  sed -n '3,14p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
  exit 1
}

# 'latest' or the name of a run that exists; anything else stops here.
resolve_run() {
  local runs
  runs="$(remote_runs)"
  [ -n "$runs" ] || die "There are no backups in $BACKUP_REMOTE."
  if [ "$1" = latest ]; then
    tail -n 1 <<<"$runs"
  else
    grep -xF -- "$1" <<<"$runs" || die "No run '$1'. Pick one from 'scripts/site-restore.sh list'."
  fi
}

command="${1:-}"
argument="${2:-}"
case "$command" in
  list) ;;
  fetch | file | bucket) [ -n "$argument" ] || usage ;;
  *) usage ;;
esac

setup_backup_remote
check_backup_key || die "No backup found in $BACKUP_REMOTE. On a rebuilt server, set BACKUP_REMOTE to the directory of the old one."

case "$command" in
  list)
    remote_runs
    ;;

  fetch)
    run="$(resolve_run "$argument")"
    dest="$BACKUP_DIR/from-drive/$run"
    rclone copy "vtkbackup:runs/$run" "$dest" "${RCLONE_OPTS[@]}"
    rclone cryptcheck "$dest" "vtkbackup:runs/$run"
    echo
    cat "$dest/manifest.txt"
    echo
    echo "In $dest:"
    ls "$dest"
    echo
    echo "Load a database with: STACK=$STACK scripts/db-restore.sh $dest/vtk.sql.gz"
    echo "or beside the live one, to look something up: DB=vtk_terug in front of that."
    ;;

  file)
    key="${argument#/}"
    key="${key#api/media/}"
    dest="$BACKUP_DIR/from-drive/files"
    # The mirror, else the most recent run that found it gone.
    removed="$(removed_runs)"
    for source in bucket $(sort -r <<<"$removed" | sed -n 's#^.#bucket-removed/&#p'); do
      if [ -n "$(rclone lsf "vtkbackup:$source/$key" --files-only 2>/dev/null || true)" ]; then
        mkdir -p "$dest/$(dirname "$key")"
        rclone copyto "vtkbackup:$source/$key" "$dest/$key"
        echo "Found in $source/; written to $dest/$key"
        exit 0
      fi
    done
    die "No file '$key' in the backup."
    ;;

  bucket)
    run="$(resolve_run "$argument")"
    require_postgres
    setup_bucket_remote
    # The state of that run is the mirror of today plus everything later runs
    # found gone. Oldest first: that holds the version of that night, and
    # --ignore-existing keeps a later one from replacing it.
    sources=()
    removed="$(removed_runs)"
    while read -r later; do
      if [[ "$later" > "$run" ]]; then sources+=("bucket-removed/$later"); fi
    done <<<"$removed"
    sources+=("bucket")

    cat <<EOF

Putting back what is missing from bucket '$S3_BUCKET_NAME' ($STACK stack), as of $run.
From: ${sources[*]}
Existing files are not touched. Files that were deleted on purpose since then
come back as well.

EOF
    if [ "${FORCE:-}" != "1" ]; then
      read -r -p "Type 'restore files' to continue: " answer || die "Aborted."
      [ "$answer" = "restore files" ] || die "Aborted."
    fi
    for source in "${sources[@]}"; do
      log "Copying from $source"
      rclone copy "vtkbackup:$source" "vtkbucket:$S3_BUCKET_NAME" --ignore-existing "${RCLONE_OPTS[@]}"
    done
    log "Done."
    ;;
esac
