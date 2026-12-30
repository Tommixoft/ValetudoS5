const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const { afterEach, beforeEach, describe, it, mock } = require("node:test");

const entities = require("../../../../../lib/entities");
const Logger = require("../../../../../lib/Logger");
const SavedMapsRobot = require("../../../../helpers/SavedMapsRobot");

const {FLAG, VALUE} = entities.state.attributes.StatusStateAttribute;

describe("RoborockSavedMapsCapability", () => {
    let robot;
    let savedMaps;

    beforeEach(() => {
        ["warn", "info"].forEach(level => mock.method(Logger, level, () => {}));
        mock.timers.enable({apis: ["Date"], now: new Date("2026-12-30T12:00:00Z")});

        robot = new SavedMapsRobot();
        savedMaps = robot.savedMaps;
    });

    afterEach(() => {
        robot.remove();
        mock.timers.reset();
        mock.restoreAll();
    });

    const save = async (name) => {
        await savedMaps.saveCurrentMap(name);
        mock.timers.tick(1000);

        return (await savedMaps.getSavedMaps()).at(-1);
    };

    const assertNothingRestored = () => {
        assert.strictEqual(robot.sendCommand.mock.callCount(), 0);
        assert.strictEqual(fs.existsSync(path.join(robot.firmwareDataPath, "user_map1")), false);
    };

    it("has no saved maps at first", async () => {
        assert.deepStrictEqual(await savedMaps.getSavedMaps(), []);
    });

    it("lists saved maps with the oldest one first", async () => {
        await save("  Open doors ");
        await save("Without the office");

        assert.deepStrictEqual((await savedMaps.getSavedMaps()).map(({name, timestamp}) => [name, timestamp.toISOString()]), [
            ["Open doors", "2026-12-30T12:00:00.000Z"],
            ["Without the office", "2026-12-30T12:00:01.000Z"]
        ]);
    });

    it("restores a saved map", async () => {
        const {id} = await save("Open doors");
        robot.setMap("bad");
        await save("Closed doors");

        await savedMaps.restoreSavedMap(id);

        assert.deepStrictEqual(robot.getMap(), ["map good", "data good"]);
        assert.deepStrictEqual(robot.sendCommand.mock.calls.map(call => call.arguments), [
            ["recover_map", [1], {interface: "cloud", timeout: 15000}]
        ]);
        assert.strictEqual(robot.fetchAndStoreSegmentNames.mock.callCount(), 1);
        assert.strictEqual(robot.pollMap.mock.callCount(), 1);
    });

    it("can restore the same map again", async () => {
        const {id} = await save("Open doors");

        for (const name of ["bad", "worse"]) {
            robot.setMap(name);
            await savedMaps.restoreSavedMap(id);

            assert.deepStrictEqual(robot.getMap(), ["map good", "data good"]);
        }
    });

    it("restores a map even if the segment names are not available", async () => {
        const {id} = await save("Open doors");
        robot.fetchAndStoreSegmentNames.mock.mockImplementation(async () => {
            throw new Error("Timeout");
        });

        await savedMaps.restoreSavedMap(id);

        assert.strictEqual(robot.pollMap.mock.callCount(), 1);
    });

    it("fails if the firmware does not restore the map", async () => {
        const {id} = await save("Open doors");

        robot.sendCommand.mock.mockImplementation(async () => ["unknown"]);
        await assert.rejects(savedMaps.restoreSavedMap(id), /Failed to restore the saved map "Open doors"/);

        robot.sendCommand.mock.mockImplementation(() => {
            throw new Error("Dummycloud not connected");
        });
        await assert.rejects(savedMaps.restoreSavedMap(id), /Dummycloud not connected/);

        assert.strictEqual(robot.pollMap.mock.callCount(), 0);
    });

    it("can be used again after a failure", async () => {
        const {id} = await save("Open doors");
        robot.sendCommand.mock.mockImplementationOnce(async () => {
            throw new Error("Timeout");
        });
        await assert.rejects(savedMaps.restoreSavedMap(id), /Timeout/);

        await savedMaps.restoreSavedMap(id);
    });

    it("does not restore damaged maps", async () => {
        const {id} = await save("Open doors");
        fs.writeFileSync(path.join(robot.savedMapsPath, id, "PersistData_1.data"), "");

        await assert.rejects(savedMaps.restoreSavedMap(id), /damaged/);
        assertNothingRestored();
    });

    it("only accepts the ids of saved maps", async () => {
        await save("Open doors");

        for (const id of ["unknown", "..", "../saved_maps", ".incomplete", ""]) {
            await assert.rejects(savedMaps.restoreSavedMap(id), /doesn't exist/);
            await assert.rejects(savedMaps.renameSavedMap(id, "Name"), /doesn't exist/);
            await assert.rejects(savedMaps.deleteSavedMap(id), /doesn't exist/);
        }

        assertNothingRestored();
        assert.strictEqual((await savedMaps.getSavedMaps()).length, 1);
    });

    [
        {name: "cleaning", prepare: () => robot.setStatus(VALUE.CLEANING), error: /has to be in the dock/},
        {name: "paused", prepare: () => robot.setStatus(VALUE.PAUSED), error: /has to be in the dock/},
        {name: "idle outside of the dock", prepare: () => robot.setStatus(VALUE.IDLE), error: /has to be in the dock/},
        {name: "docked during a cleanup", prepare: () => robot.setStatus(VALUE.DOCKED, FLAG.RESUMABLE), error: /hasn't finished/},
        {name: "recharging", prepare: () => robot.isRechargePending = true, error: /hasn't finished/},
        {name: "about to clean some segments again", prepare: () => robot.isCleanupPending = true, error: /hasn't finished/},
        {
            name: "docked for less than a minute",
            prepare: () => {
                robot.setStatus(VALUE.RETURNING);
                robot.setStatus(VALUE.DOCKED);
                mock.timers.tick(59 * 1000);
            },
            error: /might still be saving its map/
        },
        {
            name: "docked for a few seconds after a return without any updates",
            prepare: () => {
                robot.setStatus(VALUE.RETURNING);
                mock.timers.tick(10 * 60 * 1000);
                robot.pollState.mock.mockImplementation(async () => robot.setStatus(VALUE.DOCKED));
            },
            error: /might still be saving its map/
        }
    ].forEach(({name, prepare, error}) => {
        it(`neither saves nor restores a map while the robot is ${name}`, async () => {
            const {id} = await save("Open doors");
            prepare();

            await assert.rejects(savedMaps.saveCurrentMap("Other"), error);
            await assert.rejects(savedMaps.restoreSavedMap(id), error);

            assertNothingRestored();
            assert.strictEqual((await savedMaps.getSavedMaps()).length, 1);
        });
    });

    it("saves a map once the robot was docked for a minute", async () => {
        robot.setStatus(VALUE.RETURNING);
        robot.setStatus(VALUE.DOCKED);
        mock.timers.tick(60 * 1000);

        await save("Open doors");
    });

    it("uses the state after polling it", async () => {
        robot.pollState.mock.mockImplementation(async () => robot.setStatus(VALUE.CLEANING));

        await assert.rejects(savedMaps.saveCurrentMap("Open doors"), /has to be in the dock/);
    });

    it("limits the number of saved maps", async () => {
        for (let i = 1; i <= 5; i++) {
            await save(`Map ${i}`);
        }
        await assert.rejects(savedMaps.saveCurrentMap("Map 6"), /Only 5 maps/);

        await savedMaps.deleteSavedMap((await savedMaps.getSavedMaps())[1].id);
        await save("Map 6");

        assert.deepStrictEqual((await savedMaps.getSavedMaps()).map(({name}) => name), ["Map 1", "Map 3", "Map 4", "Map 5", "Map 6"]);
        assert.strictEqual(fs.readdirSync(robot.savedMapsPath).length, 5);
    });

    it("renames a saved map without changing anything else", async () => {
        const savedMap = await save("Open doors");

        await savedMaps.renameSavedMap(savedMap.id, " All rooms ");

        const [renamedMap] = await savedMaps.getSavedMaps();
        assert.strictEqual(renamedMap.name, "All rooms");
        assert.strictEqual(renamedMap.id, savedMap.id);
        assert.deepStrictEqual(renamedMap.timestamp, savedMap.timestamp);

        robot.setMap("bad");
        await savedMaps.restoreSavedMap(savedMap.id);
        assert.deepStrictEqual(robot.getMap(), ["map good", "data good"]);
    });

    it("rejects invalid names", async () => {
        const {id} = await save("Open doors");

        for (const name of ["", "   ", "a".repeat(33)]) {
            await assert.rejects(savedMaps.saveCurrentMap(name), /between 1 and 32 characters/);
            await assert.rejects(savedMaps.renameSavedMap(id, name), /between 1 and 32 characters/);
        }
        await savedMaps.renameSavedMap(id, "a".repeat(32));
    });

    it("does not save a map that the firmware is writing at the same time", async () => {
        const readFile = fs.promises.readFile;
        mock.method(fs.promises, "readFile", async (...args) => {
            const content = await readFile(...args);
            robot.setMap("that is newer");

            return content;
        });

        await assert.rejects(savedMaps.saveCurrentMap("Open doors"), /saving its map right now/);
        assert.deepStrictEqual(fs.readdirSync(robot.savedMapsPath), []);
    });

    it("reports unexpected errors as they are", async () => {
        mock.method(fs.promises, "stat", async () => {
            throw new Error("I/O error");
        });

        await assert.rejects(savedMaps.saveCurrentMap("Open doors"), /I\/O error/);
    });

    it("does not save a map if there is none", async () => {
        fs.rmSync(path.join(robot.firmwareDataPath, "last_map"));

        await assert.rejects(savedMaps.saveCurrentMap("Open doors"), /doesn't have a map/);
        assert.deepStrictEqual(fs.readdirSync(robot.savedMapsPath), []);
    });

    it("ignores and replaces the rest of an interrupted attempt to save a map", async () => {
        const {id} = await save("Open doors");
        fs.renameSync(path.join(robot.savedMapsPath, id), path.join(robot.savedMapsPath, ".incomplete"));
        fs.writeFileSync(path.join(robot.savedMapsPath, ".incomplete", "other"), "");

        assert.deepStrictEqual(await savedMaps.getSavedMaps(), []);

        const savedMap = await save("Without the office");
        assert.deepStrictEqual(fs.readdirSync(robot.savedMapsPath), [savedMap.id]);
        assert.deepStrictEqual(
            fs.readdirSync(path.join(robot.savedMapsPath, savedMap.id)).sort(),
            ["PersistData_1.data", "last_map", "saved_map.json"]
        );
    });

    it("still lists the other maps if one is damaged", async () => {
        const {id} = await save("Open doors");
        await save("Without the office");
        fs.writeFileSync(path.join(robot.savedMapsPath, id, "saved_map.json"), "{");

        assert.deepStrictEqual((await savedMaps.getSavedMaps()).map(({name}) => name), ["Without the office"]);
    });

    it("only does one thing at a time", async () => {
        const {id} = await save("Open doors");
        const restore = savedMaps.restoreSavedMap(id);

        await assert.rejects(savedMaps.saveCurrentMap("Other"), /right now/);
        await assert.rejects(savedMaps.restoreSavedMap(id), /right now/);
        await assert.rejects(savedMaps.deleteSavedMap(id), /right now/);

        await restore;
        await savedMaps.deleteSavedMap(id);
        assert.deepStrictEqual(await savedMaps.getSavedMaps(), []);
    });
});
