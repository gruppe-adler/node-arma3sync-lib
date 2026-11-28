// config >= 5 is ESM (its CommonJS entry is `require('./config.mjs')`). Jest's
// module loader can only require() ESM on Node 24.9+ with
// --experimental-vm-modules, and it can't be transpiled to CommonJS either
// (config's parser.js declares a top-level `require`). Test environments run
// outside Jest's sandbox, so load config here with Node's own require()
// (require(esm) works on every Node version in our engines range) and hand it
// to the tests; util/jest-config-shim.js re-exports it as the `config` module.
const {TestEnvironment} = require('jest-environment-node');

class ConfigTestEnvironment extends TestEnvironment {
    async setup() {
        await super.setup();
        this.global.__NODE_CONFIG_MODULE__ = require('config');
    }
}

module.exports = ConfigTestEnvironment;
