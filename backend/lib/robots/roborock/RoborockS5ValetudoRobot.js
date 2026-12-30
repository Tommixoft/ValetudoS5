const capabilities = require("./capabilities");
const entities = require("../../entities");
const MiioValetudoRobot = require("../MiioValetudoRobot");
const QuirksCapability = require("../../core/capabilities/QuirksCapability");
const RoborockQuirkFactory = require("./RoborockQuirkFactory");
const RoborockRechargeController = require("./RoborockRechargeController");
const RoborockValetudoRobot = require("./RoborockValetudoRobot");


class RoborockS5ValetudoRobot extends RoborockValetudoRobot {
    /**
     *
     * @param {object} options
     * @param {import("../../Configuration")} options.config
     * @param {import("../../ValetudoEventStore")} options.valetudoEventStore
     */
    constructor(options) {
        super(Object.assign({}, options, {fanSpeeds: FAN_SPEEDS}));

        [
            capabilities.RoborockMapSnapshotCapability,
            capabilities.RoborockCombinedVirtualRestrictionsCapability,
            capabilities.RoborockPersistentMapControlCapability,
            capabilities.RoborockMapResetCapability,
            capabilities.RoborockMapSegmentationCapability,
            capabilities.RoborockMapSegmentEditCapability,
            capabilities.RoborockMapSegmentRenameCapability,
            capabilities.RoborockHighResolutionManualControlCapability,
            capabilities.RoborockCarpetModeControlCapability,
        ].forEach(capability => {
            this.registerCapability(new capability({robot: this}));
        });

        this.rechargeController = new RoborockRechargeController({
            robot: this
        });

        const quirkFactory = new RoborockQuirkFactory({
            robot: this,
            rechargeController: this.rechargeController
        });
        this.registerCapability(new QuirksCapability({
            robot: this,
            quirks: [
                quirkFactory.getQuirk(RoborockQuirkFactory.KNOWN_QUIRKS.BUTTON_LEDS),
                quirkFactory.getQuirk(RoborockQuirkFactory.KNOWN_QUIRKS.MANUAL_MAP_SEGMENT_TRIGGER),
                quirkFactory.getQuirk(RoborockQuirkFactory.KNOWN_QUIRKS.RECHARGE_DOCK_LEVEL),
                quirkFactory.getQuirk(RoborockQuirkFactory.KNOWN_QUIRKS.RECHARGE_RESUME_LEVEL)
            ]
        }));
    }

    startup() {
        super.startup();

        this.rechargeController.start();
    }

    async shutdown() {
        this.rechargeController.shutdown();

        await super.shutdown();
    }

    sendCommand(method, args = [], options = {}) {
        this.rechargeController.handleCommand(method, args);

        return super.sendCommand(method, args, options);
    }

    onIncomingCloudMessage(msg) {
        if (msg.method === "event.low_power_back") {
            this.rechargeController.handleLowBatteryReturn();
        }

        return super.onIncomingCloudMessage(msg);
    }

    getModelName() {
        return "S5";
    }

    static IMPLEMENTATION_AUTO_DETECTION_HANDLER() {
        const deviceConf = MiioValetudoRobot.READ_DEVICE_CONF(RoborockValetudoRobot.DEVICE_CONF_PATH);

        return !!(deviceConf && deviceConf.model === "roborock.vacuum.s5");
    }
}

const FAN_SPEEDS = {
    [entities.state.attributes.PresetSelectionStateAttribute.INTENSITY.LOW]: 101,
    [entities.state.attributes.PresetSelectionStateAttribute.INTENSITY.MEDIUM]: 102,
    [entities.state.attributes.PresetSelectionStateAttribute.INTENSITY.HIGH]: 103,
    [entities.state.attributes.PresetSelectionStateAttribute.INTENSITY.MAX]: 104,
    [entities.state.attributes.PresetSelectionStateAttribute.INTENSITY.OFF] : 105 //also known as mop mode
};

module.exports = RoborockS5ValetudoRobot;
