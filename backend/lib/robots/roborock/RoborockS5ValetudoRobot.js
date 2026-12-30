const capabilities = require("./capabilities");
const entities = require("../../entities");
const MiioValetudoRobot = require("../MiioValetudoRobot");
const QuirksCapability = require("../../core/capabilities/QuirksCapability");
const RoborockAutomationRunner = require("./RoborockAutomationRunner");
const RoborockBatteryHealthMonitor = require("./RoborockBatteryHealthMonitor");
const RoborockDockMonitor = require("./RoborockDockMonitor");
const RoborockFirmwareBatteryLevels = require("./RoborockFirmwareBatteryLevels");
const RoborockQuirkFactory = require("./RoborockQuirkFactory");
const RoborockRechargeController = require("./RoborockRechargeController");
const RoborockSegmentCleaningController = require("./RoborockSegmentCleaningController");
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
            robot: this,
            firmwareBatteryLevels: this.config.get("embedded") === true ? new RoborockFirmwareBatteryLevels() : undefined
        });
        this.segmentCleaningController = new RoborockSegmentCleaningController({
            robot: this,
            rechargeController: this.rechargeController
        });
        const batteryHealthMonitor = new RoborockBatteryHealthMonitor({robot: this});
        /** @type {Array<import("./RoborockAutomationRunner").RoborockAutomation>} */
        const automations = [
            this.rechargeController,
            this.segmentCleaningController,
            batteryHealthMonitor
        ];

        if (this.config.get("embedded") === true) {
            const dockMonitor = new RoborockDockMonitor({robot: this});

            automations.push(dockMonitor);
            this.registerCapability(new capabilities.RoborockSavedMapsCapability({
                robot: this,
                rechargeController: this.rechargeController,
                segmentCleaningController: this.segmentCleaningController,
                dockMonitor: dockMonitor
            }));
        }

        this.automationRunner = new RoborockAutomationRunner({
            robot: this,
            automations: automations
        });

        this.registerCapability(new capabilities.RoborockRechargeControlCapability({
            robot: this,
            rechargeController: this.rechargeController
        }));
        this.registerCapability(new capabilities.RoborockMapSegmentCleaningSettingsCapability({
            robot: this,
            segmentCleaningController: this.segmentCleaningController
        }));
        this.registerCapability(new capabilities.RoborockBatteryHealthCapability({
            robot: this,
            batteryHealthMonitor: batteryHealthMonitor
        }));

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

        this.automationRunner.start();
    }

    async shutdown() {
        this.automationRunner.shutdown();
        this.rechargeController.shutdown();

        await super.shutdown();
    }

    sendCommand(method, args = [], options = {}) {
        this.automationRunner.handleCommand(method, args);

        const response = super.sendCommand(method, args, options);

        if (method === "reset_map") {
            response.then(result => {
                if (result?.[0] === "ok") {
                    this.segmentCleaningController.forgetSegments();
                }
            }).catch(() => {
                // Handled by whatever sent the command
            });
        }

        return response;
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
