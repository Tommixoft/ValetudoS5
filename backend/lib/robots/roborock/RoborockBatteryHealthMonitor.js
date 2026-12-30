const CurrentStatisticsCapability = require("../../core/capabilities/CurrentStatisticsCapability");
const entities = require("../../entities");
const RoborockAutomationUtils = require("./RoborockAutomationUtils");

const stateAttrs = entities.state.attributes;
const STATUS = stateAttrs.StatusStateAttribute.VALUE;

/**
 * @typedef {import("../../core/capabilities/BatteryHealthCapability").BatteryMeasurement} BatteryMeasurement
 */

/**
 * @typedef {object} Discharge
 * @property {number} startLevel
 * @property {number} level
 * @property {number} duration
 * @property {number} area
 * @property {{time: number, area: number}} statistics
 * @property {Object<string, number>} fanSpeeds how often each one was seen
 */

/**
 * The firmware does not report anything about the health of the battery.
 * This measures how long the robot cleans and how much it gets done with the battery it uses.
 */
class RoborockBatteryHealthMonitor {
    /**
     * @param {object} options
     * @param {import("./RoborockS5ValetudoRobot")} options.robot
     */
    constructor(options) {
        this.robot = options.robot;

        /** @type {Discharge|null} */
        this.discharge = null;
    }

    /**
     * @public
     */
    start() {
        // Discharges are not worth being restored after a restart
    }

    /**
     * @public
     * @returns {boolean}
     */
    needsStatePolling() {
        const status = this.robot.state.getFirstMatchingAttributeByConstructor(stateAttrs.StatusStateAttribute);

        return this.discharge !== null || status?.value === STATUS.CLEANING;
    }

    /**
     * @public
     */
    handleCommand() {
        // The state is sufficient
    }

    /**
     * @public
     * @param {import("../../entities/state/attributes/StatusStateAttribute")} status
     * @param {number} batteryLevel
     * @returns {Promise<void>}
     */
    async handleState(status, batteryLevel) {
        if (status.value !== STATUS.CLEANING) {
            this.finishDischarge();

            return;
        }

        const {time = 0, area = 0} = this.robot.capabilities[CurrentStatisticsCapability.TYPE].currentStatistics;
        const statistics = {time: time, area: area};

        if (this.discharge === null) {
            this.discharge = {
                startLevel: batteryLevel,
                level: batteryLevel,
                duration: 0,
                area: 0,
                statistics: statistics,
                fanSpeeds: {}
            };
        }

        // The statistics start again from zero with every cleanup
        const isNewCleanup = statistics.time < this.discharge.statistics.time;
        this.discharge.duration += statistics.time - (isNewCleanup ? 0 : this.discharge.statistics.time);
        this.discharge.area += Math.max(0, statistics.area - (isNewCleanup ? 0 : this.discharge.statistics.area));
        this.discharge.statistics = statistics;
        this.discharge.level = batteryLevel;

        const fanSpeed = this.robot.state.getFirstMatchingAttribute({
            attributeClass: stateAttrs.PresetSelectionStateAttribute.name,
            attributeType: stateAttrs.PresetSelectionStateAttribute.TYPE.FAN_SPEED
        })?.value ?? FAN_SPEED_MIXED;
        this.discharge.fanSpeeds[fanSpeed] = (this.discharge.fanSpeeds[fanSpeed] ?? 0) + 1;
    }

    /**
     * @public
     * @returns {import("../../core/capabilities/BatteryHealthCapability").BatteryHealth}
     */
    getHealth() {
        const measurements = this.getMeasurements();
        const comparableMeasurements = getComparableMeasurements(measurements);
        let change = null;

        if (comparableMeasurements.length >= COMPARED_MEASUREMENTS * 2) {
            const first = getMedianDuration(comparableMeasurements.slice(0, COMPARED_MEASUREMENTS));
            const latest = getMedianDuration(comparableMeasurements.slice(-COMPARED_MEASUREMENTS));

            change = Math.round((latest / first - 1) * 100);
        }

        return {
            change: change,
            measurements: measurements
        };
    }

    /**
     * @public
     */
    reset() {
        this.discharge = null;
        this.storeMeasurements([]);
    }

    /**
     * @private
     */
    finishDischarge() {
        const discharge = this.discharge;

        if (discharge === null) {
            return;
        }
        this.discharge = null;

        const batteryUsed = discharge.startLevel - discharge.level;

        if (batteryUsed < MIN_BATTERY_USED || discharge.duration <= 0) {
            return;
        }

        const sampleCount = Object.values(discharge.fanSpeeds).reduce((sum, count) => {
            return sum + count;
        }, 0);
        const mainFanSpeed = Object.keys(discharge.fanSpeeds).find(fanSpeed => {
            return discharge.fanSpeeds[fanSpeed] / sampleCount >= MAIN_FAN_SPEED_SHARE;
        });

        const measurements = this.getMeasurements();
        measurements.push({
            timestamp: new Date().toISOString(),
            batteryUsed: batteryUsed,
            duration: Math.round(discharge.duration),
            area: Math.round(discharge.area),
            fanSpeed: mainFanSpeed ?? FAN_SPEED_MIXED
        });

        // The first ones are what the latest ones are compared with
        if (measurements.length > MAX_MEASUREMENTS) {
            measurements.splice(KEPT_FIRST_MEASUREMENTS, 1);
        }

        this.storeMeasurements(measurements);
    }

    /**
     * @private
     * @returns {Array<BatteryMeasurement>}
     */
    getMeasurements() {
        return [...(RoborockAutomationUtils.readStoredData(this.robot.config, STORAGE_KEY).measurements ?? [])];
    }

    /**
     * @private
     * @param {Array<BatteryMeasurement>} measurements
     */
    storeMeasurements(measurements) {
        RoborockAutomationUtils.writeStoredData(this.robot.config, STORAGE_KEY, {measurements: measurements});
    }
}

/**
 * The fan speed has a large effect on the battery, so only measurements with the same one can be compared
 *
 * @param {Array<BatteryMeasurement>} measurements
 * @returns {Array<BatteryMeasurement>} the largest group with the same fan speed
 */
function getComparableMeasurements(measurements) {
    const groups = {};

    measurements.forEach(measurement => {
        groups[measurement.fanSpeed] = [...(groups[measurement.fanSpeed] ?? []), measurement];
    });

    return Object.values(groups).sort((a, b) => {
        return b.length - a.length;
    })[0] ?? [];
}

/**
 * @param {Array<BatteryMeasurement>} measurements
 * @returns {number} per percent of battery
 */
function getMedianDuration(measurements) {
    const durations = measurements.map(measurement => {
        return measurement.duration / measurement.batteryUsed;
    }).sort((a, b) => {
        return a - b;
    });

    return durations[Math.floor(durations.length / 2)];
}

const STORAGE_KEY = "batteryHealth";
const FAN_SPEED_MIXED = "mixed";

// The battery level is only reported as whole percents, which makes small differences too inaccurate
const MIN_BATTERY_USED = 10;
const MAIN_FAN_SPEED_SHARE = 0.8;
const COMPARED_MEASUREMENTS = 3;

const MAX_MEASUREMENTS = 100;
const KEPT_FIRST_MEASUREMENTS = 10;

module.exports = RoborockBatteryHealthMonitor;
