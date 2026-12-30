const assert = require("node:assert");
const { afterEach, beforeEach, describe, it, mock } = require("node:test");

const entities = require("../../../../lib/entities");
const RoborockAutomationRunner = require("../../../../lib/robots/roborock/RoborockAutomationRunner");
const RoborockDockMonitor = require("../../../../lib/robots/roborock/RoborockDockMonitor");

const {StatusStateAttribute} = entities.state.attributes;
const STATUS = StatusStateAttribute.VALUE;

const MINUTE = 60 * 1000;

describe("RoborockDockMonitor", () => {
    let robot;
    let dockMonitor;
    let automationRunner;

    beforeEach(() => {
        mock.timers.enable({apis: ["Date"]});

        const listeners = [];
        robot = {
            state: new entities.state.RobotState({map: null}),
            onStateAttributesUpdated: listener => listeners.push(listener),
            report: value => {
                robot.state.upsertFirstMatchingAttribute(new StatusStateAttribute({value: value}));
                listeners.forEach(listener => listener());
            },
            pollState: mock.fn()
        };
        dockMonitor = new RoborockDockMonitor({robot: robot});
        dockMonitor.start();
        automationRunner = new RoborockAutomationRunner({robot: robot, automations: [dockMonitor]});
    });

    afterEach(() => {
        mock.timers.reset();
    });

    it("measures the time since the robot arrived in the dock", () => {
        robot.report(STATUS.DOCKED);
        mock.timers.tick(MINUTE);
        robot.report(STATUS.DOCKED);
        mock.timers.tick(MINUTE);
        assert.strictEqual(dockMonitor.getDockedDuration(), 2 * MINUTE);

        robot.report(STATUS.CLEANING);
        mock.timers.tick(MINUTE);
        assert.strictEqual(dockMonitor.getDockedDuration(), 0);

        robot.report(STATUS.DOCKED);
        assert.strictEqual(dockMonitor.getDockedDuration(), 0);
        mock.timers.tick(MINUTE);
        assert.strictEqual(dockMonitor.getDockedDuration(), MINUTE);
    });

    it("polls the state until the robot is docked", async () => {
        await automationRunner.run();
        robot.report(STATUS.RETURNING);
        await automationRunner.run();
        assert.strictEqual(robot.pollState.mock.callCount(), 2);

        robot.report(STATUS.DOCKED);
        await automationRunner.run();
        assert.strictEqual(robot.pollState.mock.callCount(), 2);
    });
});
