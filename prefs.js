// SPDX-License-Identifier: GPL-2.0-or-later

import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences, gettext as _} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {createCommand, parseCommands, parseRuntimeStatus, serializeCommands} from './config.js';
import {spawnShellCommand} from './process.js';

const POSITION_VALUES = ['left', 'center', 'right'];

function escapeMarkup(text) {
    return GLib.markup_escape_text(String(text), -1);
}

export default class TopPanelCommandsPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        this._window = window;
        this._settings = this.getSettings();
        this._rows = new Map();
        this._emptyRow = null;
        this._commands = [];
        this._configError = '';
        this._statuses = parseRuntimeStatus(this._settings.get_string('runtime-status'));
        this._positionLabels = [_('Left'), _('Center'), _('Right')];

        window.title = _('Molok Top Panel Commands');

        const page = new Adw.PreferencesPage({
            title: _('Commands'),
            icon_name: 'utilities-terminal-symbolic',
        });
        window.add(page);

        this._commandGroup = new Adw.PreferencesGroup({
            title: _('Panel commands'),
            description: _('Each command can refresh the panel text and optionally run a separate action when clicked.'),
        });
        page.add(this._commandGroup);

        const addButton = new Gtk.Button({
            label: _('Add command'),
            valign: Gtk.Align.CENTER,
            tooltip_text: _('Add a command to the panel'),
        });
        addButton.add_css_class('suggested-action');
        addButton.connect('clicked', () => this._openEditor(createCommand(), true));
        this._commandGroup.set_header_suffix(addButton);

        this._commandsChangedId = this._settings.connect('changed::commands', () => {
            this._loadCommands();
        });
        this._statusChangedId = this._settings.connect('changed::runtime-status', () => {
            this._statuses = parseRuntimeStatus(this._settings.get_string('runtime-status'));
            this._updateRowSubtitles();
        });
        window.connect('close-request', () => {
            this._settings.disconnect(this._commandsChangedId);
            this._settings.disconnect(this._statusChangedId);
            this._settings = null;
            return false;
        });

        this._loadCommands();
    }

    _loadCommands() {
        try {
            this._commands = parseCommands(this._settings.get_string('commands'));
            this._configError = '';
        } catch (error) {
            console.error(`${this.uuid}: invalid commands setting: ${error.message}`);
            this._commands = [];
            this._configError = error.message;
        }
        this._renderCommandRows();
    }

    _saveCommands(commands) {
        this._commands = commands;
        this._configError = '';
        this._settings.set_string('commands', serializeCommands(commands));
        this._renderCommandRows();
    }

    _renderCommandRows() {
        if (this._emptyRow) {
            this._commandGroup.remove(this._emptyRow);
            this._emptyRow = null;
        }
        for (const row of this._rows.values())
            this._commandGroup.remove(row);
        this._rows.clear();

        if (this._configError) {
            this._emptyRow = new Adw.ActionRow({
                title: _('Configuration could not be read'),
                subtitle: this._shortStatus(this._configError),
            });
            this._emptyRow.add_css_class('error');
            this._commandGroup.add(this._emptyRow);
            return;
        }

        if (this._commands.length === 0) {
            this._emptyRow = new Adw.ActionRow({
                title: _('No commands configured'),
                subtitle: _('Add a command to display its output in the top panel.'),
            });
            this._commandGroup.add(this._emptyRow);
            return;
        }

        this._commands.forEach((command, index) => {
            const row = new Adw.ActionRow({
                title: this._commandTitle(command.displayCommand),
                subtitle: this._commandSubtitle(command),
                activatable: true,
            });
            row.connect('activated', () => this._openEditor(command));

            const enabledSwitch = new Gtk.Switch({
                active: command.enabled,
                valign: Gtk.Align.CENTER,
                tooltip_text: _('Enable this command'),
            });
            enabledSwitch.connect('notify::active', () => {
                this._saveCommands(this._commands.map(item => item.id === command.id
                    ? {...item, enabled: enabledSwitch.active}
                    : item));
            });
            row.add_suffix(enabledSwitch);

            const editButton = this._iconButton('document-edit-symbolic', _('Edit command'));
            editButton.connect('clicked', () => this._openEditor(command));
            row.add_suffix(editButton);

            const menuButton = new Gtk.MenuButton({
                valign: Gtk.Align.CENTER,
                tooltip_text: _('More command actions'),
                icon_name: 'view-more-symbolic',
            });
            menuButton.add_css_class('flat');
            menuButton.set_popover(this._createActionPopover(index));
            row.add_suffix(menuButton);

            this._commandGroup.add(row);
            this._rows.set(command.id, row);
        });
    }

    _createActionPopover(index) {
        const popover = new Gtk.Popover();
        const actions = new Gtk.Box({
            orientation: Gtk.Orientation.VERTICAL,
            spacing: 2,
            margin_top: 6,
            margin_bottom: 6,
        });
        popover.set_child(actions);

        const addAction = (label, iconName, callback, sensitive = true) => {
            const button = new Gtk.Button({label, halign: Gtk.Align.FILL});
            const buttonContent = new Gtk.Box({
                orientation: Gtk.Orientation.HORIZONTAL,
                spacing: 8,
            });
            buttonContent.append(Gtk.Image.new_from_icon_name(iconName));
            buttonContent.append(new Gtk.Label({label, xalign: 0}));
            button.set_child(buttonContent);
            button.sensitive = sensitive;
            button.add_css_class('flat');
            button.connect('clicked', () => {
                popover.popdown();
                callback();
            });
            actions.append(button);
        };

        addAction(_('Move up'), 'go-up-symbolic', () => this._moveCommand(index, -1), index > 0);
        addAction(_('Move down'), 'go-down-symbolic', () => this._moveCommand(index, 1), index < this._commands.length - 1);
        addAction(_('Duplicate'), 'edit-copy-symbolic', () => this._duplicateCommand(index));
        addAction(_('Remove'), 'user-trash-symbolic', () => this._confirmRemove(index));
        return popover;
    }

    _openEditor(original, isNew = false, insertAfterIndex = null) {
        const command = {...original};
        const dialog = new Adw.Window({
            transient_for: this._window,
            modal: true,
            title: isNew ? _('Add command') : _('Edit command'),
            default_width: 620,
            default_height: 720,
        });

        const root = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL});
        const scroller = new Gtk.ScrolledWindow({
            hexpand: true,
            vexpand: true,
            hscrollbar_policy: Gtk.PolicyType.NEVER,
        });
        const content = new Gtk.Box({
            orientation: Gtk.Orientation.VERTICAL,
            spacing: 12,
            margin_start: 18,
            margin_end: 18,
            margin_top: 18,
            margin_bottom: 18,
        });
        scroller.set_child(content);
        root.append(scroller);

        const displayGroup = new Adw.PreferencesGroup({
            title: _('Panel output'),
            description: _('This shell command runs periodically; its standard output becomes the panel text.'),
        });
        const displayEntry = new Adw.EntryRow({
            title: _('Command that generates the output'),
            text: command.displayCommand,
        });
        displayGroup.add(displayEntry);

        const positionModel = Gtk.StringList.new(this._positionLabels);
        const positionRow = new Adw.ComboRow({
            title: _('Panel position'),
            model: positionModel,
            selected: Math.max(0, POSITION_VALUES.indexOf(command.position)),
        });
        displayGroup.add(positionRow);

        const intervalRow = new Adw.SpinRow({
            title: _('Refresh interval (seconds)'),
            adjustment: new Gtk.Adjustment({
                lower: 1,
                upper: 86400,
                step_increment: 1,
                page_increment: 10,
            }),
            value: command.intervalSeconds,
        });
        displayGroup.add(intervalRow);

        const timeoutRow = new Adw.SpinRow({
            title: _('Command timeout (seconds)'),
            adjustment: new Gtk.Adjustment({
                lower: 1,
                upper: 600,
                step_increment: 1,
                page_increment: 10,
            }),
            value: command.timeoutSeconds,
        });
        displayGroup.add(timeoutRow);
        content.append(displayGroup);

        const clickGroup = new Adw.PreferencesGroup({
            title: _('Click action'),
            description: _('Optional. When the panel text is clicked, this separate command runs instead of the refresh command.'),
        });
        const clickEntry = new Adw.EntryRow({
            title: _('Command to run when clicked'),
            text: command.clickCommand,
        });
        clickGroup.add(clickEntry);
        content.append(clickGroup);

        const behaviorGroup = new Adw.PreferencesGroup({title: _('Behavior')});
        const enabledRow = new Adw.SwitchRow({
            title: _('Command enabled'),
            subtitle: _('Disabled commands are hidden and are not executed.'),
            active: command.enabled,
        });
        const hideEmptyRow = new Adw.SwitchRow({
            title: _('Hide output when empty'),
            subtitle: _('A command failure remains visible even when this option is enabled.'),
            active: command.hideIfEmpty,
        });
        behaviorGroup.add(enabledRow);
        behaviorGroup.add(hideEmptyRow);
        content.append(behaviorGroup);

        const testGroup = new Adw.PreferencesGroup({
            title: _('Test'),
            description: _('Tests run in the background and do not change the saved command.'),
        });
        const testRow = new Adw.ActionRow({
            title: _('Run a test'),
            subtitle: _('Choose which command to run. The click action may have side effects.'),
        });
        const testOutputButton = new Gtk.Button({
            label: _('Test output'),
            valign: Gtk.Align.CENTER,
        });
        const testClickButton = new Gtk.Button({
            label: _('Test click action'),
            valign: Gtk.Align.CENTER,
            sensitive: clickEntry.text.trim() !== '',
        });
        testRow.add_suffix(testOutputButton);
        testRow.add_suffix(testClickButton);
        testGroup.add(testRow);

        const resultRow = new Adw.ActionRow({
            title: _('Test result'),
            subtitle: _('No test has been run yet.'),
        });
        testGroup.add(resultRow);
        content.append(testGroup);

        const footer = new Gtk.Box({
            orientation: Gtk.Orientation.HORIZONTAL,
            spacing: 8,
            halign: Gtk.Align.END,
            margin_start: 18,
            margin_end: 18,
            margin_top: 12,
            margin_bottom: 18,
        });
        const cancelButton = new Gtk.Button({label: _('Cancel')});
        const saveButton = new Gtk.Button({
            label: _('Save'),
            sensitive: displayEntry.text.trim() !== '',
        });
        saveButton.add_css_class('suggested-action');
        footer.append(cancelButton);
        footer.append(saveButton);
        root.append(footer);
        dialog.set_content(root);

        let testHandle = null;
        let dialogClosed = false;
        const runTest = (commandText, isClickAction) => {
            if (testHandle)
                return;

            if (!commandText.trim()) {
                resultRow.subtitle = _('Enter a command before running a test.');
                return;
            }

            resultRow.subtitle = _('Running…');
            testOutputButton.sensitive = false;
            testClickButton.sensitive = false;

            try {
                testHandle = spawnShellCommand(commandText, Math.round(timeoutRow.value));
            } catch (error) {
                resultRow.subtitle = error.message;
                resultRow.add_css_class('error');
                testOutputButton.sensitive = true;
                testClickButton.sensitive = clickEntry.text.trim() !== '';
                return;
            }

            const handle = testHandle;
            handle.promise.then(result => {
                if (dialogClosed)
                    return;

                testHandle = null;
                testOutputButton.sensitive = true;
                testClickButton.sensitive = clickEntry.text.trim() !== '';
                resultRow.remove_css_class('error');

                const output = result.stdout.replace(/\r?\n$/, '').replace(/[\r\n]+/g, ' ').trim();
                const detail = result.timedOut
                    ? _('Timed out')
                    : result.successful
                        ? _('Completed successfully')
                        : result.stderr.trim() || _('Exited with status %d').format(result.exitStatus ?? -1);
                resultRow.title = isClickAction ? _('Click action test') : _('Output command test');
                resultRow.subtitle = escapeMarkup(output
                    ? `${detail}: ${output.slice(0, 500)}`
                    : `${detail}: ${_('(no output)')}`);

                if (!result.successful || result.timedOut)
                    resultRow.add_css_class('error');
            }).catch(error => {
                if (dialogClosed)
                    return;

                testHandle = null;
                testOutputButton.sensitive = true;
                testClickButton.sensitive = clickEntry.text.trim() !== '';
                resultRow.title = _('Test failed');
                resultRow.subtitle = escapeMarkup(error.message);
                resultRow.add_css_class('error');
            });
        };

        testOutputButton.connect('clicked', () => runTest(displayEntry.text, false));
        testClickButton.connect('clicked', () => runTest(clickEntry.text, true));
        clickEntry.connect('changed', () => {
            testClickButton.sensitive = clickEntry.text.trim() !== '' && testHandle === null;
        });
        displayEntry.connect('changed', () => {
            saveButton.sensitive = displayEntry.text.trim() !== '';
        });

        cancelButton.connect('clicked', () => dialog.close());
        saveButton.connect('clicked', () => {
            const displayCommand = displayEntry.text.trim();
            if (!displayCommand) {
                resultRow.title = _('Command required');
                resultRow.subtitle = _('Enter a command that generates the panel output.');
                resultRow.add_css_class('error');
                return;
            }

            command.displayCommand = displayCommand;
            command.clickCommand = clickEntry.text.trim();
            command.position = POSITION_VALUES[positionRow.selected];
            command.intervalSeconds = Math.round(intervalRow.value);
            command.timeoutSeconds = Math.round(timeoutRow.value);
            command.enabled = enabledRow.active;
            command.hideIfEmpty = hideEmptyRow.active;

            const commands = [...this._commands];
            const existingIndex = commands.findIndex(item => item.id === command.id);
            if (existingIndex >= 0)
                commands[existingIndex] = command;
            else if (insertAfterIndex !== null)
                commands.splice(insertAfterIndex + 1, 0, command);
            else
                commands.push(command);

            this._saveCommands(commands);
            dialog.close();
        });

        dialog.connect('close-request', () => {
            dialogClosed = true;
            testHandle?.cancel();
            return false;
        });
        dialog.present();
    }

    _moveCommand(index, offset) {
        const destination = index + offset;
        if (destination < 0 || destination >= this._commands.length)
            return;

        const commands = [...this._commands];
        [commands[index], commands[destination]] = [commands[destination], commands[index]];
        this._saveCommands(commands);
    }

    _duplicateCommand(index) {
        const copy = {
            ...this._commands[index],
            id: GLib.uuid_string_random(),
            enabled: false,
        };
        this._openEditor(copy, true, index);
    }

    _confirmRemove(index) {
        const command = this._commands[index];
        const dialog = new Adw.MessageDialog({
            transient_for: this._window,
            modal: true,
            heading: _('Remove command?'),
            body: _('This command will be removed from the panel.'),
        });
        dialog.add_response('cancel', _('Cancel'));
        dialog.add_response('remove', _('Remove'));
        dialog.set_response_appearance('remove', Adw.ResponseAppearance.DESTRUCTIVE);
        dialog.set_default_response('cancel');
        dialog.set_close_response('cancel');
        dialog.connect('response', (_dialog, response) => {
            if (response === 'remove')
                this._saveCommands(this._commands.filter(item => item.id !== command.id));
            dialog.close();
        });
        dialog.present();
    }

    _commandTitle(command) {
        const firstLine = command.split(/\r?\n/, 1)[0].trim();
        const title = firstLine.length > 64 ? `${firstLine.slice(0, 61)}...` : firstLine;
        return escapeMarkup(title);
    }

    _commandSubtitle(command) {
        const position = this._positionLabels[POSITION_VALUES.indexOf(command.position)];
        const action = command.clickCommand ? _('click action configured') : _('no click action');
        const status = this._statuses[command.id] ?? {};
        const parts = [
            `${position} · ${_('every %d seconds').format(command.intervalSeconds)} · ${action}`,
        ];
        if (status.lastSuccess)
            parts.push(_('Last update %s').format(new Date(status.lastSuccess).toLocaleString()));
        if (status.lastError)
            parts.push(_('Error: %s').format(this._shortStatus(status.lastError)));
        if (status.lastClickError)
            parts.push(_('Click error: %s').format(this._shortStatus(status.lastClickError)));
        return escapeMarkup(parts.join(' · '));
    }

    _shortStatus(message) {
        const text = message.replace(/[\r\n]+/g, ' ');
        const shortText = text.length > 120 ? `${text.slice(0, 117)}...` : text;
        return escapeMarkup(shortText);
    }

    _updateRowSubtitles() {
        for (const command of this._commands) {
            const row = this._rows.get(command.id);
            if (row)
                row.subtitle = this._commandSubtitle(command);
        }
    }

    _iconButton(iconName, tooltip) {
        const button = new Gtk.Button({
            valign: Gtk.Align.CENTER,
            tooltip_text: tooltip,
        });
        button.set_icon_name(iconName);
        button.add_css_class('flat');
        return button;
    }
}
