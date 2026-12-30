const packageJson = require("../package.json");

// Releases are numbered by the release workflow, e.g. 2026.12.0-s5.3. Everything else is a local build
module.exports = process.env.VALETUDO_RELEASE_VERSION || `${packageJson.version}-s5.dev`;
