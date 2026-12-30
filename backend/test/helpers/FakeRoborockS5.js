const fs = require("fs");
const path = require("path");
const { mock } = require("node:test");

const CurrentStatisticsCapability = require("../../lib/core/capabilities/CurrentStatisticsCapability");
const DoNotDisturbCapability = require("../../lib/core/capabilities/DoNotDisturbCapability");
const entities = require("../../lib/entities");
const FanSpeedControlCapability = require("../../lib/core/capabilities/FanSpeedControlCapability");
const RoborockAutomationRunner = require("../../lib/robots/roborock/RoborockAutomationRunner");
const RoborockMapParser = require("../../lib/robots/roborock/RoborockMapParser");
const ValetudoDNDConfiguration = require("../../lib/entities/core/ValetudoDNDConfiguration");

const {BatteryStateAttribute, PresetSelectionStateAttribute, StatusStateAttribute} = entities.state.attributes;

/**
 * Records all commands and lets tests decide what the robot reports. Requires the Date to be mocked
 */
class FakeRoborockS5 {
    /**
     * @param {(robot: FakeRoborockS5) => Array<object>} createAutomations
     */
    constructor(createAutomations) {
        const settings = {robot: {implementation: "auto", implementationSpecificConfig: {ip: "127.0.0.1"}}};

        this.config = {
            get: key => settings[key],
            set: (key, value) => {
                settings[key] = JSON.parse(JSON.stringify(value));
            }
        };
        this.fanSpeeds = {low: 101, medium: 102, high: 103, max: 104, off: 105};
        this.state = new entities.state.RobotState({map: FakeRoborockS5.LOAD_MAP("S5_FW2020_with_segments.bin")});
        this.dnd = new ValetudoDNDConfiguration({
            enabled: false,
            start: {hour: 22, minute: 0},
            end: {hour: 8, minute: 0}
        });
        this.capabilities = {
            [CurrentStatisticsCapability.TYPE]: {currentStatistics: {time: 0, area: 0}},
            [DoNotDisturbCapability.TYPE]: {getDndConfiguration: async () => this.dnd},
            [FanSpeedControlCapability.TYPE]: {getPresets: () => Object.keys(this.fanSpeeds)}
        };
        this.responses = {};
        this.sentCommands = [];
        this.createAutomations = createAutomations;
        this.startAutomations();
    }

    startAutomations() {
        this.mapListeners = [];
        this.automationRunner = new RoborockAutomationRunner({robot: this, automations: this.createAutomations(this)});
        this.automationRunner.automations.forEach(automation => automation.start());
    }

    restart() {
        this.automationRunner.shutdown();
        this.startAutomations();
    }

    onMapUpdated(listener) {
        this.mapListeners.push(listener);
    }

    async pollState() {
        // Just like the real one, it only reports a new fan speed with its next status
        if (this.unreportedFanSpeed !== undefined) {
            this.setFanSpeed(this.unreportedFanSpeed);
            this.unreportedFanSpeed = undefined;
        }

        return this.state;
    }

    async sendCommand(method, args) {
        this.automationRunner.handleCommand(method, args);

        if (this.responses[method] instanceof Error) {
            throw this.responses[method];
        }
        if (this.responses[method] !== undefined) {
            return this.responses[method];
        }
        if (method === "set_custom_mode") {
            this.unreportedFanSpeed = Object.keys(this.fanSpeeds).find(preset => this.fanSpeeds[preset] === args[0]);
        }

        this.sentCommands.push({method: method, args: args});
    }

    takeSentCommands() {
        return this.sentCommands.splice(0);
    }

    setFanSpeed(preset) {
        this.state.upsertFirstMatchingAttribute(new PresetSelectionStateAttribute({
            type: PresetSelectionStateAttribute.TYPE.FAN_SPEED,
            value: preset
        }));
    }

    setStatus(value, options = {}) {
        this.state.upsertFirstMatchingAttribute(new StatusStateAttribute({value: value, ...options}));
    }

    /**
     * Reports a new state 30 seconds after the previous one
     *
     * @param {string} value
     * @param {number} level
     * @param {object} [options] for the status
     */
    async report(value, level, options) {
        this.setStatus(value, options);
        this.state.upsertFirstMatchingAttribute(new BatteryStateAttribute({level: level}));

        mock.timers.tick(30 * 1000);
        await this.automationRunner.run();
    }

    static LOAD_MAP(name) {
        return RoborockMapParser.PARSE(
            fs.readFileSync(path.join(__dirname, "../lib/robots/roborock/res/map/", name))
        );
    }
}

module.exports = FakeRoborockS5;
