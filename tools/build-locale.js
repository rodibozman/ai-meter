// Writes src/locale/<code>/LC_MESSAGES/<domain>.mo from po/<code>.po for each
// .po of po/, <domain> being the gettext-domain of src/metadata.json:
// `make locale` from the repo root, after any change in po/.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {parsePo, moBytes, moHeader} from './po.js';

const read = path => new TextDecoder().decode(Gio.File.new_for_path(path).load_contents(null)[1]);
const domain = JSON.parse(read('src/metadata.json'))['gettext-domain'];
const codes = [];
const po = Gio.File.new_for_path('po').enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null);
for (let info = po.next_file(null); info; info = po.next_file(null)) {
    if (info.get_name().endsWith('.po'))
        codes.push(info.get_name().slice(0, -3));
}
for (const code of codes.sort()) {
    const dir = `src/locale/${code}/LC_MESSAGES`;
    GLib.mkdir_with_parents(dir, 0o755);
    const path = `${dir}/${domain}.mo`;
    Gio.File.new_for_path(path).replace_contents(
        moBytes(parsePo(read(`po/${code}.po`)), moHeader(code)), null, false, Gio.FileCreateFlags.NONE, null);
    print(path);
}
