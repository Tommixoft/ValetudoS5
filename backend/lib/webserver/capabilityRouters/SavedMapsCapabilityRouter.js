const CapabilityRouter = require("./CapabilityRouter");

class SavedMapsCapabilityRouter extends CapabilityRouter {
    initRoutes() {
        this.router.get("/", async (req, res) => {
            try {
                res.json(await this.capability.getSavedMaps());
            } catch (e) {
                this.sendErrorResponse(req, res, e);
            }
        });

        this.router.post("/", this.validator, async (req, res) => {
            if (typeof req.body?.name !== "string") {
                res.sendStatus(400);

                return;
            }

            try {
                await this.capability.saveCurrentMap(req.body.name);

                res.sendStatus(200);
            } catch (e) {
                this.sendErrorResponse(req, res, e);
            }
        });

        this.router.put("/:id", this.validator, async (req, res) => {
            try {
                if (req.body?.action === "restore") {
                    await this.capability.restoreSavedMap(req.params.id);
                } else if (req.body?.action === "rename" && typeof req.body.name === "string") {
                    await this.capability.renameSavedMap(req.params.id, req.body.name);
                } else {
                    res.sendStatus(400);

                    return;
                }

                res.sendStatus(200);
            } catch (e) {
                this.sendErrorResponse(req, res, e);
            }
        });

        this.router.delete("/:id", async (req, res) => {
            try {
                await this.capability.deleteSavedMap(req.params.id);

                res.sendStatus(200);
            } catch (e) {
                this.sendErrorResponse(req, res, e);
            }
        });
    }
}

module.exports = SavedMapsCapabilityRouter;
