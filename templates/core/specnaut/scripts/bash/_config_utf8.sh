# shellcheck shell=bash
#
# Sourced by _config.sh: whether a config's bytes are UTF-8 as a decoder takes them, checked
# before any line is read, so the bash reader and the TypeScript one give one answer (cli#833).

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

# 0 when every line of <file> is UTF-8; 1 otherwise. A NUL, which awk ends a line at, is read as
# 0x01, and tr runs under LC_ALL=C too: in a UTF-8 locale BSD tr stops at the first bad byte.
config_utf8() {
  LC_ALL=C tr '\000' '\001' <"$1" | LC_ALL=C awk "$_CONFIG_UTF8_AWK"
}
