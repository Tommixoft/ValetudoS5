const CapabilityRouter = require("./CapabilityRouter");

class BatteryHealthCapabilityRouter extends CapabilityRouter {
    initRoutes() {
        this.router.get("/", async (req, res) => {
            try {
                res.json(await this.capability.getBatteryHealth());
            } catch (e) {
                this.sendErrorResponse(req, res, e);
            }
        });

        this.router.put("/", this.validator, async (req, res) => {
            try {
                switch (req.body.action) {
                    case "reset":
                        await this.capability.reset();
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

module.exports = BatteryHealthCapabilityRouter;
