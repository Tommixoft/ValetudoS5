const DoNotDisturbCapability = require("../../core/capabilities/DoNotDisturbCapability");
const Tools = require("../../utils/Tools");

/**
 * The implementation specific config is the only part of the configuration that may contain arbitrary data.
 * Therefore, the configuration stays valid for builds of Valetudo without these features
 *
 * @param {import("../../Configuration")} config
 * @param {string} key
 * @returns {any} an empty object if there is nothing stored
 */
function readStoredData(config, key) {
    return config.get("robot").implementationSpecificConfig?.[key] ?? {};
}

/**
 * @param {import("../../Configuration")} config
 * @param {string} key
 * @param {object} data
 */
function writeStoredData(config, key, data) {
    const robotConfig = config.get("robot");

    config.set("robot", {
        ...robotConfig,
        implementationSpecificConfig: {
            ...robotConfig.implementationSpecificConfig,
            [key]: data
        }
    });
}

/**
 * @param {import("./RoborockValetudoRobot")} robot
 * @returns {Promise<import("../../entities/core/ValetudoDNDConfiguration")>}
 */
async function getDoNotDisturbConfiguration(robot) {
    return robot.capabilities[DoNotDisturbCapability.TYPE].getDndConfiguration();
}

/**
 * After a reboot, the time might not have been synchronized yet.
 * Without it, neither the age of something nor the do not disturb time can be checked
 *
 * @param {number} startedAt
 * @param {import("../../entities/core/ValetudoDNDConfiguration")} dndConfiguration
 * @returns {boolean}
 */
function isClockUsable(startedAt, dndConfiguration) {
    const isAgeKnown = Date.now() >= startedAt;
    const isTimeOfDayKnown = Date.now() >= Tools.GET_BUILD_TIMESTAMP().getTime();

    return isAgeKnown && (isTimeOfDayKnown || !dndConfiguration.enabled);
}

/**
 * @param {import("../../entities/core/ValetudoDNDConfiguration")} dndConfiguration
 * @returns {boolean}
 */
function isDoNotDisturbActive(dndConfiguration) {
    if (!dndConfiguration.enabled) {
        return false;
    }

    const now = new Date();
    const currentMinute = now.getUTCHours() * 60 + now.getUTCMinutes();
    const startMinute = dndConfiguration.start.hour * 60 + dndConfiguration.start.minute;
    const endMinute = dndConfiguration.end.hour * 60 + dndConfiguration.end.minute;

    if (startMinute <= endMinute) {
        return currentMinute >= startMinute && currentMinute < endMinute;
    } else {
        return currentMinute >= startMinute || currentMinute < endMinute;
    }
}

module.exports = {
    getDoNotDisturbConfiguration: getDoNotDisturbConfiguration,
    isClockUsable: isClockUsable,
    isDoNotDisturbActive: isDoNotDisturbActive,
    readStoredData: readStoredData,
    writeStoredData: writeStoredData
};
