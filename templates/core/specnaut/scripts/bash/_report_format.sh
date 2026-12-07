# shellcheck shell=bash
# Sourced by report-upstream.sh, after _report_text.sh: how text is written into a URL query or an
# issue title, nothing that judges it.

url_encode() {
  od -An -v -tx1 | tr ' ' '\n' | awk '
    BEGIN {
      for (i = 48; i <= 57; i++) ok[sprintf("%02x", i)] = sprintf("%c", i)
      for (i = 65; i <= 90; i++) ok[sprintf("%02x", i)] = sprintf("%c", i)
      for (i = 97; i <= 122; i++) ok[sprintf("%02x", i)] = sprintf("%c", i)
      ok["2d"] = "-"; ok["2e"] = "."; ok["5f"] = "_"; ok["7e"] = "~"
    }
    NF { printf "%s", (($1 in ok) ? ok[$1] : "%" toupper($1)) }'
}

# Upstream text is untrusted: letters and plain punctuation survive, on one line.
sanitise_title() {
  local t=$1
  t=${t//\\n/ }
  t=${t//\\t/ }
  t=${t//\\r/ }
  t=${t//:\/\// }
  t=$(printf '%s' "$t" | tr -c "A-Za-z0-9 .,:;_()/+=?!'-" ' ' | tr -s ' ')
  t=${t# }
  t=${t:0:100}
  t=${t% }
  printf '%s' "${t:-untitled}"
}
