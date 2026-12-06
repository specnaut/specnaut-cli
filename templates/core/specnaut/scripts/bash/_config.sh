# shellcheck shell=bash disable=SC2034
# (SC2034: the CONFIG_* paths and defaults are read by the sourcing script.)
#
# Sourced by the gate scripts beside it (size-ratchet.sh, boundary-check.sh):
# the one bash reader of the project-owned configs (spec 038), and of the
# entries of `.specnaut/installed.lock` those gates leave out. Its TypeScript
# twin is `readSizeLimits` in the CLI; both are held to one fixture corpus, so
# the two cannot read one file two ways.
#
# The grammar is a narrow block YAML, and nothing else:
#
#   # a full-line comment
#   file:               a key alone on its line, at column 0
#     target: 200       a map child, indented two spaces
#   exempt:
#     - "*.lock"        a list entry; "…" or '…' quotes are stripped
#
# Refused, with exit 2: a tab, a carriage return other than a CRLF line end, any other C0
# byte or DEL, a flow map or inline value (`file: {…}`, `exempt: [...]`), a block scalar or
# deeper indentation (a multi-line value), an unknown or repeated key, a key with no value,
# and a plain entry YAML would read as something else (`*x`, `a: b`, a trailing ` #`). A
# trailing comment is not stripped: it fails the value check. A link at the config path is
# refused too — the hooks guard the file by its path, and a link moves it where they do not look.
# So is a file whose bytes are not UTF-8, before any line is read: the TypeScript reader refuses
# it on read, and the two must give one answer (cli#833).
#
# Values are checked, never evaluated: a limit is `none` or at most nine
# digits, so a later `[ -gt ]` can neither run code nor overflow.
#
# API — each function prints to stdout; on exit 2, stdout is the one-line
# reason (`line N: …`, or `is a link …`), which the caller prefixes:
#
#   config_present <file>       0 when anything is at the path, a dangling link included
#   config_parse <file> "<map keys>" "<list keys>"
#                               0, one tab-separated record per line:
#                                 K <line> <key>                 a key
#                                 M <line> <key> <child> <value> a map child
#                                 L <line> <key> <value>         a list entry
#                               nothing when the file is absent; 2 unreadable
#   config_size_limits <file>   0, the limits with the defaults filled in:
#                                 <unit> <target> <ceiling> <config|default>
#                                 exempt <glob>
#                               for file, function, class, constitution in that order;
#                               2 unreadable
#   config_exempt <path> <glob...>  0 when a glob matches `path` or `/path` (`case`)
#   config_lock_entries <lock>  the keys under `entries:`, one per line; none if absent

# The project-owned paths the gates read. The TypeScript twin is
# src/domain/constitution_paths.ts; paths_parity_test.ts holds them equal.
CONFIG_CONSTITUTION=docs/constitution.md
CONFIG_SIZE_LIMITS=.specnaut/size-limits.yml
CONFIG_BOUNDARIES=.specnaut/boundaries.yml

# The defaults of .specnaut/memory/size-limits.md — "target ceiling" per unit.
# size_thresholds_single_arbiter_test.ts pins them to that file's table.
CONFIG_DEFAULT_FILE="200 500"
CONFIG_DEFAULT_FUNCTION="20 50"
CONFIG_DEFAULT_CLASS="100 200"
CONFIG_DEFAULT_CONSTITUTION="60 100"

config_present() { [ -e "$1" ] || [ -L "$1" ]; }

# Read with `read -d ''`, not `$(cat <<…)`: bash 3.2 mis-parses a quoted
# heredoc inside a command substitution when it holds unbalanced quotes.
IFS= read -r -d '' _CONFIG_AWK <<'AWK' || true
BEGIN {
  n = split(maps, a, " "); for (i = 1; i <= n; i++) kind[a[i]] = "map"
  n = split(lists, a, " "); for (i = 1; i <= n; i++) kind[a[i]] = "list"
}
function fail(m) { if (err == "") err = "line " NR ": " m; exit }
{
  line = $0
  sub(/\r$/, "", line)
  if (index(line, "\r")) fail("a carriage return inside a line")
  if (index(line, "\t")) fail("a tab — indent with two spaces")
  if (line ~ /[\001-\037\177]/) fail("a control character inside a line")
  if (line ~ /^ *$/ || line ~ /^ *#/) next
  if (line ~ /^[a-z_]+: *$/) {
    key = line; sub(/: *$/, "", key)
    if (!(key in kind)) fail("unknown key '" key "'")
    if (key in seen) fail("'" key "' is given twice")
    seen[key] = NR; order[++nk] = key; cur = key
    out = out "K\t" NR "\t" key "\n"; next
  }
  if (line ~ /^[a-z_]+:/) fail("an inline or flow value — write the block form, one value per line")
  if (line ~ /^[^ ]/) fail("a line this reader does not take")
  if (cur == "") fail("a value outside any key")
  if (kind[cur] == "map" && line ~ /^  [a-z_]+:/) {
    child = line; sub(/^  /, "", child); sub(/:.*$/, "", child)
    val = line; sub(/^  [a-z_]+:/, "", val); sub(/^ +/, "", val); sub(/ +$/, "", val)
    if (val == "") fail("'" cur "." child "' has no value")
    if ((cur, child) in got) fail("'" cur "." child "' is given twice")
    got[cur, child] = 1; has[cur] = 1
    out = out "M\t" NR "\t" cur "\t" child "\t" val "\n"; next
  }
  if (kind[cur] == "list" && substr(line, 1, 4) == "  - ") {
    val = substr(line, 5); sub(/ +$/, "", val)
    if (val ~ /^"[^"\\]*"$/ || val ~ /^'[^']*'$/) val = substr(val, 2, length(val) - 2)
    else if (val ~ /^[][{}*&!|>%@`#,?:'"]/ || val ~ /^- / || val ~ / #/ || val ~ /: / || val ~ /:$/) fail("a value YAML reads otherwise — quote it")
    if (val == "") fail("an empty entry")
    has[cur] = 1
    out = out "L\t" NR "\t" cur "\t" val "\n"; next
  }
  fail("a line this reader does not take — one value per line, indented two spaces")
}
END {
  if (err != "") { print err; exit 2 }
  for (i = 1; i <= nk; i++) if (!(order[i] in has)) { print "line " seen[order[i]] ": '" order[i] "' has no value"; exit 2 }
  printf("%s", out)
}
AWK

# Exit 1 on the first line that is not UTF-8 as a decoder takes it: no overlong form, no
# surrogate, nothing past U+10FFFF. One alternative per byte shape, run under LC_ALL=C.
IFS= read -r -d '' _CONFIG_UTF8_AWK <<'AWK' || true
BEGIN {
  c = "[\200-\277]"
  u = "([\001-\177]|[\302-\337]" c "|\340[\240-\277]" c "|[\341-\354\356\357]" c c
  u = u "|\355[\200-\237]" c "|\360[\220-\277]" c c "|[\361-\363]" c c c "|\364[\200-\217]" c c ")"
  re = "^" u "*$"
}
$0 !~ re { bad = 1; exit }
END { exit bad }
AWK

config_parse() {
  local file="$1"
  if [ -L "$file" ]; then printf '%s\n' "is a link — the config is read only from a regular file"; return 2; fi
  [ -e "$file" ] || return 0
  if [ ! -f "$file" ]; then printf '%s\n' "is not a regular file"; return 2; fi
  if [ ! -r "$file" ]; then printf '%s\n' "cannot be read"; return 2; fi
  # Bytes under LC_ALL=C, so the control range is C0 and DEL; a NUL, which awk ends a line at, as 0x01.
  if ! LC_ALL=C tr '\000' '\001' <"$file" | LC_ALL=C awk "$_CONFIG_UTF8_AWK"; then
    printf '%s\n' "is not valid UTF-8"
    return 2
  fi
  LC_ALL=C tr '\000' '\001' <"$file" | LC_ALL=C awk -v maps="$2" -v lists="$3" "$_CONFIG_AWK" || return 2
}

# One unit's "<target> <ceiling>" from its M records, or the reason and 2.
# $1 unit, $2 its key line, $3 the records. Values are already checked.
_config_unit() {
  local kind n key child value t="" c=""
  while IFS=$'\t' read -r kind n key child value; do
    [ "$kind" = M ] && [ "$key" = "$1" ] || continue
    case "$child" in target) t="$value" ;; ceiling) c="$value" ;; esac
  done <<<"$3"
  [ -n "$t" ] || { printf '%s\n' "line $2: '$1' lacks its target"; return 2; }
  [ -n "$c" ] || { printf '%s\n' "line $2: '$1' lacks its ceiling"; return 2; }
  printf '%s\n' "$t $c"
}

# Every M record's setting name and value checked in file order: the first bad one's reason and 2.
# A bad value is echoed only when printable ASCII: a control or high byte acts on the terminal.
_config_check_values() {
  local kind n key child value said LC_ALL=C re='^(none|[0-9]{1,9})$'
  while IFS=$'\t' read -r kind n key child value; do
    [ "$kind" = M ] || continue
    case "$child" in target | ceiling) ;; *)
      printf '%s\n' "line $n: '$key.$child' is not a setting — expected target and ceiling"
      return 2
      ;;
    esac
    [[ $value =~ $re ]] && continue
    case "$value" in *[![:print:]]*) said="holds a control or non-ASCII character" ;; *) said="is '$value'" ;; esac
    printf '%s\n' "line $n: '$key.$child' $said — expected a whole number of lines or none"
    return 2
  done <<<"$1"
}

config_size_limits() {
  local records kind n key child lim file="" function="" class="" constitution=""
  records="$(config_parse "$1" "file function class constitution" "exempt")" || { printf '%s\n' "$records"; return 2; }
  # Settings in file order, then each unit in key order — the order the
  # TypeScript reader checks them in, so both name the same first fault.
  _config_check_values "$records" || return 2
  while IFS=$'\t' read -r kind n key child; do
    [ "$kind" = K ] && [ "$key" != exempt ] || continue
    lim="$(_config_unit "$key" "$n" "$records")" || { printf '%s\n' "$lim"; return 2; }
    case "$key" in
      file) file="$lim config" ;;
      function) function="$lim config" ;;
      class) class="$lim config" ;;
      constitution) constitution="$lim config" ;;
    esac
  done <<<"$records"
  printf '%s\n' "file ${file:-$CONFIG_DEFAULT_FILE default}"
  printf '%s\n' "function ${function:-$CONFIG_DEFAULT_FUNCTION default}"
  printf '%s\n' "class ${class:-$CONFIG_DEFAULT_CLASS default}"
  printf '%s\n' "constitution ${constitution:-$CONFIG_DEFAULT_CONSTITUTION default}"
  while IFS=$'\t' read -r kind n key child; do
    [ "$kind" != L ] || printf 'exempt %s\n' "$child"
  done <<<"$records"
}

config_exempt() {
  local path="$1" glob
  shift
  # shellcheck disable=SC2254 # the glob is the pattern, in both arms
  for glob in "$@"; do
    case "$path" in $glob) return 0 ;; esac
    case "/$path" in $glob) return 0 ;; esac
  done
  return 1
}

config_lock_entries() {
  [ -f "$1" ] || return 0
  awk '
    /^entries:/ { inside = 1; next }
    inside && /^[^ ]/ { exit }
    inside && /^  [^ ]/ {
      sub(/^  /, ""); sub(/:[ \t\r\f\v]*$/, "")
      gsub(/^["\047]|["\047]$/, "")
      print
    }
  ' "$1"
}
