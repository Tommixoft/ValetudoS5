const assert = require("node:assert");
const { afterEach, beforeEach, describe, it, mock } = require("node:test");

const entities = require("../../../../lib/entities");
const FakeRoborockS5 = require("../../../helpers/FakeRoborockS5");
const Logger = require("../../../../lib/Logger");
const RoborockRechargeController = require("../../../../lib/robots/roborock/RoborockRechargeController");
const RoborockSegmentCleaningController = require("../../../../lib/robots/roborock/RoborockSegmentCleaningController");

const {StatusStateAttribute} = entities.state.attributes;
const STATUS = StatusStateAttribute.VALUE;
const FLAG = StatusStateAttribute.FLAG;

const KITCHEN = 4;
const BEDROOM = 5;
const HALLWAY = 7;

describe("RoborockSegmentCleaningController", () => {
    let controller;
    let rechargeController;
    let robot;

    beforeEach(() => {
        Logger.setLogLevel("error");
        mock.timers.enable({apis: ["Date"], now: new Date("2100-01-01T12:00:00Z")});

        robot = new FakeRoborockS5(fakeRobot => {
            rechargeController = new RoborockRechargeController({robot: fakeRobot});
            controller = new RoborockSegmentCleaningController({robot: fakeRobot, rechargeController: rechargeController});

            return [rechargeController, controller];
        });
        robot.setFanSpeed("medium");
        controller.updateSettings({
            enabled: true,
            segments: {
                [KITCHEN]: {fanSpeed: "max", iterations: 2},
                [BEDROOM]: {fanSpeed: "low"}
            }
        });
    });

    afterEach(() => {
        mock.timers.reset();
        Logger.setLogLevel("info");
    });

    async function driveTo(segmentId, mapUpdates = 4) {
        const {map} = robot.state;
        const segment = map.layers.find(l => l.metaData.segmentId === `${segmentId}`);
        const robotPosition = map.entities.find(e => e.type === "robot_position");
        robotPosition.points = [segment.compressedPixels[0] * map.pixelSize, segment.compressedPixels[1] * map.pixelSize];

        for (let i = 0; i < mapUpdates; i++) {
            robot.mapListeners.forEach(listener => listener());
            await new Promise(setImmediate);
        }
    }

    function reportRecord({isComplete, endedAt = Date.now() + 30 * 1000}) {
        robot.responses["get_clean_summary"] = [1000, 1000, 1, [123, 100]];
        robot.responses["get_clean_record"] = [[0, endedAt / 1000, 60, 1000, 0, isComplete ? 1 : 0]];
    }

    function takeFanSpeeds() {
        return robot.takeSentCommands().filter(c => c.method === "set_custom_mode").map(c => c.args[0]);
    }

    describe("fan speed", () => {
        it("changes with the segment and is restored afterwards", async () => {
            await robot.report(STATUS.CLEANING, 90);

            await driveTo(KITCHEN);
            assert.deepStrictEqual(takeFanSpeeds(), [104]);
            await driveTo(HALLWAY);
            assert.deepStrictEqual(takeFanSpeeds(), [102]);
            await driveTo(BEDROOM);
            assert.deepStrictEqual(takeFanSpeeds(), [101]);

            reportRecord({isComplete: false});
            await robot.report(STATUS.RETURNING, 80);
            await robot.report(STATUS.DOCKED, 80);
            assert.deepStrictEqual(takeFanSpeeds(), [102]);
        });

        it("does not change in segments that are only passed through", async () => {
            await robot.report(STATUS.CLEANING, 90);
            await driveTo(KITCHEN, 3);
            await driveTo(HALLWAY, 3);

            assert.deepStrictEqual(takeFanSpeeds(), []);
        });

        it("is only sent once per segment", async () => {
            await robot.report(STATUS.CLEANING, 90);
            await driveTo(KITCHEN, 20);

            assert.deepStrictEqual(takeFanSpeeds(), [104]);
        });

        it("is not changed if disabled, docked or cleaning zones", async () => {
            await robot.report(STATUS.CLEANING, 90, {flag: FLAG.ZONE});
            await driveTo(KITCHEN);
            await robot.report(STATUS.DOCKED, 90);
            await driveTo(BEDROOM);
            controller.updateSettings({...controller.getSettings(), enabled: false});
            await robot.report(STATUS.CLEANING, 90);
            await driveTo(KITCHEN);

            assert.deepStrictEqual(takeFanSpeeds(), []);
        });

        it("uses a manual selection for all other segments", async () => {
            await robot.report(STATUS.CLEANING, 90);
            await driveTo(KITCHEN);
            await robot.sendCommand("set_custom_mode", [103]);
            await driveTo(HALLWAY);
            robot.takeSentCommands();
            await driveTo(KITCHEN);
            await driveTo(HALLWAY);

            assert.deepStrictEqual(takeFanSpeeds(), [104, 103]);
        });

        it("is restored after a restart", async () => {
            await robot.report(STATUS.CLEANING, 90);
            await driveTo(KITCHEN);
            robot.takeSentCommands();
            robot.restart();
            // It first has to look for the record of the cleanup
            for (let i = 0; i < 4; i++) {
                await robot.report(STATUS.DOCKED, 90);
            }

            assert.deepStrictEqual(takeFanSpeeds(), [102]);
        });

        it("is restored when disabled during a cleanup", async () => {
            await robot.report(STATUS.CLEANING, 90);
            await driveTo(KITCHEN);
            robot.takeSentCommands();
            controller.updateSettings({...controller.getSettings(), enabled: false});
            await robot.report(STATUS.CLEANING, 90);

            assert.deepStrictEqual(takeFanSpeeds(), [102]);
        });

        for (const flag of [FLAG.ZONE, FLAG.SPOT]) {
            it(`is restored if the robot continues with a ${flag} cleanup`, async () => {
                await robot.report(STATUS.CLEANING, 90);
                await driveTo(KITCHEN);
                robot.takeSentCommands();
                await robot.report(STATUS.CLEANING, 90, {flag: flag});

                assert.deepStrictEqual(takeFanSpeeds(), [102]);
            });
        }

        it("applies a changed setting to the current segment", async () => {
            await robot.report(STATUS.CLEANING, 90);
            await driveTo(KITCHEN);
            controller.updateSettings({enabled: true, segments: {[KITCHEN]: {fanSpeed: "high"}}});
            await driveTo(KITCHEN, 1);

            assert.deepStrictEqual(takeFanSpeeds(), [104, 103]);
        });

        it("is tried again if the command failed", async () => {
            const sendCommand = robot.sendCommand;
            await robot.report(STATUS.CLEANING, 90);
            robot.sendCommand = async () => {
                throw new Error("timeout");
            };
            await driveTo(KITCHEN);
            robot.sendCommand = sendCommand;
            await driveTo(KITCHEN, 1);

            assert.deepStrictEqual(takeFanSpeeds(), [104]);
        });
    });

    describe("iterations", () => {
        const SECOND_PASS = {
            method: "app_segment_clean",
            args: [{segments: [KITCHEN], repeat: 1, clean_order_mode: 0}]
        };

        async function finishCleanup(level = 80) {
            reportRecord({isComplete: true});
            await robot.report(STATUS.RETURNING, level);
            await robot.report(STATUS.DOCKED, level);
        }

        it("cleans segments again after a full cleanup, but only once", async () => {
            await robot.sendCommand("app_start", []);
            await robot.report(STATUS.CLEANING, 90);
            robot.takeSentCommands();
            await finishCleanup();
            assert.deepStrictEqual(robot.takeSentCommands(), [SECOND_PASS]);

            await robot.report(STATUS.CLEANING, 80, {flag: FLAG.SEGMENT});
            await finishCleanup();
            await robot.report(STATUS.DOCKED, 80);
            assert.deepStrictEqual(robot.takeSentCommands(), []);
            assert.strictEqual(controller.isCleanupPending(), false);
        });

        it("cleans segments again after a full cleanup started with the button on the robot", async () => {
            await robot.report(STATUS.CLEANING, 90);
            await finishCleanup();

            assert.deepStrictEqual(robot.takeSentCommands(), [SECOND_PASS]);
        });

        it("only cleans segments again that were part of the cleanup", async () => {
            await robot.sendCommand("app_segment_clean", [{segments: [BEDROOM], repeat: 1, clean_order_mode: 0}]);
            robot.takeSentCommands();
            await robot.report(STATUS.CLEANING, 90, {flag: FLAG.SEGMENT});
            await finishCleanup();

            assert.deepStrictEqual(robot.takeSentCommands(), []);
        });

        it("takes the iterations of the cleanup into account", async () => {
            controller.updateSettings({enabled: true, segments: {[KITCHEN]: {iterations: 3}, [BEDROOM]: {iterations: 2}}});
            await robot.sendCommand("app_segment_clean", [{segments: [BEDROOM, KITCHEN], repeat: 2, clean_order_mode: 1}]);
            robot.takeSentCommands();
            await robot.report(STATUS.CLEANING, 90, {flag: FLAG.SEGMENT});
            await finishCleanup();

            assert.deepStrictEqual(robot.takeSentCommands(), [SECOND_PASS]);
        });

        it("cleans segments with different iterations one group after the other", async () => {
            controller.updateSettings({enabled: true, segments: {[KITCHEN]: {iterations: 2}, [BEDROOM]: {iterations: 3}}});
            await robot.report(STATUS.CLEANING, 90);
            await finishCleanup();
            assert.deepStrictEqual(robot.takeSentCommands(), [SECOND_PASS]);

            await robot.report(STATUS.CLEANING, 80, {flag: FLAG.SEGMENT});
            await finishCleanup();
            assert.deepStrictEqual(robot.takeSentCommands(), [
                {method: "app_segment_clean", args: [{segments: [BEDROOM], repeat: 2, clean_order_mode: 0}]}
            ]);
        });

        it("does not start again if the cleanup was not finished", async () => {
            await robot.report(STATUS.CLEANING, 90);
            reportRecord({isComplete: false});
            await robot.report(STATUS.DOCKED, 80);
            await robot.report(STATUS.DOCKED, 80);

            assert.deepStrictEqual(robot.takeSentCommands(), []);
        });

        it("waits for the record of the cleanup and gives up if there is none", async () => {
            reportRecord({isComplete: true, endedAt: Date.now() - 1000});
            await robot.report(STATUS.CLEANING, 90);
            for (let i = 0; i < 6; i++) {
                await robot.report(STATUS.DOCKED, 80);
            }
            reportRecord({isComplete: true});
            await robot.report(STATUS.DOCKED, 80);

            assert.deepStrictEqual(robot.takeSentCommands(), []);
        });

        for (const method of ["app_stop", "app_charge", "app_goto_target", "app_zoned_clean"]) {
            it(`does not start again after ${method}`, async () => {
                await robot.report(STATUS.CLEANING, 90);
                await robot.sendCommand(method, []);
                robot.takeSentCommands();
                await finishCleanup();

                assert.deepStrictEqual(robot.takeSentCommands(), []);
            });
        }

        it("still starts again after the cleanup was paused and resumed", async () => {
            await robot.sendCommand("app_segment_clean", [{segments: [KITCHEN], repeat: 1, clean_order_mode: 0}]);
            await robot.report(STATUS.CLEANING, 90, {flag: FLAG.SEGMENT});
            await robot.sendCommand("app_pause", []);
            await robot.report(STATUS.PAUSED, 90, {flag: FLAG.RESUMABLE});
            await robot.sendCommand("resume_segment_clean", []);
            await robot.report(STATUS.CLEANING, 90, {flag: FLAG.SEGMENT});
            robot.takeSentCommands();
            await finishCleanup();

            assert.deepStrictEqual(robot.takeSentCommands(), [SECOND_PASS]);
        });

        it("waits for the recharge of the cleanup", async () => {
            rechargeController.updateSettings({dockLevel: 40, resumeLevel: 70});
            await robot.sendCommand("app_start", []);
            await robot.report(STATUS.CLEANING, 41);
            await robot.report(STATUS.CLEANING, 40);
            robot.takeSentCommands();
            await finishCleanup(40);
            assert.deepStrictEqual(robot.takeSentCommands(), []);

            await robot.report(STATUS.DOCKED, 70);
            assert.strictEqual(robot.takeSentCommands()[0].method, "app_segment_clean");
            await robot.report(STATUS.CLEANING, 70, {flag: FLAG.SEGMENT});
            await finishCleanup(60);
            assert.deepStrictEqual(robot.takeSentCommands(), [SECOND_PASS]);
        });

        it("does not start again if disabled while waiting for the battery", async () => {
            await robot.report(STATUS.CLEANING, 90);
            await finishCleanup(25);
            const settings = controller.getSettings();
            controller.updateSettings({...settings, enabled: false});
            controller.updateSettings(settings);
            await robot.report(STATUS.DOCKED, 100);

            assert.deepStrictEqual(robot.takeSentCommands(), []);
        });

        it("does not start again during the do not disturb time if the robot took long to return", async () => {
            robot.dnd.enabled = true;
            robot.dnd.start = {hour: 11, minute: 0};
            robot.dnd.end = {hour: 14, minute: 0};
            await robot.report(STATUS.CLEANING, 90);
            reportRecord({isComplete: true});
            await robot.report(STATUS.ERROR, 80);
            mock.timers.tick(60 * 60 * 1000);
            await robot.report(STATUS.DOCKED, 80);
            assert.deepStrictEqual(robot.takeSentCommands(), []);

            mock.timers.tick(60 * 60 * 1000);
            await robot.report(STATUS.DOCKED, 80);
            assert.deepStrictEqual(robot.takeSentCommands(), [SECOND_PASS]);
        });

        it("does not start again after the shutdown", async () => {
            await robot.report(STATUS.CLEANING, 90);
            reportRecord({isComplete: true});
            const sendCommand = robot.sendCommand;
            robot.sendCommand = async (method, args) => {
                robot.automationRunner.shutdown();

                return sendCommand.call(robot, method, args);
            };
            await robot.report(STATUS.DOCKED, 80);

            assert.deepStrictEqual(robot.takeSentCommands(), []);
        });

        it("starts again after a restart during the cleanup", async () => {
            await robot.sendCommand("app_segment_clean", [{segments: [KITCHEN], repeat: 1, clean_order_mode: 0}]);
            robot.takeSentCommands();
            await robot.report(STATUS.CLEANING, 90, {flag: FLAG.SEGMENT});
            robot.restart();
            mock.timers.tick(6 * 60 * 1000);
            await robot.report(STATUS.IDLE, 80);
            await finishCleanup();

            assert.deepStrictEqual(robot.takeSentCommands(), [SECOND_PASS]);
        });

        it("gives up and restores the fan speed if the record can not be requested", async () => {
            await robot.report(STATUS.CLEANING, 90);
            await driveTo(KITCHEN);
            robot.takeSentCommands();
            robot.responses["get_clean_summary"] = new Error("timeout");
            for (let i = 0; i < 4; i++) {
                await robot.report(STATUS.DOCKED, 80);
            }

            assert.deepStrictEqual(robot.takeSentCommands(), [{method: "set_custom_mode", args: [102]}]);
        });

        it("recharges first if there is not enough battery left", async () => {
            await robot.report(STATUS.CLEANING, 90);
            await finishCleanup(25);
            await robot.report(STATUS.DOCKED, 79);
            assert.deepStrictEqual(robot.takeSentCommands(), []);
            assert.strictEqual(controller.isCleanupPending(), true);

            robot.dnd.enabled = true;
            robot.dnd.start = {hour: 12, minute: 0};
            robot.dnd.end = {hour: 13, minute: 0};
            await robot.report(STATUS.DOCKED, 80);
            assert.deepStrictEqual(robot.takeSentCommands(), []);

            mock.timers.tick(60 * 60 * 1000);
            await robot.report(STATUS.DOCKED, 100);
            assert.deepStrictEqual(robot.takeSentCommands(), [SECOND_PASS]);
        });
    });

    describe("settings", () => {
        it("can be forgotten", () => {
            controller.forgetSegments();

            assert.deepStrictEqual(controller.getSettings(), {enabled: true, segments: {}});
        });

        it("rejects invalid values", () => {
            for (const segment of [{fanSpeed: "turbo"}, {iterations: 0}, {iterations: 4}, {iterations: 1.5}, {iterations: "2"}]) {
                assert.throws(() => controller.updateSettings({enabled: true, segments: {[KITCHEN]: segment}}), /Invalid/);
            }
        });

        it("does not write to the configuration while disabled", async () => {
            controller.updateSettings({enabled: false, segments: {}});
            robot.config.set = () => assert.fail();
            await robot.sendCommand("app_start", []);
            await robot.report(STATUS.CLEANING, 90);
            await robot.report(STATUS.DOCKED, 80);
        });
    });
});
