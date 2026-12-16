#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-2.0-or-later
set -euo pipefail

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
cd "$script_dir"

build_dir="$script_dir/_build"
schema_dir="$build_dir/schema-check"
schema_file="schemas/top-panel-commands.molok.github.io.gschema.xml"

mkdir -p "$schema_dir"
cp "$schema_file" "$schema_dir/"
glib-compile-schemas --strict "$schema_dir"

if command -v node >/dev/null 2>&1; then
    for source in extension.js prefs.js config.js process.js \
        tests/test-config.js tests/test-process.js; do
        node --check "$source"
    done
else
    printf 'Node.js unavailable; skipping standalone JavaScript syntax checks.\n'
fi

gjs -m tests/test-config.js
gjs -m tests/test-process.js

gnome-extensions pack . --force --out-dir "$build_dir" \
    --extra-source=config.js \
    --extra-source=process.js \
    --extra-source=LICENSE \
    --schema="$schema_file"

printf 'Build complete: %s/top-panel-commands.molok.github.io.shell-extension.zip\n' "$build_dir"
