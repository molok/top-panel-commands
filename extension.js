// SPDX-License-Identifier: GPL-2.0-or-later

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension, gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';

import {parseCommands, parseRuntimeStatus} from './config.js';
import {spawnShellCommand} from './process.js';

const PANEL_POSITIONS = ['left', 'center', 'right'];
const OUTPUT_MARKER = /<executor\.(css|markup)\.([A-Za-z0-9_-]+)>/g;

export default class TopPanelCommands extends Extension {
    enable() {
        this._stopped = false;
        this._settings = this.getSettings();
        this._states = new Map();
        this._containers = [];
        this._statuses = parseRuntimeStatus(this._settings.get_string('runtime-status'));

        this._commandsChangedId = this._settings.connect('changed::commands', () => {
            this._reloadCommands();
        });

        this._theme = St.ThemeContext.get_for_stage(global.stage).get_theme();
        this._stylesheets = [];
        const extensionStylesheet = this.dir.get_child('stylesheet.css');
        const customStylesheet = Gio.File.new_for_path(
            GLib.build_filenamev([GLib.get_user_config_dir(), this.uuid, 'custom.css'])
        );
        const stylesheets = [extensionStylesheet];
        if (customStylesheet.query_exists(null))
            stylesheets.push(customStylesheet);

        for (const stylesheet of stylesheets) {
            try {
                this._theme.load_stylesheet(stylesheet);
                this._stylesheets.push(stylesheet);
            } catch (error) {
                console.error(`${this.uuid}: unable to load stylesheet: ${error.message}`);
            }
        }

        this._reloadCommands();
    }

    disable() {
        this._stopped = true;
        this._disposeStates();
        this._removeContainers();

        if (this._settings && this._commandsChangedId)
            this._settings.disconnect(this._commandsChangedId);

        for (const stylesheet of this._stylesheets ?? []) {
            try {
                this._theme?.unload_stylesheet(stylesheet);
            } catch (error) {
                console.error(`${this.uuid}: unable to unload stylesheet: ${error.message}`);
            }
        }
        this._stylesheets = [];
        this._theme = null;

        this._settings = null;
    }

    _reloadCommands() {
        this._disposeStates();
        this._removeContainers();

        let commands;
        try {
            commands = parseCommands(this._settings.get_string('commands'));
        } catch (error) {
            console.error(`${this.uuid}: invalid commands setting: ${error.message}`);
            return;
        }

        const commandIds = new Set(commands.map(command => command.id));
        const retainedStatuses = {};
        for (const [id, status] of Object.entries(this._statuses)) {
            if (commandIds.has(id))
                retainedStatuses[id] = status;
        }
        if (Object.keys(retainedStatuses).length !== Object.keys(this._statuses).length) {
            this._statuses = retainedStatuses;
            this._settings.set_string('runtime-status', JSON.stringify(this._statuses));
        }

        const enabledCommands = commands.filter(command => command.enabled);
        for (const position of PANEL_POSITIONS) {
            const positionCommands = enabledCommands.filter(command => command.position === position);
            if (positionCommands.length === 0)
                continue;

            const container = new St.BoxLayout({
                style_class: 'top-panel-commands-section',
                y_expand: true,
            });
            const panelBox = Main.panel[`_${position}Box`];

            if (position === 'right')
                panelBox.insert_child_at_index(container, 0);
            else
                panelBox.add_child(container);

            this._containers.push(container);

            for (const command of positionCommands) {
                const state = this._createState(command);
                this._states.set(command.id, state);
                container.add_child(state.actor);
                this._runDisplayCommand(state);
            }
        }
    }

    _createState(command) {
        const label = new St.Label({
            text: '...',
            y_expand: true,
            y_align: 2,
        });
        const clickable = command.clickCommand.trim() !== '';
        const actor = new St.Button({
            style_class: `panel-button top-panel-command${clickable ? ' top-panel-command-clickable' : ''}`,
            reactive: clickable,
            can_focus: clickable,
            track_hover: clickable,
            accessible_name: clickable ? _('Run the configured click action') : '',
            child: label,
        });

        if (command.hideIfEmpty)
            actor.hide();

        const state = {
            command,
            actor,
            label,
            displayHandle: null,
            clickHandle: null,
            displayTimerId: 0,
            clickSignalId: 0,
            dynamicClasses: [],
            hasOutput: false,
            outputEmpty: false,
        };

        if (clickable) {
            state.clickSignalId = actor.connect('clicked', () => {
                this._runClickCommand(state);
            });
        }

        const status = this._statuses[command.id];
        if (status?.lastError)
            actor.add_style_class_name('top-panel-command-error');

        return state;
    }

    _runDisplayCommand(state) {
        if (!this._isCurrent(state) || state.displayHandle)
            return;

        let handle;
        try {
            handle = spawnShellCommand(state.command.displayCommand, state.command.timeoutSeconds);
        } catch (error) {
            this._handleDisplayFailure(state, error.message);
            this._scheduleDisplayCommand(state);
            return;
        }

        state.displayHandle = handle;
        handle.promise.then(result => {
            if (!this._isCurrent(state))
                return;

            state.displayHandle = null;
            if (result.cancelled)
                return;

            if (result.successful && !result.timedOut) {
                state.actor.remove_style_class_name('top-panel-command-error');
                const output = result.stdout.replace(/\r?\n$/, '');
                this._renderOutput(state, output);
                this._recordStatus(state.command.id, {
                    lastSuccess: Date.now(),
                    lastError: '',
                });
            } else {
                const message = this._processError(result);
                this._handleDisplayFailure(state, message);
            }

            this._scheduleDisplayCommand(state);
        }).catch(error => {
            if (!this._isCurrent(state))
                return;

            state.displayHandle = null;
            this._handleDisplayFailure(state, error.message);
            this._scheduleDisplayCommand(state);
        });
    }

    _runClickCommand(state) {
        if (!this._isCurrent(state) || state.clickHandle || !state.command.clickCommand.trim())
            return;

        let handle;
        try {
            handle = spawnShellCommand(state.command.clickCommand, state.command.timeoutSeconds);
        } catch (error) {
            this._handleClickFailure(state, error.message);
            return;
        }

        state.clickHandle = handle;
        handle.promise.then(result => {
            if (!this._isCurrent(state))
                return;

            state.clickHandle = null;
            if (result.cancelled)
                return;

            if (result.successful && !result.timedOut) {
                state.actor.remove_style_class_name('top-panel-command-click-error');
                this._recordStatus(state.command.id, {
                    lastClick: Date.now(),
                    lastClickError: '',
                });
            } else {
                this._handleClickFailure(state, this._processError(result));
            }
        }).catch(error => {
            if (!this._isCurrent(state))
                return;

            state.clickHandle = null;
            this._handleClickFailure(state, error.message);
        });
    }

    _handleDisplayFailure(state, message) {
        if (!this._isCurrent(state))
            return;

        message = this._shortError(message);
        state.actor.add_style_class_name('top-panel-command-error');
        if (!state.hasOutput || state.outputEmpty) {
            state.label.set_text('!');
            state.actor.show();
        }

        this._recordStatus(state.command.id, {lastError: message});
        console.error(`${this.uuid}: display command failed (${state.command.id}): ${message}`);
    }

    _handleClickFailure(state, message) {
        if (!this._isCurrent(state))
            return;

        message = this._shortError(message);
        state.clickHandle = null;
        state.actor.add_style_class_name('top-panel-command-click-error');
        this._recordStatus(state.command.id, {
            lastClick: Date.now(),
            lastClickError: message,
        });
        console.error(`${this.uuid}: click command failed (${state.command.id}): ${message}`);
    }

    _renderOutput(state, output) {
        state.hasOutput = true;
        for (const styleClass of state.dynamicClasses)
            state.actor.remove_style_class_name(styleClass);
        state.dynamicClasses = [];

        let useMarkup = false;
        const displayText = output.replace(OUTPUT_MARKER, (_match, type, value) => {
            if (type === 'markup') {
                useMarkup = value === 'true';
            } else if (/^[A-Za-z_][A-Za-z0-9_-]*$/.test(value)) {
                state.dynamicClasses.push(value);
                state.actor.add_style_class_name(value);
            }
            return '';
        });
        state.outputEmpty = displayText.trim() === '';

        if (useMarkup) {
            try {
                state.label.get_clutter_text().set_markup(displayText);
            } catch (error) {
                console.error(`${this.uuid}: invalid Pango markup: ${error.message}`);
                state.label.set_text(displayText);
            }
        } else {
            state.label.set_text(displayText);
        }

        if (state.command.hideIfEmpty && state.outputEmpty)
            state.actor.hide();
        else
            state.actor.show();
    }

    _scheduleDisplayCommand(state) {
        if (!this._isCurrent(state) || state.displayTimerId)
            return;

        state.displayTimerId = GLib.timeout_add_seconds(
            GLib.PRIORITY_DEFAULT,
            state.command.intervalSeconds,
            () => {
                state.displayTimerId = 0;
                this._runDisplayCommand(state);
                return GLib.SOURCE_REMOVE;
            }
        );
    }

    _recordStatus(id, changes) {
        this._statuses[id] = {...(this._statuses[id] ?? {}), ...changes};
        this._settings.set_string('runtime-status', JSON.stringify(this._statuses));
    }

    _processError(result) {
        if (result.timedOut)
            return _('Command timed out');
        if (result.stderr.trim())
            return result.stderr.trim();
        if (result.exitStatus !== null)
            return _('Command exited with status %d').format(result.exitStatus);
        return _('Command did not complete successfully');
    }

    _shortError(message) {
        return message.length > 500 ? `${message.slice(0, 497)}...` : message;
    }

    _isCurrent(state) {
        return !this._stopped && this._states.get(state.command.id) === state;
    }

    _disposeStates() {
        if (!this._states)
            return;

        for (const state of this._states.values()) {
            if (state.displayTimerId)
                GLib.Source.remove(state.displayTimerId);
            state.displayTimerId = 0;
            state.displayHandle?.cancel();
            state.clickHandle?.cancel();
            if (state.clickSignalId)
                state.actor.disconnect(state.clickSignalId);
        }
        this._states.clear();
    }

    _removeContainers() {
        for (const container of this._containers ?? []) {
            const parent = container.get_parent();
            if (parent)
                parent.remove_child(container);
        }
        this._containers = [];
    }
}
