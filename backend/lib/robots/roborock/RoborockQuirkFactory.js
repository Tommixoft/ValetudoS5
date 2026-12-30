const Quirk = require("../../core/Quirk");
const RoborockRechargeController = require("./RoborockRechargeController");

class RoborockQuirkFactory {
    /**
     *
     * @param {object} options
     * @param {import("./RoborockValetudoRobot")} options.robot
     * @param {import("./RoborockRechargeController")} options.rechargeController
     */
    constructor(options) {
        this.robot = options.robot;
        this.rechargeController = options.rechargeController;
    }
    /**
     * @param {string} id
     */
    getQuirk(id) {
        switch (id) {
            case RoborockQuirkFactory.KNOWN_QUIRKS.BUTTON_LEDS:
                return new Quirk({
                    id: id,
                    title: "Button LEDs",
                    description: "Setting this to \"off\" will turn off the button LEDs of the robot when it is docked and fully charged.",
                    options: ["on", "off"],
                    getter: async () => {
                        const res = await this.robot.sendCommand("get_led_status", [], {});

                        switch (res?.[0]) {
                            case 1:
                                return "on";
                            case 0:
                                return "off";
                            default:
                                throw new Error(`Received invalid value ${res?.[0]}`);
                        }
                    },
                    setter: async (value) => {
                        let val;

                        switch (value) {
                            case "on":
                                val = 1;
                                break;
                            case "off":
                                val = 0;
                                break;
                            default:
                                throw new Error(`Received invalid value ${value}`);
                        }

                        return this.robot.sendCommand("set_led_status", [val], {});
                    }
                });
            case RoborockQuirkFactory.KNOWN_QUIRKS.MANUAL_MAP_SEGMENT_TRIGGER:
                return new Quirk({
                    id: id,
                    title: "Manual map segment trigger",
                    description: "If you only see a blue map without segments, you can try to manually trigger map segmentation using this quirk.",
                    options: ["select_to_trigger", "trigger"],
                    getter: async () => {
                        return "select_to_trigger";
                    },
                    setter: async (value) => {
                        if (value === "trigger") {
                            await this.robot.sendCommand("manual_segment_map", [], {timeout: 10000});

                            this.robot.pollMap();
                        }
                    }
                });
            case RoborockQuirkFactory.KNOWN_QUIRKS.RECHARGE_DOCK_LEVEL:
                return new Quirk({
                    id: id,
                    title: "Recharge during cleanup: Dock level",
                    description: "Return to the dock and recharge when the battery drops to this level during a cleanup. " +
                        "With firmware 2034, the robot later continues exactly where it stopped. " +
                        "With other versions, it cleans the room or zone it was in from the start, and full cleanups require a map with rooms. " +
                        "When set to \"off\", the firmware decides, which means returning at 20% and continuing at 80%.",
                    options: ["off", ...RoborockRechargeController.DOCK_LEVELS.map(formatLevel)],
                    getter: async () => {
                        const {dockLevel} = this.rechargeController.getSettings();

                        return dockLevel === undefined ? "off" : formatLevel(dockLevel);
                    },
                    setter: async (value) => {
                        this.rechargeController.updateSettings({
                            dockLevel: value === "off" ? undefined : parseLevel(value)
                        });
                    }
                });
            case RoborockQuirkFactory.KNOWN_QUIRKS.RECHARGE_RESUME_LEVEL:
                return new Quirk({
                    id: id,
                    title: "Recharge during cleanup: Resume level",
                    description: "Continue the cleanup when the battery has recharged to this level. " +
                        "It has to be at least 10% above the dock level and has no effect if that is set to \"off\". " +
                        "The robot will not continue during the do not disturb time. " +
                        "With other firmware versions than 2034, it may already continue at 80% if the firmware itself returned at 20%.",
                    options: RoborockRechargeController.RESUME_LEVELS.map(formatLevel),
                    getter: async () => {
                        return formatLevel(this.rechargeController.getSettings().resumeLevel);
                    },
                    setter: async (value) => {
                        this.rechargeController.updateSettings({resumeLevel: parseLevel(value)});
                    }
                });
            default:
                throw new Error(`There's no quirk with id ${id}`);
        }
    }
}

/**
 * @param {number} level
 * @returns {string}
 */
function formatLevel(level) {
    return `${level}%`;
}

/**
 * @param {string} value
 * @returns {number}
 */
function parseLevel(value) {
    if (!/^\d+%$/.test(value)) {
        throw new Error(`Received invalid value ${value}`);
    }

    return parseInt(value);
}

RoborockQuirkFactory.KNOWN_QUIRKS = {
    BUTTON_LEDS: "57ffd1d3-306e-4451-b89c-934ec917fe7e",
    MANUAL_MAP_SEGMENT_TRIGGER: "3e467ac1-7d14-4e66-b09b-8d0554a3194e",
    RECHARGE_DOCK_LEVEL: "c66a6211-74b8-4e86-baf4-e9b1cf871cc7",
    RECHARGE_RESUME_LEVEL: "67890b44-296c-48ce-9078-4dfcb01ca3e2",
};

module.exports = RoborockQuirkFactory;
