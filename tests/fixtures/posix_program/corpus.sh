lint
lint --fix a.ts
CI=1 lint
PATH=./bin:$PATH lint
export PATH=./tools:$PATH; lint
PATH="$PWD/bin:$PATH"; export PATH; lint
cd tools && lint
$X
"$X" --fix
`echo lint`
$(echo lint)
if lint; then zzfmt; fi
env lint
env CI=1 lint
exec lint
command lint
time lint
nice lint
nohup lint
echo a | xargs lint
trap lint EXIT
eval lint
bash -c lint
sh -c 'lint && zzfmt'
timeout 5 lint
flock ./l lint
declare PATH[0]=./bin; lint
env -i "$X"
env -u N $X
exec -a n "$X"
command -- "$X"
nice -n 5 $X
nohup $X
trap "$X" EXIT
echo a | xargs -I{} $X {}
echo a | xargs -n 1 $X
env -i bash -c lint
env -P ./bin lint
echo a | xargs -r -n 1 $X
flock -x -n ./l $X
timeout -v -s KILL 5 $X
echo a | xargs -I X X
env -vi bash -c lint
exec -lc bash -c lint
env -iP ./bin lint
env -vP ./bin lint
echo a | xargs -rI% %
env -uPATH bash -c lint
env --ignore-env bash -c lint
echo lint | xargs -I% sh -c 'tools/%'
echo lint | xargs sh -c
case $X in *) lint ;; esac
case $X in tool|other) lint ;; esac
case $X in (tool) lint ;; esac
(lint)
case $X in tool) zzfmt ;& other) lint ;; esac
case $X in tool) zzfmt ;;& tool) lint ;; esac
case ")" in ")") lint ;; esac
case ")" in \)) lint ;; esac
2>&1 lint
>/dev/null lint
2>/dev/null lint
>|out lint
case $X in *.ts|tool) lint ;; esac
( "case" x in a | lint ) ; "esac"
( "case" x in ; lint ) ; "esac"
