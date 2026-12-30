const assert = require("node:assert");
const express = require("express");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { afterEach, beforeEach, describe, it, mock } = require("node:test");
const { once } = require("events");
const { Readable, Writable } = require("stream");

const entities = require("../../../lib/entities");
const GithubValetudoUpdateProvider = require("../../../lib/updater/lib/update_provider/GithubValetudoUpdateProvider");
const LinuxTools = require("../../../lib/utils/LinuxTools");
const Logger = require("../../../lib/Logger");
const States = require("../../../lib/entities/core/updater");
const Steps = require("../../../lib/updater/lib/steps");
const Updater = require("../../../lib/updater/Updater");
const UpdaterRouter = require("../../../lib/webserver/UpdaterRouter");

const {StatusStateAttribute} = entities.state.attributes;
const ELF_MACHINE_ARM = 0x28;
const ELF_MACHINE_ARM64 = 0xb7;
const TEN_MINUTES = 10 * 60 * 1000;

function createBinary(machine) {
    const binary = Buffer.alloc(4096, 0xff);
    binary.writeUInt32BE(0x7f454c46, 0);
    binary.writeUInt16LE(machine, 18);

    return binary;
}

describe("Updater", () => {
    let config;
    let robotStatus;
    let updater;
    let onConfigUpdate;
    let freeSpace;
    let uploadDirectory;
    const originalArch = process.arch;

    beforeEach(() => {
        Logger.setLogLevel("error");
        uploadDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "valetudo-updater-test-"));
        freeSpace = 100 * 1024 * 1024;
        config = {
            embedded: true,
            updater: {enabled: true, updateProvider: {type: "github", implementationSpecificConfig: {}}}
        };
        robotStatus = StatusStateAttribute.VALUE.DOCKED;

        Object.defineProperty(process, "arch", {value: "arm"});
        mock.method(os, "tmpdir", () => uploadDirectory);
        mock.method(LinuxTools, "GET_DISK_SPACE_INFO", () => ({total: 500 * 1024 * 1024, free: freeSpace}));

        const state = new entities.state.RobotState({map: undefined});
        updater = new Updater({
            config: {
                get: key => config[key],
                onUpdate: listener => {
                    onConfigUpdate = listener;
                }
            },
            phoenixManager: undefined,
            robot: {
                state: state,
                pollState: async () => {
                    state.upsertFirstMatchingAttribute(new StatusStateAttribute({value: robotStatus}));
                }
            }
        });
    });

    afterEach(() => {
        updater.cleanupHandler();
        clearTimeout(updater.pendingCleanupTimeout);
        mock.timers.reset();
        mock.restoreAll();
        Object.defineProperty(process, "arch", {value: originalArch});
        fs.rmSync(uploadDirectory, {recursive: true});
        Logger.setLogLevel("info");
    });

    function upload(binary, size = binary.length) {
        return updater.upload(Readable.from([binary.subarray(0, 100), binary.subarray(100)]), size);
    }

    async function assertRejected(promise, message) {
        await assert.rejects(promise, message);

        assert.ok(updater.state instanceof States.ValetudoUpdaterIdleState);
        assert.strictEqual(updater.state.busy, false);
        assert.deepStrictEqual(fs.readdirSync(uploadDirectory), []);
    }

    for (const type of ["github", "github_nightly"]) {
        it(`uses the releases of this fork with a ${type} configuration`, () => {
            config.updater.updateProvider.type = type;
            onConfigUpdate("updater");

            assert.ok(updater.updateProvider instanceof GithubValetudoUpdateProvider);
            assert.match(GithubValetudoUpdateProvider.RELEASES_URL, /\/ValetudoS5\/releases\?/);
        });
    }

    it("accepts a binary for the architecture of the robot", async () => {
        const binary = createBinary(ELF_MACHINE_ARM);
        await upload(binary);

        assert.ok(updater.state instanceof States.ValetudoUpdaterApplyPendingState);
        assert.match(updater.state.version, /^upload-[\da-f]{12}$/);
        assert.deepStrictEqual(fs.readFileSync(updater.state.downloadPath), binary);
    });

    it("rejects a second upload while the first one is waiting to be applied", async () => {
        await upload(createBinary(ELF_MACHINE_ARM));
        const state = updater.state;

        await assert.rejects(upload(createBinary(ELF_MACHINE_ARM)), /idle or error/);
        assert.strictEqual(updater.state, state);
    });

    it("rejects a check while a binary is being uploaded", async () => {
        const unfinishedUpload = new Readable({
            read: () => {
                // Never provides any data
            }
        });
        const rejectedUpload = assertRejected(updater.upload(unfinishedUpload, 4096), /Error while receiving/);

        assert.throws(() => updater.triggerCheck(false), /idle or error/);
        assert.strictEqual(updater.state.busy, true);

        await new Promise(setImmediate);
        unfinishedUpload.destroy(new Error("aborted"));
        await rejectedUpload;
    });

    it("rejects a binary for a different architecture", async () => {
        await assertRejected(upload(createBinary(ELF_MACHINE_ARM64)), /not a Valetudo binary/);
    });

    it("rejects files that are not a binary", async () => {
        await assertRejected(upload(Buffer.from("PK not a binary at all")), /not a Valetudo binary/);
        await assertRejected(upload(Buffer.from("x")), /not a Valetudo binary/);
    });

    it("rejects incomplete uploads", async () => {
        const binary = createBinary(ELF_MACHINE_ARM);

        await assertRejected(upload(binary, binary.length + 1), /incomplete/);
    });

    it("rejects interrupted uploads", async () => {
        const interruptedUpload = new Readable({
            read: function() {
                this.destroy(new Error("aborted"));
            }
        });

        await assertRejected(updater.upload(interruptedUpload, 4096), /Error while receiving/);
    });

    it("cleans up after write errors", async () => {
        mock.method(fs, "createWriteStream", () => new Writable({
            write: (chunk, encoding, callback) => {
                callback(new Error("ENOSPC"));
            }
        }));

        await assertRejected(upload(createBinary(ELF_MACHINE_ARM)), /Error while receiving/);
    });

    it("discards the binary if it was not applied within ten minutes", async () => {
        mock.timers.enable({apis: ["setTimeout"]});
        await upload(createBinary(ELF_MACHINE_ARM));
        mock.timers.tick(TEN_MINUTES);

        assert.ok(updater.state instanceof States.ValetudoUpdaterIdleState);
        assert.deepStrictEqual(fs.readdirSync(uploadDirectory), []);
    });

    it("discards a binary that could not be applied and gives the next one the full ten minutes", async () => {
        mock.timers.enable({apis: ["setTimeout"]});
        mock.method(Steps.ValetudoUpdaterApplyStep.prototype, "execute", async () => {
            throw new Error("failed");
        });
        await upload(createBinary(ELF_MACHINE_ARM));
        updater.triggerApply();
        await new Promise(setImmediate);

        assert.ok(updater.state instanceof States.ValetudoUpdaterErrorState);
        assert.deepStrictEqual(fs.readdirSync(uploadDirectory), []);

        mock.timers.tick(TEN_MINUTES - 1);
        await upload(createBinary(ELF_MACHINE_ARM));
        mock.timers.tick(TEN_MINUTES - 1);
        assert.ok(updater.state instanceof States.ValetudoUpdaterApplyPendingState);
        assert.strictEqual(fs.readdirSync(uploadDirectory).length, 1);
    });

    it("can be uploaded to via HTTP", async () => {
        const app = express();
        app.use(express.json());
        app.use("/updater", new UpdaterRouter({config: undefined, updater: updater}).getRouter());
        const server = app.listen(0, "127.0.0.1");
        await once(server, "listening");

        const put = async (body) => {
            const response = await fetch(`http://127.0.0.1:${server.address().port}/updater/upload`, {
                method: "PUT",
                headers: {"Content-Type": "application/octet-stream"},
                body: body
            });

            return {status: response.status, body: await response.text()};
        };

        try {
            const rejected = await put(createBinary(ELF_MACHINE_ARM64));
            assert.strictEqual(rejected.status, 400);
            assert.match(JSON.parse(rejected.body), /not a Valetudo binary/);

            assert.strictEqual((await put(createBinary(ELF_MACHINE_ARM))).status, 200);
            assert.ok(updater.state instanceof States.ValetudoUpdaterApplyPendingState);
        } finally {
            server.closeAllConnections();
            server.close();
        }
    });

    // There is no validation in front of the router, so it has to handle everything
    it("can be controlled via HTTP", async () => {
        const commands = [];
        const settings = {updater: {enabled: true, updateProvider: {type: "github"}}};
        const app = express();
        app.use(express.json());
        app.use("/updater", new UpdaterRouter({
            config: {
                get: key => settings[key],
                set: (key, value) => {
                    settings[key] = value;
                }
            },
            updater: {
                triggerCheck: force => commands.push(`check ${force}`),
                triggerDownload: () => commands.push("download"),
                triggerApply: () => commands.push("apply")
            }
        }).getRouter());
        const server = app.listen(0, "127.0.0.1");
        await once(server, "listening");

        const put = async (location, body, contentType = "application/json") => {
            const response = await fetch(`http://127.0.0.1:${server.address().port}${location}`, {
                method: "PUT",
                headers: {"Content-Type": contentType},
                body: body
            });

            return response.status;
        };

        try {
            for (const action of ["check", "download", "apply"]) {
                assert.strictEqual(await put("/updater", JSON.stringify({action: action})), 200);
            }
            assert.strictEqual(await put("/updater", JSON.stringify({action: "check", force: true})), 200);
            assert.deepStrictEqual(commands.splice(0), ["check false", "download", "apply", "check true"]);

            for (const location of ["/updater", "/updater/config"]) {
                for (const body of ["{}", "[]", JSON.stringify({action: "unknown", updateProvider: "unknown"}), JSON.stringify({action: ["apply"], updateProvider: ["github"]}), JSON.stringify({action: {toString: 1}, updateProvider: {toString: 1}})]) {
                    assert.strictEqual(await put(location, body), 400, `${location} ${body}`);
                }
                assert.strictEqual(await put(location, undefined), 400);
                assert.strictEqual(await put(location, JSON.stringify({action: "apply", updateProvider: "github_nightly"}), "text/plain"), 400);
            }
            assert.deepStrictEqual(commands, []);
            assert.strictEqual(settings.updater.updateProvider.type, "github");

            assert.strictEqual(await put("/updater/config", JSON.stringify({updateProvider: "github_nightly"})), 200);
            assert.strictEqual(settings.updater.updateProvider.type, "github_nightly");
        } finally {
            server.closeAllConnections();
            server.close();
        }
    });

    for (const size of [NaN, 0, 65 * 1024 * 1024]) {
        it(`rejects uploads with a size of ${size}`, async () => {
            await assertRejected(upload(createBinary(ELF_MACHINE_ARM), size), /size of the uploaded file/);
        });
    }

    it("rejects uploads that do not fit", async () => {
        freeSpace = 25 * 1024 * 1024;

        await assertRejected(upload(createBinary(ELF_MACHINE_ARM), 30 * 1024 * 1024), /not enough free space/);
    });

    it("rejects uploads while the robot is not docked", async () => {
        robotStatus = StatusStateAttribute.VALUE.CLEANING;

        await assertRejected(upload(createBinary(ELF_MACHINE_ARM)), /while the robot is docked/);
    });

    it("rejects uploads if not embedded", async () => {
        config.embedded = false;

        await assertRejected(upload(createBinary(ELF_MACHINE_ARM)), /embedded mode/);
    });

    it("rejects uploads if the updater was disabled in the configuration", async () => {
        config.updater.enabled = false;
        onConfigUpdate("updater");

        await assert.rejects(upload(createBinary(ELF_MACHINE_ARM)));
        assert.ok(updater.state instanceof States.ValetudoUpdaterDisabledState);
    });
});
