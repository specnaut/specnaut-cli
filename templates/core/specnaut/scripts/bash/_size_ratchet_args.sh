# shellcheck shell=bash disable=SC2034
# (SC2034: SINCE, SINCE_ID and REPORT are read by size-ratchet.sh.)
# _size_ratchet_args.sh - size-ratchet.sh's command line and the base it names. Sourced, never
# run, by size-ratchet.sh, and calls that script's git.
#
# size_ratchet_options <args...> - sets SINCE and REPORT; any other argument is a usage error
#   (exit 3).
# size_ratchet_since_id - resolves --since to a commit id in SINCE_ID, or exits 3.

SINCE="" SINCE_ID="" REPORT=0

usage() { printf '%s\n' "usage: size-ratchet.sh [--since <ref>] [--report]" >&2; exit 3; }

size_ratchet_options() {
  while [ "$#" -gt 0 ]; do
    case "$1" in
      --since) [ -n "${2:-}" ] || usage; SINCE="$2"; shift 2 ;;
      --report) REPORT=1; shift ;;
      *) usage ;;
    esac
  done
}

# Its id, not its name, is used from then on.
size_ratchet_since_id() {
  [ -n "$SINCE" ] || return 0
  SINCE_ID="$(git rev-parse --verify -q --end-of-options "$SINCE^{commit}")" && return 0
  printf '%s\n' "size-ratchet: not a commit: $SINCE" >&2
  exit 3
}
