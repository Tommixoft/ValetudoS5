const entities = require("../../entities");
const Logger = require("../../Logger");
const RechargeControlCapability = require("../../core/capabilities/RechargeControlCapability");
const RoborockAutomationUtils = require("./RoborockAutomationUtils");
const RoborockCleanupProgress = require("./RoborockCleanupProgress");
const RoborockFirmwareBatteryLevels = require("./RoborockFirmwareBatteryLevels");

const stateAttrs = entities.state.attributes;
const STATUS = stateAttrs.StatusStateAttribute.VALUE;
const FLAG = stateAttrs.StatusStateAttribute.FLAG;

/**
 * @typedef {import("./RoborockAutomationRunner").RoborockCommand} RoborockCommand
 */

/**
 * @typedef {object} RechargeSettings
 * @property {number} [dockLevel] undefined if the feature is turned off
 * @property {number} resumeLevel
 */

/**
 * @typedef {object} Recharge
 * @property {number} startedAt
 * @property {boolean} returnConfirmed
 * @property {RoborockCommand|null} remainingCleanup
 * @property {number} resumeAttempts
 * @property {number} lastResumeAttemptAt
 * @property {boolean} [hasManualAttempts]
 */

/**
 * The firmware returns to the dock at 20% battery and resumes at 80%. Neither can be configured.
 * This makes the robot return to the dock at a higher level and continues the cleanup at a custom one.
 *
 * The firmware remembers an interrupted cleanup if it decided to recharge by itself, but it forgets it when it is told
 * to return to the dock. Therefore, the level at which it decides to do so is changed if the firmware is a known build.
 * With any other one, the robot is told to return and the rooms or zones that were not finished are started as a new cleanup.
 *
 * A pending recharge is stored in the configuration, because the robot reboots every night, which can happen while
 * waiting for the end of the do not disturb time.
 */
class RoborockRechargeController {
    /**
     * @param {object} options
     * @param {import("./RoborockS5ValetudoRobot")} options.robot
     * @param {RoborockFirmwareBatteryLevels} [options.firmwareBatteryLevels] undefined if Valetudo doesn't run on the robot
     */
    constructor(options) {
        this.robot = options.robot;
        this.firmwareBatteryLevels = options.firmwareBatteryLevels ?? null;

        /** @type {Recharge|null} */
        this.recharge = null;
        /** @type {RoborockCommand|null} */
        this.lastCleanupCommand = null;
        /** @type {string|null} */
        this.lastCleanupFlag = null;
        /** @type {RoborockCommand|null} */
        this.lastContinuedCleanup = null;
        this.rechargeCount = 0;

        // An interrupted cleanup that is not supposed to be continued automatically
        this.isCleanupAbandoned = false;
        // The user does not want to continue it at all, but the firmware still remembers it
        this.isCleanupCancelled = false;
        this.interruptedChecks = 0;

        // Only ever true after the battery was above the dock level during the current cleanup.
        // This way, a cleanup that the user starts or continues with less battery than that is left alone
        this.dockingArmed = false;
        this.isReturnExpected = false;

        // The status is not reliable until the firmware has fully started
        this.remainingStartupChecks = 0;
        this.hasWarnedAboutClock = false;
        this.hasWarnedAboutFirmware = false;
        this.isWaitingForDoNotDisturb = false;
    }

    /**
     * @public
     * @returns {RechargeSettings}
     */
    getSettings() {
        const storedSettings = this.getStoredData();

        return {
            dockLevel: storedSettings.dockLevel,
            resumeLevel: storedSettings.resumeLevel ?? DEFAULT_RESUME_LEVEL
        };
    }

    /**
     * @public
     * @param {object} changedSettings
     * @param {number} [changedSettings.dockLevel]
     * @param {number} [changedSettings.resumeLevel]
     */
    updateSettings(changedSettings) {
        const settings = {...this.getSettings(), ...changedSettings};

        if (settings.dockLevel !== undefined && !RoborockRechargeController.DOCK_LEVELS.includes(settings.dockLevel)) {
            throw new Error(`Invalid dock level ${settings.dockLevel}`);
        }
        if (!RoborockRechargeController.RESUME_LEVELS.includes(settings.resumeLevel)) {
            throw new Error(`Invalid resume level ${settings.resumeLevel}`);
        }
        if (settings.dockLevel !== undefined && settings.resumeLevel - settings.dockLevel < MIN_LEVEL_DIFFERENCE) {
            throw new Error(
                `The resume level (${settings.resumeLevel}%) has to be at least ${MIN_LEVEL_DIFFERENCE}% above the dock level (${settings.dockLevel}%).`
            );
        }

        this.storeData({...this.getStoredData(), ...settings});

        if (settings.dockLevel === undefined) {
            this.cancelRecharge("Custom recharge levels were turned off");
            this.setCleanupAbandoned(false);
            this.isCleanupCancelled = false;
            this.restoreFirmwareLevels();
        }
    }

    /**
     * @public
     */
    start() {
        const {pendingRecharge, isCleanupAbandoned = false} = this.getStoredData();
        this.isCleanupAbandoned = isCleanupAbandoned;

        if (pendingRecharge !== undefined) {
            Logger.info("Restored a recharge that was pending before the restart");

            this.recharge = pendingRecharge.recharge;
            this.rechargeCount = pendingRecharge.rechargeCount;
            this.lastCleanupCommand = pendingRecharge.lastCleanupCommand;
            this.lastContinuedCleanup = pendingRecharge.lastContinuedCleanup;
            this.remainingStartupChecks = STARTUP_CHECKS;
        }
    }

    /**
     * Without Valetudo, nothing would continue a cleanup
     *
     * @public
     */
    shutdown() {
        if (this.getSettings().dockLevel !== undefined) {
            this.restoreFirmwareLevels();
        }
    }

    /**
     * @public
     * @returns {boolean}
     */
    needsStatePolling() {
        return this.getSettings().dockLevel !== undefined;
    }

    /**
     * @public
     * @returns {boolean}
     */
    isRechargePending() {
        return this.recharge !== null;
    }

    /**
     * @public
     * @returns {import("../../core/capabilities/RechargeControlCapability").RechargeState}
     */
    getState() {
        const settings = this.getSettings();
        const robotStatus = this.robot.state.getFirstMatchingAttributeByConstructor(stateAttrs.StatusStateAttribute);
        let status = RechargeControlCapability.STATUS.NONE;

        if (this.recharge !== null) {
            if (!this.recharge.returnConfirmed || robotStatus?.value !== STATUS.DOCKED) {
                status = RechargeControlCapability.STATUS.RETURNING;
            } else if (this.isWaitingForDoNotDisturb) {
                status = RechargeControlCapability.STATUS.WAITING;
            } else {
                status = RechargeControlCapability.STATUS.RECHARGING;
            }
        }

        return {
            dockLevel: settings.dockLevel ?? null,
            resumeLevel: settings.resumeLevel,
            status: status
        };
    }

    /**
     * Continues the cleanup right away without waiting for the resume level or the end of the do not disturb time
     *
     * @public
     * @returns {Promise<void>}
     */
    async continueNow() {
        const recharge = this.recharge;

        if (recharge === null) {
            throw new Error("There is no cleanup waiting to be continued");
        }

        await this.robot.pollState();

        const status = this.robot.state.getFirstMatchingAttributeByConstructor(stateAttrs.StatusStateAttribute);
        const battery = this.robot.state.getFirstMatchingAttributeByConstructor(stateAttrs.BatteryStateAttribute);

        if (this.recharge !== recharge || status?.value !== STATUS.DOCKED) {
            throw new Error("The cleanup can only be continued while the robot is docked");
        }

        if (Date.now() - recharge.lastResumeAttemptAt < COMMAND_GRACE_PERIOD_MS) {
            return;
        }

        recharge.returnConfirmed = true;
        recharge.hasManualAttempts = true;
        const wasSent = await this.sendResumeCommand(recharge, status, battery.level);

        // The user decided to continue with less battery, so not finishing a room with it does not mean that recharging is pointless
        this.lastContinuedCleanup = null;
        this.storePendingRecharge();

        if (!wasSent) {
            throw new Error("There are no unfinished rooms or zones known to continue with");
        }
    }

    /**
     * Leaves the robot in the dock
     *
     * @public
     */
    cancel() {
        this.cancelRecharge("It was cancelled by the user");
        this.setCleanupAbandoned(true);
        this.isCleanupCancelled = this.isCleanupAbandoned;
    }

    /**
     * Commands by the user take precedence over a recharge
     *
     * @public
     * @param {RoborockCommand} command
     * @param {import("./RoborockAutomationRunner").RoborockAutomation|null} sender
     */
    handleCommand(command, sender) {
        if (sender === this || !USER_COMMANDS.includes(command.method)) {
            return;
        }

        const isCleanupCommand = CLEANUP_COMMANDS.includes(command.method);

        this.dockingArmed = false;
        this.isReturnExpected = false;

        if (isCleanupCommand) {
            this.lastCleanupCommand = command;
            this.resetCleanup();
        }

        this.cancelRecharge(`Received command ${command.method}`);
        this.setCleanupAbandoned(!isCleanupCommand);
        this.isCleanupCancelled = false;
        this.interruptedChecks = 0;
    }

    /**
     * Has to be called when the firmware itself returns to the dock because of a low battery
     *
     * @public
     */
    handleLowBatteryReturn() {
        if (this.getSettings().dockLevel !== undefined && this.recharge === null) {
            const battery = this.robot.state.getFirstMatchingAttributeByConstructor(stateAttrs.BatteryStateAttribute);

            Logger.info(`Battery at ${battery?.level}%. The robot returns to the dock to recharge to ${this.getSettings().resumeLevel}%`);

            this.beginRecharge(this.determineRemainingCleanup());
        }
    }

    /**
     * @public
     * @param {import("../../entities/state/attributes/StatusStateAttribute")} status
     * @param {number} batteryLevel
     * @returns {Promise<void>}
     */
    async handleState(status, batteryLevel) {
        const settings = this.getSettings();

        if (settings.dockLevel === undefined) {
            return;
        }

        const isReturnHandledByFirmware = this.updateFirmwareLevels(status, batteryLevel, settings.dockLevel);

        await this.handleInterruptedCleanup(status);

        if (this.recharge === null) {
            await this.dockIfRequired(status, batteryLevel, settings, isReturnHandledByFirmware);
        } else {
            await this.continueRecharge(this.recharge, status, batteryLevel, settings);
        }

        this.remainingStartupChecks = Math.max(0, this.remainingStartupChecks - 1);
    }

    /**
     * Usually, the robot reports that it returns because of a low battery, but Valetudo might not have been running or not
     * have been in charge of recharging back then. If it does not let the firmware continue, it has to take over the cleanup
     *
     * @private
     * @param {import("../../entities/state/attributes/StatusStateAttribute")} status
     */
    async handleInterruptedCleanup(status) {
        this.interruptedChecks = isDockedDuringCleanup(status) ? this.interruptedChecks + 1 : 0;

        // When sent home with the button on the robot, the firmware only ends the cleanup once it is actually charging
        if (this.recharge !== null || this.interruptedChecks < MIN_INTERRUPTED_CHECKS) {
            return;
        }

        if (this.isCleanupCancelled) {
            await this.robot.automationRunner.sendCommand(this, {method: "app_stop", args: []});
            this.isCleanupCancelled = false;
        } else if (this.firmwareBatteryLevels !== null && !this.isCleanupAbandoned) {
            Logger.info(`Taking over a cleanup that was interrupted by a low battery. It will continue at ${this.getSettings().resumeLevel}%`);

            this.beginRecharge(this.determineRemainingCleanup());
        }
    }

    /**
     * The firmware only returns if the battery drops to the level while it is set. Therefore, a custom one may only be set
     * while the battery is above it. Otherwise, the robot would neither return at the custom nor at the original level.
     *
     * @private
     * @param {import("../../entities/state/attributes/StatusStateAttribute")} status
     * @param {number} batteryLevel
     * @param {number} dockLevel
     * @returns {boolean} false if the robot has to be told to return to the dock
     */
    updateFirmwareLevels(status, batteryLevel, dockLevel) {
        if (this.firmwareBatteryLevels === null) {
            return false;
        }

        const isCustomLevelRequired = (
            status.value === STATUS.CLEANING &&
            status.flag !== FLAG.SPOT &&
            this.rechargeCount < MAX_RECHARGES_PER_CLEANUP &&
            (batteryLevel > dockLevel || this.dockingArmed)
        );

        try {
            const isSupported = this.firmwareBatteryLevels.setLevels({
                dock: isCustomLevelRequired ? dockLevel : RoborockFirmwareBatteryLevels.ORIGINAL_LEVELS.dock,
                // The firmware would not wait for the custom level and end the cleanup instead of continuing it a third time
                resume: RoborockFirmwareBatteryLevels.NEVER
            });

            if (!isSupported) {
                this.firmwareBatteryLevels = null;
                Logger.info("The battery levels of this firmware version can't be changed. After recharging, the room or zone that the robot was in is cleaned from the start.");
            }
            this.hasWarnedAboutFirmware = false;

            return isSupported;
        } catch (e) {
            if (!this.hasWarnedAboutFirmware) {
                this.hasWarnedAboutFirmware = true;
                Logger.warn("Unable to change the battery levels of the firmware", e);
            }

            // Telling the robot to return would lose the progress, which is worse than returning later
            return true;
        }
    }

    /**
     * @private
     */
    restoreFirmwareLevels() {
        try {
            this.firmwareBatteryLevels?.setLevels(RoborockFirmwareBatteryLevels.ORIGINAL_LEVELS);
        } catch (e) {
            Logger.warn("Unable to restore the battery levels of the firmware", e);
        }
    }

    /**
     * @private
     * @param {import("../../entities/state/attributes/StatusStateAttribute")} status
     * @param {number} batteryLevel
     * @param {RechargeSettings} settings
     * @param {boolean} isReturnHandledByFirmware
     */
    async dockIfRequired(status, batteryLevel, settings, isReturnHandledByFirmware) {
        if ((status.value === STATUS.DOCKED && !isDockedDuringCleanup(status)) || status.value === STATUS.IDLE) {
            this.resetCleanup();
        }
        if (status.value !== STATUS.CLEANING) {
            return;
        }

        this.lastCleanupFlag = status.flag;
        this.setCleanupAbandoned(false);
        this.isCleanupCancelled = false;

        if (status.flag === FLAG.SPOT) {
            return;
        }
        if (batteryLevel > settings.dockLevel) {
            this.dockingArmed = true;

            return;
        }
        if (!this.dockingArmed) {
            if (this.isReturnExpected) {
                this.isReturnExpected = false;
                Logger.warn("The robot did not return to the dock at the custom level. It will now continue until the battery is low.");
            }

            return;
        }
        if (this.rechargeCount >= MAX_RECHARGES_PER_CLEANUP) {
            this.dockingArmed = false;
            Logger.warn(`The robot already recharged ${this.rechargeCount} times during this cleanup. It will now continue until the battery is low.`);

            return;
        }
        if (isReturnHandledByFirmware) {
            // It might be about to return right now
            this.dockingArmed = false;
            this.isReturnExpected = true;

            return;
        }

        const remainingCleanup = this.determineRemainingCleanup();

        if (remainingCleanup === null) {
            this.dockingArmed = false;
            Logger.warn("Not returning to the dock at the custom level, because there are no unfinished rooms or zones known to continue with. The robot will now continue until the battery is low.");

            return;
        }
        if (this.lastContinuedCleanup !== null && isSameCommand(this.lastContinuedCleanup, remainingCleanup)) {
            this.dockingArmed = false;
            Logger.warn("The robot did not finish a single room or zone since the last recharge. It will now continue until the battery is low.");

            return;
        }

        Logger.info(`Battery at ${batteryLevel}%. Returning to the dock to recharge to ${settings.resumeLevel}%`);
        this.beginRecharge(remainingCleanup);

        await this.robot.automationRunner.sendCommand(this, {method: "app_charge", args: []});
    }

    /**
     * @private
     * @param {Recharge} recharge
     * @param {import("../../entities/state/attributes/StatusStateAttribute")} status
     * @param {number} batteryLevel
     * @param {RechargeSettings} settings
     */
    async continueRecharge(recharge, status, batteryLevel, settings) {
        const isWaitingForReturn = !recharge.returnConfirmed && Date.now() - recharge.startedAt < COMMAND_GRACE_PERIOD_MS;
        const isWaitingForResume = Date.now() - recharge.lastResumeAttemptAt < COMMAND_GRACE_PERIOD_MS;

        if (Date.now() - recharge.startedAt > MAX_RECHARGE_DURATION_MS) {
            this.cancelRecharge("It took too long");

            return;
        }

        switch (status.value) {
            case STATUS.RETURNING:
            case STATUS.DOCKED:
                if (!recharge.returnConfirmed) {
                    recharge.returnConfirmed = true;
                    this.rechargeCount++;
                    this.storePendingRecharge();
                }

                if (status.value === STATUS.DOCKED && batteryLevel >= settings.resumeLevel && !isWaitingForResume) {
                    await this.resumeCleanup(recharge, status, batteryLevel);
                }
                break;
            case STATUS.CLEANING:
                if (recharge.returnConfirmed) {
                    Logger.info(`The cleanup continues with the battery at ${batteryLevel}%`);
                    this.endRecharge();
                    this.dockingArmed = batteryLevel > settings.dockLevel;
                } else if (!isWaitingForReturn) {
                    Logger.warn("The robot did not return to the dock. Trying again.");
                    this.endRecharge();
                }
                break;
            case STATUS.ERROR:
                // Can be resolved by the user, after which the robot continues to the dock
                break;
            default:
                if (!isWaitingForReturn && !isWaitingForResume && this.remainingStartupChecks === 0) {
                    this.cancelRecharge(`The robot is now ${status.value}`);
                }
        }
    }

    /**
     * @private
     * @param {Recharge} recharge
     * @param {import("../../entities/state/attributes/StatusStateAttribute")} status
     * @param {number} batteryLevel
     */
    async resumeCleanup(recharge, status, batteryLevel) {
        // Attempts by the user might have only failed because of a low battery
        if (recharge.hasManualAttempts) {
            recharge.hasManualAttempts = false;
            recharge.resumeAttempts = 0;
        }
        if (recharge.resumeAttempts >= MAX_RESUME_ATTEMPTS) {
            this.cancelRecharge(`The robot did not continue after ${recharge.resumeAttempts} attempts`);

            return;
        }

        const dndConfiguration = await RoborockAutomationUtils.getDoNotDisturbConfiguration(this.robot);

        // The user might have intervened in the meantime
        if (
            this.recharge !== recharge ||
            recharge.hasManualAttempts ||
            this.robot.automationRunner.isShutdown
        ) {
            return;
        }
        if (!RoborockAutomationUtils.isClockUsable(recharge.startedAt, dndConfiguration)) {
            if (!this.hasWarnedAboutClock) {
                this.hasWarnedAboutClock = true;
                Logger.warn("The cleanup can not be continued until the time of the robot is set. Check the NTP settings if this does not resolve itself.");
            }

            return;
        }
        if (RoborockAutomationUtils.isDoNotDisturbActive(dndConfiguration)) {
            this.isWaitingForDoNotDisturb = true;

            return;
        }

        await this.sendResumeCommand(recharge, status, batteryLevel);
    }

    /**
     * @private
     * @param {Recharge} recharge
     * @param {import("../../entities/state/attributes/StatusStateAttribute")} status
     * @param {number} batteryLevel
     * @returns {Promise<boolean>} false if there is nothing to continue with
     */
    async sendResumeCommand(recharge, status, batteryLevel) {
        // Starting a new cleanup loses the progress, so it is only the last resort if the robot does not continue
        const isRememberedByFirmware = (
            status.flag === FLAG.RESUMABLE &&
            (recharge.resumeAttempts < MAX_RESUME_ATTEMPTS - 1 || recharge.remainingCleanup === null)
        );
        const command = isRememberedByFirmware ? getFirmwareResumeCommand(status) : recharge.remainingCleanup;

        if (command === null) {
            this.cancelRecharge("The firmware forgot the cleanup and there are no unfinished rooms or zones known");

            return false;
        }

        Logger.info(`Battery at ${batteryLevel}%. Continuing the cleanup with ${command.method}`, command.args);
        recharge.resumeAttempts++;
        recharge.lastResumeAttemptAt = Date.now();

        if (isRememberedByFirmware) {
            this.lastContinuedCleanup = null;
        } else {
            this.lastContinuedCleanup = command;
            this.lastCleanupCommand = command;
        }
        this.storePendingRecharge();

        await this.robot.automationRunner.sendCommand(this, command);

        return true;
    }

    /**
     * @private
     * @returns {RoborockCommand|null}
     */
    determineRemainingCleanup() {
        let cleanupCommand = null;

        if (this.lastCleanupFlag === FLAG.NONE) {
            // Full cleanups can also be started with the button on the robot, so there might not be a matching command
            cleanupCommand = {method: "app_start", args: []};
        } else if (
            (this.lastCleanupFlag === FLAG.SEGMENT && this.lastCleanupCommand?.method === "app_segment_clean") ||
            (this.lastCleanupFlag === FLAG.ZONE && this.lastCleanupCommand?.method === "app_zoned_clean")
        ) {
            cleanupCommand = this.lastCleanupCommand;
        }

        if (cleanupCommand === null) {
            return null;
        }

        return new RoborockCleanupProgress(this.robot.state.map).getRemainingCleanupCommand(cleanupCommand);
    }

    /**
     * @private
     * @param {RoborockCommand|null} remainingCleanup
     */
    beginRecharge(remainingCleanup) {
        this.isReturnExpected = false;
        this.isWaitingForDoNotDisturb = false;
        this.recharge = {
            startedAt: Date.now(),
            returnConfirmed: false,
            remainingCleanup: remainingCleanup,
            resumeAttempts: 0,
            lastResumeAttemptAt: 0
        };
        this.storePendingRecharge();
    }

    /**
     * @private
     */
    endRecharge() {
        this.recharge = null;
        this.storePendingRecharge();
    }

    /**
     * @private
     */
    storePendingRecharge() {
        const {pendingRecharge, ...data} = this.getStoredData();

        if (this.recharge !== null) {
            this.storeData({
                ...data,
                pendingRecharge: {
                    recharge: this.recharge,
                    rechargeCount: this.rechargeCount,
                    lastCleanupCommand: this.lastCleanupCommand,
                    lastContinuedCleanup: this.lastContinuedCleanup
                }
            });
        } else if (pendingRecharge !== undefined) {
            this.storeData(data);
        }
    }

    /**
     * @private
     * @returns {any}
     */
    getStoredData() {
        return RoborockAutomationUtils.readStoredData(this.robot.config, "recharge");
    }

    /**
     * @private
     * @param {object} data
     */
    storeData(data) {
        RoborockAutomationUtils.writeStoredData(this.robot.config, "recharge", data);
    }

    /**
     * @private
     * @param {string} reason
     */
    cancelRecharge(reason) {
        if (this.recharge !== null) {
            Logger.info(`Valetudo will not continue the cleanup after recharging. ${reason}`);

            this.endRecharge();
            this.dockingArmed = false;
            this.setCleanupAbandoned(true);
        }
    }

    /**
     * This is stored, because the firmware still remembers the cleanup after a restart of Valetudo.
     * Without a custom level, there is nothing to abandon, as only the firmware decides if it continues
     *
     * @private
     * @param {boolean} isAbandoned
     */
    setCleanupAbandoned(isAbandoned) {
        const newValue = isAbandoned && this.getSettings().dockLevel !== undefined;

        if (this.isCleanupAbandoned !== newValue) {
            this.isCleanupAbandoned = newValue;
            this.storeData({...this.getStoredData(), isCleanupAbandoned: newValue || undefined});
        }
    }

    /**
     * @private
     */
    resetCleanup() {
        this.dockingArmed = false;
        this.isReturnExpected = false;
        this.rechargeCount = 0;
        this.lastCleanupFlag = null;
        this.lastContinuedCleanup = null;
    }
}

/**
 * @param {import("../../entities/state/attributes/StatusStateAttribute")} status
 * @returns {boolean}
 */
function isDockedDuringCleanup(status) {
    return status.value === STATUS.DOCKED && status.flag === FLAG.RESUMABLE;
}

/**
 * @param {import("../../entities/state/attributes/StatusStateAttribute")} status
 * @returns {RoborockCommand}
 */
function getFirmwareResumeCommand(status) {
    if (status.metaData.zoned === true) {
        return {method: "resume_zoned_clean", args: []};
    } else if (status.metaData.segment_cleaning === true) {
        return {method: "resume_segment_clean", args: []};
    } else {
        return {method: "app_start", args: []};
    }
}

/**
 * @param {RoborockCommand|null} a
 * @param {RoborockCommand|null} b
 * @returns {boolean}
 */
function isSameCommand(a, b) {
    return JSON.stringify(a) === JSON.stringify(b);
}

const CLEANUP_COMMANDS = ["app_start", "app_segment_clean", "app_zoned_clean"];
// Everything that starts, stops or moves the robot or changes the rooms on the map
const USER_COMMANDS = [
    ...CLEANUP_COMMANDS,
    "app_charge",
    "app_goto_target",
    "app_pause",
    "app_rc_start",
    "app_stop",
    "manual_segment_map",
    "merge_segment",
    "recover_map",
    "reset_map",
    "resume_segment_clean",
    "resume_zoned_clean",
    "set_lab_status",
    "split_segment"
];

const COMMAND_GRACE_PERIOD_MS = 60 * 1000;
const STARTUP_CHECKS = 10;
const MIN_INTERRUPTED_CHECKS = 4;
const MAX_RECHARGE_DURATION_MS = 16 * 60 * 60 * 1000;
const MAX_RESUME_ATTEMPTS = 3;
const MAX_RECHARGES_PER_CLEANUP = 5;

const DEFAULT_RESUME_LEVEL = 80;
const MIN_LEVEL_DIFFERENCE = 10;

/**
 * @param {number} min
 * @param {number} max
 * @returns {Array<number>}
 */
function getLevels(min, max) {
    const levels = [];

    for (let level = min; level <= max; level += 5) {
        levels.push(level);
    }

    return levels;
}

// The firmware always returns to the dock at 20%
RoborockRechargeController.DOCK_LEVELS = getLevels(25, 90);
RoborockRechargeController.RESUME_LEVELS = getLevels(35, 100);

module.exports = RoborockRechargeController;
