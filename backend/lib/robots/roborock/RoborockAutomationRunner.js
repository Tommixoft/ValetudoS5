const entities = require("../../entities");
const Logger = require("../../Logger");

const stateAttrs = entities.state.attributes;

/**
 * @typedef {object} RoborockCommand
 * @property {string} method
 * @property {Array<any>} args
 */

/**
 * @typedef {object} RoborockAutomation
 * @property {() => void} start
 * @property {() => boolean} needsStatePolling
 * @property {(status: import("../../entities/state/attributes/StatusStateAttribute"), batteryLevel: number) => Promise<void>} handleState
 * @property {(command: RoborockCommand, sender: RoborockAutomation|null) => void} handleCommand sender is null for commands by the user
 */

/**
 * Regularly provides things that act on their own with the latest state of the robot
 * and lets them tell commands by the user apart from commands that were sent by one of them
 */
class RoborockAutomationRunner {
    /**
     * @param {object} options
     * @param {import("./RoborockValetudoRobot")} options.robot
     * @param {Array<RoborockAutomation>} options.automations in the order in which they should handle the state
     */
    constructor(options) {
        this.robot = options.robot;
        this.automations = options.automations;

        /** @type {RoborockAutomation|null} */
        this.currentSender = null;
        this.isShutdown = false;
        this.nextRunTimeout = undefined;
    }

    /**
     * @public
     */
    start() {
        this.automations.forEach(automation => {
            automation.start();
        });

        this.scheduleNextRun();
    }

    /**
     * @public
     */
    shutdown() {
        this.isShutdown = true;

        clearTimeout(this.nextRunTimeout);
    }

    /**
     * @private
     */
    scheduleNextRun() {
        if (this.isShutdown) {
            return;
        }

        this.nextRunTimeout = setTimeout(() => {
            this.run().finally(() => {
                this.scheduleNextRun();
            });
        }, RUN_INTERVAL_MS);
    }

    /**
     * @public
     * @returns {Promise<void>}
     */
    async run() {
        const needsStatePolling = this.automations.some(automation => {
            return automation.needsStatePolling();
        });

        if (!needsStatePolling) {
            return;
        }

        try {
            await this.robot.pollState();
        } catch (e) {
            Logger.debug("Unable to poll the state for the automations", e);

            return;
        }

        const status = this.robot.state.getFirstMatchingAttributeByConstructor(stateAttrs.StatusStateAttribute);
        const battery = this.robot.state.getFirstMatchingAttributeByConstructor(stateAttrs.BatteryStateAttribute);

        if (!status || !battery) {
            return;
        }

        for (const automation of this.automations) {
            if (this.isShutdown) {
                return;
            }

            try {
                await automation.handleState(status, battery.level);
            } catch (e) {
                Logger.warn(`Error in ${automation.constructor.name}`, e);
            }
        }
    }

    /**
     * Has to be called for every command sent to the robot
     *
     * @public
     * @param {string} method
     * @param {any} args
     */
    handleCommand(method, args) {
        this.automations.forEach(automation => {
            automation.handleCommand({method: method, args: args}, this.currentSender);
        });
    }

    /**
     * @public
     * @param {RoborockAutomation} sender
     * @param {RoborockCommand} command
     * @returns {Promise<any>}
     */
    async sendCommand(sender, command) {
        let response;

        // The robot reports the command to handleCommand before it returns the promise
        this.currentSender = sender;
        try {
            response = this.robot.sendCommand(command.method, command.args, {});
        } finally {
            this.currentSender = null;
        }

        return response;
    }
}

const RUN_INTERVAL_MS = 30 * 1000;

module.exports = RoborockAutomationRunner;
