const assert = require("node:assert");
const fs = require("fs").promises;
const path = require("path");
const { describe, it } = require("node:test");

const PathMapEntity = require("../../../../lib/entities/map/entities/PathMapEntity");
const PointMapEntity = require("../../../../lib/entities/map/entities/PointMapEntity");
const RoborockCleanupProgress = require("../../../../lib/robots/roborock/RoborockCleanupProgress");
const RoborockMapParser = require("../../../../lib/robots/roborock/RoborockMapParser");

async function loadMap(name) {
    return RoborockMapParser.PARSE(await fs.readFile(path.join(__dirname, "/res/map/", name)));
}

/**
 * Rewinds the map to an earlier point of the same cleanup
 *
 * @param {import("../../../../lib/entities/map/ValetudoMap")} map
 * @param {number} fraction
 */
function rewindMap(map, fraction) {
    const pathEntity = map.entities.find(e => e.type === PathMapEntity.TYPE.PATH);
    const robotPosition = map.entities.find(e => e.type === PointMapEntity.TYPE.ROBOT_POSITION);

    pathEntity.points = pathEntity.points.slice(0, Math.floor(pathEntity.points.length / 2 * fraction) * 2);
    robotPosition.points = pathEntity.points.slice(-2);

    return map;
}

describe("RoborockCleanupProgress", () => {
    it("continues a full cleanup with the unfinished segments", async () => {
        const map = rewindMap(await loadMap("S5_FW2020_with_segments.bin"), 0.65);
        const command = new RoborockCleanupProgress(map).getRemainingCleanupCommand({method: "app_start", args: []});

        assert.strictEqual(command.method, "app_segment_clean");
        assert.strictEqual(command.args.length, 1);
        assert.strictEqual(command.args[0].repeat, 1);
        assert.strictEqual(command.args[0].clean_order_mode, 0);
        assert.deepStrictEqual(command.args[0].segments, [1, 3, 4, 5, 6, 8]);
    });

    it("continues a segment cleanup with only the requested segments and the same parameters", async () => {
        const map = rewindMap(await loadMap("S5_FW2020_with_segments.bin"), 0.65);
        const command = new RoborockCleanupProgress(map).getRemainingCleanupCommand({
            method: "app_segment_clean",
            args: [{segments: [7, 5, 2, 4], repeat: 2, clean_order_mode: 1}]
        });

        assert.deepStrictEqual(command, {
            method: "app_segment_clean",
            args: [{segments: [5, 4], repeat: 2, clean_order_mode: 1}]
        });
    });

    it("treats the segment the robot is currently in as unfinished", async () => {
        const map = await loadMap("S5_FW2020_with_segments.bin");
        const cleanupCommand = {
            method: "app_segment_clean",
            args: [{segments: [4, 5], repeat: 1, clean_order_mode: 0}]
        };
        const segment = map.layers.find(l => l.metaData.segmentId === "4");
        const robotPosition = map.entities.find(e => e.type === PointMapEntity.TYPE.ROBOT_POSITION);

        assert.strictEqual(new RoborockCleanupProgress(map).getRemainingCleanupCommand(cleanupCommand), null);

        robotPosition.points = [
            segment.compressedPixels[0] * map.pixelSize,
            segment.compressedPixels[1] * map.pixelSize
        ];

        assert.deepStrictEqual(
            new RoborockCleanupProgress(map).getRemainingCleanupCommand(cleanupCommand).args[0].segments,
            [4]
        );
    });

    it("keeps segments that are missing from the map", async () => {
        const map = await loadMap("S5_FW2020_with_segments.bin");
        const command = new RoborockCleanupProgress(map).getRemainingCleanupCommand({
            method: "app_segment_clean",
            args: [{segments: [4, 30], repeat: 1, clean_order_mode: 0}]
        });

        assert.deepStrictEqual(command.args[0].segments, [30]);
    });

    it("can not continue a full cleanup without segments", async () => {
        const map = await loadMap("S5_FW1886_without_extra_data.bin");

        assert.strictEqual(
            new RoborockCleanupProgress(map).getRemainingCleanupCommand({method: "app_start", args: []}),
            null
        );
    });

    it("continues a zone cleanup with the unfinished zones", async () => {
        const map = await loadMap("S5_FW2020_with_segments.bin");
        const toFirmwareZone = (segmentId) => {
            const {x, y} = map.layers.find(l => l.metaData.segmentId === segmentId).dimensions;

            return [
                x.min * 50,
                RoborockMapParser.DIMENSION_MM - y.max * 50,
                x.max * 50,
                RoborockMapParser.DIMENSION_MM - y.min * 50,
                2
            ];
        };
        const cleanedZone = toFirmwareZone("5");
        const untouchedZone = toFirmwareZone("8");

        const command = new RoborockCleanupProgress(map).getRemainingCleanupCommand({
            method: "app_zoned_clean",
            args: [cleanedZone, untouchedZone]
        });

        assert.deepStrictEqual(command, {method: "app_zoned_clean", args: [untouchedZone]});
    });

    it("rejects commands that are not a cleanup", async () => {
        const map = await loadMap("S5_FW2020_with_segments.bin");

        assert.throws(() => {
            new RoborockCleanupProgress(map).getRemainingCleanupCommand({method: "app_spot", args: []});
        }, /Unexpected cleanup command app_spot/);
    });
});
