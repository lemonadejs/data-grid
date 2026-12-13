/**
 * npm run build — contract, conformance proof, types and dist.
 *
 *   contract.json    the machine-readable schema, from contract(Charts)
 *   verify.json      the conformance proof, from verify(Charts) — THE GATE:
 *                    a failing check stops the build
 *   dist/index.d.ts  generated from the contract
 *   dist/index.mjs   ESM   ('lemonadejs' stays external: a peer dependency)
 *   dist/index.js    CJS
 *   dist/react.mjs   only when src/react.ts exists: the React adapter,
 *   dist/react.js    SELF-CONTAINED (the core bundled in, React external)
 *   dist/style.css   copied from src/
 *
 * The dists are built with __DEV__ = false: dev warnings are not shipped.
 */

const esbuild = require('esbuild');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { JSDOM } = require('jsdom');

const root = path.join(__dirname, '..');
const src = path.join(root, 'src');
const dist = path.join(root, 'dist');

const TS_TYPES = {
    string: 'string',
    number: 'number',
    boolean: 'boolean',
    array: 'unknown[]',
    object: 'Record<string, unknown>',
    function: '(...args: unknown[]) => unknown',
    any: 'unknown',
};

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/** The .d.ts is a projection of the contract — generated, never hand-written */
const generateDts = function (schema) {
    const n = cap(schema.name);
    const lines = [
        '/**',
        ' * GENERATED from contract.json by `npm run build` — do not edit.',
        ' */',
        "import type { Bindable, Component, State } from 'lemonadejs';",
        '',
    ];
    if (schema.api.length) {
        lines.push('export interface ' + n + 'Api {');
        for (const method of schema.api) {
            lines.push('    ' + method + ': (...args: unknown[]) => unknown;');
        }
        lines.push('}', '');
    }
    const ext = schema.bind ? ' extends Bindable<' + TS_TYPES[schema.bind.type] + '>' : '';
    lines.push('export interface ' + n + 'Props' + ext + ' {');
    for (const key of Object.keys(schema.props)) {
        const t = TS_TYPES[schema.props[key].type];
        // a function type in a union must be parenthesized (TS1385)
        // a prop like aria-label is not a bare identifier: quote it
        const prop = /^[A-Za-z_$][\w$]*$/.test(key) ? key : JSON.stringify(key);
        lines.push('    ' + prop + '?: State<' + t + '> | ' + (t.startsWith('(') ? '(' + t + ')' : t) + ';');
    }
    for (const event of schema.events) {
        if (event !== 'onchange' || !schema.bind) {
            lines.push('    ' + event + '?: (...args: unknown[]) => void;');
        }
    }
    if (schema.api.length) {
        lines.push('    ref?: ((api: ' + n + 'Api) => void) | { current: ' + n + 'Api | null };');
    }
    lines.push('}', '');
    lines.push('export declare const ' + n + ': Component<' + n + 'Props>;');
    lines.push('export default ' + n + ';');
    return lines.join('\n') + '\n';
};

/** contract() + verify() run in jsdom against the development core */
const contractAndVerify = async function () {
    const dom = new JSDOM('<!doctype html><body></body>', { url: 'https://localhost' });
    const w = dom.window;
    globalThis.window = w;
    for (const key of [
        'document', 'HTMLElement', 'Element', 'Node', 'Text', 'Event', 'CustomEvent',
        'KeyboardEvent', 'customElements', 'localStorage', 'navigator',
    ]) {
        try {
            globalThis[key] = w[key];
        } catch (e) {
            // navigator is read-only on some node versions — already compatible
        }
    }
    // jsdom has no 2d context: return null instead of logging "Not implemented"
    w.HTMLCanvasElement.prototype.getContext = () => null;

    const tmp = path.join(root, '.verify.tmp.mjs');
    await esbuild.build({
        stdin: {
            contents:
                "import C from './src/index.ts';\n" +
                "import { contract } from 'lemonadejs';\n" +
                "import { verify } from 'lemonadejs/test';\n" +
                'export const run = () => ({ schema: contract(C), report: verify(C) });\n',
            resolveDir: root,
            loader: 'ts',
        },
        bundle: true,
        format: 'esm',
        outfile: tmp,
        target: 'es2020',
        conditions: ['development'],
        define: { __DEV__: 'true' },
    });
    try {
        const mod = await import(pathToFileURL(tmp).href + '?v=' + Date.now());
        return mod.run();
    } finally {
        fs.unlinkSync(tmp);
    }
};

const main = async function () {
    fs.mkdirSync(dist, { recursive: true });

    const { schema, report } = await contractAndVerify();
    fs.writeFileSync(path.join(root, 'contract.json'), JSON.stringify(schema, null, 4) + '\n');
    fs.writeFileSync(path.join(root, 'verify.json'), JSON.stringify(report, null, 4) + '\n');
    fs.writeFileSync(path.join(dist, 'index.d.ts'), generateDts(schema));
    console.log((report.pass ? 'PASS' : 'FAIL') + '  ' + schema.name + '  (' + report.checks.length + ' checks)');
    if (!report.pass) {
        console.log(JSON.stringify(report.checks.filter((c) => !c.pass), null, 2));
        console.error('BUILD STOPPED: verify() must pass');
        process.exit(1);
    }

    const shared = {
        entryPoints: [path.join(src, 'index.ts')],
        bundle: true,
        target: 'es2020',
        external: ['lemonadejs', '@lemonadejs/*'],
        define: { __DEV__: 'false' },
    };
    await esbuild.build({ ...shared, format: 'esm', outfile: path.join(dist, 'index.mjs') });
    await esbuild.build({ ...shared, format: 'cjs', outfile: path.join(dist, 'index.js') });

    if (fs.existsSync(path.join(src, 'react.ts'))) {
        const N = schema.name.charAt(0).toUpperCase() + schema.name.slice(1);
        const standalone = {
            entryPoints: [path.join(src, 'react.ts')],
            bundle: true,
            target: 'es2020',
            external: ['react'],
            define: { __DEV__: 'false' },
        };
        await esbuild.build({ ...standalone, format: 'esm', outfile: path.join(dist, 'react.mjs') });
        await esbuild.build({ ...standalone, format: 'cjs', outfile: path.join(dist, 'react.js') });
        fs.writeFileSync(path.join(dist, 'react.d.ts'),
            "import type { ForwardRefExoticComponent, RefAttributes } from 'react';\n" +
            'export declare const ' + N + 'React: ForwardRefExoticComponent<Record<string, unknown> & RefAttributes<Record<string, (...args: unknown[]) => unknown>>>;\n' +
            'export default ' + N + 'React;\n');
    }

    fs.copyFileSync(path.join(src, 'style.css'), path.join(dist, 'style.css'));

    console.log('dist ready  (index.mjs ' + (fs.statSync(path.join(dist, 'index.mjs')).size / 1024).toFixed(1) + ' KB)');
};

main().catch(function (e) {
    console.error(e);
    process.exit(1);
});
