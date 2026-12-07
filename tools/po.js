// Turns the gettext .po files of po/ into the .mo files GNOME's gettext reads
// from src/locale/, so that the package ships no translation source and
// needs no gettext tools to build. No GNOME Shell import, so `gjs -m` can
// run and test it.

function unquote(s) {
    const escapes = {n: '\n', t: '\t', '"': '"', '\\': '\\'};
    return s.slice(1, -1).replace(/\\(.)/g, (_all, c) => escapes[c] ?? c);
}

/**
 * The translations of a .po file, msgid -> msgstr. Skipped like gettext
 * does: the header, empty and fuzzy translations; and what this extension
 * never uses: contexts and plural forms.
 */
export function parsePo(text) {
    const map = new Map();
    let entry = {};
    let field = null;
    const flush = () => {
        const {msgid, msgstr, msgctxt, msgid_plural: plural, fuzzy} = entry;
        if (msgid && msgstr && msgctxt === undefined && plural === undefined && !fuzzy)
            map.set(msgid, msgstr);
        entry = {};
        field = null;
    };
    for (const raw of text.split('\n')) {
        const line = raw.trim();
        if (line === '') {
            flush();
        } else if (line.startsWith('#')) {
            if (field)
                flush();
            if (/^#,.*\bfuzzy\b/.test(line))
                entry.fuzzy = true;
        } else if (line.startsWith('"') && line.endsWith('"') && line.length > 1) {
            if (field)
                entry[field] += unquote(line);
        } else {
            const m = line.match(/^(msgctxt|msgid_plural|msgid|msgstr(?:\[\d+\])?)\s+(".*")$/);
            if (!m) {
                field = null;
                continue;
            }
            // A new entry without the blank line between the two.
            if ((m[1] === 'msgid' && field && field !== 'msgctxt') || (m[1] === 'msgctxt' && field))
                flush();
            field = m[1];
            entry[field] = unquote(m[2]);
        }
    }
    flush();
    return map;
}

const MO_MAGIC = 0x950412de;

/**
 * A GNU .mo file for `map` (msgid -> msgstr, as parsePo() returns), with
 * `header` as the translation of the empty msgid. Strings sorted by their
 * UTF-8 bytes, as gettext's binary search expects; no hash table, which
 * gettext does not need. Same input, same bytes.
 */
export function moBytes(map, header) {
    const encoder = new TextEncoder();
    const compare = (a, b) => {
        for (let i = 0; i < Math.min(a.length, b.length); i++) {
            if (a[i] !== b[i])
                return a[i] - b[i];
        }
        return a.length - b.length;
    };
    const entries = [['', header], ...map]
        .map(([id, str]) => [encoder.encode(id), encoder.encode(str)])
        .sort((a, b) => compare(a[0], b[0]));
    const n = entries.length;
    const idsTable = 28;
    const strsTable = idsTable + 8 * n;
    let offset = strsTable + 8 * n;
    const size = offset + entries.reduce((sum, [id, str]) => sum + id.length + str.length + 2, 0);
    const bytes = new Uint8Array(size);
    const view = new DataView(bytes.buffer);
    [MO_MAGIC, 0, n, idsTable, strsTable, 0, offset].forEach((v, i) => view.setUint32(4 * i, v, true));
    for (const column of [0, 1]) {
        entries.forEach((entry, i) => {
            const s = entry[column];
            view.setUint32((column ? strsTable : idsTable) + 8 * i, s.length, true);
            view.setUint32((column ? strsTable : idsTable) + 8 * i + 4, offset, true);
            bytes.set(s, offset);
            offset += s.length + 1;
        });
    }
    return bytes;
}

/** The entries of a .mo file, msgid -> msgstr, the header (empty msgid) included. */
export function parseMo(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (view.getUint32(0, true) !== MO_MAGIC)
        throw new Error('not a little-endian .mo file');
    const n = view.getUint32(8, true);
    const decoder = new TextDecoder();
    const string = (table, i) => {
        const length = view.getUint32(table + 8 * i, true);
        const offset = view.getUint32(table + 8 * i + 4, true);
        return decoder.decode(bytes.subarray(offset, offset + length));
    };
    const map = new Map();
    for (let i = 0; i < n; i++)
        map.set(string(view.getUint32(12, true), i), string(view.getUint32(16, true), i));
    return map;
}

/** The header of the .mo file of language `code`. */
export function moHeader(code) {
    return `Content-Type: text/plain; charset=UTF-8\nLanguage: ${code}\n`;
}
