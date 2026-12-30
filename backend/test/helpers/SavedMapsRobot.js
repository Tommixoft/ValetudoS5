const EventEmitter = require("events").EventEmitter;
const fs = require("fs");
const os = require("os");
const path = require("path");
const { mock } = require("node:test");

const entities = require("../../lib/entities");
const MapSegmentRenameCapability = require("../../lib/core/capabilities/MapSegmentRenameCapability");
const RoborockDockMonitor = require("../../lib/robots/roborock/RoborockDockMonitor");
const RoborockSavedMapsCapability = require("../../lib/robots/roborock/capabilities/RoborockSavedMapsCapability");

const {StatusStateAttribute} = entities.state.attributes;

/**
 * An S5 with its own file system, of which the firmware stores the snapshot as the current map when told to restore it
 */
class SavedMapsRobot {
    constructor() {
        this.directory = fs.mkdtempSync(path.join(os.tmpdir(), "valetudo-saved-maps-"));
        this.firmwareDataPath = path.join(this.directory, "rockrobo");
        this.savedMapsPath = path.join(this.directory, "valetudo", "saved_maps");
        fs.mkdirSync(this.firmwareDataPath);

        this.eventEmitter = new EventEmitter();
        this.config = {location: path.join(this.directory, "valetudo", "valetudo_config.json")};
        this.state = new entities.state.RobotState({map: null});
        this.isRechargePending = false;
        this.isCleanupPending = false;

        this.pollMap = mock.fn();
        this.pollState = mock.fn(async () => this.state);
        this.sendCommand = mock.fn(async () => {
            this.writeFirmwareFile("last_map", this.readFirmwareFile("user_map1"));
            this.writeFirmwareFile("PersistData_1.data", this.readFirmwareFile("PersistData_3.data"));

            return ["ok"];
        });
        this.fetchAndStoreSegmentNames = mock.fn(async () => {});

        this.dockMonitor = new RoborockDockMonitor({robot: this});
        this.dockMonitor.start();
        this.savedMaps = new RoborockSavedMapsCapability({
            robot: this,
            rechargeController: {isRechargePending: () => this.isRechargePending},
            segmentCleaningController: {isCleanupPending: () => this.isCleanupPending},
            dockMonitor: this.dockMonitor,
            firmwareDataPath: this.firmwareDataPath
        });
        this.capabilities = {
            [MapSegmentRenameCapability.TYPE]: {
                getType: () => MapSegmentRenameCapability.TYPE,
                fetchAndStoreSegmentNames: this.fetchAndStoreSegmentNames
            },
            [this.savedMaps.getType()]: this.savedMaps
        };

        this.setMap("good");
        this.setStatus(StatusStateAttribute.VALUE.DOCKED);
        this.dockMonitor.dockedSince -= 60 * 1000;
    }

    hasCapability(type) {
        return this.capabilities[type] !== undefined;
    }

    initModelSpecificWebserverRoutes() {}

    onMapUpdated() {}

    onStateUpdated() {}

    onStateAttributesUpdated(listener) {
        this.eventEmitter.on("StateAttributesUpdated", listener);
    }

    setStatus(value, flag) {
        this.state.upsertFirstMatchingAttribute(new StatusStateAttribute({value: value, flag: flag}));
        this.eventEmitter.emit("StateAttributesUpdated");
    }

    setMap(name) {
        this.writeFirmwareFile("last_map", `map ${name}`);
        this.writeFirmwareFile("PersistData_1.data", `data ${name}`);
    }

    getMap() {
        return [this.readFirmwareFile("last_map"), this.readFirmwareFile("PersistData_1.data")];
    }

    readFirmwareFile(name) {
        return fs.readFileSync(path.join(this.firmwareDataPath, name), "utf-8");
    }

    writeFirmwareFile(name, content) {
        fs.writeFileSync(path.join(this.firmwareDataPath, name), content);
    }

    remove() {
        fs.rmSync(this.directory, {recursive: true});
    }
}

module.exports = SavedMapsRobot;
