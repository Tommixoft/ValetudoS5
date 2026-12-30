const assert = require("node:assert");
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { afterEach, beforeEach, describe, it } = require("node:test");

const RoborockFirmwareBatteryLevels = require("../../../../lib/robots/roborock/RoborockFirmwareBatteryLevels");

const EXECUTABLE = "RoboController of a known firmware";
const EXECUTABLE_HASH = crypto.createHash("sha256").update(EXECUTABLE).digest("hex");

const POINTER_TO_CONTROLLER = 0x583b8;
const CONTROLLER = 0x80000;
const MONITOR = 0x81000;
const MONITORS = 0x81100;
const BATTERY_MONITOR = 0x81200;
const CHECKPOINT_LIST = 0x81300;

// In the same order as in the memory of the robot
const CHECKPOINTS = [
    {event: 0x42, threshold: 5, condition: 2},
    {event: 0x43, threshold: 10, condition: 2},
    {event: 0x46, threshold: 20, condition: 5},
    {event: 0x44, threshold: 20, condition: 1},
    {event: 0x47, threshold: 50, condition: 5},
    {event: 0x45, threshold: 50, condition: 1},
    {event: 0x49, threshold: 80, condition: 5},
    {event: 0x48, threshold: 100, condition: 3}
];
const LOW = 3;
const RESUME = 6;

describe("RoborockFirmwareBatteryLevels", () => {
    let procPath;
    let firmwareBatteryLevels;

    beforeEach(() => {
        procPath = fs.mkdtempSync(path.join(os.tmpdir(), "valetudo-proc-"));
        addProcess("1", "init", "init");
        fs.writeFileSync(path.join(procPath, "uptime"), "");
        addRoboController("412");

        firmwareBatteryLevels = new RoborockFirmwareBatteryLevels({
            procPath: procPath,
            executableHash: EXECUTABLE_HASH
        });
    });

    afterEach(() => {
        fs.rmSync(procPath, {recursive: true});
    });

    function addProcess(pid, name, executable) {
        fs.mkdirSync(path.join(procPath, pid));
        fs.writeFileSync(path.join(procPath, pid, "comm"), `${name}\n`);
        fs.writeFileSync(path.join(procPath, pid, "exe"), executable);
    }

    function addRoboController(pid) {
        const memory = Buffer.alloc(0x90000);
        memory.writeUInt32LE(CONTROLLER, POINTER_TO_CONTROLLER);
        memory.writeUInt32LE(MONITOR, CONTROLLER + 0xcc);
        memory.writeUInt32LE(MONITORS, MONITOR);
        memory.writeUInt32LE(BATTERY_MONITOR, MONITORS + 4);
        memory.writeUInt32LE(CHECKPOINT_LIST, BATTERY_MONITOR + 8);
        memory.writeUInt32LE(CHECKPOINT_LIST + CHECKPOINTS.length * 4, BATTERY_MONITOR + 12);

        CHECKPOINTS.forEach(({event, threshold, condition}, i) => {
            const checkpointAddress = getCheckpointAddress(i);
            const listNodeAddress = checkpointAddress + 0x20;
            const actionAddress = checkpointAddress + 0x30;
            const eventAddress = checkpointAddress + 0x40;

            memory.writeUInt32LE(checkpointAddress, CHECKPOINT_LIST + i * 4);
            memory.writeUInt32LE(threshold, checkpointAddress + 4);
            memory.writeUInt32LE(condition, checkpointAddress + 8);
            memory.writeUInt32LE(listNodeAddress, checkpointAddress + 16);
            memory.writeUInt32LE(actionAddress, listNodeAddress + 8);
            memory.writeUInt32LE(eventAddress, actionAddress + 4);
            memory.writeUInt32LE(event, eventAddress + 4);
        });

        addProcess(pid, "RoboController", EXECUTABLE);
        writeMemory(pid, memory);
    }

    function getCheckpointAddress(index) {
        return 0x82000 + index * 0x80;
    }

    function readMemory(pid = "412") {
        return fs.readFileSync(path.join(procPath, pid, "mem"));
    }

    function writeMemory(pid, memory) {
        fs.writeFileSync(path.join(procPath, pid, "mem"), memory);
    }

    function changeMemory(address, value) {
        const memory = readMemory();
        memory.writeUInt32LE(value, address);
        writeMemory("412", memory);
    }

    it("changes nothing but the two levels", () => {
        const expectedMemory = readMemory();
        // The checkpoint is reached when the battery is below its threshold
        expectedMemory.writeUInt32LE(86, getCheckpointAddress(LOW) + 4);
        expectedMemory.writeUInt32LE(95, getCheckpointAddress(RESUME) + 4);

        assert.strictEqual(firmwareBatteryLevels.setLevels({dock: 85, resume: 95}), true);
        assert.ok(readMemory().equals(expectedMemory));
    });

    it("restores the original levels", () => {
        const originalMemory = readMemory();

        firmwareBatteryLevels.setLevels({dock: 85, resume: RoborockFirmwareBatteryLevels.NEVER});
        firmwareBatteryLevels.setLevels(RoborockFirmwareBatteryLevels.ORIGINAL_LEVELS);

        assert.ok(readMemory().equals(originalMemory));
    });

    it("makes a checkpoint that was already reached usable again only if its level changes", () => {
        const memory = readMemory();
        memory[getCheckpointAddress(LOW)] = 1;
        writeMemory("412", memory);

        firmwareBatteryLevels.setLevels(RoborockFirmwareBatteryLevels.ORIGINAL_LEVELS);
        assert.strictEqual(readMemory()[getCheckpointAddress(LOW)], 1);

        firmwareBatteryLevels.setLevels({dock: 50, resume: 80});
        assert.strictEqual(readMemory()[getCheckpointAddress(LOW)], 0);
    });

    it("leaves other firmware versions alone", () => {
        const originalMemory = readMemory();
        firmwareBatteryLevels = new RoborockFirmwareBatteryLevels({procPath: procPath});

        assert.strictEqual(firmwareBatteryLevels.setLevels({dock: 85, resume: 95}), false);
        assert.ok(readMemory().equals(originalMemory));
    });

    it("uses the new process after a restart of the firmware", () => {
        firmwareBatteryLevels.setLevels({dock: 85, resume: 95});
        fs.rmSync(path.join(procPath, "412"), {recursive: true});
        assert.throws(() => firmwareBatteryLevels.setLevels({dock: 85, resume: 95}), /RoboController is not running/);

        addRoboController("977");
        assert.strictEqual(firmwareBatteryLevels.setLevels({dock: 85, resume: 95}), true);
        assert.strictEqual(readMemory("977").readUInt32LE(getCheckpointAddress(LOW) + 4), 86);
    });

    for (const [description, address, value] of [
        ["the controller is not initialized yet", POINTER_TO_CONTROLLER, 0],
        ["a pointer is not aligned", CONTROLLER + 0xcc, MONITOR + 1],
        ["a pointer is outside of the memory", MONITOR, 0xbffffff0],
        ["the list of checkpoints is empty", BATTERY_MONITOR + 12, CHECKPOINT_LIST],
        ["the list of checkpoints is too long", BATTERY_MONITOR + 12, CHECKPOINT_LIST + 0x1000],
        ["a checkpoint is missing", getCheckpointAddress(RESUME) + 0x44, 0x99],
        ["a checkpoint has a different condition", getCheckpointAddress(LOW) + 8, 2],
        ["a level is impossible", getCheckpointAddress(RESUME) + 4, 4000]
    ]) {
        it(`changes nothing if ${description}`, () => {
            changeMemory(address, value);
            const memory = readMemory();

            assert.throws(() => firmwareBatteryLevels.setLevels({dock: 85, resume: 95}));
            assert.ok(readMemory().equals(memory));
        });
    }
});
