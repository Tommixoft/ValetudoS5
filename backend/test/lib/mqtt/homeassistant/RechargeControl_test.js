const assert = require("node:assert");
const { afterEach, beforeEach, describe, it } = require("node:test");

const BasicControlCapability = require("../../../../lib/core/capabilities/BasicControlCapability");
const HassController = require("../../../../lib/mqtt/homeassistant/HassController");
const Logger = require("../../../../lib/Logger");
const RechargeControlCapability = require("../../../../lib/core/capabilities/RechargeControlCapability");
const RechargeControlCapabilityMqttHandle = require("../../../../lib/mqtt/capabilities/RechargeControlCapabilityMqttHandle");
const VacuumHassComponent = require("../../../../lib/mqtt/homeassistant/components/VacuumHassComponent");

const {STATUS} = RechargeControlCapability;

describe("Recharge control in Home Assistant", () => {
    let calls;
    let controller;
    let hass;
    let publishedMessages;
    let robot;

    beforeEach(() => {
        Logger.setLogLevel("error");
        calls = [];
        publishedMessages = [];
        controller = {
            currentConfig: {customizations: {topicPrefix: "valetudo"}, identity: {identifier: "TestRobot"}, qos: 0},
            isInitialized: false,
            publishHass: async (topic, message, options) => publishedMessages.push({topic: topic, message: message, retain: options.retain}),
            publishHomieAttributes: async () => {},
            subscribe: async () => {},
            withHass: callback => callback(hass)
        };
        robot = {
            capabilities: {
                [BasicControlCapability.TYPE]: {start: async () => calls.push("start")}
            }
        };
        hass = new HassController({
            controller: controller,
            robot: robot,
            config: {get: () => ({})},
            friendlyName: "Test robot"
        });
    });

    afterEach(() => {
        Logger.setLogLevel("info");
    });

    async function pressStart() {
        const vacuum = new VacuumHassComponent({hass: hass, robot: robot});

        await vacuum.getInterestingTopics()["valetudo/TestRobot/hass/TestRobot_vacuum/command"]("START");
    }

    for (const [status, expectedCall] of [
        [STATUS.NONE, "start"],
        [STATUS.RETURNING, "start"],
        [STATUS.RECHARGING, "continue"],
        [STATUS.WAITING, "continue"]
    ]) {
        it(`sends ${expectedCall} when starting with the recharge status ${status}`, async () => {
            robot.capabilities[RechargeControlCapability.TYPE] = {
                getState: async () => ({status: status}),
                continueCleanup: async () => calls.push("continue")
            };

            await pressStart();

            assert.deepStrictEqual(calls, [expectedCall]);
        });
    }

    it("starts a regular cleanup if there is nothing to continue with", async () => {
        let status = STATUS.RECHARGING;
        robot.capabilities[RechargeControlCapability.TYPE] = {
            getState: async () => ({status: status}),
            continueCleanup: async () => {
                status = STATUS.NONE;

                throw new Error("There are no unfinished rooms or zones known to continue with");
            }
        };

        await pressStart();

        assert.deepStrictEqual(calls, ["start"]);
    });

    it("does not start another cleanup if the robot did not respond", async () => {
        robot.capabilities[RechargeControlCapability.TYPE] = {
            getState: async () => ({status: STATUS.RECHARGING}),
            continueCleanup: async () => {
                throw new Error("timeout");
            }
        };

        await assert.rejects(pressStart(), /timeout/);
        assert.deepStrictEqual(calls, []);
    });

    it("starts robots without recharge control", async () => {
        await pressStart();

        assert.deepStrictEqual(calls, ["start"]);
    });

    it("deletes the continue button of earlier versions", async () => {
        const handle = new RechargeControlCapabilityMqttHandle({
            parent: {getBaseTopic: () => "valetudo/TestRobot"},
            controller: controller,
            robot: robot,
            capability: new RechargeControlCapability({robot: robot})
        });

        await handle.children.find(child => child.topicName === "continue").configure();

        assert.deepStrictEqual(publishedMessages, [{
            topic: "homeassistant/button/TestRobot/TestRobot_button_RechargeControlCapability_continue/config",
            message: "",
            retain: true
        }]);
    });
});
