const FanSpeedControlCapability = require("../../../core/capabilities/FanSpeedControlCapability");
const MapSegmentCleaningSettingsCapability = require("../../../core/capabilities/MapSegmentCleaningSettingsCapability");
const RoborockSegmentCleaningController = require("../RoborockSegmentCleaningController");

/**
 * @extends MapSegmentCleaningSettingsCapability<import("../RoborockS5ValetudoRobot")>
 */
class RoborockMapSegmentCleaningSettingsCapability extends MapSegmentCleaningSettingsCapability {
    /**
     * @param {object} options
     * @param {import("../RoborockS5ValetudoRobot")} options.robot
     * @param {import("../RoborockSegmentCleaningController")} options.segmentCleaningController
     */
    constructor(options) {
        super(options);

        this.segmentCleaningController = options.segmentCleaningController;
    }

    async getSettings() {
        return this.segmentCleaningController.getSettings();
    }

    async setSettings(settings) {
        this.segmentCleaningController.updateSettings(settings);
    }

    getProperties() {
        return {
            fanSpeeds: this.robot.capabilities[FanSpeedControlCapability.TYPE].getPresets(),
            maxIterations: RoborockSegmentCleaningController.MAX_ITERATIONS
        };
    }
}

module.exports = RoborockMapSegmentCleaningSettingsCapability;
