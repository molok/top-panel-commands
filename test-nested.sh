#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-2.0-or-later
set -euo pipefail

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
cd "$script_dir"

test_dir="$(mktemp -d /tmp/top-panel-shell-test.XXXXXX)"
mkdir -p "$test_dir/config/dconf" "$test_dir/data" "$test_dir/cache"
printf 'user-db:user\n' > "$test_dir/dconf-profile"

gnome-extensions pack . --force --out-dir "$test_dir" \
    --extra-source=config.js \
    --extra-source=process.js \
    --extra-source=LICENSE \
    --schema=schemas/top-panel-commands.molok.github.io.gschema.xml

bundle="$test_dir/top-panel-commands.molok.github.io.shell-extension.zip"

printf 'Temporary GNOME profile: %s\n' "$test_dir"
printf 'Use harmless commands while testing; extension commands run as your user.\n'
printf 'Close the Devkit window or press Ctrl+C here to end the nested session.\n'

TEST_BUNDLE="$bundle" \
XDG_CONFIG_HOME="$test_dir/config" \
XDG_DATA_HOME="$test_dir/data" \
XDG_CACHE_HOME="$test_dir/cache" \
DCONF_PROFILE="$test_dir/dconf-profile" \
dbus-run-session -- bash <<'NESTED_SESSION'
set -euo pipefail

gnome-extensions install --force "$TEST_BUNDLE"
gsettings set org.gnome.shell enabled-extensions "['top-panel-commands.molok.github.io']"

exec gnome-shell --devkit --wayland
NESTED_SESSION

printf 'Nested session ended. Temporary profile retained at %s\n' "$test_dir"
