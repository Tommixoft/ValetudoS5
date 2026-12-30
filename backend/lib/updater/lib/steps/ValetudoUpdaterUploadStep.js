const crypto = require("crypto");
const fs = require("fs");
const LinuxTools = require("../../../utils/LinuxTools");
const Logger = require("../../../Logger");
const path = require("path");
const States = require("../../../entities/core/updater");
const UpdaterUtils = require("../UpdaterUtils");
const ValetudoUpdaterError = require("../ValetudoUpdaterError");
const ValetudoUpdaterStep = require("./ValetudoUpdaterStep");
const {pipeline} = require("stream/promises");
const {Transform} = require("stream");

class ValetudoUpdaterUploadStep extends ValetudoUpdaterStep {
    /**
     * @param {object} options
     * @param {boolean} options.embedded
     * @param {import("../../../core/ValetudoRobot")} options.robot
     * @param {import("stream").Readable} options.binary
     * @param {number} options.size in bytes
     */
    constructor(options) {
        super();

        this.embedded = options.embedded;
        this.robot = options.robot;
        this.binary = options.binary;
        this.size = options.size;
    }

    /**
     * @returns {Promise<import("../../../entities/core/updater").ValetudoUpdaterApplyPendingState>}
     */
    async execute() {
        if (!(this.size > 0 && this.size <= MAX_BINARY_SIZE)) {
            throw new ValetudoUpdaterError(
                ValetudoUpdaterError.ERROR_TYPE.INVALID_BINARY,
                `The size of the uploaded file has to be between 1 and ${MAX_BINARY_SIZE} bytes.`
            );
        }

        await UpdaterUtils.assertRobotIsReady(this.embedded, this.robot);

        const {downloadPath: uploadDirectory} = UpdaterUtils.storageSurvey();
        this.assertEnoughSpace(process.argv0);
        this.assertEnoughSpace(uploadDirectory);

        const uploadPath = path.join(uploadDirectory, crypto.randomUUID());
        const fd = fs.openSync(uploadPath, "w+");

        try {
            const checksum = await this.storeBinary(fd);
            assertIsExecutableByThisHost(fd);

            return new States.ValetudoUpdaterApplyPendingState({
                version: `upload-${checksum.slice(0, 12)}`,
                releaseTimestamp: new Date(),
                downloadPath: uploadPath,
                downloadPathFd: fd
            });
        } catch (e) {
            UpdaterUtils.discardBinary(uploadPath, fd);

            throw e;
        }
    }

    /**
     * @private
     * @param {string} location
     */
    assertEnoughSpace(location) {
        const free = LinuxTools.GET_DISK_SPACE_INFO(location)?.free ?? 0;

        if (free <= this.size) {
            throw new ValetudoUpdaterError(
                ValetudoUpdaterError.ERROR_TYPE.NOT_ENOUGH_SPACE,
                `There is not enough free space at ${location}. Required: ${this.size} bytes. Available: ${free} bytes. A binary compressed with UPX might fit.`
            );
        }
    }

    /**
     * @private
     * @param {number} fd
     * @returns {Promise<string>} sha256
     */
    async storeBinary(fd) {
        const hash = crypto.createHash("sha256");
        let receivedBytes = 0;

        try {
            await pipeline(
                this.binary,
                new Transform({
                    transform: (chunk, encoding, callback) => {
                        hash.update(chunk);
                        receivedBytes += chunk.length;

                        callback(null, chunk);
                    }
                }),
                fs.createWriteStream(null, {fd: fd, flush: true, autoClose: false})
            );
        } catch (e) {
            Logger.warn("Error while receiving uploaded binary", e);

            throw new ValetudoUpdaterError(
                ValetudoUpdaterError.ERROR_TYPE.DOWNLOAD_FAILED,
                "Error while receiving the uploaded file"
            );
        }

        if (receivedBytes !== this.size) {
            throw new ValetudoUpdaterError(
                ValetudoUpdaterError.ERROR_TYPE.DOWNLOAD_FAILED,
                `The uploaded file is incomplete. Expected: ${this.size} bytes. Received: ${receivedBytes} bytes.`
            );
        }

        return hash.digest("hex");
    }
}

/**
 * Installing anything else would leave the robot without a working Valetudo
 *
 * @param {number} fd
 */
function assertIsExecutableByThisHost(fd) {
    const header = Buffer.alloc(ELF_HEADER_SIZE);
    fs.readSync(fd, header, 0, ELF_HEADER_SIZE, 0);

    const isElf = header.readUInt32BE(0) === ELF_MAGIC;

    if (!isElf || header.readUInt16LE(ELF_MACHINE_OFFSET) !== ELF_MACHINES[process.arch]) {
        throw new ValetudoUpdaterError(
            ValetudoUpdaterError.ERROR_TYPE.INVALID_BINARY,
            `The uploaded file is not a Valetudo binary for the architecture of this robot (${process.arch}).`
        );
    }
}

const MAX_BINARY_SIZE = 64 * 1024 * 1024;

const ELF_HEADER_SIZE = 20;
const ELF_MAGIC = 0x7f454c46;
const ELF_MACHINE_OFFSET = 18;
const ELF_MACHINES = {
    "arm": 0x28,
    "arm64": 0xb7
};

module.exports = ValetudoUpdaterUploadStep;
