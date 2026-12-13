/**
 * npm run docs — generates README.md from the artifacts already maintained:
 *
 *   - the source header JSDoc      → Overview
 *   - the contract literal         → Props table, with the inline per-prop
 *                                    comments as descriptions
 *   - exported interfaces          → the shapes the props table names
 *   - contract.json / verify.json  → types, defaults, events, api, the badge
 *   - package.json                 → name, description, install line
 *
 * Run after `npm run build` (it consumes contract.json / verify.json).
 */

const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/** The header JSDoc of src/index.ts, de-starred */
const extractOverview = function (source) {
    const m = source.match(/^\/\*\*([\s\S]*?)\*\//);
    if (!m) {
        return '';
    }
    return m[1]
        .split('\n')
        .map((line) => line.replace(/^\s*\* ?/, ''))
        .join('\n')
        .trim();
};

/** Inline comments from the contract literal: key: default, // comment */
const extractPropComments = function (source) {
    const comments = {};
    const block = source.match(/component\([\s\S]*?\}, \(props/);
    if (!block) {
        return comments;
    }
    for (const line of block[0].split('\n')) {
        const m = line.match(/^\s{4}([a-z][a-z0-9]*):.*?\/\/\s*(.*)$/);
        if (m) {
            // The comments land in table cells: a bare pipe would split the row
            comments[m[1]] = m[2].trim().replace(/\|/g, '\\|');
        }
    }
    return comments;
};

/**
 * Exported interfaces, field by field with their JSDoc: the shapes a prop
 * table names only by type (`columns: Column[]`) would otherwise reach the
 * README as a bare name.
 */
const extractInterfaces = function (source) {
    const out = {};
    const re = /^export interface (\w+) \{\n([\s\S]*?)^\}/gm;
    let m;
    while ((m = re.exec(source))) {
        const fields = [];
        let doc = [];
        let inDoc = false;
        for (const line of m[2].split('\n')) {
            const t = line.trim();
            if (t.startsWith('/**')) {
                inDoc = true;
                doc = [];
            }
            if (inDoc) {
                doc.push(t.replace(/^\/\*\*\s?|\*\/$|^\*\s?/g, '').trim());
                if (t.endsWith('*/')) {
                    inDoc = false;
                }
                continue;
            }
            const f = line.match(/^\s{4}(\w+)(\?)?:\s*(.+?);\s*$/);
            if (f) {
                fields.push({ name: f[1], optional: !!f[2], type: f[3], doc: doc.filter(Boolean).join(' ') });
                doc = [];
            }
        }
        out[m[1]] = fields;
    }
    return out;
};

// a table cell: a bare pipe splits the row; in prose a bare < opens an HTML tag
const cell = (s) => s.replace(/\|/g, '\\|');
const prose = (s) => cell(s).replace(/</g, '&lt;');

const typeName = {
    string: 'string',
    number: 'number',
    boolean: 'boolean',
    array: 'array',
    object: 'object',
    function: 'function',
    any: 'any',
};

const renderDefault = function (v) {
    if (v === undefined || v === null) {
        return '—';
    }
    if (Array.isArray(v)) {
        return v.length ? '`' + JSON.stringify(v) + '`' : '`[]`';
    }
    if (v === '') {
        return "`''`";
    }
    return '`' + JSON.stringify(v) + '`';
};

const generate = function (name) {
    const base = root;
    const pkgPath = path.join(base, 'package.json');
    const contractPath = path.join(base, 'contract.json');
    const sourcePath = path.join(base, 'src', 'index.ts');
    if (!fs.existsSync(pkgPath) || !fs.existsSync(contractPath) || !fs.existsSync(sourcePath)) {
        return false;
    }
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    const schema = JSON.parse(fs.readFileSync(contractPath, 'utf8'));
    const verifyPath = path.join(base, 'verify.json');
    const report = fs.existsSync(verifyPath) ? JSON.parse(fs.readFileSync(verifyPath, 'utf8')) : null;
    // A Windows checkout carries CRLF: the line patterns below expect LF
    const source = fs.readFileSync(sourcePath, 'utf8').replace(/\r\n/g, '\n');
    const overview = extractOverview(source);
    const comments = extractPropComments(source);
    const N = cap(name);

    const deps = Object.keys(pkg.dependencies || {});
    const lines = [];

    lines.push('# `<' + N + ' />` — ' + pkg.name);
    lines.push('');
    lines.push(pkg.description || '');
    lines.push('');
    if (report) {
        lines.push(
            (report.pass ? '**✓ verified**' : '**✗ verify failing**') +
                ' — ' +
                report.checks.length +
                ' contract checks · framework-agnostic · zero dependencies' +
                (deps.length ? ' beyond ' + deps.map((d) => '`' + d + '`').join(', ') : '')
        );
        lines.push('');
    }

    lines.push('## Overview');
    lines.push('');
    lines.push(overview || '_See the source header._');
    lines.push('');

    lines.push('## Install');
    lines.push('');
    // `lemonadejs@latest` is still v5: name the core's major explicitly,
    // or npm pairs this v6 block with v5 and the peer range fails.
    const coreRange = (pkg.peerDependencies || {}).lemonadejs;
    const coreMajor = coreRange && (coreRange.match(/\d+/) || [])[0];
    // A block published to a dist-tag other than `latest` (publishConfig.tag:
    // next) must be installed by it: a bare name installs `latest`, which for
    // blocks that shipped in v5 is still v5.
    const tag = (pkg.publishConfig || {}).tag;
    const spec = tag && tag !== 'latest' ? pkg.name + '@' + tag : pkg.name;
    lines.push('```bash');
    lines.push('npm install ' + (coreMajor ? 'lemonadejs@' + coreMajor + ' ' : '') + spec);
    lines.push('```');
    if (pkg.exports && pkg.exports['./react']) {
        lines.push('');
        lines.push('In React, `' + pkg.name + '/react` carries the core inside it: `npm install ' + pkg.name + '` is enough.');
    }
    lines.push('');
    lines.push('```js');
    lines.push("import " + N + " from '" + pkg.name + "';");
    lines.push("import '" + pkg.name + "/style.css';");
    deps.forEach((d) => lines.push("import '" + d + "/style.css'; // composed primitive"));
    lines.push('```');
    lines.push('');

    lines.push('## Usage');
    lines.push('');
    lines.push('```js');
    lines.push("import { html, mount } from 'lemonadejs';");
    lines.push('');
    lines.push('const App = () => html`<div>');
    lines.push('    <${' + N + '} />');
    lines.push('</div>`;');
    lines.push('');
    lines.push("mount(App, document.getElementById('root'));");
    lines.push('```');
    lines.push('');
    lines.push('Three deployment forms, one component:');
    lines.push('');
    lines.push('```js');
    lines.push('html`<${' + N + '} />`                       // by value (no registration)');
    lines.push('setComponents({ ' + N + ' });               // then <' + N + ' /> by name anywhere');
    lines.push('createWebComponent(' + N + ');              // <lm-' + name + '> in plain HTML/any framework');
    lines.push('```');
    lines.push('');

    const propKeys = Object.keys(schema.props || {});
    if (schema.bind || propKeys.length) {
        lines.push('## Props');
        lines.push('');
        lines.push('Every declared prop arrives as a **live state** — pass a value for a snapshot or a');
        lines.push('state for a two-way live wire. Attribute strings are coerced to the declared type.');
        lines.push('');
        lines.push('| Prop | Type | Default | Description |');
        lines.push('|---|---|---|---|');
        if (schema.bind) {
            lines.push(
                '| `bind` | ' +
                    (typeName[schema.bind.type] || schema.bind.type) +
                    ' | ' +
                    renderDefault(schema.bind.default) +
                    ' | Two-way bound value. `.set()` fires `onchange`; plain assignment is silent. ' +
                    (comments.bind || '') +
                    ' |'
            );
        }
        for (const key of propKeys) {
            const p = schema.props[key];
            lines.push(
                '| `' +
                    key +
                    '` | ' +
                    (typeName[p.type] || p.type) +
                    ' | ' +
                    renderDefault(p.default) +
                    ' | ' +
                    (comments[key] || '') +
                    ' |'
            );
        }
        lines.push('');

        // the shapes the table names (e.g. `Column[]`), spelled out
        const interfaces = extractInterfaces(source);
        const named = Object.values(comments).join(' ');
        for (const [iname, fields] of Object.entries(interfaces)) {
            if (!fields.length || !new RegExp('\\b' + iname + '\\b').test(named)) {
                continue;
            }
            lines.push('### `' + iname + '`');
            lines.push('');
            lines.push('| Field | Type | Description |');
            lines.push('|---|---|---|');
            for (const f of fields) {
                lines.push('| `' + f.name + '`' + (f.optional ? '' : ' (required)') + ' | `' + cell(f.type) + '` | ' + prose(f.doc) + ' |');
            }
            lines.push('');
        }
    }

    if ((schema.events || []).length) {
        lines.push('## Events');
        lines.push('');
        lines.push('All event names are lowercase (the platform convention — LJS-305 warns otherwise).');
        lines.push('');
        for (const event of schema.events) {
            lines.push('- `' + event + '`' + (comments[event] ? ' — ' + comments[event] : ''));
        }
        lines.push('');
    }

    if ((schema.api || []).length) {
        lines.push('## API (via `ref`)');
        lines.push('');
        lines.push('```js');
        lines.push("import { ref } from 'lemonadejs';");
        lines.push('const ' + name + ' = ref();');
        lines.push('html`<${' + N + '} ref="${' + name + '}" />`;');
        lines.push('// ' + schema.api.map((m) => name + '.current.' + m + '(...)').join('  ·  '));
        lines.push('```');
        lines.push('');
        for (const method of schema.api) {
            lines.push('- `' + method + '()`' + (comments[method] ? ' — ' + comments[method] : ''));
        }
        lines.push('');
    }

    lines.push('## Styling');
    lines.push('');
    lines.push('All classes follow the `lm-' + name + '-*` convention; visual variants are `data-*`');
    lines.push('attributes on the root. Override freely — there is no styling engine to fight.');
    lines.push('');
    lines.push('## Contract');
    lines.push('');
    lines.push('The machine-readable schema ships with the package:');
    lines.push('');
    lines.push('```js');
    lines.push("import contract from '" + pkg.name + "/contract.json';");
    lines.push('```');
    lines.push('');
    lines.push('`verify.json` carries the conformance proof produced by `verify(' + N + ')`.');
    lines.push('');

    lines.push('## Development');
    lines.push('');
    lines.push('```bash');
    lines.push('npm install');
    lines.push('npm run dev        # playground at http://localhost:3000/');
    lines.push('npm test           # vitest + jsdom');
    lines.push('npm run typecheck');
    lines.push('npm run build      # contract + verify gate, dist/, README');
    lines.push('```');
    lines.push('');
    lines.push('This README is generated by `npm run docs` from the source header, the');
    lines.push('contract literal and its inline comments: edit those, not this file.');
    lines.push('Report bugs at ' + ((pkg.bugs && pkg.bugs.url) || 'the issue tracker') + '.');
    lines.push('');
    lines.push('## License');
    lines.push('');
    lines.push(pkg.license + ' — see `LICENSE.md`.');
    lines.push('');

    fs.writeFileSync(path.join(base, 'README.md'), lines.join('\n'));
    return { name, description: pkg.description, checks: report ? report.checks.length : 0 };
};

const blockName = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).name.split('/').pop();
if (!generate(blockName)) {
    console.error('docs: package.json, contract.json or src/index.ts missing');
    process.exit(1);
}
console.log('README.md generated');
