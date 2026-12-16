// SPDX-License-Identifier: GPL-2.0-or-later

import GLib from 'gi://GLib';

export const POSITIONS = ['left', 'center', 'right'];

export function createCommand(overrides = {}) {
    return {
        id: GLib.uuid_string_random(),
        enabled: true,
        displayCommand: 'printf Top-panel-ready',
        clickCommand: '',
        intervalSeconds: 5,
        timeoutSeconds: 30,
        position: 'right',
        hideIfEmpty: false,
        ...overrides,
    };
}

export function parseCommands(json) {
    let config;
    try {
        config = JSON.parse(json);
    } catch (error) {
        throw new Error(`Invalid commands JSON: ${error.message}`);
    }

    if (!config || typeof config !== 'object' || !Array.isArray(config.commands))
        throw new Error('Commands setting must contain a "commands" array');

    const ids = new Set();
    return config.commands.map((command, index) => {
        if (!command || typeof command !== 'object' || Array.isArray(command))
            throw new Error(`Command ${index + 1} must be an object`);

        if (typeof command.id !== 'string' || command.id.trim() === '')
            throw new Error(`Command ${index + 1} is missing its id`);
        if (ids.has(command.id))
            throw new Error(`Command id "${command.id}" is not unique`);
        ids.add(command.id);

        if (typeof command.displayCommand !== 'string' || command.displayCommand.trim() === '')
            throw new Error(`Command ${index + 1} needs a display command`);
        if (command.clickCommand !== undefined && typeof command.clickCommand !== 'string')
            throw new Error(`Command ${index + 1} has an invalid click command`);
        if (command.enabled !== undefined && typeof command.enabled !== 'boolean')
            throw new Error(`Command ${index + 1} has an invalid enabled value`);
        if (command.hideIfEmpty !== undefined && typeof command.hideIfEmpty !== 'boolean')
            throw new Error(`Command ${index + 1} has an invalid hide-if-empty value`);

        const intervalSeconds = command.intervalSeconds ?? 5;
        if (!Number.isInteger(intervalSeconds) || intervalSeconds < 1 || intervalSeconds > 86400)
            throw new Error(`Command ${index + 1} interval must be between 1 and 86400 seconds`);

        const timeoutSeconds = command.timeoutSeconds ?? 30;
        if (!Number.isInteger(timeoutSeconds) || timeoutSeconds < 1 || timeoutSeconds > 600)
            throw new Error(`Command ${index + 1} timeout must be between 1 and 600 seconds`);

        const position = command.position ?? 'right';
        if (!POSITIONS.includes(position))
            throw new Error(`Command ${index + 1} has an invalid panel position`);

        return {
            id: command.id,
            enabled: command.enabled ?? true,
            displayCommand: command.displayCommand,
            clickCommand: command.clickCommand ?? '',
            intervalSeconds,
            timeoutSeconds,
            position,
            hideIfEmpty: command.hideIfEmpty ?? false,
        };
    });
}

export function serializeCommands(commands) {
    return JSON.stringify({commands}, null, 2);
}

export function parseRuntimeStatus(json) {
    try {
        const status = JSON.parse(json);
        return status && typeof status === 'object' && !Array.isArray(status) ? status : {};
    } catch {
        return {};
    }
}
