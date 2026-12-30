const CapabilityRouter = require("./CapabilityRouter");

class RechargeControlCapabilityRouter extends CapabilityRouter {
    initRoutes() {
        this.router.get("/", async (req, res) => {
            try {
                res.json(await this.capability.getState());
            } catch (e) {
                this.sendErrorResponse(req, res, e);
            }
        });

        this.router.put("/", this.validator, async (req, res) => {
            try {
                switch (req.body.action) {
                    case "set_levels":
                        await this.capability.setLevels({
                            dockLevel: req.body.dockLevel,
                            resumeLevel: req.body.resumeLevel
                        });
                        break;
                    case "continue":
                        await this.capability.continueCleanup();
                        break;
                    case "cancel":
                        await this.capability.cancelCleanup();
                        break;
                    default:
                        res.sendStatus(400);

                        return;
                }

                res.sendStatus(200);
            } catch (e) {
                this.sendErrorResponse(req, res, e);
            }
        });
    }
}

module.exports = RechargeControlCapabilityRouter;
