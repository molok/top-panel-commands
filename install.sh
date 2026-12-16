#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-2.0-or-later
set -euo pipefail

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
uuid="top-panel-commands.molok.github.io"
bundle="$script_dir/_build/$uuid.shell-extension.zip"

"$script_dir/build.sh"
gnome-extensions install --force "$bundle"

printf 'Installed %s.\n' "$uuid"
printf 'Enable it with: gnome-extensions enable %s\n' "$uuid"
