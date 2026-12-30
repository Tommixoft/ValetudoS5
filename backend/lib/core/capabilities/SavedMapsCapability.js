const Capability = require("./Capability");
const NotImplementedError = require("../NotImplementedError");

/**
 * Save the current map under a name and restore it later
 *
 * @template {import("../ValetudoRobot")} T
 * @extends Capability<T>
 */
class SavedMapsCapability extends Capability {
    /**
     * @abstract
     * @returns {Promise<Array<import("../../entities/core/ValetudoSavedMap")>>}
     */
    async getSavedMaps() {
        throw new NotImplementedError();
    }

    /**
     * @abstract
     * @param {string} name
     * @returns {Promise<void>}
     */
    async saveCurrentMap(name) {
        throw new NotImplementedError();
    }

    /**
     * Replaces the current map
     *
     * @abstract
     * @param {string} id
     * @returns {Promise<void>}
     */
    async restoreSavedMap(id) {
        throw new NotImplementedError();
    }

    /**
     * @abstract
     * @param {string} id
     * @param {string} name
     * @returns {Promise<void>}
     */
    async renameSavedMap(id, name) {
        throw new NotImplementedError();
    }

    /**
     * @abstract
     * @param {string} id
     * @returns {Promise<void>}
     */
    async deleteSavedMap(id) {
        throw new NotImplementedError();
    }

    /**
     * @returns {SavedMapsCapabilityProperties}
     */
    getProperties() {
        return {
            maxSavedMaps: 0,
            maxNameLength: 0
        };
    }

    getType() {
        return SavedMapsCapability.TYPE;
    }
}

SavedMapsCapability.TYPE = "SavedMapsCapability";

module.exports = SavedMapsCapability;

/**
 * @typedef {object} SavedMapsCapabilityProperties
 *
 * @property {number} maxSavedMaps
 * @property {number} maxNameLength
 */
