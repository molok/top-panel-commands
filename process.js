// SPDX-License-Identifier: GPL-2.0-or-later

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

export function spawnShellCommand(command, timeoutSeconds) {
    const flags = Gio.SubprocessFlags.STDIN_PIPE |
        Gio.SubprocessFlags.STDOUT_PIPE |
        Gio.SubprocessFlags.STDERR_PIPE;
    const process = Gio.Subprocess.new(['bash', '-c', command], flags);
    const cancellable = new Gio.Cancellable();

    let timeoutSourceId = 0;
    let finished = false;
    let timedOut = false;
    let cancelled = false;

    const promise = new Promise((resolve, reject) => {
        process.communicate_utf8_async(null, cancellable, (subprocess, result) => {
            finished = true;
            if (timeoutSourceId) {
                GLib.Source.remove(timeoutSourceId);
                timeoutSourceId = 0;
            }

            try {
                const [, stdout, stderr] = subprocess.communicate_utf8_finish(result);
                resolve({
                    stdout: stdout ?? '',
                    stderr: stderr ?? '',
                    successful: subprocess.get_successful(),
                    exitStatus: subprocess.get_if_exited() ? subprocess.get_exit_status() : null,
                    timedOut,
                    cancelled,
                });
            } catch (error) {
                if (cancelled) {
                    resolve({stdout: '', stderr: '', successful: false, exitStatus: null, timedOut: false, cancelled: true});
                } else {
                    reject(error);
                }
            }
        });
    });

    timeoutSourceId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, timeoutSeconds, () => {
        timeoutSourceId = 0;
        if (!finished) {
            timedOut = true;
            process.force_exit();
        }
        return GLib.SOURCE_REMOVE;
    });

    return {
        promise,
        cancel() {
            if (finished)
                return;

            cancelled = true;
            process.force_exit();
            cancellable.cancel();
        },
    };
}
