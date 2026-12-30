const HighResolutionManualControlCapability = require("../../../core/capabilities/HighResolutionManualControlCapability");
const {PointMapEntity} = require("../../../entities/map");

/**
 * @extends HighResolutionManualControlCapability<import("../MockValetudoRobot")>
 */
class MockHighResolutionManualControlCapability extends HighResolutionManualControlCapability {
    /**
     * @param {object} options
     * @param {import("../MockValetudoRobot")} options.robot
     * @class
     */
    constructor(options) {
        super(options);

        this.active = false;
    }

    /**
     * @returns {Promise<void>}
     */
    async enableManualControl() {
        this.active = true;
    }

    /**
     * @returns {Promise<void>}
     */
    async disableManualControl() {
        this.active = false;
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
        if (!this.active) {
            throw new Error("Manual control mode is not active.");
        }

        const map = this.robot.state.map;
        const robotEntity = map.entities.find(e => {
            return e.type === PointMapEntity.TYPE.ROBOT_POSITION;
        });

        const angle = (robotEntity.metaData.angle + vector.angle / 4 + 360) % 360;
        const distance = vector.velocity * map.pixelSize * 10;

        robotEntity.points = [
            Math.round(robotEntity.points[0] + Math.cos((angle - 90) * Math.PI / 180) * distance),
            Math.round(robotEntity.points[1] + Math.sin((angle - 90) * Math.PI / 180) * distance)
        ];
        robotEntity.metaData.angle = angle;

        this.robot.emitMapUpdated();
    }
}

module.exports = MockHighResolutionManualControlCapability;
