const HassComponent = require("./HassComponent");

/**
 * Home Assistant keeps showing a component that no longer exists until its retained autoconfig is deleted from the broker
 */
class RemovedHassComponent extends HassComponent {
    /**
     * @param {object} options
     * @param {import("../HassController")} options.hass
     * @param {import("../../../core/ValetudoRobot")} options.robot
     * @param {string} options.name The name that the component had
     * @param {string} options.componentType
     */
    constructor(options) {
        super(Object.assign(options, {
            componentId: options.hass.identifier + "_" + options.componentType + "_" + options.name
        }));
    }

    async configure() {
        await this.hass.deleteAutoconf(this);
    }

    async deconfigure() {
        // There is nothing that could be deconfigured
    }
}

module.exports = RemovedHassComponent;
