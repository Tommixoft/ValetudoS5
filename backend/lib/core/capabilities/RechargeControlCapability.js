const Capability = require("./Capability");
const NotImplementedError = require("../NotImplementedError");

/**
 * Control when the robot recharges during a cleanup and when it continues
 *
 * @template {import("../ValetudoRobot")} T
 * @extends Capability<T>
 */
class RechargeControlCapability extends Capability {
    /**
     * @abstract
     * @returns {Promise<RechargeState>}
     */
    async getState() {
        throw new NotImplementedError();
    }

    /**
     * @abstract
     * @param {object} levels Levels that are undefined stay unchanged
     * @param {number|null} [levels.dockLevel] null to let the firmware decide
     * @param {number} [levels.resumeLevel]
     * @returns {Promise<void>}
     */
    async setLevels(levels) {
        throw new NotImplementedError();
    }

    /**
     * Continue the interrupted cleanup without waiting for the resume level
     *
     * @abstract
     * @returns {Promise<void>}
     */
    async continueCleanup() {
        throw new NotImplementedError();
    }

    /**
     * Do not continue the interrupted cleanup
     *
     * @abstract
     * @returns {Promise<void>}
     */
    async cancelCleanup() {
        throw new NotImplementedError();
    }

    /**
     * @returns {RechargeControlCapabilityProperties}
     */
    getProperties() {
        return {
            dockLevels: [],
            resumeLevels: []
        };
    }

    getType() {
        return RechargeControlCapability.TYPE;
    }
}

RechargeControlCapability.TYPE = "RechargeControlCapability";

/**
 *  @typedef {string} RechargeStatus
 *  @enum {string}
 *
 */
RechargeControlCapability.STATUS = Object.freeze({
    NONE: "none",
    RETURNING: "returning",
    RECHARGING: "recharging",
    WAITING: "waiting"
});

module.exports = RechargeControlCapability;

/**
 * @typedef {object} RechargeState
 *
 * @property {number|null} dockLevel null if the firmware decides
 * @property {number} resumeLevel
 * @property {RechargeStatus} status waiting means until the end of the do not disturb time
 */

/**
 * @typedef {object} RechargeControlCapabilityProperties
 *
 * @property {Array<number>} dockLevels
 * @property {Array<number>} resumeLevels
 */
