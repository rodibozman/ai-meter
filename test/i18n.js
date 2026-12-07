// Offline tests of tools/po.js, of the translation files in po/ and src/locale/
// and of gettext reading them: `gjs -m test/i18n.js` from the repo root.
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

import {fmt, GETTEXT_DOMAIN} from '../src/usage.js';
import {parsePo, moBytes, parseMo, moHeader} from '../tools/po.js';
import {assert, assertEqual, main} from './harness.js';

function readText(path) {
    const [, bytes] = Gio.File.new_for_path(path).load_contents(null);
    return new TextDecoder().decode(bytes);
}

// Every string literal passed to _() or N_() in src/.
function sourceMsgids() {
    const ids = new Set();
    const dir = Gio.File.new_for_path('src').enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null);
    for (let info = dir.next_file(null); info; info = dir.next_file(null)) {
        const name = info.get_name();
        if (!name.endsWith('.js'))
            continue;
        const text = readText(`src/${name}`);
        for (const m of text.matchAll(/\bN?_\((?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)")\)/g))
            ids.add((m[1] ?? m[2]).replace(/\\(.)/g, '$1'));
    }
    return ids;
}

// Things a translation must keep as they are: placeholders, commands, paths.
// A changed command or an added link in a language the reviewer cannot read
// is how a malicious translation would mislead users.
function keptParts(s) {
    return [
        ...[...s.matchAll(/\{\w+\}/g)].map(m => m[0]).sort(),
        ...[...s.matchAll(/`[^`]*`/g)].map(m => m[0]).sort(),
        ...[...s.matchAll(/~\/\S+/g)].map(m => m[0].replace(/[.,;]$/, '')).sort(),
    ];
}

function listDir(path) {
    const names = [];
    const dir = Gio.File.new_for_path(path).enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null);
    for (let info = dir.next_file(null); info; info = dir.next_file(null))
        names.push(info.get_name());
    return names.sort();
}

// What test/gettext-child.js prints when run with these LANGUAGE and LC_ALL.
function inLanguage(language, lcAll) {
    let env = GLib.get_environ();
    env = GLib.environ_setenv(env, 'LANGUAGE', language, true);
    env = GLib.environ_setenv(env, 'LC_ALL', lcAll, true);
    const [, out, err, status] = GLib.spawn_sync(null, ['gjs', '-m', 'test/gettext-child.js'], env, GLib.SpawnFlags.SEARCH_PATH, null);
    if (status !== 0)
        throw new Error(`test/gettext-child.js failed: ${new TextDecoder().decode(err)}`);
    return JSON.parse(new TextDecoder().decode(out));
}

main(() => {
    // fmt
    assert(fmt('{a} and {b}', {a: 1, b: 'x'}) === '1 and x', 'placeholders replaced');
    assert(fmt('{a}{a}', {a: 2}) === '22', 'a placeholder used twice');
    assert(fmt('{missing} {a}', {a: 0}) === '{missing} 0', 'unknown placeholder kept, 0 shown');
    assert(fmt('{toString}', {}) === '{toString}', 'inherited properties are not values');

    // parsePo
    const po = parsePo([
        '# A comment',
        'msgid ""',
        'msgstr ""',
        '"Language: fr\\n"',
        '',
        '#: src/indicator.js',
        'msgid "Refresh"',
        'msgstr "Actualiser"',
        '',
        'msgid ""',
        '"Two "',
        '"lines"',
        'msgstr "Deux "',
        '"lignes"',
        'msgid "Escapes"',
        'msgstr "Say \\"hi\\"\\n\\\\ \\tok"',
        '',
        '#, fuzzy',
        'msgid "Fuzzy"',
        'msgstr "Flou"',
        '',
        'msgid "Empty"',
        'msgstr ""',
        '',
        'msgctxt "menu"',
        'msgid "Open"',
        'msgstr "Ouvrir"',
        '',
        'msgid "One file"',
        'msgid_plural "{n} files"',
        'msgstr[0] "Un fichier"',
        'msgstr[1] "{n} fichiers"',
        '',
        'garbage line',
        'msgid "Last"',
        'msgstr "Dernier"',
    ].join('\n'));
    assertEqual([...po.entries()], [
        ['Refresh', 'Actualiser'],
        ['Two lines', 'Deux lignes'],
        ['Escapes', 'Say "hi"\n\\ \tok'],
        ['Last', 'Dernier'],
    ], 'header, fuzzy, empty, context and plural entries skipped');
    assert(parsePo('').size === 0, 'empty file');
    assert(parsePo('msgid "a"\r\nmsgstr "b"\r\n').get('a') === 'b', 'CRLF line ends');

    // moBytes and parseMo: a round trip, header first, msgids in byte order.
    const mo = moBytes(po, moHeader('fr'));
    const back = parseMo(mo);
    assertEqual([...back.keys()], ['', 'Escapes', 'Last', 'Refresh', 'Two lines'], 'header and msgids sorted');
    assert(back.get('') === 'Content-Type: text/plain; charset=UTF-8\nLanguage: fr\n', 'header says UTF-8 and the language');
    assertEqual([...back.entries()].slice(1).sort(), [...po.entries()].sort(), 'translations kept');
    assertEqual([...parseMo(moBytes(new Map([['b', 'β'], ['é', 'e'], ['a', 'α'], ['z', 'ζ']]), '')).keys()], ['', 'a', 'b', 'z', 'é'], 'non-ASCII msgid sorted by its bytes');
    const again = moBytes(po, moHeader('fr'));
    assert(again.length === mo.length && again.every((b, i) => b === mo[i]), 'same input, same bytes');
    assert(parseMo(moBytes(new Map(), '')).size === 1, 'empty catalog has only the header');

    // The gettext domain: the one GNOME Shell binds is the one usage.js asks.
    const metadata = JSON.parse(readText('src/metadata.json'));
    assert(metadata['gettext-domain'] === GETTEXT_DOMAIN, `metadata.json gettext-domain is ${GETTEXT_DOMAIN}`);

    // The translation files: the template lists every string of src/, each
    // language translates all of them and keeps what must not change, and
    // src/locale/ holds exactly what `make locale` builds from po/.
    const ids = sourceMsgids();
    assert(ids.size > 50, `${ids.size} strings found in src/`);
    const pot = parsePo(readText('po/ai-meter.pot').replace(/^msgstr ""$/gm, 'msgstr "-"'));
    assertEqual([...pot.keys()].sort(), [...ids].sort(), 'po/ai-meter.pot lists exactly the strings of src/');
    const codes = listDir('po').filter(name => name.endsWith('.po')).map(name => name.slice(0, -3));
    assert(codes.length === 13, `${codes.length} languages in po/`);
    assertEqual(listDir('src/locale'), codes, 'src/locale/ has one directory per .po, nothing else');
    for (const code of codes) {
        assertEqual(listDir(`src/locale/${code}`), ['LC_MESSAGES'], `${code}: only LC_MESSAGES`);
        assertEqual(listDir(`src/locale/${code}/LC_MESSAGES`), [`${GETTEXT_DOMAIN}.mo`], `${code}: only ${GETTEXT_DOMAIN}.mo`);
        const catalog = parsePo(readText(`po/${code}.po`));
        const [, built] = Gio.File.new_for_path(`src/locale/${code}/LC_MESSAGES/${GETTEXT_DOMAIN}.mo`).load_contents(null);
        const expected = moBytes(catalog, moHeader(code));
        assert(built.length === expected.length && built.every((b, i) => b === expected[i]), `${code}: its .mo is up to date with po/${code}.po (run make locale)`);
        assertEqual([...ids].filter(id => !catalog.has(id)), [], `${code}: every string translated`);
        assertEqual([...catalog.keys()].filter(id => !ids.has(id)), [], `${code}: no unused string`);
        for (const [id, str] of catalog) {
            assertEqual(keptParts(str), keptParts(id), `${code}: "${id}" keeps its placeholders, commands and paths`);
            for (const s of ['<', '>', '&', '://', 'http'])
                assert(id.includes(s) || !str.includes(s), `${code}: "${id}" adds no "${s}"`);
        }
    }

    // GLib's gettext reading src/locale/ in a process of its own, as in the
    // Shell. Needs the en_US.UTF-8 locale: with LC_ALL=C gettext ignores
    // LANGUAGE.
    const french = inLanguage('fr', 'en_US.UTF-8');
    if (!french.utf8) {
        print('skip: no en_US.UTF-8 locale on this machine, gettext not exercised');
        return;
    }
    assertEqual(french, {utf8: true, duration: '2 h 05', scoped: 'Hebdomadaire, Fable', fixed: 'Fenêtre de 5 heures', day: 'mer. 06:00'}, 'French through gettext');
    assertEqual(inLanguage('de:it', 'en_US.UTF-8').fixed, 'Finestra di 5 ore', 'first language with a translation');
    assertEqual(inLanguage('pt_BR', 'en_US.UTF-8').fixed, 'Janela de 5 horas', 'Brazilian Portuguese, a translation with a region');
    assertEqual(inLanguage('de', 'en_US.UTF-8'), {utf8: true, duration: '2h 05m', scoped: 'Weekly, Fable', fixed: '5-hour window', day: 'Wed 06:00'}, 'no translation: English');
});
