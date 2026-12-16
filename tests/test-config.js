// SPDX-License-Identifier: GPL-2.0-or-later

import {createCommand, parseCommands, parseRuntimeStatus, serializeCommands} from '../config.js';

function assert(condition, message) {
    if (!condition)
        throw new Error(message);
}

function assertThrows(callback, messagePart) {
    try {
        callback();
    } catch (error) {
        assert(error.message.includes(messagePart), `Unexpected error: ${error.message}`);
        return;
    }
    throw new Error(`Expected an error containing "${messagePart}"`);
}

const command = createCommand({displayCommand: 'printf test', clickCommand: 'notify-send test'});
assert(command.id.length > 0, 'New commands need a stable id');
assert(command.enabled, 'New commands should be enabled');

const serialized = serializeCommands([command]);
const parsed = parseCommands(serialized);
assert(parsed.length === 1, 'A serialized command should round-trip');
assert(parsed[0].id === command.id, 'The id should remain stable after serialization');
assert(parsed[0].clickCommand === 'notify-send test', 'The click action should round-trip');

assertThrows(() => parseCommands('{'), 'Invalid commands JSON');
assertThrows(() => parseCommands('{"items":[]}'), 'commands');
assertThrows(() => parseCommands(serializeCommands([{...command, intervalSeconds: 0}])), 'interval');
assertThrows(() => parseCommands(serializeCommands([command, command])), 'not unique');

assert(Object.keys(parseRuntimeStatus('not json')).length === 0, 'Invalid runtime status should be ignored');
assert(parseRuntimeStatus('{"one":{"lastSuccess":1}}').one.lastSuccess === 1, 'Runtime status should parse');

print('config tests passed');
