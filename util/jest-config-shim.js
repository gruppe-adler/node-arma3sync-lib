// Mapped to `config` via "moduleNameMapper" in jestconfig.json; tests only.
// See util/jest-environment.js for why config is loaded outside the sandbox.
module.exports = globalThis.__NODE_CONFIG_MODULE__;
