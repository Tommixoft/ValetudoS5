const MapLayer = require("../../entities/map/MapLayer");
const PathMapEntity = require("../../entities/map/entities/PathMapEntity");
const PointMapEntity = require("../../entities/map/entities/PointMapEntity");
const RoborockMapParser = require("./RoborockMapParser");

/**
 * @typedef {object} RoborockCommand
 * @property {string} method
 * @property {Array<any>} args
 */

/**
 * Works out which parts of a cleanup are still left to do by comparing the driven path with the map
 */
class RoborockCleanupProgress {
    /**
     * @param {import("../../entities/map/ValetudoMap")} map
     */
    constructor(map) {
        this.map = map;
        this.width = Math.ceil(map.size.x / map.pixelSize);
        this.height = Math.ceil(map.size.y / map.pixelSize);
        this.cleanedPixels = this.drawCleanedPixels();

        const robotPosition = map.entities.find(e => {
            return e.type === PointMapEntity.TYPE.ROBOT_POSITION;
        });
        this.robotPixel = robotPosition ? {
            x: this.toPixel(robotPosition.points[0]),
            y: this.toPixel(robotPosition.points[1])
        } : null;
    }

    /**
     * Returns the command that cleans everything the given cleanup command did not get to.
     * Returns null if there is nothing left or if the map has no rooms to tell what is left of a full cleanup.
     *
     * @public
     * @param {RoborockCommand} cleanupCommand
     * @returns {RoborockCommand|null}
     */
    getRemainingCleanupCommand(cleanupCommand) {
        switch (cleanupCommand.method) {
            case "app_start": {
                const segmentIds = this.map.getSegments().map(segment => {
                    return parseInt(segment.id);
                });

                return this.getRemainingSegmentCommand({segments: segmentIds, repeat: 1, clean_order_mode: 0});
            }
            case "app_segment_clean":
                return this.getRemainingSegmentCommand(cleanupCommand.args[0]);
            case "app_zoned_clean": {
                const zones = cleanupCommand.args.filter(zone => {
                    return !this.isZoneFinished(zone);
                });

                return zones.length > 0 ? {method: "app_zoned_clean", args: zones} : null;
            }
            default:
                throw new Error(`Unexpected cleanup command ${cleanupCommand.method}`);
        }
    }

    /**
     * @private
     * @param {{segments: Array<number>, repeat: number, clean_order_mode: number}} parameters
     * @returns {RoborockCommand|null}
     */
    getRemainingSegmentCommand(parameters) {
        const segments = parameters.segments.filter(segmentId => {
            return !this.isSegmentFinished(segmentId);
        });

        return segments.length > 0 ? {method: "app_segment_clean", args: [{...parameters, segments: segments}]} : null;
    }

    /**
     * @private
     * @param {number} segmentId
     * @returns {boolean}
     */
    isSegmentFinished(segmentId) {
        const layers = this.map.layers.filter(layer => {
            return layer.type === MapLayer.TYPE.SEGMENT && parseInt(layer.metaData.segmentId) === segmentId;
        });

        return this.isAreaFinished(layers, () => {
            return true;
        });
    }

    /**
     * @private
     * @param {Array<number>} zone x1, y1, x2, y2 and iterations in the coordinate system of the firmware
     * @returns {boolean}
     */
    isZoneFinished(zone) {
        const toFirmwarePixel = (mm) => {
            return Math.floor(mm / (this.map.pixelSize * 10));
        };
        const minX = toFirmwarePixel(zone[0]);
        const maxX = toFirmwarePixel(zone[2]);
        // The y-axis of the firmware points in the opposite direction
        const minY = toFirmwarePixel(RoborockMapParser.DIMENSION_MM - zone[3]);
        const maxY = toFirmwarePixel(RoborockMapParser.DIMENSION_MM - zone[1]);

        const layers = this.map.layers.filter(layer => {
            return layer.type !== MapLayer.TYPE.WALL;
        });

        return this.isAreaFinished(layers, (x, y) => {
            return x >= minX && x <= maxX && y >= minY && y <= maxY;
        });
    }

    /**
     * The area the robot is currently in always counts as unfinished
     *
     * @private
     * @param {Array<import("../../entities/map/MapLayer")>} layers
     * @param {(x: number, y: number) => boolean} isInArea
     * @returns {boolean}
     */
    isAreaFinished(layers, isInArea) {
        let total = 0;
        let cleaned = 0;

        for (const layer of layers) {
            const pixels = MapLayer.DECOMPRESS_PIXELS(layer.compressedPixels);

            for (let i = 0; i < pixels.length; i += 2) {
                const x = pixels[i];
                const y = pixels[i + 1];

                if (!isInArea(x, y)) {
                    continue;
                }
                if (this.robotPixel?.x === x && this.robotPixel?.y === y) {
                    return false;
                }

                total++;
                cleaned += this.cleanedPixels[y * this.width + x];
            }
        }

        return total > 0 && cleaned / total >= FINISHED_COVERAGE;
    }

    /**
     * @private
     * @returns {Uint8Array} 1 for every map pixel the robot has driven over
     */
    drawCleanedPixels() {
        const cleanedPixels = new Uint8Array(this.width * this.height);
        const paths = this.map.entities.filter(e => {
            return e.type === PathMapEntity.TYPE.PATH;
        });

        for (const {points} of paths) {
            for (let i = 0; i + 3 < points.length; i += 2) {
                const deltaX = points[i + 2] - points[i];
                const deltaY = points[i + 3] - points[i + 1];
                const steps = Math.max(1, Math.ceil(Math.hypot(deltaX, deltaY) / this.map.pixelSize));

                for (let step = 0; step <= steps; step++) {
                    this.drawRobot(
                        cleanedPixels,
                        this.toPixel(points[i] + deltaX * step / steps),
                        this.toPixel(points[i + 1] + deltaY * step / steps)
                    );
                }
            }
        }

        return cleanedPixels;
    }

    /**
     * @private
     * @param {Uint8Array} cleanedPixels
     * @param {number} centerX
     * @param {number} centerY
     */
    drawRobot(cleanedPixels, centerX, centerY) {
        const radius = Math.round(ROBOT_RADIUS_CM / this.map.pixelSize);

        for (let y = Math.max(0, centerY - radius); y <= Math.min(this.height - 1, centerY + radius); y++) {
            for (let x = Math.max(0, centerX - radius); x <= Math.min(this.width - 1, centerX + radius); x++) {
                if ((x - centerX) ** 2 + (y - centerY) ** 2 <= radius ** 2) {
                    cleanedPixels[y * this.width + x] = 1;
                }
            }
        }
    }

    /**
     * @private
     * @param {number} cm
     * @returns {number}
     */
    toPixel(cm) {
        return Math.floor(cm / this.map.pixelSize);
    }
}

const ROBOT_RADIUS_CM = 15;

// On maps recorded by an S5, finished rooms reach 68% or more and rooms that were only passed through stay below 10%
const FINISHED_COVERAGE = 0.6;

module.exports = RoborockCleanupProgress;
