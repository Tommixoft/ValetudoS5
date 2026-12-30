const HighResolutionManualControlCapability = require("../../../core/capabilities/HighResolutionManualControlCapability");

/**
 * @extends HighResolutionManualControlCapability<import("../RoborockValetudoRobot")>
 */
class RoborockHighResolutionManualControlCapability extends HighResolutionManualControlCapability {
    /**
     *
     * @param {object} options
     * @param {import("../RoborockValetudoRobot")} options.robot
     * @class
     */
    constructor(options) {
        super(options);

        this.sequenceId = 0;
        this.active = false;
    }

    /**
     * @returns {Promise<void>}
     */
    async enableManualControl() {
        this.sequenceId = 0;
        this.active = true;

        return this.robot.sendCommand("app_rc_start", [], {});
    }

    /**
     * @returns {Promise<void>}
     */
    async disableManualControl() {
        this.sequenceId = 0;
        this.active = false;

        return this.robot.sendCommand("app_rc_end", [], {});
    }

    /**
     * @returns {Promise<boolean>}
     */
    async manualControlActive() {
        return this.active;
    }

    /**
     * @param {import("../../../entities/core/ValetudoManualMovementVector")} vector
     * @returns {Promise<void>}
     */
    async manualControl(vector) {
        const omega = (vector.angle * (Math.PI / 180) * -1);
        let velocity = vector.velocity / 2.5; // -0.4 to 0.4
        velocity = Math.max(-1, velocity);
        velocity = Math.min(1, velocity);

        return this.robot.sendCommand("app_rc_move", [{
            omega: omega,
            velocity: velocity,
            seqnum: ++this.sequenceId
        }], {});
    }
}

module.exports = RoborockHighResolutionManualControlCapability;
