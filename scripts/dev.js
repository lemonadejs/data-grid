/**
 * npm run dev — the playground at http://localhost:3000/
 *
 * Bundles demo/demo.ts against the live source on every request and serves
 * demo/ (index.html, theme.css) plus src/style.css and deps.css (the
 * stylesheets of the @lemonadejs/* blocks it depends on).
 */

const esbuild = require('esbuild');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const www = path.join(root, '.dev');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

const main = async function () {
    fs.mkdirSync(www, { recursive: true });
    for (const f of ['index.html', 'theme.css']) {
        fs.copyFileSync(path.join(root, 'demo', f), path.join(www, f));
    }
    fs.copyFileSync(path.join(root, 'src', 'style.css'), path.join(www, 'style.css'));
    // the stylesheets of the blocks this one composes (and the demo uses), from node_modules
    const blocks = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).filter((d) => d.startsWith('@lemonadejs/'));
    const css = blocks.map((b) => path.join(root, 'node_modules', b, 'dist', 'style.css')).filter((f) => fs.existsSync(f));
    fs.writeFileSync(path.join(www, 'deps.css'), css.map((f) => fs.readFileSync(f, 'utf8')).join('\n'));

    const ctx = await esbuild.context({
        entryPoints: [path.join(root, 'demo', 'demo.ts')],
        bundle: true,
        format: 'iife',
        target: 'es2020',
        outfile: path.join(www, 'demo.js'),
        conditions: ['development'],
        alias: { [pkg.name]: path.join(root, 'src', 'index.ts') },
        define: { __DEV__: 'true' },
        sourcemap: true,
    });
    await ctx.watch();
    // keep the served stylesheet in step with the source
    fs.watchFile(path.join(root, 'src', 'style.css'), { interval: 300 }, () =>
        fs.copyFileSync(path.join(root, 'src', 'style.css'), path.join(www, 'style.css')));
    const server = await ctx.serve({ servedir: www, port: 3000 });
    console.log(pkg.name + ' playground: http://localhost:' + server.port + '/');
};

main().catch(function (e) {
    console.error(e);
    process.exit(1);
});
