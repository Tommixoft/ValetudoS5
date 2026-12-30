const RechargeControlCapability = require("../../../core/capabilities/RechargeControlCapability");
const RoborockRechargeController = require("../RoborockRechargeController");

/**
 * @extends RechargeControlCapability<import("../RoborockS5ValetudoRobot")>
 */
class RoborockRechargeControlCapability extends RechargeControlCapability {
    /**
     * @param {object} options
     * @param {import("../RoborockS5ValetudoRobot")} options.robot
     * @param {import("../RoborockRechargeController")} options.rechargeController
     */
    constructor(options) {
        super(options);

        this.rechargeController = options.rechargeController;
    }

    async getState() {
        return this.rechargeController.getState();
    }

    async setLevels(levels) {
        const changedSettings = {};

        if (levels.dockLevel !== undefined) {
            changedSettings.dockLevel = levels.dockLevel ?? undefined;
        }
        if (levels.resumeLevel !== undefined) {
            changedSettings.resumeLevel = levels.resumeLevel;
        }

        this.rechargeController.updateSettings(changedSettings);
    }

    async continueCleanup() {
        await this.rechargeController.continueNow();
    }

    async cancelCleanup() {
        this.rechargeController.cancel();
    }

    getProperties() {
        return {
            dockLevels: RoborockRechargeController.DOCK_LEVELS,
            resumeLevels: RoborockRechargeController.RESUME_LEVELS
        };
    }
}

module.exports = RoborockRechargeControlCapability;
