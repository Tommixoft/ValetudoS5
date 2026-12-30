const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

/**
 * @typedef {object} BatteryLevels
 * @property {number} dock The firmware returns to the dock when the battery drops to this level during a cleanup
 * @property {number} resume The firmware continues that cleanup when the battery reaches this level
 */

/**
 * Changes the battery levels that are hardcoded in the firmware of the S5.
 *
 * The firmware only keeps an interrupted cleanup if it decided to recharge by itself. Any command to return to the dock
 * ends the cleanup. Therefore, returning early without losing the progress requires a change to its own decision.
 *
 * The levels are part of a list of checkpoints in the memory of the RoboController process. As that is the only thing
 * that is changed, a restart of the process always brings back the original levels.
 * The addresses are only valid for a single build, which is why anything else is left alone.
 */
class RoborockFirmwareBatteryLevels {
    /**
     * @param {object} [options]
     * @param {string} [options.procPath]
     * @param {string} [options.executableHash]
     */
    constructor(options) {
        this.procPath = options?.procPath ?? "/proc";
        this.executableHash = options?.executableHash ?? EXECUTABLE_HASH;

        /** @type {{pid: string, isSupported: boolean}|null} */
        this.controllerProcess = null;
    }

    /**
     * @public
     * @param {BatteryLevels} levels
     * @returns {boolean} false if the firmware is a different build and nothing was changed
     * @throws {Error} if RoboController is not running or if its memory does not look as expected
     */
    setLevels(levels) {
        const {pid, isSupported} = this.findControllerProcess();

        if (!isSupported) {
            return false;
        }

        const memory = fs.openSync(path.join(this.procPath, pid, "mem"), "r+");
        try {
            const checkpoints = findCheckpoints(memory);
            const dockCheckpoint = getCheckpoint(checkpoints, EVENTS.BATTERY_LOW, CONDITIONS.BELOW);
            const resumeCheckpoint = getCheckpoint(checkpoints, EVENTS.BATTERY_RESUME_CLEANING, CONDITIONS.AT_LEAST);

            setThreshold(memory, dockCheckpoint, levels.dock + 1);
            setThreshold(memory, resumeCheckpoint, levels.resume);
        } finally {
            fs.closeSync(memory);
        }

        return true;
    }

    /**
     * @private
     * @returns {{pid: string, isSupported: boolean}}
     */
    findControllerProcess() {
        if (this.controllerProcess !== null && this.isController(this.controllerProcess.pid)) {
            return this.controllerProcess;
        }

        const pid = fs.readdirSync(this.procPath).find(name => {
            return /^\d+$/.test(name) && this.isController(name);
        });

        if (pid === undefined) {
            this.controllerProcess = null;

            throw new Error(`${PROCESS_NAME} is not running`);
        }

        const executable = fs.readFileSync(path.join(this.procPath, pid, "exe"));
        const hash = crypto.createHash("sha256").update(executable).digest("hex");
        this.controllerProcess = {pid: pid, isSupported: hash === this.executableHash};

        return this.controllerProcess;
    }

    /**
     * @private
     * @param {string} pid
     * @returns {boolean}
     */
    isController(pid) {
        try {
            return fs.readFileSync(path.join(this.procPath, pid, "comm")).toString().trim() === PROCESS_NAME;
        } catch (e) {
            // Processes can exit at any time
            return false;
        }
    }
}

/**
 * @typedef {object} Checkpoint
 * @property {number} address
 * @property {number} threshold
 * @property {number} condition
 * @property {number} event
 */

/**
 * The controller has a monitor for each of the values that the firmware watches. The one for the battery is the second.
 *
 * Each monitor has a list of checkpoints, which is stored as pointers to its start and end.
 * A checkpoint consists of a byte that is set once it was reached, its threshold and condition at the offsets 4 and 8, and
 * a linked list of actions at the offset 16. All of the ones for the battery have a single action, which raises an event.
 *
 * @param {number} memory file descriptor
 * @returns {Array<Checkpoint>}
 */
function findCheckpoints(memory) {
    const controller = readPointer(memory, ADDRESS_OF_CONTROLLER);
    const monitors = readPointer(memory, readPointer(memory, controller + 0xcc));
    const batteryMonitor = readPointer(memory, monitors + 4);
    const start = readPointer(memory, batteryMonitor + 8);
    const end = readPointer(memory, batteryMonitor + 12);
    const count = (end - start) / 4;

    if (count < 1 || count > MAX_CHECKPOINTS) {
        throw new Error(`Unexpected number of battery checkpoints: ${count}`);
    }

    return Array.from({length: count}, (_, i) => {
        const address = readPointer(memory, start + i * 4);
        const action = readPointer(memory, readPointer(memory, address + 16) + 8);

        return {
            address: address,
            threshold: readUInt32(memory, address + 4),
            condition: readUInt32(memory, address + 8),
            event: readUInt32(memory, readPointer(memory, action + 4) + 4)
        };
    });
}

/**
 * @param {Array<Checkpoint>} checkpoints
 * @param {number} event
 * @param {number} condition
 * @returns {Checkpoint}
 */
function getCheckpoint(checkpoints, event, condition) {
    const checkpoint = checkpoints.find(c => {
        return c.event === event && c.condition === condition;
    });

    if (checkpoint === undefined || checkpoint.threshold > RoborockFirmwareBatteryLevels.NEVER) {
        throw new Error(`Unexpected battery checkpoint for event 0x${event.toString(16)}`);
    }

    return checkpoint;
}

/**
 * @param {number} memory file descriptor
 * @param {Checkpoint} checkpoint
 * @param {number} threshold
 */
function setThreshold(memory, checkpoint, threshold) {
    if (checkpoint.threshold === threshold) {
        return;
    }

    const value = Buffer.alloc(4);
    value.writeUInt32LE(threshold);

    write(memory, checkpoint.address + 4, value);
    // The first byte is set once a checkpoint was reached. It would then be ignored until the battery is charged again
    write(memory, checkpoint.address, Buffer.from([0]));
}

/**
 * @param {number} memory file descriptor
 * @param {number} address
 * @returns {number}
 */
function readPointer(memory, address) {
    const pointer = readUInt32(memory, address);

    if (pointer % 4 !== 0 || pointer < MIN_POINTER || pointer >= MAX_POINTER) {
        throw new Error(`Unexpected pointer 0x${pointer.toString(16)} at 0x${address.toString(16)}`);
    }

    return pointer;
}

/**
 * @param {number} memory file descriptor
 * @param {number} address
 * @returns {number}
 */
function readUInt32(memory, address) {
    const value = Buffer.alloc(4);

    if (fs.readSync(memory, value, 0, value.length, address) !== value.length) {
        throw new Error(`Unable to read the memory at 0x${address.toString(16)}`);
    }

    return value.readUInt32LE();
}

/**
 * @param {number} memory file descriptor
 * @param {number} address
 * @param {Buffer} value
 */
function write(memory, address, value) {
    if (fs.writeSync(memory, value, 0, value.length, address) !== value.length) {
        throw new Error(`Unable to write to the memory at 0x${address.toString(16)}`);
    }
}

const PROCESS_NAME = "RoboController";

// Firmware 2034
const EXECUTABLE_HASH = "ae9a5aac606a4dce44f70e6acabb0807783347406c7c9201acfbc308a048ddf4";
const ADDRESS_OF_CONTROLLER = 0x583b8;

const EVENTS = Object.freeze({
    BATTERY_LOW: 0x44,
    BATTERY_RESUME_CLEANING: 0x49
});
const CONDITIONS = Object.freeze({
    BELOW: 1,
    AT_LEAST: 5
});

const MAX_CHECKPOINTS = 32;
// User space of the 32-bit kernel without the first pages
const MIN_POINTER = 0x10000;
const MAX_POINTER = 0xc0000000;

/** @type {BatteryLevels} */
RoborockFirmwareBatteryLevels.ORIGINAL_LEVELS = Object.freeze({dock: 19, resume: 80});
RoborockFirmwareBatteryLevels.NEVER = 101;

module.exports = RoborockFirmwareBatteryLevels;
