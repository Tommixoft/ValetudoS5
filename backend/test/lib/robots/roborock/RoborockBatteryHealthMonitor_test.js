const assert = require("node:assert");
const { afterEach, beforeEach, describe, it, mock } = require("node:test");

const CurrentStatisticsCapability = require("../../../../lib/core/capabilities/CurrentStatisticsCapability");
const entities = require("../../../../lib/entities");
const FakeRoborockS5 = require("../../../helpers/FakeRoborockS5");
const RoborockBatteryHealthMonitor = require("../../../../lib/robots/roborock/RoborockBatteryHealthMonitor");

const STATUS = entities.state.attributes.StatusStateAttribute.VALUE;

describe("RoborockBatteryHealthMonitor", () => {
    let monitor;
    let robot;

    beforeEach(() => {
        mock.timers.enable({apis: ["Date"], now: new Date("2100-01-01T12:00:00Z")});
        robot = new FakeRoborockS5(fakeRobot => {
            monitor = new RoborockBatteryHealthMonitor({robot: fakeRobot});

            return [monitor];
        });
        robot.setFanSpeed("medium");
    });

    afterEach(() => {
        mock.timers.reset();
    });

    async function clean(level, time, area) {
        robot.capabilities[CurrentStatisticsCapability.TYPE].currentStatistics = {time: time, area: area};
        await robot.report(STATUS.CLEANING, level);
    }

    async function recordMeasurement(minutesPerTenPercent) {
        await clean(90, 0, 0);
        await clean(70, minutesPerTenPercent * 2 * 60, 200000);
        await robot.report(STATUS.DOCKED, 70);
    }

    it("measures the time and area cleaned with the used battery", async () => {
        await clean(90, 60, 10000);
        await clean(80, 660, 110000);
        await clean(70, 1260, 210000);
        await robot.report(STATUS.RETURNING, 69);

        assert.deepStrictEqual(monitor.getHealth(), {
            change: null,
            measurements: [{
                timestamp: "2100-01-01T12:02:00.000Z",
                batteryUsed: 20,
                duration: 1200,
                area: 200000,
                fanSpeed: "medium"
            }]
        });
    });

    it("ignores cleanups that use too little battery to be accurate", async () => {
        await clean(90, 0, 0);
        await clean(81, 600, 100000);
        await robot.report(STATUS.DOCKED, 81);

        assert.deepStrictEqual(monitor.getHealth().measurements, []);
    });

    it("continues to count if the statistics start again from zero", async () => {
        await clean(90, 100, 20000);
        await clean(80, 700, 120000);
        await clean(75, 300, 50000);
        await robot.report(STATUS.DOCKED, 75);

        const [measurement] = monitor.getHealth().measurements;
        assert.strictEqual(measurement.duration, 900);
        assert.strictEqual(measurement.area, 150000);
    });

    it("marks measurements without a predominant fan speed", async () => {
        await clean(90, 0, 0);
        robot.setFanSpeed("max");
        await clean(70, 600, 100000);
        await robot.report(STATUS.DOCKED, 70);

        assert.strictEqual(monitor.getHealth().measurements[0].fanSpeed, "mixed");
    });

    it("compares the latest measurements with the first ones", async () => {
        for (const minutes of [10, 11, 10, 9, 8]) {
            await recordMeasurement(minutes);
        }
        assert.strictEqual(monitor.getHealth().change, null);

        await recordMeasurement(7);
        assert.strictEqual(monitor.getHealth().change, -20);
    });

    it("does not compare measurements with different fan speeds", async () => {
        for (const fanSpeed of ["medium", "medium", "medium", "max", "max", "max"]) {
            robot.setFanSpeed(fanSpeed);
            await recordMeasurement(fanSpeed === "max" ? 5 : 10);
        }

        assert.strictEqual(monitor.getHealth().change, null);
    });

    it("keeps the first measurements when there are too many", async () => {
        for (let i = 0; i < 105; i++) {
            await recordMeasurement(i < 10 ? 10 : 5);
        }

        const {change, measurements} = monitor.getHealth();
        assert.strictEqual(measurements.length, 100);
        assert.strictEqual(measurements[9].duration, 1200);
        assert.strictEqual(change, -50);
    });

    it("can be reset", async () => {
        await recordMeasurement(10);
        monitor.reset();

        assert.deepStrictEqual(monitor.getHealth(), {change: null, measurements: []});
    });

    it("only needs the state while cleaning", async () => {
        robot.setStatus(STATUS.DOCKED);
        assert.strictEqual(monitor.needsStatePolling(), false);

        robot.setStatus(STATUS.CLEANING);
        assert.strictEqual(monitor.needsStatePolling(), true);
    });
});
