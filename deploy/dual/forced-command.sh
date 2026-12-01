#!/bin/sh
# A root-owned dispatcher for the daily deployment SSH key.
set -eu
PATH=/usr/sbin:/usr/bin:/sbin:/bin
export PATH
case "${1-}:$#" in
  stg:1|prod:1) allowed_environment=$1 ;;
  *) exit 64 ;;
esac
command_text=${SSH_ORIGINAL_COMMAND-}
case "$command_text" in
  ''|*[!a-zA-Z0-9_./' '-]*) exit 64 ;;
esac
set -f
set -- $command_text
[ "$#" -ge 5 ] && [ "$1" = sudo ] && [ "$2" = -n ] &&
  [ "$3" = /usr/local/sbin/f1-dual-release ] &&
  [ "$5" = "$allowed_environment" ] || exit 64
shift 3
exec /usr/bin/sudo -n -- /usr/local/sbin/f1-dual-release "$@"
