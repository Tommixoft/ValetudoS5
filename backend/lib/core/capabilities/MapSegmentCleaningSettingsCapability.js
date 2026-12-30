const Capability = require("./Capability");
const NotImplementedError = require("../NotImplementedError");

/**
 * Clean each segment with a different fan speed and number of iterations
 *
 * @template {import("../ValetudoRobot")} T
 * @extends Capability<T>
 */
class MapSegmentCleaningSettingsCapability extends Capability {
    /**
     * @abstract
     * @returns {Promise<SegmentCleaningSettings>}
     */
    async getSettings() {
        throw new NotImplementedError();
    }

    /**
     * @abstract
     * @param {SegmentCleaningSettings} settings
     * @returns {Promise<void>}
     */
    async setSettings(settings) {
        throw new NotImplementedError();
    }

    /**
     * @returns {MapSegmentCleaningSettingsCapabilityProperties}
     */
    getProperties() {
        return {
            fanSpeeds: [],
            maxIterations: 1
        };
    }

    getType() {
        return MapSegmentCleaningSettingsCapability.TYPE;
    }
}

MapSegmentCleaningSettingsCapability.TYPE = "MapSegmentCleaningSettingsCapability";

module.exports = MapSegmentCleaningSettingsCapability;

/**
 * @typedef {object} SegmentCleaningSettings
 *
 * @property {boolean} enabled
 * @property {Object<string, {fanSpeed?: string, iterations?: number}>} segments by segment id. Everything that is missing uses the settings of the cleanup
 */

/**
 * @typedef {object} MapSegmentCleaningSettingsCapabilityProperties
 *
 * @property {Array<string>} fanSpeeds
 * @property {number} maxIterations
 */
