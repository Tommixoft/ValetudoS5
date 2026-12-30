const SerializableEntity = require("../SerializableEntity");


// noinspection JSCheckFunctionSignatures
class ValetudoSavedMap extends SerializableEntity {
    /**
     *
     * @param {object} options
     * @param {string} options.id
     * @param {string} options.name
     * @param {Date} options.timestamp when it was saved
     * @param {object} [options.metaData]
     * @class
     */
    constructor(options) {
        super(options);

        this.id = options.id;
        this.name = options.name;
        this.timestamp = options.timestamp;
    }
}

module.exports = ValetudoSavedMap;
