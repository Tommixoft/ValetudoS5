const entities = require("../../entities");
const FanSpeedControlCapability = require("../../core/capabilities/FanSpeedControlCapability");
const Logger = require("../../Logger");
const RoborockAutomationUtils = require("./RoborockAutomationUtils");

const stateAttrs = entities.state.attributes;
const STATUS = stateAttrs.StatusStateAttribute.VALUE;
const FLAG = stateAttrs.StatusStateAttribute.FLAG;

/**
 * @typedef {import("./RoborockAutomationRunner").RoborockCommand} RoborockCommand
 * @typedef {import("../../core/capabilities/MapSegmentCleaningSettingsCapability").SegmentCleaningSettings} SegmentCleaningSettings
 */

/**
 * @typedef {object} TrackedCleanup
 * @property {number} startedAt
 * @property {number} lastSeenAt 0 if the robot has not started to clean yet
 * @property {Array<number>|null} segmentIds null for full cleanups
 * @property {number} iterations
 * @property {Array<RoborockCommand>|null} additionalPasses null until the regular cleanup is finished
 * @property {number} recordChecks
 * @property {boolean} isWaitingForBattery
 */

/**
 * The firmware only knows one fan speed and one number of iterations for the whole cleanup.
 *
 * To use a different fan speed for each segment, it is changed whenever the robot starts to clean another one.
 * Segments with more iterations are cleaned again after the regular cleanup is finished.
 */
class RoborockSegmentCleaningController {
    /**
     * @param {object} options
     * @param {import("./RoborockS5ValetudoRobot")} options.robot
     * @param {import("./RoborockRechargeController")} options.rechargeController
     */
    constructor(options) {
        this.robot = options.robot;
        this.rechargeController = options.rechargeController;

        /** @type {TrackedCleanup|null} */
        this.cleanup = null;
        // The fan speed to use for segments without a setting. null if it was not changed
        /** @type {number|null} */
        this.defaultFanSpeed = null;

        this.lastSegmentId = null;
        this.lastSegmentMapCount = 0;
        this.activeSegmentId = null;
        this.isChangingFanSpeed = false;
        // The robot only reports a changed fan speed with its next status
        /** @type {{value: number, sentAt: number}|null} */
        this.sentFanSpeed = null;
    }

    /**
     * @public
     * @returns {SegmentCleaningSettings}
     */
    getSettings() {
        const storedSettings = RoborockAutomationUtils.readStoredData(this.robot.config, SETTINGS_KEY);

        return {
            enabled: storedSettings.enabled ?? false,
            segments: storedSettings.segments ?? {}
        };
    }

    /**
     * @public
     * @param {SegmentCleaningSettings} settings
     */
    updateSettings(settings) {
        const fanSpeeds = this.robot.capabilities[FanSpeedControlCapability.TYPE].getPresets();

        Object.values(settings.segments).forEach(({fanSpeed, iterations}) => {
            if (fanSpeed !== undefined && !fanSpeeds.includes(fanSpeed)) {
                throw new Error(`Invalid fan speed ${fanSpeed}`);
            }
            if (iterations !== undefined && !(Number.isInteger(iterations) && iterations >= 1 && iterations <= MAX_ITERATIONS)) {
                throw new Error(`Invalid iterations ${iterations}`);
            }
        });

        RoborockAutomationUtils.writeStoredData(this.robot.config, SETTINGS_KEY, {
            enabled: settings.enabled,
            segments: settings.segments
        });

        this.activeSegmentId = null;
        if (!settings.enabled) {
            this.forgetCleanup();
        }
    }

    /**
     * Has to be called after the map was reset, as the segments of the new one may use the same ids for different rooms
     *
     * @public
     */
    forgetSegments() {
        this.updateSettings({enabled: this.getSettings().enabled, segments: {}});
    }

    /**
     * @public
     * @returns {boolean} also true if the robot is docked but some segments still have to be cleaned again
     */
    isCleanupPending() {
        return this.cleanup !== null;
    }

    /**
     * @public
     */
    start() {
        const progress = RoborockAutomationUtils.readStoredData(this.robot.config, PROGRESS_KEY);

        this.cleanup = progress.cleanup ?? null;
        this.defaultFanSpeed = progress.defaultFanSpeed ?? null;

        this.robot.onMapUpdated(() => {
            this.changeFanSpeedIfRequired().catch(e => {
                Logger.warn("Error while changing the fan speed for a segment", e);
            });
        });
    }

    /**
     * @public
     * @returns {boolean}
     */
    needsStatePolling() {
        return this.getSettings().enabled || this.defaultFanSpeed !== null;
    }

    /**
     * @public
     * @param {RoborockCommand} command
     * @param {import("./RoborockAutomationRunner").RoborockAutomation|null} sender
     */
    handleCommand(command, sender) {
        if (command.method === "set_custom_mode") {
            this.sentFanSpeed = {value: command.args[0], sentAt: Date.now()};
        }
        if (sender !== null) {
            return;
        }

        switch (command.method) {
            case "app_start":
                // Also resumes paused cleanups
                if (!(this.cleanup !== null && this.getStatus()?.value === STATUS.PAUSED)) {
                    this.trackCleanup(null, 1);
                }
                break;
            case "app_segment_clean":
                this.trackCleanup(command.args[0].segments, command.args[0].repeat);
                break;
            case "app_charge":
            case "app_goto_target":
            case "app_rc_start":
            case "app_stop":
            case "app_zoned_clean":
            case "reset_map":
                this.forgetCleanup();
                break;
            case "set_custom_mode":
                if (this.defaultFanSpeed !== null) {
                    this.defaultFanSpeed = command.args[0];
                    this.storeProgress();
                }
                break;
        }
    }

    /**
     * @public
     * @param {import("../../entities/state/attributes/StatusStateAttribute")} status
     * @param {number} batteryLevel
     * @returns {Promise<void>}
     */
    async handleState(status, batteryLevel) {
        const isEnabled = this.getSettings().enabled;

        if (!isEnabled || (this.cleanup !== null && Date.now() - this.cleanup.startedAt > MAX_CLEANUP_DURATION_MS)) {
            this.forgetCleanup();
        }

        if (status.value === STATUS.CLEANING) {
            if (isEnabled && isCleaningSegments(status)) {
                this.updateTrackedCleanup(status);
            } else {
                this.forgetCleanup();
                await this.restoreFanSpeed();
            }

            return;
        }

        this.activeSegmentId = null;

        if (
            status.value === STATUS.PAUSED ||
            status.value === STATUS.RETURNING ||
            status.flag === FLAG.RESUMABLE ||
            this.rechargeController.isRechargePending()
        ) {
            return;
        }

        if (this.cleanup !== null) {
            if (this.cleanup.lastSeenAt === 0 && Date.now() - this.cleanup.startedAt > START_TIMEOUT_MS) {
                this.forgetCleanup();
            } else if (this.cleanup.lastSeenAt > 0 && status.value === STATUS.DOCKED) {
                await this.startAdditionalPass(this.cleanup, batteryLevel);
            }
        }
        if (this.cleanup === null) {
            await this.restoreFanSpeed();
        }
    }

    /**
     * @private
     * @param {import("../../entities/state/attributes/StatusStateAttribute")} status
     */
    updateTrackedCleanup(status) {
        // Full cleanups can also be started with the button on the robot
        if (this.cleanup === null && status.flag === FLAG.NONE) {
            this.trackCleanup(null, 1);
        }
        if (this.cleanup !== null) {
            const isFirstTime = this.cleanup.lastSeenAt === 0;
            this.cleanup.lastSeenAt = Date.now();

            if (isFirstTime) {
                this.storeProgress();
            }
        }
    }

    /**
     * @private
     * @param {TrackedCleanup} cleanup
     * @param {number} batteryLevel
     */
    async startAdditionalPass(cleanup, batteryLevel) {
        if (!cleanup.isWaitingForBattery) {
            const isFinished = await this.isFinished(cleanup);

            // The user might have intervened in the meantime
            if (this.cleanup !== cleanup || isFinished === undefined) {
                return;
            }
            if (!isFinished) {
                this.forgetCleanup();

                return;
            }

            cleanup.additionalPasses = cleanup.additionalPasses ?? this.determineAdditionalPasses(cleanup);
        }

        if (cleanup.additionalPasses.length === 0) {
            this.forgetCleanup();

            return;
        }

        const isAllowedToStart = await this.isAllowedToStart(cleanup, batteryLevel);

        if (!isAllowedToStart || this.cleanup !== cleanup || this.robot.automationRunner.isShutdown) {
            return;
        }

        const command = cleanup.additionalPasses.shift();

        Logger.info("Cleaning segments that are configured to be cleaned more than once again", command.args);
        this.cleanup = {
            ...cleanup,
            startedAt: Date.now(),
            lastSeenAt: 0,
            recordChecks: 0,
            isWaitingForBattery: false
        };
        this.storeProgress();

        await this.robot.automationRunner.sendCommand(this, command);
    }

    /**
     * @private
     * @param {TrackedCleanup} cleanup
     * @returns {Promise<boolean|undefined>} undefined if it is not known yet
     */
    async isFinished(cleanup) {
        const [, endedAt, , , , isComplete] = await this.fetchLastRecord();

        // Without this, the record of an earlier cleanup could be mistaken for the one of this cleanup
        const isRecordUpToDate = endedAt * 1000 >= Math.max(cleanup.startedAt, cleanup.lastSeenAt - RECORD_TOLERANCE_MS);

        if (!isRecordUpToDate) {
            cleanup.recordChecks++;

            if (cleanup.recordChecks >= MAX_RECORD_CHECKS) {
                Logger.warn("Unable to determine if the cleanup was finished. Segments will not be cleaned again.");

                return false;
            }

            return undefined;
        }

        return isComplete === 1;
    }

    /**
     * @private
     * @returns {Promise<Array<number>>} empty if there is none
     */
    async fetchLastRecord() {
        try {
            const summary = await this.robot.sendCommand("get_clean_summary", [], {});
            const lastRecordId = summary?.[3]?.[0];

            if (lastRecordId === undefined) {
                return [];
            }

            const records = await this.robot.sendCommand("get_clean_record", [lastRecordId], {});

            return records?.[0] ?? [];
        } catch (e) {
            Logger.debug("Unable to fetch the record of the last cleanup", e);

            return [];
        }
    }

    /**
     * @private
     * @param {TrackedCleanup} cleanup
     * @param {number} batteryLevel
     * @returns {Promise<boolean>}
     */
    async isAllowedToStart(cleanup, batteryLevel) {
        const {dockLevel, resumeLevel} = this.rechargeController.getSettings();

        if (!cleanup.isWaitingForBattery) {
            cleanup.isWaitingForBattery = batteryLevel < (dockLevel ?? FIRMWARE_DOCK_LEVEL) + MIN_USABLE_BATTERY;
            this.storeProgress();

            if (cleanup.isWaitingForBattery) {
                return false;
            }
            // Right after the previous cleanup, this is just the rest of it
            if (Date.now() - cleanup.lastSeenAt < MAX_RETURN_DURATION_MS) {
                return true;
            }
        } else if (batteryLevel < resumeLevel) {
            return false;
        }

        const dndConfiguration = await RoborockAutomationUtils.getDoNotDisturbConfiguration(this.robot);

        return (
            RoborockAutomationUtils.isClockUsable(cleanup.startedAt, dndConfiguration) &&
            !RoborockAutomationUtils.isDoNotDisturbActive(dndConfiguration)
        );
    }

    /**
     * @private
     * @param {TrackedCleanup} cleanup
     * @returns {Array<RoborockCommand>}
     */
    determineAdditionalPasses(cleanup) {
        const settings = this.getSettings();
        const availableSegmentIds = this.robot.state.map.getSegments().map(segment => {
            return parseInt(segment.id);
        });
        const segmentIds = cleanup.segmentIds ?? availableSegmentIds;
        const commands = [];

        for (let repeat = 1; repeat < MAX_ITERATIONS; repeat++) {
            const segments = segmentIds.filter(segmentId => {
                const iterations = settings.segments[segmentId]?.iterations ?? 1;

                return availableSegmentIds.includes(segmentId) && iterations - cleanup.iterations === repeat;
            });

            if (segments.length > 0) {
                commands.push({
                    method: "app_segment_clean",
                    args: [{segments: segments, repeat: repeat, clean_order_mode: 0}]
                });
            }
        }

        return commands;
    }

    /**
     * @private
     * @returns {Promise<void>}
     */
    async changeFanSpeedIfRequired() {
        const status = this.getStatus();
        const settings = this.getSettings();

        if (!settings.enabled || status?.value !== STATUS.CLEANING || !isCleaningSegments(status)) {
            return;
        }

        const segmentId = this.findCurrentSegmentId();

        if (segmentId !== this.lastSegmentId) {
            this.lastSegmentId = segmentId;
            this.lastSegmentMapCount = 0;
        }
        this.lastSegmentMapCount++;

        if (
            segmentId === null ||
            segmentId === this.activeSegmentId ||
            this.lastSegmentMapCount < MIN_MAPS_IN_SEGMENT ||
            this.isChangingFanSpeed
        ) {
            return;
        }

        this.isChangingFanSpeed = true;
        try {
            await this.applyFanSpeed(settings.segments[segmentId]?.fanSpeed);
            this.activeSegmentId = segmentId;
        } finally {
            this.isChangingFanSpeed = false;
        }
    }

    /**
     * @private
     * @param {string} [preset] undefined for segments without a setting
     */
    async applyFanSpeed(preset) {
        const currentFanSpeed = this.getCurrentFanSpeed();
        const fanSpeed = preset !== undefined ? this.robot.fanSpeeds[preset] : this.defaultFanSpeed;

        if (fanSpeed === null || fanSpeed === undefined || fanSpeed === currentFanSpeed) {
            return;
        }

        if (this.defaultFanSpeed === null) {
            this.defaultFanSpeed = currentFanSpeed;
            this.storeProgress();
        }

        await this.sendFanSpeed(fanSpeed);
    }

    /**
     * @private
     * @param {number} fanSpeed
     */
    async sendFanSpeed(fanSpeed) {
        try {
            await this.robot.automationRunner.sendCommand(this, {method: "set_custom_mode", args: [fanSpeed]});
        } catch (e) {
            this.sentFanSpeed = null;

            throw e;
        }
    }

    /**
     * @private
     */
    async restoreFanSpeed() {
        if (this.defaultFanSpeed === null) {
            return;
        }

        if (this.defaultFanSpeed !== this.getCurrentFanSpeed()) {
            await this.sendFanSpeed(this.defaultFanSpeed);
        }

        this.defaultFanSpeed = null;
        this.storeProgress();
    }

    /**
     * @private
     * @returns {number|null}
     */
    getCurrentFanSpeed() {
        if (this.sentFanSpeed !== null && Date.now() - this.sentFanSpeed.sentAt < FAN_SPEED_REPORT_DELAY_MS) {
            return this.sentFanSpeed.value;
        }

        const fanSpeed = this.robot.state.getFirstMatchingAttribute({
            attributeClass: stateAttrs.PresetSelectionStateAttribute.name,
            attributeType: stateAttrs.PresetSelectionStateAttribute.TYPE.FAN_SPEED
        });

        return this.robot.fanSpeeds[fanSpeed?.value] ?? fanSpeed?.customValue ?? null;
    }

    /**
     * @private
     * @returns {number|null}
     */
    findCurrentSegmentId() {
        const {map} = this.robot.state;
        const robotPosition = map.entities.find(e => {
            return e.type === entities.map.PointMapEntity.TYPE.ROBOT_POSITION;
        });

        if (robotPosition === undefined) {
            return null;
        }

        const robotX = Math.floor(robotPosition.points[0] / map.pixelSize);
        const robotY = Math.floor(robotPosition.points[1] / map.pixelSize);
        const segment = map.layers.find(layer => {
            return layer.type === entities.map.MapLayer.TYPE.SEGMENT && containsPixel(layer, robotX, robotY);
        });

        return segment !== undefined ? parseInt(segment.metaData.segmentId) : null;
    }

    /**
     * @private
     * @returns {import("../../entities/state/attributes/StatusStateAttribute")|null}
     */
    getStatus() {
        return this.robot.state.getFirstMatchingAttributeByConstructor(stateAttrs.StatusStateAttribute);
    }

    /**
     * @private
     * @param {Array<number>|null} segmentIds
     * @param {number} iterations
     */
    trackCleanup(segmentIds, iterations) {
        if (!this.getSettings().enabled) {
            return;
        }

        this.cleanup = {
            startedAt: Date.now(),
            lastSeenAt: 0,
            segmentIds: segmentIds,
            iterations: iterations,
            additionalPasses: null,
            recordChecks: 0,
            isWaitingForBattery: false
        };
        this.storeProgress();
    }

    /**
     * @private
     */
    forgetCleanup() {
        if (this.cleanup !== null) {
            this.cleanup = null;
            this.storeProgress();
        }
    }

    /**
     * @private
     */
    storeProgress() {
        RoborockAutomationUtils.writeStoredData(this.robot.config, PROGRESS_KEY, {
            cleanup: this.cleanup ?? undefined,
            defaultFanSpeed: this.defaultFanSpeed ?? undefined
        });
    }
}

/**
 * @param {import("../../entities/state/attributes/StatusStateAttribute")} status
 * @returns {boolean} false for e.g. zone cleanups
 */
function isCleaningSegments(status) {
    return status.flag === FLAG.NONE || status.flag === FLAG.SEGMENT;
}

/**
 * @param {import("../../entities/map/MapLayer")} layer
 * @param {number} x
 * @param {number} y
 * @returns {boolean}
 */
function containsPixel(layer, x, y) {
    // Each run of pixels consists of its first x, its y and its length
    for (let i = 0; i < layer.compressedPixels.length; i += 3) {
        const startX = layer.compressedPixels[i];

        if (layer.compressedPixels[i + 1] === y && x >= startX && x < startX + layer.compressedPixels[i + 2]) {
            return true;
        }
    }

    return false;
}

const SETTINGS_KEY = "segmentCleaningSettings";
const PROGRESS_KEY = "segmentCleaningProgress";

const MAX_ITERATIONS = 3;

// Maps are updated about every two seconds. This ignores segments that are only passed through
const MIN_MAPS_IN_SEGMENT = 4;

// Slightly more than the interval in which the state is polled
const FAN_SPEED_REPORT_DELAY_MS = 40 * 1000;

const FIRMWARE_DOCK_LEVEL = 20;
const MIN_USABLE_BATTERY = 10;

const MAX_CLEANUP_DURATION_MS = 16 * 60 * 60 * 1000;
const MAX_RETURN_DURATION_MS = 10 * 60 * 1000;
const START_TIMEOUT_MS = 5 * 60 * 1000;
const RECORD_TOLERANCE_MS = 2 * 60 * 1000;
const MAX_RECORD_CHECKS = 4;

RoborockSegmentCleaningController.MAX_ITERATIONS = MAX_ITERATIONS;

module.exports = RoborockSegmentCleaningController;
