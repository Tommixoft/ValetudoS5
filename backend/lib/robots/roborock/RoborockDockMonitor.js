const entities = require("../../entities");

const stateAttrs = entities.state.attributes;

/**
 * The firmware neither reports for how long the robot has been docked nor reliably when it arrived in the dock.
 * This makes sure that the arrival is noticed and remembers when that was
 */
class RoborockDockMonitor {
    /**
     * @param {object} options
     * @param {import("./RoborockS5ValetudoRobot")} options.robot
     */
    constructor(options) {
        this.robot = options.robot;

        /** @type {number|null} */
        this.dockedSince = null;
    }

    /**
     * @public
     */
    start() {
        this.robot.onStateAttributesUpdated(() => {
            const status = this.robot.state.getFirstMatchingAttributeByConstructor(stateAttrs.StatusStateAttribute);

            if (status?.value !== stateAttrs.StatusStateAttribute.VALUE.DOCKED) {
                this.dockedSince = null;
            } else if (this.dockedSince === null) {
                this.dockedSince = Date.now();
            }
        });
    }

    /**
     * @public
     * @returns {boolean}
     */
    needsStatePolling() {
        return this.dockedSince === null;
    }

    /**
     * @public
     */
    handleCommand() {
        // The state is sufficient
    }

    /**
     * @public
     * @returns {Promise<void>}
     */
    async handleState() {
        // Everything happens as soon as the state changes
    }

    /**
     * @public
     * @returns {number} in milliseconds. The robot might have been docked for longer if Valetudo was started in the meantime
     */
    getDockedDuration() {
        return this.dockedSince === null ? 0 : Date.now() - this.dockedSince;
    }
}

module.exports = RoborockDockMonitor;
