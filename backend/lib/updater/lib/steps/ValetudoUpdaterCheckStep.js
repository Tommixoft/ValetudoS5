const crypto = require("crypto");
const Logger = require("../../../Logger");
const path = require("path/posix");
const States = require("../../../entities/core/updater");
const Tools = require("../../../utils/Tools");
const UpdaterUtils = require("../UpdaterUtils");
const ValetudoUpdaterError = require("../ValetudoUpdaterError");
const ValetudoUpdaterStep = require("./ValetudoUpdaterStep");

class ValetudoUpdaterCheckStep extends ValetudoUpdaterStep {
    /**
     * @param {object} options
     * @param {boolean} options.embedded
     * @param {object} options.architectures
     * @param {number} options.spaceRequired
     * @param {boolean} options.force
     * @param {import("../../../core/ValetudoRobot")} options.robot
     * @param {import("../update_provider/ValetudoUpdateProvider")} options.updateProvider
     */
    constructor(options) {
        super();

        this.embedded = options.embedded;
        this.architectures = options.architectures;
        this.spaceRequired = options.spaceRequired;
        this.force = options.force;

        this.robot = options.robot;
        this.updateProvider = options.updateProvider;
    }

    async execute() {
        const requiresLowmem = Tools.IS_LOWMEM_HOST();
        const arch = this.architectures[process.arch];
        const currentVersion = this.updateProvider.getCurrentVersion();

        await UpdaterUtils.assertRobotIsReady(this.embedded, this.robot); //Throws a ValetudoUpdaterError

        const {
            requiresUPX,
            downloadPath
        } = UpdaterUtils.storageSurvey(); //Also throws a ValetudoUpdaterError

        const requiredBinary = `valetudo-${arch}${requiresLowmem ? "-lowmem" : ""}${requiresUPX ? ".upx" : ""}`;


        let releases;
        try {
            releases = await this.updateProvider.fetchReleases();
        } catch (e) {
            Logger.error("Error while fetching releases", e);

            throw new ValetudoUpdaterError(
                ValetudoUpdaterError.ERROR_TYPE.DOWNLOAD_FAILED,
                "Error while fetching releases"
            );
        }

        const releaseToDownload = UpdaterUtils.determineReleaseToDownload(releases, currentVersion, this.force);
        if (releaseToDownload.updateRequired === false) {
            let changelog;

            if (releaseToDownload.release.version === currentVersion && releaseToDownload.release.changelog) {
                changelog = releaseToDownload.release.changelog;
            }

            return new States.ValetudoUpdaterNoUpdateRequiredState({
                currentVersion: currentVersion,
                changelog: changelog
            });
        }

        let releaseBinaries;
        try {
            releaseBinaries = await this.updateProvider.fetchBinariesForRelease(releaseToDownload.release);
        } catch (e) {
            Logger.error(`Error while fetching release binaries for ${releaseToDownload.release.version}`, e);

            throw new ValetudoUpdaterError(
                ValetudoUpdaterError.ERROR_TYPE.DOWNLOAD_FAILED,
                `Error while fetching release binaries for ${releaseToDownload.release.version}`
            );
        }

        const binaryToUse = releaseBinaries.find(b => {
            return b.name === requiredBinary;
        });

        if (!binaryToUse) {
            throw new ValetudoUpdaterError(
                ValetudoUpdaterError.ERROR_TYPE.NO_MATCHING_BINARY,
                `Release ${releaseToDownload.release.version} doesn't feature a ${requiredBinary} binary.`
            );
        }

        return new States.ValetudoUpdaterApprovalPendingState({
            version: releaseToDownload.release.version,
            releaseTimestamp: releaseToDownload.release.releaseTimestamp,
            changelog: releaseToDownload.release.changelog,
            downloadUrl: binaryToUse.downloadUrl,
            expectedHash: binaryToUse.sha256sum,
            downloadPath: path.join(downloadPath, crypto.randomUUID())
        });
    }
}

module.exports = ValetudoUpdaterCheckStep;
