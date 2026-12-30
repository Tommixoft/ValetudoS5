const CapabilityRouter = require("./CapabilityRouter");

class MapSegmentCleaningSettingsCapabilityRouter extends CapabilityRouter {
    initRoutes() {
        this.router.get("/", async (req, res) => {
            try {
                res.json(await this.capability.getSettings());
            } catch (e) {
                this.sendErrorResponse(req, res, e);
            }
        });

        this.router.put("/", this.validator, async (req, res) => {
            if (typeof req.body.enabled !== "boolean" || typeof req.body.segments !== "object" || req.body.segments === null) {
                res.sendStatus(400);

                return;
            }

            try {
                await this.capability.setSettings({
                    enabled: req.body.enabled,
                    segments: req.body.segments
                });

                res.sendStatus(200);
            } catch (e) {
                this.sendErrorResponse(req, res, e);
            }
        });
    }
}

module.exports = MapSegmentCleaningSettingsCapabilityRouter;
