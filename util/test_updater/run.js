/* eslint-disable */
// Tests if the built binary starts on an S5 and can update itself. If it can't, the robots that install it
// can only be repaired via SSH.
//
// Requires Docker with support for ARM binaries, which is part of Docker Desktop

const fs = require("fs");
const path = require("path");
const {spawnSync} = require("child_process");

const repository = path.resolve(__dirname, "../..");

["build/armv7/valetudo", "build/armv7/valetudo.upx", "build/valetudo_release_manifest.json"].forEach(file => {
    if (!fs.existsSync(path.join(repository, file))) {
        console.error(`Missing ${file}. Run "npm run build_armv7 --workspace=backend", "npm run upx" and "npm run build_release_manifest" first`);
        process.exit(1);
    }
});

const {status, error} = spawnSync("docker", [
    "run", "--rm",
    "--memory", "1g",
    "--network", "none",
    "--add-host", "api.github.com:127.0.0.1",
    "--volume", `${repository}:/repo:ro`,
    "node:22",
    "node", "/repo/util/test_updater/test.js"
], {stdio: "inherit"});

if (error) {
    console.error(`Failed to start Docker: ${error.message}`);
}

process.exit(status ?? 1);
