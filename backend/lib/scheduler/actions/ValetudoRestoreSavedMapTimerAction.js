const SavedMapsCapability = require("../../core/capabilities/SavedMapsCapability");
const ValetudoTimerAction = require("./ValetudoTimerAction");

class ValetudoRestoreSavedMapTimerAction extends ValetudoTimerAction {
    /**
     * @param {object} options
     * @param {import("../../core/ValetudoRobot")} options.robot
     * @param {string} options.savedMapId
     */
    constructor(options) {
        super(options);

        this.savedMapId = options.savedMapId;
    }

    async run() {
        if (typeof this.savedMapId !== "string") {
            throw new Error("Missing savedMapId");
        }

        if (!this.robot.hasCapability(SavedMapsCapability.TYPE)) {
            throw new Error("Robot is missing the SavedMapsCapability");
        } else {
            return this.robot.capabilities[SavedMapsCapability.TYPE].restoreSavedMap(this.savedMapId);
        }
    }
}

module.exports = ValetudoRestoreSavedMapTimerAction;
