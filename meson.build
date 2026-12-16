# SPDX-License-Identifier: GPL-2.0-or-later

project(
  'molok-top-panel-commands',
  version: '50.1',
  meson_version: '>= 1.1.0',
  license: 'GPL-2.0-or-later',
)

uuid = 'top-panel-commands.molok.github.io'
shelldir = get_option('prefix') / 'share' / 'gnome-shell'
extensiondir = shelldir / 'extensions' / uuid
schemadir = get_option('prefix') / 'share' / 'glib-2.0' / 'schemas'

install_data([
    'extension.js',
    'prefs.js',
    'config.js',
    'process.js',
    'metadata.json',
    'stylesheet.css',
  ],
  install_dir: extensiondir,
)

install_data(
  'schemas/top-panel-commands.molok.github.io.gschema.xml',
  install_dir: schemadir,
)

install_data(
  'LICENSE',
  install_dir: get_option('prefix') / 'share' / 'licenses' / 'molok-top-panel-commands',
)

gnome = import('gnome')
gnome.post_install(glib_compile_schemas: true)
