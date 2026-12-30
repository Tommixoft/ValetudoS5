const DoNotDisturbCapability = require("../../core/capabilities/DoNotDisturbCapability");
const entities = require("../../entities");
const Logger = require("../../Logger");
const RoborockCleanupProgress = require("./RoborockCleanupProgress");
const Tools = require("../../utils/Tools");

const stateAttrs = entities.state.attributes;
const STATUS = stateAttrs.StatusStateAttribute.VALUE;
const FLAG = stateAttrs.StatusStateAttribute.FLAG;

/**
 * @typedef {import("./RoborockCleanupProgress").RoborockCommand} RoborockCommand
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
 */

/**
 * The firmware returns to the dock at 20% battery and resumes at 80%. Neither can be configured.
 * This sends the robot to the dock at a higher level and continues the cleanup at a custom one.
 *
 * The firmware remembers an interrupted cleanup if it decided to recharge by itself, but it may forget it when it
 * was told to return to the dock. In that case, the rooms or zones that were not finished are started as a new cleanup.
 *
 * A pending recharge is stored in the configuration, because the robot reboots every night, which can happen while
 * waiting for the end of the do not disturb time.
 */
class RoborockRechargeController {
    /**
     * @param {object} options
     * @param {import("./RoborockValetudoRobot")} options.robot
     */
    constructor(options) {
        this.robot = options.robot;

        /** @type {Recharge|null} */
        this.recharge = null;
        /** @type {RoborockCommand|null} */
        this.lastCleanupCommand = null;
        /** @type {string|null} */
        this.lastCleanupFlag = null;
        /** @type {RoborockCommand|null} */
        this.lastContinuedCleanup = null;
        this.rechargeCount = 0;

        // Only ever true after the battery was above the dock level during the current cleanup.
        // This way, a cleanup that the user starts or continues with less battery than that is left alone
        this.dockingArmed = false;

        // The status is not reliable until the firmware has fully started
        this.remainingStartupChecks = 0;
        this.hasWarnedAboutClock = false;

        this.isSendingOwnCommand = false;
        this.isShutdown = false;
        this.nextCheckTimeout = undefined;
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

        if (settings.dockLevel !== undefined && settings.resumeLevel - settings.dockLevel < MIN_LEVEL_DIFFERENCE) {
            throw new Error(
                `The resume level (${settings.resumeLevel}%) has to be at least ${MIN_LEVEL_DIFFERENCE}% above the dock level (${settings.dockLevel}%).`
            );
        }

        this.storeData({...this.getStoredData(), ...settings});
    }

    /**
     * @public
     */
    start() {
        const pendingRecharge = this.getStoredData().pendingRecharge;

        if (pendingRecharge !== undefined) {
            Logger.info("Restored a recharge that was pending before the restart");

            this.recharge = pendingRecharge.recharge;
            this.rechargeCount = pendingRecharge.rechargeCount;
            this.lastCleanupCommand = pendingRecharge.lastCleanupCommand;
            this.lastContinuedCleanup = pendingRecharge.lastContinuedCleanup;
            this.remainingStartupChecks = STARTUP_CHECKS;
        }

        this.scheduleNextCheck();
    }

    /**
     * @public
     */
    shutdown() {
        this.isShutdown = true;

        clearTimeout(this.nextCheckTimeout);
    }

    /**
     * Has to be called for every command sent to the robot, as commands by the user take precedence over a recharge
     *
     * @public
     * @param {string} method
     * @param {any} args
     */
    handleCommand(method, args) {
        if (this.isSendingOwnCommand || !USER_COMMANDS.includes(method)) {
            return;
        }

        this.dockingArmed = false;

        if (CLEANUP_COMMANDS.includes(method)) {
            this.lastCleanupCommand = {method: method, args: args};
            this.resetCleanup();
        }

        this.cancelRecharge(`Received command ${method}`);
    }

    /**
     * Has to be called when the firmware itself returns to the dock because of a low battery
     *
     * @public
     */
    handleLowBatteryReturn() {
        if (this.getSettings().dockLevel !== undefined && this.recharge === null) {
            Logger.info("The robot returns to the dock because of a low battery");

            this.beginRecharge(this.determineRemainingCleanup());
        }
    }

    /**
     * @private
     */
    scheduleNextCheck() {
        if (this.isShutdown) {
            return;
        }

        this.nextCheckTimeout = setTimeout(() => {
            this.dockOrResumeIfRequired().catch(e => {
                Logger.warn("Error while checking if the robot needs to recharge", e);
            }).finally(() => {
                this.scheduleNextCheck();
            });
        }, CHECK_INTERVAL_MS);
    }

    /**
     * @public
     * @returns {Promise<void>}
     */
    async dockOrResumeIfRequired() {
        const settings = this.getSettings();

        if (settings.dockLevel === undefined) {
            this.cancelRecharge("Custom recharge levels were turned off");

            return;
        }

        try {
            await this.robot.pollState();
        } catch (e) {
            Logger.debug("Unable to poll the state for the recharge check", e);

            return;
        }

        if (this.isShutdown) {
            return;
        }

        const status = this.robot.state.getFirstMatchingAttributeByConstructor(stateAttrs.StatusStateAttribute);
        const battery = this.robot.state.getFirstMatchingAttributeByConstructor(stateAttrs.BatteryStateAttribute);

        if (!status || !battery) {
            return;
        }

        if (this.recharge === null) {
            await this.dockIfRequired(status, battery.level, settings);
        } else {
            await this.continueRecharge(this.recharge, status, battery.level, settings);
        }

        this.remainingStartupChecks = Math.max(0, this.remainingStartupChecks - 1);
    }

    /**
     * @private
     * @param {import("../../entities/state/attributes/StatusStateAttribute")} status
     * @param {number} batteryLevel
     * @param {RechargeSettings} settings
     */
    async dockIfRequired(status, batteryLevel, settings) {
        if (status.value === STATUS.DOCKED || status.value === STATUS.IDLE) {
            this.resetCleanup();
        }
        if (status.value !== STATUS.CLEANING) {
            return;
        }

        this.lastCleanupFlag = status.flag;

        if (status.flag === FLAG.SPOT) {
            return;
        }
        if (batteryLevel > settings.dockLevel) {
            this.dockingArmed = true;

            return;
        }
        if (!this.dockingArmed) {
            return;
        }

        const remainingCleanup = this.determineRemainingCleanup();

        if (remainingCleanup === null) {
            this.dockingArmed = false;
            Logger.warn("Not returning to the dock at the custom level, because there are no unfinished rooms or zones known to continue with. The robot will now continue until the battery is low.");

            return;
        }
        if (this.rechargeCount >= MAX_RECHARGES_PER_CLEANUP) {
            this.dockingArmed = false;
            Logger.warn(`The robot already recharged ${this.rechargeCount} times during this cleanup. It will now continue until the battery is low.`);

            return;
        }
        if (this.lastContinuedCleanup !== null && isSameCommand(this.lastContinuedCleanup, remainingCleanup)) {
            this.dockingArmed = false;
            Logger.warn("The robot did not finish a single room or zone since the last recharge. It will now continue until the battery is low.");

            return;
        }

        Logger.info(`Battery at ${batteryLevel}%. Returning to the dock to recharge to ${settings.resumeLevel}%`);
        this.beginRecharge(remainingCleanup);

        await this.sendOwnCommand({method: "app_charge", args: []});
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
        if (recharge.resumeAttempts >= MAX_RESUME_ATTEMPTS) {
            this.cancelRecharge(`The robot did not continue after ${recharge.resumeAttempts} attempts`);

            return;
        }

        const dndConfiguration = await this.robot.capabilities[DoNotDisturbCapability.TYPE].getDndConfiguration();

        // The user might have intervened in the meantime
        if (this.recharge !== recharge || this.isShutdown) {
            return;
        }
        if (!isClockUsable(recharge, dndConfiguration)) {
            if (!this.hasWarnedAboutClock) {
                this.hasWarnedAboutClock = true;
                Logger.warn("The cleanup can not be continued until the time of the robot is set. Check the NTP settings if this does not resolve itself.");
            }

            return;
        }
        if (isDoNotDisturbActive(dndConfiguration)) {
            Logger.debug("Waiting for the end of the do not disturb time before continuing the cleanup");

            return;
        }

        const isRememberedByFirmware = status.flag === FLAG.RESUMABLE && recharge.resumeAttempts === 0;
        const command = isRememberedByFirmware ? getFirmwareResumeCommand(status) : recharge.remainingCleanup;

        if (command === null) {
            this.cancelRecharge("The firmware forgot the cleanup and there are no unfinished rooms or zones known");

            return;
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

        await this.sendOwnCommand(command);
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
        return this.robot.config.get("robot").implementationSpecificConfig?.recharge ?? {};
    }

    /**
     * @private
     * @param {object} data
     */
    storeData(data) {
        const robotConfig = this.robot.config.get("robot");

        this.robot.config.set("robot", {
            ...robotConfig,
            implementationSpecificConfig: {
                ...robotConfig.implementationSpecificConfig,
                recharge: data
            }
        });
    }

    /**
     * @private
     * @param {string} reason
     */
    cancelRecharge(reason) {
        if (this.recharge !== null) {
            Logger.info(`The cleanup will not be continued automatically after recharging. ${reason}`);

            this.endRecharge();
            this.dockingArmed = false;
        }
    }

    /**
     * @private
     */
    resetCleanup() {
        this.dockingArmed = false;
        this.rechargeCount = 0;
        this.lastCleanupFlag = null;
        this.lastContinuedCleanup = null;
    }

    /**
     * @private
     * @param {RoborockCommand} command
     */
    async sendOwnCommand(command) {
        let response;

        this.isSendingOwnCommand = true;
        try {
            response = this.robot.sendCommand(command.method, command.args, {});
        } finally {
            this.isSendingOwnCommand = false;
        }

        await response;
    }
}

/**
 * After a reboot, the time might not have been synchronized yet.
 * Without it, neither the age of the recharge nor the do not disturb time can be checked
 *
 * @param {Recharge} recharge
 * @param {import("../../entities/core/ValetudoDNDConfiguration")} dndConfiguration
 * @returns {boolean}
 */
function isClockUsable(recharge, dndConfiguration) {
    const isAgeKnown = Date.now() >= recharge.startedAt;
    const isTimeOfDayKnown = Date.now() >= Tools.GET_BUILD_TIMESTAMP().getTime();

    return isAgeKnown && (isTimeOfDayKnown || !dndConfiguration.enabled);
}

/**
 * @param {import("../../entities/core/ValetudoDNDConfiguration")} dndConfiguration
 * @returns {boolean}
 */
function isDoNotDisturbActive(dndConfiguration) {
    if (!dndConfiguration.enabled) {
        return false;
    }

    const now = new Date();
    const currentMinute = now.getUTCHours() * 60 + now.getUTCMinutes();
    const startMinute = dndConfiguration.start.hour * 60 + dndConfiguration.start.minute;
    const endMinute = dndConfiguration.end.hour * 60 + dndConfiguration.end.minute;

    if (startMinute <= endMinute) {
        return currentMinute >= startMinute && currentMinute < endMinute;
    } else {
        return currentMinute >= startMinute || currentMinute < endMinute;
    }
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

const CHECK_INTERVAL_MS = 30 * 1000;
const COMMAND_GRACE_PERIOD_MS = 60 * 1000;
const STARTUP_CHECKS = 10;
const MAX_RECHARGE_DURATION_MS = 16 * 60 * 60 * 1000;
const MAX_RESUME_ATTEMPTS = 3;
const MAX_RECHARGES_PER_CLEANUP = 5;

const DEFAULT_RESUME_LEVEL = 80;
const MIN_LEVEL_DIFFERENCE = 10;

module.exports = RoborockRechargeController;
