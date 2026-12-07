// Run by test/i18n.js in a process of its own, with LANGUAGE and LC_ALL set:
// binds the extension's gettext domain to src/locale/ as GNOME Shell does,
// then prints what the formatting of src/usage.js gives, as JSON.
import GLib from 'gi://GLib';
import Gettext from 'gettext';

import {GETTEXT_DOMAIN, formatDuration, formatResetClock, limitName} from '../src/usage.js';

Gettext.bindtextdomain(GETTEXT_DOMAIN, GLib.build_filenamev([GLib.get_current_dir(), 'src', 'locale']));
const wednesday = GLib.DateTime.new_local(2026, 11, 4, 6, 0, 0).to_unix() * 1000;
print(JSON.stringify({
    utf8: GLib.get_charset()[0],
    duration: formatDuration((2 * 60 + 5) * 60000),
    scoped: limitName({name: 'Weekly, Fable', scope: 'Fable'}),
    fixed: limitName({name: '5-hour window', scope: null}),
    day: formatResetClock(wednesday, wednesday - 86400000),
}));
