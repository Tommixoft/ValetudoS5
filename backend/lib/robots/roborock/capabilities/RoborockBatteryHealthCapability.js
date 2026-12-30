const BatteryHealthCapability = require("../../../core/capabilities/BatteryHealthCapability");

/**
 * @extends BatteryHealthCapability<import("../RoborockS5ValetudoRobot")>
 */
class RoborockBatteryHealthCapability extends BatteryHealthCapability {
    /**
     * @param {object} options
     * @param {import("../RoborockS5ValetudoRobot")} options.robot
     * @param {import("../RoborockBatteryHealthMonitor")} options.batteryHealthMonitor
     */
    constructor(options) {
        super(options);

        this.batteryHealthMonitor = options.batteryHealthMonitor;
    }

    async getBatteryHealth() {
        return this.batteryHealthMonitor.getHealth();
    }

    async reset() {
        this.batteryHealthMonitor.reset();
    }
}

module.exports = RoborockBatteryHealthCapability;
