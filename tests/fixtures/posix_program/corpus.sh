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
