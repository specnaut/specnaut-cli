#!/usr/bin/env bash
# The sandbox-linux job's engines: each one's version and the OCI runtime it runs containers on,
# printed, then each runtime's own version. The job's matrix names the runtime each engine must
# run on; a host whose engine runs on another fails here, so a leg never proves a pair it did not
# run. Run in CI:
#
#   .github/sandbox-live/runtimes.sh <docker_runtime> <podman_runtime>
set -euo pipefail

want_docker=${1:?usage: runtimes.sh <docker_runtime> <podman_runtime>}
want_podman=${2:?usage: runtimes.sh <docker_runtime> <podman_runtime>}

docker info --format 'docker {{.ServerVersion}} DefaultRuntime={{.DefaultRuntime}}'
podman info --format 'podman {{.Version.Version}} OCIRuntime={{.Host.OCIRuntime.Name}} {{.Host.OCIRuntime.Version}}'
"$want_docker" --version
"$want_podman" --version

docker_got=$(docker info --format '{{.DefaultRuntime}}')
podman_got=$(podman info --format '{{.Host.OCIRuntime.Name}}')
failed=0
if [ "$docker_got" != "$want_docker" ]; then
  echo "::error::docker runs on $docker_got, the matrix names $want_docker"
  failed=1
fi
if [ "$podman_got" != "$want_podman" ]; then
  echo "::error::podman runs on $podman_got, the matrix names $want_podman"
  failed=1
fi
exit "$failed"
