const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const { afterEach, beforeEach, describe, it, mock } = require("node:test");

const DoNotDisturbCapability = require("../../../../lib/core/capabilities/DoNotDisturbCapability");
const entities = require("../../../../lib/entities");
const Logger = require("../../../../lib/Logger");
const RoborockMapParser = require("../../../../lib/robots/roborock/RoborockMapParser");
const RoborockRechargeController = require("../../../../lib/robots/roborock/RoborockRechargeController");
const ValetudoDNDConfiguration = require("../../../../lib/entities/core/ValetudoDNDConfiguration");

const {BatteryStateAttribute, StatusStateAttribute} = entities.state.attributes;
const STATUS = StatusStateAttribute.VALUE;
const FLAG = StatusStateAttribute.FLAG;
const SECOND = 1000;
const HOUR = 60 * 60 * SECOND;

function loadMap(name) {
    return RoborockMapParser.PARSE(fs.readFileSync(path.join(__dirname, "/res/map/", name)));
}

const MAP = loadMap("S5_FW2020_with_segments.bin");
const MAP_WITHOUT_SEGMENTS = loadMap("S5_FW1886_without_extra_data.bin");
// The robot is standing in segment 2, which makes it unfinished
const UNFINISHED_SEGMENTS_COMMAND = {
    method: "app_segment_clean",
    args: [{segments: [2, 3, 8], repeat: 1, clean_order_mode: 0}]
};

class FakeRobot {
    constructor() {
        const settings = {robot: {implementation: "auto", implementationSpecificConfig: {ip: "127.0.0.1"}}};

        this.config = {
            get: key => settings[key],
            set: (key, value) => {
                settings[key] = value;
            }
        };
        this.state = new entities.state.RobotState({map: MAP});
        this.dnd = new ValetudoDNDConfiguration({
            enabled: false,
            start: {hour: 22, minute: 0},
            end: {hour: 8, minute: 0}
        });
        this.capabilities = {
            [DoNotDisturbCapability.TYPE]: {getDndConfiguration: async () => this.dnd}
        };
        this.sentCommands = [];
        this.controller = new RoborockRechargeController({robot: this});
    }

    async pollState() {
        return this.state;
    }

    async sendCommand(method, args) {
        this.controller.handleCommand(method, args);
        this.sentCommands.push({method: method, args: args});
    }

    takeSentCommands() {
        return this.sentCommands.splice(0);
    }

    async report(value, level, options = {}) {
        this.state.upsertFirstMatchingAttribute(new StatusStateAttribute({value: value, ...options}));
        this.state.upsertFirstMatchingAttribute(new BatteryStateAttribute({level: level}));

        mock.timers.tick(30 * SECOND);
        await this.controller.dockOrResumeIfRequired();
    }
}

describe("RoborockRechargeController", () => {
    let robot;

    beforeEach(() => {
        Logger.setLogLevel("error");
        mock.timers.enable({apis: ["Date"], now: new Date("2100-01-01T12:00:00Z")});

        robot = new FakeRobot();
        robot.controller.updateSettings({dockLevel: 40, resumeLevel: 70});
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
            robot.controller.updateSettings({dockLevel: undefined});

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
            robot.state.map = MAP_WITHOUT_SEGMENTS;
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
            robot.controller.shutdown();
            await robot.report(STATUS.CLEANING, 40);

            assert.deepStrictEqual(robot.takeSentCommands(), []);
        });

        it("tries again if the command failed", async () => {
            const sendCommand = robot.sendCommand;
            await robot.report(STATUS.CLEANING, 41);
            robot.sendCommand = async () => {
                throw new Error("timeout");
            };
            await assert.rejects(robot.report(STATUS.CLEANING, 40), /timeout/);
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
            robot.controller.handleLowBatteryReturn();
            await robot.report(STATUS.RETURNING, 20);
            await robot.report(STATUS.DOCKED, 70);
            await robot.report(STATUS.DOCKED, 100);

            assert.deepStrictEqual(robot.takeSentCommands(), []);
        });

        it("continues unfinished zones", async () => {
            const segment = MAP.layers.find(l => l.metaData.segmentId === "8").dimensions;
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

            robot.controller.handleLowBatteryReturn();
            await robot.report(STATUS.RETURNING, 20, {flag: FLAG.RESUMABLE, metaData: {segment_cleaning: true}});
            await robot.report(STATUS.DOCKED, 70, {flag: FLAG.RESUMABLE, metaData: {segment_cleaning: true}});

            assert.deepStrictEqual(robot.takeSentCommands(), [{method: "resume_segment_clean", args: []}]);
        });

        it("falls back to the unfinished segments and gives up after three attempts", async () => {
            await rechargeDuringFullCleanup();
            for (let i = 0; i < 12; i++) {
                await robot.report(STATUS.DOCKED, 80, {flag: FLAG.RESUMABLE});
            }

            assert.deepStrictEqual(robot.takeSentCommands(), [
                {method: "app_start", args: []},
                UNFINISHED_SEGMENTS_COMMAND,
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
        function restart() {
            robot.controller.shutdown();
            robot.controller = new RoborockRechargeController({robot: robot});
            robot.controller.start();
            clearTimeout(robot.controller.nextCheckTimeout);
        }

        it("resumes after a reboot during the do not disturb time", async () => {
            robot.dnd.enabled = true;
            robot.dnd.start = {hour: 12, minute: 0};
            robot.dnd.end = {hour: 20, minute: 0};
            await rechargeDuringFullCleanup();
            await robot.report(STATUS.DOCKED, 90);

            restart();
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
            restart();
            mock.timers.setTime(12 * HOUR);
            await robot.report(STATUS.DOCKED, 100);

            assert.deepStrictEqual(robot.takeSentCommands(), []);
        });

        it("does not resume while the age of a restored recharge is unknown", async () => {
            await rechargeDuringFullCleanup();
            restart();
            mock.timers.setTime(HOUR);
            await robot.report(STATUS.DOCKED, 100);

            assert.deepStrictEqual(robot.takeSentCommands(), []);
        });

        it("does not resume when shut down while the do not disturb time is requested", async () => {
            await rechargeDuringFullCleanup();
            robot.capabilities[DoNotDisturbCapability.TYPE].getDndConfiguration = async () => {
                robot.controller.shutdown();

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

            restart();
            await robot.report(STATUS.DOCKED, 100);

            assert.deepStrictEqual(robot.takeSentCommands(), []);
            assert.deepStrictEqual(
                robot.config.get("robot").implementationSpecificConfig.recharge,
                {dockLevel: 40, resumeLevel: 70}
            );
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
            assert.throws(() => robot.controller.updateSettings({dockLevel: 65}), /at least 10%/);
            assert.throws(() => robot.controller.updateSettings({resumeLevel: 45}), /at least 10%/);
            assert.deepStrictEqual(robot.controller.getSettings(), {dockLevel: 40, resumeLevel: 70});
        });

        it("accepts any resume level while turned off", () => {
            robot.controller.updateSettings({dockLevel: undefined});
            robot.controller.updateSettings({resumeLevel: 35});

            assert.deepStrictEqual(robot.controller.getSettings(), {dockLevel: undefined, resumeLevel: 35});
        });
    });
});
