#!/bin/bash
# One line for McD-Server's Terminal. It downloads tools/mcd-server from the Jarvis repo and runs install.sh:
#   curl -fsSL https://raw.githubusercontent.com/jmcdermott0/McD-TV/main/tools/mcd-server/bootstrap.sh | bash
set -euo pipefail
T="$(mktemp -d)"
curl -fsSL "https://codeload.github.com/jmcdermott0/McD-TV/tar.gz/refs/heads/main" | tar -xz -C "$T" --strip-components 1 "McD-TV-main/tools/mcd-server"
bash "$T/tools/mcd-server/install.sh"
echo "Results: $T/tools/mcd-server/out"
