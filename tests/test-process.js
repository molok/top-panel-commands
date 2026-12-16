// SPDX-License-Identifier: GPL-2.0-or-later

import GLib from 'gi://GLib';

import {spawnShellCommand} from '../process.js';

function assert(condition, message) {
    if (!condition)
        throw new Error(message);
}

const success = await spawnShellCommand("printf 'line one\\nline two\\n'", 5).promise;
assert(success.successful, 'A successful command should be reported as successful');
assert(success.stdout === 'line one\nline two\n', 'Command output should preserve line breaks');

const failure = await spawnShellCommand("printf 'expected error' >&2; exit 7", 5).promise;
assert(!failure.successful, 'A non-zero exit should be reported as a failure');
assert(failure.exitStatus === 7, 'The subprocess exit status should be retained');
assert(failure.stderr === 'expected error', 'Standard error should be captured');

const timedOut = await spawnShellCommand('sleep 3', 1).promise;
assert(timedOut.timedOut, 'A command exceeding its timeout should be stopped');

const cancelledHandle = spawnShellCommand('sleep 3', 5);
GLib.timeout_add(GLib.PRIORITY_DEFAULT, 100, () => {
    cancelledHandle.cancel();
    return GLib.SOURCE_REMOVE;
});
const cancelled = await cancelledHandle.promise;
assert(cancelled.cancelled, 'A cancelled command should be marked as cancelled');

print('process tests passed');
