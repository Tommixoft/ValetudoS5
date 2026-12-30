const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { afterEach, beforeEach, describe, it } = require("node:test");

const Configuration = require("../../lib/Configuration");
const DEFAULT_SETTINGS = require("../../lib/res/default_config.json");
const env = require("../../lib/res/env");

describe("Configuration", () => {
    let directory;
    let location;
    let previousLocation;

    beforeEach(() => {
        directory = fs.mkdtempSync(path.join(os.tmpdir(), "valetudo_configuration_test_"));
        location = path.join(directory, "valetudo_config.json");
        previousLocation = process.env[env.ConfigPath];
        process.env[env.ConfigPath] = location;
    });

    afterEach(() => {
        if (previousLocation === undefined) {
            delete process.env[env.ConfigPath];
        } else {
            process.env[env.ConfigPath] = previousLocation;
        }
        fs.rmSync(directory, {recursive: true});
    });

    // Anything that fails the validation resets everything, including the MQTT credentials, the password and the timers
    it("keeps the settings saved by a version that supported more robots", () => {
        const saved = structuredClone(DEFAULT_SETTINGS);
        saved._version = "2026.12.0-s5.1";
        saved.duststreaming = {enabled: false};
        saved.webserver.basicAuth = {enabled: true, username: "user", password: "secret"};
        saved.mqtt.enabled = true;
        saved.mqtt.connection.authentication.credentials = {enabled: true, username: "mqtt", password: "secret"};
        saved.mqtt.optionalExposedCapabilities = [
            "KeyLockCapability",
            "ObstacleAvoidanceControlCapability",
            "PetObstacleAvoidanceControlCapability",
            "CarpetModeControlCapability",
            "CarpetSensorModeControlCapability"
        ];
        saved.updater.updateProvider.type = "github_nightly";
        saved.timers = {
            "some-id": {
                id: "some-id",
                enabled: true,
                dow: [1],
                hour: 10,
                minute: 30,
                action: {type: "full_cleanup", params: {}},
                pre_actions: [{type: "water_usage_control", params: {value: "low"}}]
            }
        };
        fs.writeFileSync(location, JSON.stringify(saved));

        const configuration = new Configuration();

        assert.strictEqual(fs.existsSync(`${location}.backup`), false);
        for (const key of ["robot", "webserver", "mqtt", "timers", "updater", "ntpClient", "networkAdvertisement", "valetudo"]) {
            assert.deepStrictEqual(configuration.get(key), saved[key], key);
        }
        assert.strictEqual(configuration.get("duststreaming"), undefined);
    });
});
