#!/usr/bin/env node
// Loads the built package the way a consumer would (via package.json "main")
// and exercises the parts that only break in compiled output, e.g. module interop.
// Run after `npm run build`.

const assert = require('assert');
const {spawnSync} = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const pkgRoot = path.join(__dirname, '..');
const pkg = require(path.join(pkgRoot, 'package.json'));
const repoPath = fs.mkdtempSync(path.join(os.tmpdir(), 'arma3sync-lib-smoke-'));
const publicURL = 'http://example.invalid/repo';

// Isolate from the repo's config/ directory; `config` reads these on first require.
process.env.NODE_CONFIG_DIR = repoPath;
process.env.SUPPRESS_NO_CONFIG_WARNING = '1';
process.env.NODE_CONFIG = JSON.stringify({
    'arma3sync-lib': {repoName: 'smoke', repoPath, publicURL},
});

async function main() {
    assert.ok(fs.existsSync(path.join(pkgRoot, pkg.types)), `types file ${pkg.types} missing`);

    // consumers typically read their own config before requiring us; that must not break loading
    require('config').get('arma3sync-lib.repoName');
    const lib = require(pkgRoot);
    for (const name of ['setFileHasher', 'setLogger', 'zsyncGenerationService', 'syncGenerationService', 'a3sDirectory', 'repoBuildService']) {
        assert.ok(lib[name], `export "${name}" missing`);
    }
    assert.ok(fs.existsSync(path.join(repoPath, '.a3s')), '.a3s directory was not created');

    const {zsyncmakeWithExecFile} = require(path.join(pkgRoot, 'dist/service/zsync/zsyncmake'));
    let call;
    await zsyncmakeWithExecFile('/@mod/file.pbo', (file, args, cb) => { call = {file, args}; cb(null, '', ''); });
    assert.deepStrictEqual(call, {
        file: 'zsyncmake',
        args: ['-Z', '-eu', `${publicURL}/@mod/file.pbo`, '-o', `${repoPath}/@mod/file.pbo.zsync`, `${repoPath}/@mod/file.pbo`],
    });

    fs.mkdirSync(path.join(repoPath, '@mod'));
    fs.writeFileSync(path.join(repoPath, '@mod', 'file.pbo'), 'content');
    const sync = await lib.syncGenerationService.generateSync();
    assert.ok(sync, 'generateSync returned nothing');

    for (const missing of ['repoPath', 'publicURL']) {
        const settings = {repoName: 'smoke', repoPath, publicURL};
        delete settings[missing];
        const child = spawnSync(process.execPath, ['-e', `require(${JSON.stringify(pkgRoot)})`], {
            env: {...process.env, NODE_CONFIG: JSON.stringify({'arma3sync-lib': settings})},
            encoding: 'utf8',
        });
        assert.notStrictEqual(child.status, 0, `loading without ${missing} should fail`);
        assert.match(child.stderr, new RegExp(`${missing} not configured`));
    }
}

main()
    .then(() => console.log('dist smoke test passed'))
    .catch(err => {
        console.error('dist smoke test failed:', err);
        process.exitCode = 1;
    })
    .finally(() => fs.rmSync(repoPath, {recursive: true, force: true}));
