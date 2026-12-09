# shellcheck shell=bash
# The Specnaut Project backend's one rule for a refused request: sourced, never run, by `request.sh`
# beside it, which sends again only on the wait printed here.
#
# retry_wait <status> <method> <attempt> <waited> <headers>: a 429 (rate limit) or a 503
# (temporarily unavailable) is a refusal, so the request, a write too, may be resent; the
# wait before it, on stdout. Retry-After in seconds (final header block, any case, CRLF or
# LF), else 1s doubling; a 503 to a POST or PATCH is resent only on Retry-After seconds. At
# most 4 attempts, one wait of 60s (the longest a per-minute budget asks), 75s in all (a
# minute and a backoff): past one, the error on stderr and 22.
retry_wait() {
  local d why="Specnaut Project is temporarily unavailable (HTTP 503)"
  [ "$1" != 429 ] || why="the Specnaut Project rate limit was reached (HTTP 429)"
  d=$([ ! -f "$5" ] || awk '/^HTTP\//{v=""} tolower($0) ~ /^retry-after:/ {
    sub(/\r$/, ""); sub(/^[^:]*:[ \t]*/, ""); sub(/[ \t]+$/, ""); v=$0 } END{print v}' "$5")
  case $d in *[!0123456789]*) d="" ;; ?????*) d=99999 ;; ?*) d=$((10#$d)) ;; esac
  [ -n "$d" ] || case $1$2 in 503POST | 503PATCH) echo "error: $why; a write is sent again only on a Retry-After in seconds." >&2; return 22 ;;
    *) d=$((1 << ($3 - 1))) ;; esac
  if [ "$d" -gt 60 ]; then echo "error: $why, and it asks for a wait over 60s; try again later." >&2
  elif [ "$3" -ge 4 ]; then echo "error: $why, still after $3 attempts; try again later." >&2
  elif [ $(($4 + d)) -gt 75 ]; then echo "error: $why, and ${d}s more would pass 75s in all; try again later." >&2
  else echo "request.sh: $why; retrying in ${d}s (attempt $(($3 + 1)) of 4)." >&2; echo "$d"; return 0; fi
  return 22
}
