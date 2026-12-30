const Capability = require("./Capability");
const NotImplementedError = require("../NotImplementedError");

/**
 * Shows how much the robot gets done with its battery and how that changes over time
 *
 * @template {import("../ValetudoRobot")} T
 * @extends Capability<T>
 */
class BatteryHealthCapability extends Capability {
    /**
     * @abstract
     * @returns {Promise<BatteryHealth>}
     */
    async getBatteryHealth() {
        throw new NotImplementedError();
    }

    /**
     * Forget all measurements, e.g. because the battery was replaced
     *
     * @abstract
     * @returns {Promise<void>}
     */
    async reset() {
        throw new NotImplementedError();
    }

    getType() {
        return BatteryHealthCapability.TYPE;
    }
}

BatteryHealthCapability.TYPE = "BatteryHealthCapability";

module.exports = BatteryHealthCapability;

/**
 * @typedef {object} BatteryMeasurement
 *
 * @property {string} timestamp
 * @property {number} batteryUsed in percent
 * @property {number} duration in seconds
 * @property {number} area in cm²
 * @property {string} fanSpeed "mixed" if there was no predominant one
 */

/**
 * @typedef {object} BatteryHealth
 *
 * @property {number|null} change of the cleaning time per charge since the first measurements in percent. null if there are not enough yet
 * @property {Array<BatteryMeasurement>} measurements from old to new
 */
