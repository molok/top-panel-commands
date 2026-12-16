# Molok Top Panel Commands

A GNOME Shell extension that runs shell commands periodically and shows their
standard output in the top panel. Each entry can also have a separate optional
command that runs when its panel text is clicked.

## Features

- Multiple commands in the left, center, or right panel area.
- Per-command refresh interval, timeout, enabled state, and empty-output
  visibility.
- Optional click action, associated with that command's own output.
- Native preferences to add, edit, duplicate, reorder, and remove commands.
- Background command tests in the preferences window.
- Error and last-success status, with the previous output kept after failures.
- Pango markup and dynamic CSS classes using the `<executor.markup.true>` and
  `<executor.css.CLASS>` output markers.
- Optional user CSS at
  `~/.config/top-panel-commands.molok.github.io/custom.css`.

Commands run as the current user through `bash -c`. They have the same
permissions as the user's shell, so configure commands you trust. The click
action is separate from the periodic output command; leaving it blank makes
the panel text non-clickable.

## Development

The extension currently declares GNOME Shell 50 compatibility. Development and
runtime smoke tests in this environment use GNOME Shell 50.1.

Build, validate the schema and run the automated tests:

```sh
./build.sh
```

For a user-local install:

```sh
./install.sh
gnome-extensions enable top-panel-commands.molok.github.io
```

For a system install with Meson:

```sh
meson setup _build-meson
meson install -C _build-meson
```

On GNOME 49 and later, start an interactive nested session with
`./test-nested.sh`. It uses a temporary D-Bus session, DConf profile, and XDG
directories so enabling the extension does not change the main session's
GNOME settings. Its temporary profile is left in `/tmp` for inspection.
Commands still run with your user permissions. The extension's GSettings
schema is compiled as part of packaging; compile it manually when running from
an unpacked development directory.

## Command settings

Each command has these settings:

- **Output command:** runs periodically; standard output is displayed.
- **Click action:** optional and runs only when this entry's panel text is
  clicked.
- **Refresh interval:** 1 second to 24 hours.
- **Timeout:** 1 to 600 seconds; overlapping runs of the same command are
  prevented.
- **Position:** left, center, or right.
- **Hide output when empty:** hides successful empty output, but leaves a
  visible failure indicator if the command fails.

The “Test output” and “Test click action” buttons run the unsaved text from the
editor and show a short result preview. A click-action test runs the configured
shell command and can therefore have its normal side effects.

To style dynamic CSS markers, add rules for their class names to
`~/.config/top-panel-commands.molok.github.io/custom.css`, then disable and
re-enable the extension to reload the stylesheet.

## License

GPL-2.0-or-later. See `LICENSE`.
