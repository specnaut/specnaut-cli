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
if lint; then fmt; fi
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
sh -c 'lint && fmt'
timeout 5 lint
flock /tmp/l lint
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
