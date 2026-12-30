const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const entities = require("../../../entities");
const Logger = require("../../../Logger");
const MapSegmentRenameCapability = require("../../../core/capabilities/MapSegmentRenameCapability");
const RobotFirmwareError = require("../../../core/RobotFirmwareError");
const SavedMapsCapability = require("../../../core/capabilities/SavedMapsCapability");
const ValetudoSavedMap = require("../../../entities/core/ValetudoSavedMap");

const {StatusStateAttribute} = entities.state.attributes;

/**
 * The firmware can only restore its own snapshots, which it creates and replaces as it likes.
 * Therefore, this keeps copies of the files of the map and restores them by using them as one of these snapshots
 *
 * @extends SavedMapsCapability<import("../RoborockS5ValetudoRobot")>
 */
class RoborockSavedMapsCapability extends SavedMapsCapability {
    /**
     * @param {object} options
     * @param {import("../RoborockS5ValetudoRobot")} options.robot
     * @param {import("../RoborockRechargeController")} options.rechargeController
     * @param {import("../RoborockSegmentCleaningController")} options.segmentCleaningController
     * @param {import("../RoborockDockMonitor")} options.dockMonitor
     * @param {string} [options.firmwareDataPath]
     */
    constructor(options) {
        super(options);

        this.rechargeController = options.rechargeController;
        this.segmentCleaningController = options.segmentCleaningController;
        this.dockMonitor = options.dockMonitor;
        this.firmwareDataPath = options.firmwareDataPath ?? FIRMWARE_DATA_PATH;
        this.savedMapsPath = path.join(path.dirname(this.robot.config.location), "saved_maps");

        this.isBusy = false;
    }

    async getSavedMaps() {
        const savedMaps = [];

        for (const id of await this.getSavedMapIds()) {
            try {
                const metadata = await fs.promises.readFile(path.join(this.savedMapsPath, id, METADATA_FILE), "utf-8");
                const {name, timestamp} = JSON.parse(metadata);

                savedMaps.push(new ValetudoSavedMap({id: id, name: name, timestamp: new Date(timestamp)}));
            } catch (e) {
                Logger.warn(`Ignoring the saved map ${id}, as it is damaged`, e);
            }
        }

        return savedMaps.sort((a, b) => {
            return a.timestamp.getTime() - b.timestamp.getTime();
        });
    }

    async saveCurrentMap(name) {
        const validName = parseName(name);

        await this.runExclusively(async () => {
            const savedMaps = await this.getSavedMaps();

            if (savedMaps.length >= MAX_SAVED_MAPS) {
                throw new Error(`Only ${MAX_SAVED_MAPS} maps can be saved. Delete one of them first`);
            }
            await this.assertRobotIsReady();

            const incompletePath = path.join(this.savedMapsPath, INCOMPLETE_DIRECTORY);
            await fs.promises.rm(incompletePath, {recursive: true, force: true});
            await fs.promises.mkdir(incompletePath, {recursive: true});

            try {
                const version = await this.getCurrentMapVersion();
                for (const {current} of MAP_FILES) {
                    await writeFile(
                        path.join(incompletePath, current),
                        await fs.promises.readFile(path.join(this.firmwareDataPath, current))
                    );
                }
                if (await this.getCurrentMapVersion() !== version) {
                    throw new Error("The robot is saving its map right now. Try again in a minute");
                }

                await writeFile(
                    path.join(incompletePath, METADATA_FILE),
                    JSON.stringify({name: validName, timestamp: new Date().toISOString()})
                );
                await fs.promises.rename(incompletePath, path.join(this.savedMapsPath, crypto.randomUUID()));
            } catch (e) {
                await fs.promises.rm(incompletePath, {recursive: true, force: true});

                throw e;
            }

            Logger.info(`Saved the current map as "${validName}"`);
        });
    }

    async restoreSavedMap(id) {
        await this.runExclusively(async () => {
            const savedMap = await this.findSavedMap(id);
            await this.assertRobotIsReady();

            const contents = await Promise.all(MAP_FILES.map(({current}) => {
                return fs.promises.readFile(path.join(this.savedMapsPath, savedMap.id, current));
            }));
            // Without a usable map, the firmware would start with a new one
            if (contents.some(content => content.length === 0)) {
                throw new Error(`The saved map "${savedMap.name}" is damaged`);
            }

            for (const [i, {snapshot}] of MAP_FILES.entries()) {
                await writeFile(path.join(this.firmwareDataPath, snapshot), contents[i]);
            }

            // The local interface would send it again and again if there is no response
            const response = await this.robot.sendCommand("recover_map", [SNAPSHOT_ID], {
                interface: "cloud",
                timeout: RESTORE_TIMEOUT_MS
            });
            if (!(Array.isArray(response) && response[0] === "ok")) {
                throw new RobotFirmwareError(`Failed to restore the saved map "${savedMap.name}": ${response}`);
            }

            Logger.info(`Restored the saved map "${savedMap.name}"`);

            try {
                await this.robot.capabilities[MapSegmentRenameCapability.TYPE].fetchAndStoreSegmentNames();
            } catch (e) {
                Logger.warn("Unable to fetch the segment names of the restored map", e);
            }
            this.robot.pollMap();
        });
    }

    async renameSavedMap(id, name) {
        const validName = parseName(name);

        await this.runExclusively(async () => {
            const savedMap = await this.findSavedMap(id);
            const metadataPath = path.join(this.savedMapsPath, savedMap.id, METADATA_FILE);

            await writeFile(`${metadataPath}.tmp`, JSON.stringify({name: validName, timestamp: savedMap.timestamp.toISOString()}));
            await fs.promises.rename(`${metadataPath}.tmp`, metadataPath);
        });
    }

    async deleteSavedMap(id) {
        await this.runExclusively(async () => {
            const savedMap = await this.findSavedMap(id);

            await fs.promises.rm(path.join(this.savedMapsPath, savedMap.id), {recursive: true});

            Logger.info(`Deleted the saved map "${savedMap.name}"`);
        });
    }

    getProperties() {
        return {
            maxSavedMaps: MAX_SAVED_MAPS,
            maxNameLength: MAX_NAME_LENGTH
        };
    }

    /**
     * @private
     * @returns {Promise<Array<string>>}
     */
    async getSavedMapIds() {
        try {
            const directories = await fs.promises.readdir(this.savedMapsPath);

            return directories.filter(directory => directory !== INCOMPLETE_DIRECTORY);
        } catch (e) {
            if (e.code === "ENOENT") {
                return [];
            }

            throw e;
        }
    }

    /**
     * As this only finds existing ones, the id can safely be used as part of a path afterwards
     *
     * @private
     * @param {string} id
     * @returns {Promise<import("../../../entities/core/ValetudoSavedMap")>}
     */
    async findSavedMap(id) {
        const savedMap = (await this.getSavedMaps()).find(e => e.id === id);

        if (savedMap === undefined) {
            throw new Error("This saved map doesn't exist");
        }

        return savedMap;
    }

    /**
     * @private
     * @returns {Promise<string>} changes when the firmware writes to one of the files
     */
    async getCurrentMapVersion() {
        const versions = [];

        for (const {current} of MAP_FILES) {
            const stats = await fs.promises.stat(path.join(this.firmwareDataPath, current)).catch(e => {
                if (e.code !== "ENOENT") {
                    throw e;
                }
            });

            if (!stats || stats.size === 0) {
                throw new Error("The robot doesn't have a map that could be saved");
            }

            versions.push(`${stats.mtimeMs}-${stats.size}`);
        }

        return versions.join();
    }

    /**
     * The files only contain the current map after a cleanup, and replacing it during one would confuse the robot
     *
     * @private
     * @returns {Promise<void>}
     */
    async assertRobotIsReady() {
        await this.robot.pollState();
        const status = this.robot.state.getFirstMatchingAttributeByConstructor(StatusStateAttribute);

        if (status?.value !== StatusStateAttribute.VALUE.DOCKED) {
            throw new Error("The robot has to be in the dock");
        }
        if (
            status.flag === StatusStateAttribute.FLAG.RESUMABLE ||
            this.rechargeController.isRechargePending() ||
            this.segmentCleaningController.isCleanupPending()
        ) {
            throw new Error("The robot hasn't finished its cleanup yet");
        }
        if (this.dockMonitor.getDockedDuration() < MIN_DOCKED_DURATION_MS) {
            throw new Error("The robot might still be saving its map. Try again in a minute");
        }
    }

    /**
     * @private
     * @param {() => Promise<void>} action
     * @returns {Promise<void>}
     */
    async runExclusively(action) {
        if (this.isBusy) {
            throw new Error("Another saved map is being changed or restored right now");
        }

        this.isBusy = true;
        try {
            await action();
        } finally {
            this.isBusy = false;
        }
    }
}

/**
 * @param {string} name
 * @returns {string}
 */
function parseName(name) {
    const trimmedName = name.trim();

    if (trimmedName.length === 0 || trimmedName.length > MAX_NAME_LENGTH) {
        throw new Error(`The name needs to have between 1 and ${MAX_NAME_LENGTH} characters`);
    }

    return trimmedName;
}

/**
 * Only returns once the data would also survive a power loss
 *
 * @param {string} filePath
 * @param {string|Buffer} content
 * @returns {Promise<void>}
 */
async function writeFile(filePath, content) {
    const file = await fs.promises.open(filePath, "w");

    try {
        await file.writeFile(content);
        await file.sync();
    } finally {
        await file.close();
    }
}

const FIRMWARE_DATA_PATH = "/mnt/data/rockrobo";
const SNAPSHOT_ID = 1;
// The map itself and everything that belongs to it such as segments, their names and virtual restrictions
const MAP_FILES = [
    {current: "last_map", snapshot: `user_map${SNAPSHOT_ID}`},
    {current: "PersistData_1.data", snapshot: `PersistData_${SNAPSHOT_ID + 2}.data`}
];

const METADATA_FILE = "saved_map.json";
const INCOMPLETE_DIRECTORY = ".incomplete";
const MAX_SAVED_MAPS = 5;
const MAX_NAME_LENGTH = 32;

// The firmware writes the map to its files a few seconds after it arrived in the dock
const MIN_DOCKED_DURATION_MS = 60 * 1000;
// The firmware only responds once it has loaded and stored the map, which usually takes about two seconds
const RESTORE_TIMEOUT_MS = 15 * 1000;

module.exports = RoborockSavedMapsCapability;
