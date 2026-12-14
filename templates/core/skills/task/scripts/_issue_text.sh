# shellcheck shell=bash
# The one home of which characters of tracker text reach a reader. Sourced —
# never run — by the project backend's `request.sh` (PROJECT_JSON, every Specnaut Project
# answer) and by
# `read-items.sh` (the issue text handed to the product owner), each installed
# beside it.
#
# `ISSUE_TEXT_JQ` holds jq definitions only; a caller appends its own program.
# They use no regex, so a jq built without one runs them
# (tests/scripts/project_request_sh_test.ts):
#
#   printable  a code point a terminal shows as itself: no C0 or C1 control,
#              no DEL, no bidi mark or embedding (U+200E-200F, U+202A-202E,
#              U+2066-2069), no line or paragraph separator (U+2028-2029)
#   inert      printable, and none of what changes how text reads without
#              showing itself either: the zero-width characters (U+200B-200D,
#              U+2060-2064, U+FEFF), the Arabic letter mark (U+061C) and the
#              tag characters (U+E0000-E007F)
#   text       one line: a tab, a newline and U+2028-2029 become a space
#   body       lines kept: U+2028-2029 become a newline; tab and newline stay
#   inert_body body, kept to inert characters — the form issue text takes
#              before a reader that acts on what it reads sees it
#   alnum      an ASCII letter or digit
#   web_url    the value if it is a web address a reader may link to or open,
#              else null: http(s)://, a host starting with a letter or digit,
#              then letters, digits and - . _ ~ / : ? = & + , and a % only
#              before two hex digits, 2048 at most. No userinfo (@), no
#              space, quote, bracket or parenthesis. `&`, `?` and `%CD%41`
#              stay: quoting the address, and opening it with no cmd.exe,
#              are its caller's job. A tracker's address is rendered, never
#              built (cli#874).
#
# Code points are numbers here: 8203 is U+200B, 917504 is U+E0000.
# shellcheck disable=SC2016,SC2034  # A jq program, read by the scripts that source this file.
ISSUE_TEXT_JQ='
  def printable: . >= 32 and (. < 127 or . > 159)
    and (. < 8206 or . > 8207) and (. < 8232 or . > 8238) and (. < 8294 or . > 8297);
  def inert: printable and . != 1564 and (. < 8203 or . > 8205) and (. < 8288 or . > 8292)
    and . != 65279 and (. < 917504 or . > 917631);
  def text: explode | map(if . == 9 or . == 10 or . == 8232 or . == 8233 then 32 else . end | select(printable)) | implode;
  def body: explode | map(if . == 8232 or . == 8233 then 10 else . end | select(printable or . == 9 or . == 10)) | implode;
  def inert_body: explode | map(if . == 8232 or . == 8233 then 10 else . end | select(inert or . == 9 or . == 10)) | implode;
  def alnum: (. >= 48 and . <= 57) or (. >= 65 and . <= 90) or (. >= 97 and . <= 122);
  def web_url: def hex: (. >= 48 and . <= 57) or (. >= 65 and . <= 70) or (. >= 97 and . <= 102);
    if type != "string" or length > 2048 then null
    else (if startswith("https://") then .[8:] elif startswith("http://") then .[7:] else "" end | explode) as $c
      | if ($c | length) > 0 and ($c[0] | alnum) and all(range($c | length); . as $i | $c[$i]
          | alnum or (. as $x | any(45, 46, 95, 126, 47, 58, 63, 61, 38, 43, 44; . == $x))
            or (. == 37 and ($c[$i + 1] // 0 | hex) and ($c[$i + 2] // 0 | hex)))
        then . else null end
    end;
'
