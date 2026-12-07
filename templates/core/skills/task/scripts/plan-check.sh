#!/usr/bin/env bash
# Checks a product owner's BACKLOG PLAN before any command runs — every backend.
# Shared: installed beside each backend's own scripts, run as
# `.specnaut/scripts/backlog/plan-check.sh`. `backlog.md` "Applying a plan" runs
# it; a command row then reads each value from the checked line's file with jq,
# never from the plan as written. This header is the one home of the value sets.
#
# Usage:
#   plan-check.sh <d>              the plan, one JSON object per line, in <d>/plan.jsonl
#   plan-check.sh --number <file>  a create's number, the tracker's answer on stdin (a number,
#                                  or a URL ending in one); <file> is the create's checked line
#   plan-check.sh --id             identifiers read from a tracker answer, one per line on stdin
#   plan-check.sh --columns <d>    the Cloud columns answer saved as <d>/columns.json
#
# The plan: per line k (its line number in plan.jsonl; blank lines are skipped),
#   OK <k> <op>                    checked, written to <d>/line-<k>.json for the rows
#   OK <k> <op> waits for <ref>    checked, but names an earlier create's ref: written to
#                                  <d>/line-<k>.wait.json; it becomes line-<k>.json once
#                                  --number has bound every ref it names
#   REFUSED <k> <key>: <rule>      a value outside its set; nothing written
#   HELD <k> <key>: <why>          names the ref of a line that was not checked; nothing written
# then `PLAN CHECKED`, last, printed only once every line was judged. A new
# check removes the line files of the last one in <d>.
#
# The sets — every value is a whole string, anchored \A…\z, and no value but free text (body,
# append) may hold a control character, U+2028 or U+2029: a title is one line:
#   op        create edit comment move classify label close link, each with its own keys:
#             create ref? title body? labels? parent? · edit target title? append? ·
#             comment target body · move target status · classify target axis value ·
#             label target labels · close target reason · link target parent
#   target, parent  an issue number, or the ref of an earlier create
#   ref       @[A-Za-z0-9_-]+, once per plan
#   status    Backlog, Ready, In progress, In review; on Cloud instead, a column
#             <d>/columns.json lists, by its name as listed, other than the done one
#             (the last by order), matching [A-Za-z0-9 :._-]+: a board names its own
#   axis, value  Priority P0-P3 · Size XS S M L XL · IssueType Task Bug Feature ·
#             StartDate, TargetDate [0-9]{4}-[0-9]{2}-[0-9]{2} · Estimate [0-9]+(\.[0-9]+)?
#   reason    completed, not_planned; on Cloud the done column's name matches
#             [A-Za-z0-9 :._-]+
#   labels    an array of names, or one string of comma-separated names, the spaces
#             around each dropped; each matches [A-Za-z0-9 :._-]+ and is a line of
#             <d>/labels.txt, the backend's **labels** command's output; on GitLab, none
#             holds `::`, a scoped label the rows set themselves. On Cloud a
#             `label` line targets a ref: the task's whole set is replaced
# An issue number, and a create's number (--number): require_issue_number's rule, zeros
# dropped then [1-9][0-9]{0,9}; a JSON number written as digits only. An identifier, --id
# and columns.json's ids: [A-Za-z0-9_-]+, each order a number. A refused value is never
# printed, only its key; a key outside an operation's keys is refused by its class, `key`.
#
# Exit: 0 every line OK · 1 a line REFUSED or HELD, or an identifier refused ·
# 2 usage, a file that cannot be read, or a check that could not run: no verdict.
set -euo pipefail
here=$(dirname "$0")
die() { echo "plan-check.sh: $*" >&2; exit 2; }
# jq_lf, the family's CR-safe jq.
# shellcheck source=../../specnaut/scripts/bash/common.sh
. "$here/../bash/common.sh"

# shellcheck disable=SC2016  # jq programs.
DEFS='
  def whole($re): type == "string" and test("\\A(?:" + $re + ")\\z");
  def ctl: type == "string" and (explode | any(. < 32 or (. >= 127 and . < 160) or . == 8232 or . == 8233));
  def name_ok: whole("[A-Za-z0-9 :._-]+");
  def id_ok: whole("[A-Za-z0-9_-]+");
  def issue_no: whole("0*[1-9][0-9]{0,9}");
'

usage() { echo "usage: plan-check.sh <d> | --number <file> | --id | --columns <d>" >&2; exit 2; }

# --number <file>: the create's number from the tracker's answer, bound into its line and
# into every waiting line that names the create's ref.
bind_number() {
  local file=$1 ans n ref dir w
  [ -f "$file" ] || die "no checked line $file"
  ans=$(cat)
  ans=${ans//$'\r'/}
  ans=${ans##*/}
  n=$(jq_lf -rn --arg v "$ans" "$DEFS"'$v | if issue_no then tonumber else empty end') ||
    die "the check could not run"
  [ -n "$n" ] || { echo "REFUSED number: the tracker's answer is no number" >&2; exit 1; }
  ref=$(jq_lf -r 'if .op == "create" then .ref // "" else error("not a create") end' "$file") ||
    die "$file is not a create's checked line"
  { jq_lf -c --argjson n "$n" '.target = $n' "$file" >"$file.tmp" && mv -f "$file.tmp" "$file"; } ||
    die "could not bind the number into $file"
  dir=$(dirname "$file")
  if [ -n "$ref" ]; then
    for w in "$dir"/line-*.wait.json; do
      [ -f "$w" ] || continue
      { jq_lf -c --arg r "$ref" --argjson n "$n" \
        'with_entries(if (.key == "target" or .key == "parent") and .value == $r then .value = $n else . end)' \
        "$w" >"$w.tmp" && mv -f "$w.tmp" "$w"; } || die "could not bind the number into $w"
      if [ "$(jq_lf -r '[.target, .parent] | map(strings) | length' "$w")" = 0 ]; then
        mv -f "$w" "${w%.wait.json}.json"
      fi
    done
  fi
  echo "$n"
}

# --id: every identifier on stdin, printed back only when all of them match.
check_ids() {
  local out
  out=$(tr -d '\r' | jq_lf -Rr "$DEFS"'[inputs | select(. != "")] as $ids
    | if ($ids | length) == 0 then "none" elif all($ids[]; id_ok) then "ok", $ids[] else "bad" end' -n) ||
    die "the check could not run"
  case ${out%%$'\n'*} in
    ok) printf '%s\n' "${out#ok$'\n'}" ;;
    none) echo "REFUSED id: no identifier in the answer" >&2; exit 1 ;;
    *) echo "REFUSED id: an identifier outside ^[A-Za-z0-9_-]+\$" >&2; exit 1 ;;
  esac
}

# --columns <d>: the columns, each id checked, a name outside its set shown as `-`.
check_columns() {
  local out
  [ -r "$1/columns.json" ] || die "no $1/columns.json"
  out=$(jq_lf -r "$DEFS"'.columns as $c
    | if ($c | type) != "array" or ($c | length) == 0 then "none"
      elif all($c[]; (.id | id_ok) and (.order | type) == "number") then "ok", ($c[] | "\(.id)  \(.order)  \(.name | if name_ok then . else "-" end)")
      else "bad" end' "$1/columns.json") || die "the check could not run"
  case ${out%%$'\n'*} in
    ok) printf '%s\n' "${out#ok$'\n'}" ;;
    none) echo "REFUSED columns: the answer lists no column" >&2; exit 1 ;;
    *) echo "REFUSED columns: a column id outside ^[A-Za-z0-9_-]+\$, or an order that is no number" >&2; exit 1 ;;
  esac
}

case ${1-} in
  --number) [ "$#" -eq 2 ] || usage; bind_number "$2"; exit 0 ;;
  --id) [ "$#" -eq 1 ] || usage; check_ids; exit 0 ;;
  --columns) [ "$#" -eq 2 ] || usage; check_columns "$2"; exit 0 ;;
  '' | -*) usage ;;
esac
[ "$#" -eq 1 ] || usage
d=$1
[ -r "$d/plan.jsonl" ] || die "no $d/plan.jsonl"

# The backend, from the lock's backlog_backend line: a lock that cannot be read is no verdict.
lock="$here/../../installed.lock"
[ -r "$lock" ] || die "no .specnaut/installed.lock"
backend=$(sed -n 's/^backlog_backend:[[:space:]]*["'\'']\{0,1\}\([a-z]*\).*/\1/p' "$lock" | head -n 1)
case $backend in github | gitlab | local | cloud) ;; *) die "no backlog backend in the lock" ;; esac

labels=(--argjson labels null) cols=(--argjson cols null)
[ ! -r "$d/labels.txt" ] || labels=(--rawfile labels "$d/labels.txt")
[ ! -r "$d/columns.json" ] || cols=(--slurpfile cols "$d/columns.json")

# shellcheck disable=SC2016  # jq program.
PROGRAM='
  def num: (if type == "number" then tostring else . end) | issue_no;
  def num_why: "must be an issue number, ^0*[1-9][0-9]{0,9}$, or an earlier create'\''s ref";
  # An id key whose number the raw line writes with a fraction or exponent: jq versions differ.
  def raw_frac: [scan("\"(?:[^\"\\\\]|\\\\.)*\"|[^\"]+")] as $t | first(range(0; ($t | length) - 1)
    | select(($t[.] | startswith("\"")) and ($t[. + 1] | test("^\\s*:\\s*-?[0-9]*[.eE]")))
    | $t[.] | fromjson | select(IN("target", "parent"))) // null;
  def is_ref: whole("@[A-Za-z0-9_-]+");
  def keys_of: {create: ["ref", "title", "body", "labels", "parent"], edit: ["target", "title", "append"],
    comment: ["target", "body"], move: ["target", "status"], classify: ["target", "axis", "value"],
    label: ["target", "labels"], close: ["target", "reason"], link: ["target", "parent"]}[.];
  def needs: {create: ["title"], edit: ["target"], comment: ["target", "body"], move: ["target", "status"],
    classify: ["target", "axis", "value"], label: ["target", "labels"], close: ["target", "reason"],
    link: ["target", "parent"]}[.];
  def axis_sets: {Priority: "P[0-3]", Size: "XS|S|M|L|XL", IssueType: "Task|Bug|Feature",
    StartDate: "[0-9]{4}-[0-9]{2}-[0-9]{2}", TargetDate: "[0-9]{4}-[0-9]{2}-[0-9]{2}",
    Estimate: "[0-9]+(\\.[0-9]+)?"};
  def listed: if $labels == null then null
    else [$labels | split("\n")[] | rtrimstr("\r") | select(. != "")] end;
  def columns: if $cols == null then null
    else ($cols[0].columns // []) | if all(.[]; (.order | type) == "number") then . else null end end;
  def done_col: columns | if . == null or length == 0 then null else max_by(.order) end;
  def cloud: $backend == "cloud";
  def status_set: ["Backlog", "Ready", "In progress", "In review"] as $four
    | if cloud then (columns // []) as $c | done_col as $done
        | [$c[] | select(. != $done) | .name | select(name_ok)]
      else $four end;
  def label_names: if type == "array" then . elif type == "string" then split(",") else null end
    | if . == null then null else map(if type == "string" then sub("^ +"; "") | sub(" +$"; "") else . end) end;
  def no($k; $why): {verdict: "REFUSED", key: $k, why: $why};

  # The first refusal of one line, or null; $refs: ref -> {k, ok}.
  def judge($refs):
    . as $l
    | def ids: ("target", "parent") | select($l[.] != null);
      def refs_named: ids | select($l[.] | is_ref);
      if type != "object" then no("line"; "not one JSON object")
      elif (.op | type) != "string" or (.op | keys_of) == null then no("op"; "not one of the eight operations")
      else first(
        (keys[] | select(. != "op" and (IN($l.op | keys_of | .[]) | not)) | no("key"; "a key outside those of \($l.op)")),
        ($l.op | needs | .[] | select($l[.] == null) | no(.; "missing")),
        (select($l.op == "edit" and $l.title == null and $l.append == null)
          | no("title"; "an edit sets a title or appends text")),
        (("title", "body", "append") | select($l[.] != null and ($l[.] | type) != "string") | no(.; "not text")),
        (select($l.op == "create" and ($l.title | test("\\S") | not)) | no("title"; "empty")),
        (("title", "target", "parent", "ref", "status", "axis", "value", "reason")
          | select($l[.] | ctl) | no(.; "a control character")),
        (select($l.ref != null and ($l.ref | is_ref | not)) | no("ref"; "must match ^@[A-Za-z0-9_-]+$")),
        (select($l.ref != null and $refs[$l.ref] != null)
          | no("ref"; "\($l.ref) is already the ref of line \($refs[$l.ref].k)")),
        (ids | select($l[.] | (num or is_ref) | not) | no(.; num_why)),
        (refs_named | select($refs[$l[.]] == null) | no(.; "names no earlier create'\''s ref")),
        (refs_named | select($refs[$l[.]].ok | not)
          | {verdict: "HELD", key: ., why: "\($l[.]) is the ref of line \($refs[$l[.]].k), which was not checked"}),
        (select($l.op == "move" and ($l.status | IN(status_set[]) | not))
          | no("status"; if cloud and columns == null then "no columns.json: save the **columns** answer there"
              else "not a column of the board (\(status_set | join(", ")))" end)),
        (select($l.op == "classify") | axis_sets as $v
          | if $v[$l.axis | tostring] == null then no("axis"; "one of \($v | keys_unsorted | join(", "))")
            elif ($l.value | if type == "number" then tostring else . end | whole($v[$l.axis]) | not)
              then no("value"; "\($l.axis) takes ^(\($v[$l.axis]))$")
            else empty end),
        (select($l.op == "close")
          | if ($l.reason | IN("completed", "not_planned") | not) then no("reason"; "completed or not_planned")
            elif cloud and done_col == null then no("reason"; "no columns.json: save the **columns** answer there")
            elif cloud and (done_col.name | name_ok | not)
              then no("reason"; "the done column'\''s name is outside ^[A-Za-z0-9 :._-]+$")
            else empty end),
        (select($l.labels != null) | ($l.labels | label_names) as $names
          | if $names == null then no("labels"; "an array of names, or one comma-separated string")
            elif ($names | length) == 0 then no("labels"; "empty")
            elif ($names | all(name_ok) | not) then no("labels"; "a name outside ^[A-Za-z0-9 :._-]+$")
            elif $backend == "gitlab" and ($names | any(contains("::")))
              then no("labels"; "on GitLab, a name holding :: is a scoped label")
            elif listed == null then no("labels"; "no labels.txt: save the **labels** command'\''s output there")
            elif (listed as $all | $names | all(IN($all[])) | not)
              then no("labels"; "a name the **labels** command does not list")
            else empty end),
        (select(cloud and $l.op == "label" and ($l.target | is_ref | not))
          | no("target"; "on Cloud, a label line targets a task this run created, by its ref"))
      ) // null
      end;

  # The line as the rows read it: numbers as numbers, labels as an array, a number value as text.
  def normal:
    (if .target != null and (.target | num) then .target |= tonumber else . end)
    | (if .parent != null and (.parent | num) then .parent |= tonumber else . end)
    | (if .labels != null then .labels |= label_names else . end)
    | (if .value != null then .value |= tostring else . end);

  # Numbered by a counter of every line read, blank ones included: line k is line k of the file.
  reduce inputs as $raw ({refs: {}, k: 0, out: []};
    .k += 1
    | if ($raw | test("\\S") | not) then . else
      .k as $k | .refs as $refs
      | ($raw | fromjson? // "unparsed") as $l
      | (if $l == "unparsed" then no("line"; "not JSON")
        else ($raw | raw_frac) as $x | if $x != null then no($x; num_why) else $l | judge($refs) end end) as $v
      | if $v == null then
          ($l | normal) as $n
          | ([$n.target, $n.parent] | map(strings)) as $waits
          | .out += [["OK", $k, "\($n.op)\(if $waits == [] then "" else " waits for \($waits | join(" "))" end)",
              (if $waits == [] then "json" else "wait.json" end), ($n | tojson)]]
          | if $n.ref != null then .refs[$n.ref] = {k: $k, ok: true} else . end
        else
          .out += [[$v.verdict, $k, "\($v.key): \($v.why)", "-", "-"]]
          | if ($l | type) == "object" and ($l.ref | is_ref) then .refs[$l.ref] = {k: $k, ok: false} else . end
        end
      end)
  | .out[] | map(tostring) | @tsv
'

rm -f "$d"/line-*.json # before the run: no verdict leaves no line file of the last check
verdicts=$(jq_lf -nRr --arg backend "$backend" "${labels[@]}" "${cols[@]}" "$DEFS$PROGRAM" \
  "$d/plan.jsonl") || die "the check could not run"
# One record per line, @tsv: a field's tab, newline or backslash arrives escaped, so a record is
# five fields; one of another shape, or a run whose last line, END, never arrived, is no verdict.
bad() { rm -f "$d"/line-*.json; die "the check could not run"; }
status=0 ended=""
while IFS=$'\t' read -r verdict k what ext line; do
  [ -n "$verdict" ] || continue
  case $verdict in OK | REFUSED | HELD) ;; END) ended=yes && break ;; *) bad ;; esac
  [[ $k =~ ^[0-9]+$ ]] || bad
  what=${what//\\\\/\\} line=${line//\\\\/\\}
  if [ "$verdict" = OK ]; then
    case $ext in json | wait.json) ;; *) bad ;; esac
    printf '%s\n' "$line" >"$d/line-$k.$ext"
  else
    status=1
  fi
  printf '%s %s %s\n' "$verdict" "$k" "$what"
done < <(printf '%s\nEND\n' "$verdicts")
[ -n "$ended" ] || bad
echo "PLAN CHECKED"
exit "$status"
