const assert = require("node:assert");
const { afterEach, beforeEach, describe, it, mock } = require("node:test");

const DoNotDisturbCapability = require("../../../../lib/core/capabilities/DoNotDisturbCapability");
const entities = require("../../../../lib/entities");
const FakeRoborockS5 = require("../../../helpers/FakeRoborockS5");
const Logger = require("../../../../lib/Logger");
const RoborockMapParser = require("../../../../lib/robots/roborock/RoborockMapParser");
const RoborockRechargeController = require("../../../../lib/robots/roborock/RoborockRechargeController");

const {StatusStateAttribute} = entities.state.attributes;
const STATUS = StatusStateAttribute.VALUE;
const FLAG = StatusStateAttribute.FLAG;
const SECOND = 1000;
const HOUR = 60 * 60 * SECOND;

// The robot is standing in segment 2, which makes it unfinished
const UNFINISHED_SEGMENTS_COMMAND = {
    method: "app_segment_clean",
    args: [{segments: [2, 3, 8], repeat: 1, clean_order_mode: 0}]
};

describe("RoborockRechargeController", () => {
    let controller;
    let robot;

    beforeEach(() => {
        Logger.setLogLevel("error");
        mock.timers.enable({apis: ["Date"], now: new Date("2100-01-01T12:00:00Z")});

        robot = new FakeRoborockS5(fakeRobot => {
            controller = new RoborockRechargeController({robot: fakeRobot});

            return [controller];
        });
        controller.updateSettings({dockLevel: 40, resumeLevel: 70});
    });

    afterEach(() => {
        mock.timers.reset();
        Logger.setLogLevel("info");
    });

    async function rechargeDuringFullCleanup() {
        await robot.report(STATUS.CLEANING, 41);
        await robot.report(STATUS.CLEANING, 40);
        await robot.report(STATUS.RETURNING, 39);
        assert.deepStrictEqual(robot.takeSentCommands(), [{method: "app_charge", args: []}]);
    }

    describe("docking", () => {
        it("returns to the dock once at the dock level", async () => {
            await robot.report(STATUS.CLEANING, 41);
            assert.deepStrictEqual(robot.takeSentCommands(), []);

            await robot.report(STATUS.CLEANING, 40);
            assert.deepStrictEqual(robot.takeSentCommands(), [{method: "app_charge", args: []}]);

            await robot.report(STATUS.RETURNING, 39);
            assert.deepStrictEqual(robot.takeSentCommands(), []);
        });

        it("does nothing when turned off", async () => {
            controller.updateSettings({dockLevel: undefined});

            await robot.report(STATUS.CLEANING, 41);
            await robot.report(STATUS.CLEANING, 21);

            assert.deepStrictEqual(robot.takeSentCommands(), []);
        });

        it("ignores a cleanup that was started below the dock level", async () => {
            await robot.report(STATUS.DOCKED, 35);
            await robot.report(STATUS.CLEANING, 35);
            await robot.report(STATUS.CLEANING, 30);

            assert.deepStrictEqual(robot.takeSentCommands(), []);
        });

        for (const [value, options] of [
            [STATUS.CLEANING, {flag: FLAG.SPOT}],
            [STATUS.PAUSED, {}],
            [STATUS.MANUAL_CONTROL, {}],
            [STATUS.MOVING, {}]
        ]) {
            it(`does not return to the dock while ${value} ${options.flag ?? ""}`, async () => {
                await robot.report(STATUS.CLEANING, 41);
                await robot.report(value, 40, options);

                assert.deepStrictEqual(robot.takeSentCommands(), []);
            });
        }

        it("does not return to the dock early if the cleanup could not be continued", async () => {
            robot.state.map = FakeRoborockS5.LOAD_MAP("S5_FW1886_without_extra_data.bin");
            await robot.report(STATUS.CLEANING, 41);
            await robot.report(STATUS.CLEANING, 40);
            await robot.report(STATUS.CLEANING, 30);

            assert.deepStrictEqual(robot.takeSentCommands(), []);
        });

        it("does not return to the dock if the user pauses while the state is polled", async () => {
            await robot.report(STATUS.CLEANING, 41);
            robot.pollState = async () => {
                await robot.sendCommand("app_pause", []);
            };
            await robot.report(STATUS.CLEANING, 40);

            assert.deepStrictEqual(robot.takeSentCommands(), [{method: "app_pause", args: []}]);
        });

        it("does not send commands after the shutdown", async () => {
            await robot.report(STATUS.CLEANING, 41);
            robot.automationRunner.shutdown();
            await robot.report(STATUS.CLEANING, 40);

            assert.deepStrictEqual(robot.takeSentCommands(), []);
        });

        it("tries again if the command failed", async () => {
            const sendCommand = robot.sendCommand;
            await robot.report(STATUS.CLEANING, 41);
            robot.sendCommand = async () => {
                throw new Error("timeout");
            };
            await robot.report(STATUS.CLEANING, 40);
            robot.sendCommand = sendCommand;
            await robot.report(STATUS.CLEANING, 40);
            await robot.report(STATUS.CLEANING, 40);
            await robot.report(STATUS.CLEANING, 40);

            assert.deepStrictEqual(robot.takeSentCommands(), [{method: "app_charge", args: []}]);
        });

        it("tries again if the robot keeps cleaning", async () => {
            await robot.report(STATUS.CLEANING, 41);
            await robot.report(STATUS.CLEANING, 40);
            assert.strictEqual(robot.takeSentCommands().length, 1);

            await robot.report(STATUS.CLEANING, 40);
            assert.deepStrictEqual(robot.takeSentCommands(), []);

            await robot.report(STATUS.CLEANING, 40);
            await robot.report(STATUS.CLEANING, 39);
            assert.deepStrictEqual(robot.takeSentCommands(), [{method: "app_charge", args: []}]);
        });
    });

    describe("resuming", () => {
        for (const [metaData, method] of [
            [{}, "app_start"],
            [{zoned: true}, "resume_zoned_clean"],
            [{segment_cleaning: true}, "resume_segment_clean"]
        ]) {
            it(`uses ${method} if the firmware remembers the cleanup`, async () => {
                const status = {flag: FLAG.RESUMABLE, metaData: metaData};
                await rechargeDuringFullCleanup();

                await robot.report(STATUS.DOCKED, 69, status);
                assert.deepStrictEqual(robot.takeSentCommands(), []);

                await robot.report(STATUS.DOCKED, 70, status);
                assert.deepStrictEqual(robot.takeSentCommands(), [{method: method, args: []}]);
            });
        }

        it("cleans the unfinished segments if the firmware forgot the cleanup", async () => {
            await rechargeDuringFullCleanup();
            await robot.report(STATUS.DOCKED, 70);

            assert.deepStrictEqual(robot.takeSentCommands(), [UNFINISHED_SEGMENTS_COMMAND]);
        });

        it("only cleans requested segments after a segment cleanup", async () => {
            await robot.sendCommand("app_segment_clean", [{segments: [4, 8], repeat: 2, clean_order_mode: 1}]);
            await robot.report(STATUS.CLEANING, 41, {flag: FLAG.SEGMENT});
            await robot.report(STATUS.CLEANING, 40, {flag: FLAG.SEGMENT});
            await robot.report(STATUS.RETURNING, 40);
            robot.takeSentCommands();
            await robot.report(STATUS.DOCKED, 70);

            assert.deepStrictEqual(robot.takeSentCommands(), [
                {method: "app_segment_clean", args: [{segments: [8], repeat: 2, clean_order_mode: 1}]}
            ]);
        });

        it("never starts a full cleanup if the interrupted one is unknown", async () => {
            await robot.report(STATUS.CLEANING, 35, {flag: FLAG.SEGMENT});
            controller.handleLowBatteryReturn();
            await robot.report(STATUS.RETURNING, 20);
            await robot.report(STATUS.DOCKED, 70);
            await robot.report(STATUS.DOCKED, 100);

            assert.deepStrictEqual(robot.takeSentCommands(), []);
        });

        it("continues unfinished zones", async () => {
            const segment = robot.state.map.layers.find(l => l.metaData.segmentId === "8").dimensions;
            const zone = [
                segment.x.min * 50,
                RoborockMapParser.DIMENSION_MM - segment.y.max * 50,
                segment.x.max * 50,
                RoborockMapParser.DIMENSION_MM - segment.y.min * 50,
                1
            ];
            await robot.sendCommand("app_zoned_clean", [zone]);
            await robot.report(STATUS.CLEANING, 41, {flag: FLAG.ZONE});
            await robot.report(STATUS.CLEANING, 40, {flag: FLAG.ZONE});
            await robot.report(STATUS.RETURNING, 40);
            robot.takeSentCommands();
            await robot.report(STATUS.DOCKED, 70);

            assert.deepStrictEqual(robot.takeSentCommands(), [{method: "app_zoned_clean", args: [zone]}]);
        });

        it("resumes at the custom level after the firmware returned because of a low battery", async () => {
            await robot.sendCommand("app_segment_clean", [{segments: [4, 8], repeat: 1, clean_order_mode: 0}]);
            await robot.report(STATUS.CLEANING, 35, {flag: FLAG.SEGMENT});
            robot.takeSentCommands();

            controller.handleLowBatteryReturn();
            await robot.report(STATUS.RETURNING, 20, {flag: FLAG.RESUMABLE, metaData: {segment_cleaning: true}});
            await robot.report(STATUS.DOCKED, 70, {flag: FLAG.RESUMABLE, metaData: {segment_cleaning: true}});

            assert.deepStrictEqual(robot.takeSentCommands(), [{method: "resume_segment_clean", args: []}]);
        });

        it("only falls back to the unfinished segments for the last of three attempts", async () => {
            await rechargeDuringFullCleanup();
            for (let i = 0; i < 12; i++) {
                await robot.report(STATUS.DOCKED, 80, {flag: FLAG.RESUMABLE});
            }

            assert.deepStrictEqual(robot.takeSentCommands(), [
                {method: "app_start", args: []},
                {method: "app_start", args: []},
                UNFINISHED_SEGMENTS_COMMAND
            ]);
        });

        it("waits for the end of the do not disturb time", async () => {
            robot.dnd.enabled = true;
            robot.dnd.start = {hour: 11, minute: 0};
            robot.dnd.end = {hour: 13, minute: 0};
            await rechargeDuringFullCleanup();

            await robot.report(STATUS.DOCKED, 70);
            assert.deepStrictEqual(robot.takeSentCommands(), []);

            mock.timers.tick(HOUR);
            await robot.report(STATUS.DOCKED, 90);
            assert.deepStrictEqual(robot.takeSentCommands(), [UNFINISHED_SEGMENTS_COMMAND]);
        });

        it("respects a do not disturb time that spans midnight", async () => {
            robot.dnd.enabled = true;
            robot.dnd.start = {hour: 12, minute: 0};
            robot.dnd.end = {hour: 8, minute: 0};
            await rechargeDuringFullCleanup();
            await robot.report(STATUS.DOCKED, 70);

            assert.deepStrictEqual(robot.takeSentCommands(), []);
        });

        it("does not resume after more than sixteen hours", async () => {
            await rechargeDuringFullCleanup();
            await robot.report(STATUS.ERROR, 39);
            mock.timers.tick(16 * HOUR);
            await robot.report(STATUS.DOCKED, 70);

            assert.deepStrictEqual(robot.takeSentCommands(), []);
        });
    });

    describe("with adjustable firmware levels", () => {
        const RESUMABLE = {flag: FLAG.RESUMABLE, metaData: {segment_cleaning: true}};
        const ORIGINAL_DOCK_LEVEL = 19;
        let firmware;

        beforeEach(() => {
            firmware = {
                isSupported: true,
                levels: undefined,
                setLevels: levels => {
                    if (firmware.isSupported) {
                        firmware.levels = levels;
                    }

                    return firmware.isSupported;
                }
            };
            robot = new FakeRoborockS5(fakeRobot => {
                controller = new RoborockRechargeController({robot: fakeRobot, firmwareBatteryLevels: firmware});

                return [controller];
            });
            controller.updateSettings({dockLevel: 40, resumeLevel: 70});
        });

        it("lets the firmware return and continues exactly there", async () => {
            await robot.report(STATUS.CLEANING, 41, {flag: FLAG.SEGMENT});
            assert.strictEqual(firmware.levels.dock, 40);

            controller.handleLowBatteryReturn();
            await robot.report(STATUS.RETURNING, 40, RESUMABLE);
            await robot.report(STATUS.DOCKED, 69, RESUMABLE);
            assert.deepStrictEqual(robot.takeSentCommands(), []);
            assert.strictEqual(controller.getState().status, "recharging");

            await robot.report(STATUS.DOCKED, 70, RESUMABLE);
            assert.deepStrictEqual(robot.takeSentCommands(), [{method: "resume_segment_clean", args: []}]);

            await robot.report(STATUS.CLEANING, 70, {flag: FLAG.SEGMENT});
            assert.strictEqual(controller.getState().status, "none");
            assert.strictEqual(firmware.levels.dock, 40);
        });

        async function chargeDuringCleanup(level) {
            for (let i = 0; i < 4; i++) {
                await robot.report(STATUS.DOCKED, level, RESUMABLE);
            }
        }

        it("takes over a cleanup that was interrupted while Valetudo was not running", async () => {
            await chargeDuringCleanup(40);
            assert.strictEqual(controller.getState().status, "recharging");

            await robot.report(STATUS.DOCKED, 70, RESUMABLE);
            assert.deepStrictEqual(robot.takeSentCommands(), [{method: "resume_segment_clean", args: []}]);
        });

        it("takes over a cleanup that was interrupted before the custom levels were turned on", async () => {
            controller.updateSettings({dockLevel: undefined});
            await robot.report(STATUS.CLEANING, 20, {flag: FLAG.SEGMENT});
            controller.handleLowBatteryReturn();
            await robot.report(STATUS.DOCKED, 30, RESUMABLE);
            controller.updateSettings({dockLevel: 40});
            await chargeDuringCleanup(50);
            await robot.report(STATUS.DOCKED, 70, RESUMABLE);

            assert.deepStrictEqual(robot.takeSentCommands(), [{method: "resume_segment_clean", args: []}]);
        });

        it("takes over a cleanup after the custom levels were turned off and on again", async () => {
            await robot.report(STATUS.CLEANING, 41, {flag: FLAG.SEGMENT});
            controller.handleLowBatteryReturn();
            await robot.report(STATUS.DOCKED, 40, RESUMABLE);
            controller.updateSettings({dockLevel: undefined});
            controller.updateSettings({dockLevel: 40});
            await chargeDuringCleanup(50);
            await robot.report(STATUS.DOCKED, 70, RESUMABLE);

            assert.deepStrictEqual(robot.takeSentCommands(), [{method: "resume_segment_clean", args: []}]);
        });

        it("stays docked after returning with the button on the robot", async () => {
            await robot.report(STATUS.CLEANING, 90, {flag: FLAG.SEGMENT});
            await robot.report(STATUS.PAUSED, 90, RESUMABLE);
            // The firmware only ends the cleanup once the robot has reached the dock
            for (let i = 0; i < 10; i++) {
                await robot.report(STATUS.RETURNING, 90, RESUMABLE);
            }
            await robot.report(STATUS.DOCKED, 90, RESUMABLE);
            await robot.report(STATUS.DOCKED, 90, RESUMABLE);
            await robot.report(STATUS.DOCKED, 90);
            await robot.report(STATUS.DOCKED, 100);

            assert.deepStrictEqual(robot.takeSentCommands(), []);
            assert.strictEqual(controller.getState().status, "none");
        });

        it("stays docked after a command by the user even if the firmware remembers the cleanup", async () => {
            await robot.report(STATUS.CLEANING, 90);
            await robot.sendCommand("app_charge", []);
            robot.takeSentCommands();
            await chargeDuringCleanup(90);
            await chargeDuringCleanup(90);

            assert.deepStrictEqual(robot.takeSentCommands(), []);
        });

        it("does not take over a cleanup right after the user started another one", async () => {
            controller.cancel();
            await chargeDuringCleanup(90);
            await robot.sendCommand("app_segment_clean", [{segments: [4], repeat: 1, clean_order_mode: 0}]);
            robot.takeSentCommands();
            await robot.report(STATUS.DOCKED, 90, RESUMABLE);

            assert.deepStrictEqual(robot.takeSentCommands(), []);
        });

        it("does not take over an abandoned cleanup after a restart", async () => {
            await robot.report(STATUS.CLEANING, 90);
            await robot.sendCommand("app_pause", []);
            robot.takeSentCommands();
            robot.restart();
            await chargeDuringCleanup(90);
            assert.deepStrictEqual(robot.takeSentCommands(), []);

            await robot.report(STATUS.CLEANING, 90);
            assert.deepStrictEqual(
                robot.config.get("robot").implementationSpecificConfig.recharge,
                {dockLevel: 40, resumeLevel: 70}
            );
        });

        it("does not take over cleanups if the firmware is a different version, as it continues on its own", async () => {
            firmware.isSupported = false;
            await chargeDuringCleanup(90);

            assert.deepStrictEqual(robot.takeSentCommands(), []);
        });

        it("does not end a later cleanup after an earlier one was cancelled and the levels were turned off", async () => {
            await robot.report(STATUS.CLEANING, 90);
            controller.cancel();
            controller.updateSettings({dockLevel: undefined});
            controller.updateSettings({dockLevel: 40});
            await chargeDuringCleanup(50);

            assert.deepStrictEqual(robot.takeSentCommands(), []);
            assert.strictEqual(controller.getState().status, "recharging");
        });

        it("tries again if a cancelled cleanup could not be ended", async () => {
            controller.cancel();
            robot.responses["app_stop"] = new Error("timeout");
            await chargeDuringCleanup(50);
            assert.deepStrictEqual(robot.takeSentCommands(), []);

            delete robot.responses["app_stop"];
            await robot.report(STATUS.DOCKED, 50, RESUMABLE);
            await robot.report(STATUS.DOCKED, 50, RESUMABLE);
            assert.deepStrictEqual(robot.takeSentCommands(), [{method: "app_stop", args: []}]);
        });

        it("gives up after three attempts", async () => {
            for (let i = 0; i < 20; i++) {
                await robot.report(STATUS.DOCKED, 90, RESUMABLE);
            }

            assert.strictEqual(robot.takeSentCommands().length, 3);
        });

        it("never lets the firmware continue on its own", async () => {
            for (const [status, level] of [[STATUS.DOCKED, 100], [STATUS.CLEANING, 90], [STATUS.CLEANING, 30], [STATUS.DOCKED, 50]]) {
                await robot.report(status, level);

                assert.ok(firmware.levels.resume > 100);
            }
        });

        for (const [value, level, options] of [
            [STATUS.DOCKED, 100, {}],
            [STATUS.PAUSED, 90, RESUMABLE],
            [STATUS.RETURNING, 90, {}],
            [STATUS.MOVING, 90, {}],
            [STATUS.CLEANING, 90, {flag: FLAG.SPOT}],
            // The firmware would not notice that the battery is already below the custom level
            [STATUS.CLEANING, 40, {}]
        ]) {
            it(`uses the original dock level while ${value} ${options.flag ?? ""} at ${level}%`, async () => {
                await robot.report(value, level, options);

                assert.strictEqual(firmware.levels.dock, ORIGINAL_DOCK_LEVEL);
            });
        }

        it("warns once if the robot did not return", async () => {
            const warn = mock.method(Logger, "warn", () => {});
            for (const level of [41, 40, 40, 39, 38]) {
                await robot.report(STATUS.CLEANING, level);
            }
            const messages = warn.mock.calls.map(call => call.arguments[0]);
            warn.mock.restore();

            assert.strictEqual(messages.length, 1);
            assert.match(messages[0], /did not return to the dock at the custom level/);
        });

        it("goes back to the original dock level if the robot did not return", async () => {
            await robot.report(STATUS.CLEANING, 41);
            // The firmware might react to the level at the same time as its state is polled
            await robot.report(STATUS.CLEANING, 40);
            assert.strictEqual(firmware.levels.dock, 40);

            await robot.report(STATUS.CLEANING, 40);
            assert.strictEqual(firmware.levels.dock, ORIGINAL_DOCK_LEVEL);
            assert.deepStrictEqual(robot.takeSentCommands(), []);
        });

        it("goes back to the original dock level if the user continues below the custom one", async () => {
            await robot.report(STATUS.CLEANING, 41);
            controller.handleLowBatteryReturn();
            await robot.report(STATUS.RETURNING, 40, RESUMABLE);
            await robot.sendCommand("app_start", []);
            await robot.report(STATUS.CLEANING, 39);

            assert.strictEqual(firmware.levels.dock, ORIGINAL_DOCK_LEVEL);
        });

        it("goes back to the original dock level after five recharges", async () => {
            for (let i = 0; i < 5; i++) {
                await robot.report(STATUS.CLEANING, 70);
                assert.strictEqual(firmware.levels.dock, 40);
                controller.handleLowBatteryReturn();
                await robot.report(STATUS.RETURNING, 40, RESUMABLE);
                await robot.report(STATUS.DOCKED, 70, RESUMABLE);
            }
            await robot.report(STATUS.CLEANING, 70);

            assert.strictEqual(firmware.levels.dock, ORIGINAL_DOCK_LEVEL);
        });

        it("ends the cleanup once docked after being cancelled on the way there", async () => {
            await robot.report(STATUS.CLEANING, 41);
            controller.handleLowBatteryReturn();
            await robot.report(STATUS.RETURNING, 40, RESUMABLE);
            controller.cancel();
            await robot.report(STATUS.RETURNING, 40, RESUMABLE);
            assert.deepStrictEqual(robot.takeSentCommands(), []);

            await chargeDuringCleanup(40);
            assert.deepStrictEqual(robot.takeSentCommands(), [{method: "app_stop", args: []}]);

            await robot.report(STATUS.DOCKED, 70);
            await robot.report(STATUS.DOCKED, 100);
            assert.deepStrictEqual(robot.takeSentCommands(), []);
        });

        it("tells the robot to return if the firmware is a different version", async () => {
            firmware.isSupported = false;
            await rechargeDuringFullCleanup();
        });

        it("rather returns later than losing the progress if the levels could not be changed", async () => {
            firmware.setLevels = () => {
                throw new Error("RoboController is not running");
            };
            await robot.report(STATUS.CLEANING, 41);
            await robot.report(STATUS.CLEANING, 40);
            await robot.report(STATUS.CLEANING, 39);

            assert.deepStrictEqual(robot.takeSentCommands(), []);
        });

        for (const [description, action] of [
            ["when turned off", () => controller.updateSettings({dockLevel: undefined})],
            ["when Valetudo is shut down", () => controller.shutdown()]
        ]) {
            it(`restores the original levels ${description}`, async () => {
                await robot.report(STATUS.CLEANING, 90);
                action();

                assert.deepStrictEqual(firmware.levels, {dock: ORIGINAL_DOCK_LEVEL, resume: 80});
            });
        }
    });

    describe("user intervention", () => {
        for (const method of ["app_stop", "app_pause", "app_charge", "app_goto_target", "app_rc_start", "manual_segment_map", "merge_segment", "recover_map"]) {
            it(`does not resume after ${method}`, async () => {
                await rechargeDuringFullCleanup();
                await robot.sendCommand(method, []);
                robot.takeSentCommands();
                await robot.report(STATUS.DOCKED, 70, {flag: FLAG.RESUMABLE});

                assert.deepStrictEqual(robot.takeSentCommands(), []);
            });
        }

        it("does not resume after being paused with the button on the robot", async () => {
            await rechargeDuringFullCleanup();
            await robot.report(STATUS.PAUSED, 39);
            await robot.report(STATUS.DOCKED, 70, {flag: FLAG.RESUMABLE});

            assert.deepStrictEqual(robot.takeSentCommands(), []);
        });

        it("does not resume after a manual return above the dock level", async () => {
            await robot.report(STATUS.CLEANING, 60);
            await robot.sendCommand("app_charge", []);
            robot.takeSentCommands();
            await robot.report(STATUS.RETURNING, 60);
            await robot.report(STATUS.DOCKED, 100, {flag: FLAG.RESUMABLE});

            assert.deepStrictEqual(robot.takeSentCommands(), []);
        });

        it("does not return again if the user continues below the dock level", async () => {
            await rechargeDuringFullCleanup();
            await robot.report(STATUS.CLEANING, 39);
            await robot.report(STATUS.CLEANING, 30);

            assert.deepStrictEqual(robot.takeSentCommands(), []);
        });
    });

    describe("repeated recharging", () => {
        it("stops when a continued cleanup made no progress", async () => {
            await rechargeDuringFullCleanup();
            await robot.report(STATUS.DOCKED, 70);
            assert.deepStrictEqual(robot.takeSentCommands(), [UNFINISHED_SEGMENTS_COMMAND]);

            await robot.report(STATUS.CLEANING, 70, {flag: FLAG.SEGMENT});
            await robot.report(STATUS.CLEANING, 40, {flag: FLAG.SEGMENT});
            await robot.report(STATUS.CLEANING, 30, {flag: FLAG.SEGMENT});

            assert.deepStrictEqual(robot.takeSentCommands(), []);
        });

        it("recharges at most five times during a cleanup", async () => {
            await robot.report(STATUS.CLEANING, 90);
            for (let i = 0; i < 7; i++) {
                await robot.report(STATUS.CLEANING, 40);
                if (robot.sentCommands.length === (i + 1) * 2 - 1) {
                    await robot.report(STATUS.RETURNING, 40);
                    await robot.report(STATUS.DOCKED, 70, {flag: FLAG.RESUMABLE});
                }
                await robot.report(STATUS.CLEANING, 70);
            }

            assert.strictEqual(robot.sentCommands.filter(c => c.method === "app_charge").length, 5);
        });
    });

    describe("restarts", () => {
        it("resumes after a reboot during the do not disturb time", async () => {
            robot.dnd.enabled = true;
            robot.dnd.start = {hour: 12, minute: 0};
            robot.dnd.end = {hour: 20, minute: 0};
            await rechargeDuringFullCleanup();
            await robot.report(STATUS.DOCKED, 90);

            robot.restart();
            await robot.report(STATUS.IDLE, 90);
            await robot.report(STATUS.DOCKED, 100);
            assert.deepStrictEqual(robot.takeSentCommands(), []);

            mock.timers.tick(8 * HOUR);
            await robot.report(STATUS.DOCKED, 100);
            assert.deepStrictEqual(robot.takeSentCommands(), [UNFINISHED_SEGMENTS_COMMAND]);
        });

        it("waits for the time to be synchronized while do not disturb is enabled", async () => {
            robot.dnd.enabled = true;
            await rechargeDuringFullCleanup();
            robot.restart();
            mock.timers.setTime(12 * HOUR);
            await robot.report(STATUS.DOCKED, 100);

            assert.deepStrictEqual(robot.takeSentCommands(), []);
        });

        it("does not resume while the age of a restored recharge is unknown", async () => {
            await rechargeDuringFullCleanup();
            robot.restart();
            mock.timers.setTime(HOUR);
            await robot.report(STATUS.DOCKED, 100);

            assert.deepStrictEqual(robot.takeSentCommands(), []);
        });

        it("does not resume when shut down while the do not disturb time is requested", async () => {
            await rechargeDuringFullCleanup();
            robot.capabilities[DoNotDisturbCapability.TYPE].getDndConfiguration = async () => {
                robot.automationRunner.shutdown();

                return robot.dnd;
            };
            await robot.report(STATUS.DOCKED, 100);

            assert.deepStrictEqual(robot.takeSentCommands(), []);
        });

        it("does not restore a finished recharge", async () => {
            await rechargeDuringFullCleanup();
            await robot.report(STATUS.DOCKED, 70);
            await robot.report(STATUS.CLEANING, 70);
            robot.takeSentCommands();

            robot.restart();
            await robot.report(STATUS.DOCKED, 100);

            assert.deepStrictEqual(robot.takeSentCommands(), []);
            assert.deepStrictEqual(
                robot.config.get("robot").implementationSpecificConfig.recharge,
                {dockLevel: 40, resumeLevel: 70}
            );
        });
    });

    describe("continuing early", () => {
        it("continues below the resume level", async () => {
            await rechargeDuringFullCleanup();
            await robot.report(STATUS.DOCKED, 45, {flag: FLAG.RESUMABLE});
            assert.deepStrictEqual(robot.takeSentCommands(), []);

            await controller.continueNow();
            assert.deepStrictEqual(robot.takeSentCommands(), [{method: "app_start", args: []}]);

            await robot.report(STATUS.CLEANING, 45);
            assert.strictEqual(controller.getState().status, "none");
        });

        it("continues during the do not disturb time", async () => {
            robot.dnd.enabled = true;
            robot.dnd.start = {hour: 11, minute: 0};
            robot.dnd.end = {hour: 13, minute: 0};
            await rechargeDuringFullCleanup();
            await robot.report(STATUS.DOCKED, 70);
            assert.strictEqual(controller.getState().status, "waiting");

            await controller.continueNow();
            assert.deepStrictEqual(robot.takeSentCommands(), [UNFINISHED_SEGMENTS_COMMAND]);
        });

        it("does not prevent the next recharge if no segment was finished in the meantime", async () => {
            await rechargeDuringFullCleanup();
            await robot.report(STATUS.DOCKED, 45);
            await controller.continueNow();
            await robot.report(STATUS.CLEANING, 45, {flag: FLAG.SEGMENT});
            robot.takeSentCommands();
            await robot.report(STATUS.CLEANING, 40, {flag: FLAG.SEGMENT});

            assert.deepStrictEqual(robot.takeSentCommands(), [{method: "app_charge", args: []}]);
        });

        it("does not send the command twice", async () => {
            await rechargeDuringFullCleanup();
            await robot.report(STATUS.DOCKED, 45);
            await controller.continueNow();
            await controller.continueNow();

            assert.deepStrictEqual(robot.takeSentCommands(), [UNFINISHED_SEGMENTS_COMMAND]);
        });

        it("still resumes automatically if the robot did not start", async () => {
            const resumableStatus = {flag: FLAG.RESUMABLE, metaData: {segment_cleaning: true}};
            await robot.report(STATUS.CLEANING, 35, {flag: FLAG.SEGMENT});
            controller.handleLowBatteryReturn();
            await robot.report(STATUS.RETURNING, 20, resumableStatus);
            for (let i = 0; i < 4; i++) {
                await robot.report(STATUS.DOCKED, 21, resumableStatus);
                await controller.continueNow();
                mock.timers.tick(60 * SECOND);
            }
            assert.strictEqual(robot.takeSentCommands().length, 4);

            await robot.report(STATUS.DOCKED, 70, resumableStatus);
            assert.deepStrictEqual(robot.takeSentCommands(), [{method: "resume_segment_clean", args: []}]);
        });

        it("is rejected without an interrupted cleanup", async () => {
            await robot.report(STATUS.DOCKED, 45);

            await assert.rejects(controller.continueNow(), /no cleanup waiting/);
        });

        it("is rejected while the robot is returning", async () => {
            await rechargeDuringFullCleanup();

            await assert.rejects(controller.continueNow(), /while the robot is docked/);
            assert.strictEqual(controller.getState().status, "returning");
        });

        it("stays docked after being cancelled", async () => {
            await rechargeDuringFullCleanup();
            await robot.report(STATUS.DOCKED, 45, {flag: FLAG.RESUMABLE});
            assert.strictEqual(controller.getState().status, "recharging");

            controller.cancel();
            for (let i = 0; i < 4; i++) {
                await robot.report(STATUS.DOCKED, 70, {flag: FLAG.RESUMABLE});
            }

            assert.strictEqual(controller.getState().status, "none");
            // Without this, the robot would offer to continue the cancelled cleanup instead of starting a new one
            assert.deepStrictEqual(robot.takeSentCommands(), [{method: "app_stop", args: []}]);
        });

        it("is cancelled by turning the custom levels off", async () => {
            await rechargeDuringFullCleanup();
            controller.updateSettings({dockLevel: undefined});

            assert.deepStrictEqual(controller.getState(), {dockLevel: null, resumeLevel: 70, status: "none"});
        });
    });

    describe("settings", () => {
        it("keeps other robot settings", () => {
            assert.deepStrictEqual(robot.config.get("robot"), {
                implementation: "auto",
                implementationSpecificConfig: {ip: "127.0.0.1", recharge: {dockLevel: 40, resumeLevel: 70}}
            });
        });

        it("rejects levels that are too close to each other", () => {
            assert.throws(() => controller.updateSettings({dockLevel: 65}), /at least 10%/);
            assert.throws(() => controller.updateSettings({resumeLevel: 45}), /at least 10%/);
            assert.deepStrictEqual(controller.getSettings(), {dockLevel: 40, resumeLevel: 70});
        });

        it("rejects levels that are not offered", () => {
            for (const settings of [{dockLevel: 20}, {dockLevel: 41}, {dockLevel: NaN}, {resumeLevel: 105}, {resumeLevel: NaN}]) {
                assert.throws(() => controller.updateSettings(settings), /Invalid (dock|resume) level/);
            }
        });

        it("accepts any resume level while turned off", () => {
            controller.updateSettings({dockLevel: undefined});
            controller.updateSettings({resumeLevel: 35});

            assert.deepStrictEqual(controller.getSettings(), {dockLevel: undefined, resumeLevel: 35});
        });
    });
});
