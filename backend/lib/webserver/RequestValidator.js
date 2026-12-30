const swaggerValidation = require("openapi-validator-middleware");

const Logger = require("../Logger");

/**
 * Compiling the validation of all endpoints takes several seconds on slow hardware such as the S5.
 * Therefore, that only happens for an endpoint once it receives its first request
 */
class RequestValidator {
    /**
     * @param {object} options
     * @param {object} options.spec OpenAPI specification that doesn't contain any $ref
     */
    constructor(options) {
        this.spec = options.spec;

        /** @private */
        this.validators = {};

        try {
            // Makes the library load all of its modules, as that is impossible once the Object.prototype is frozen
            this.compile({});
        } catch (e) {
            // E.g. because of a broken specification. Starting anyway allows installing a version that fixes it
            Logger.error("Failed to prepare the request validation. All requests that require it will be rejected", e);
        }
    }

    /**
     * @param {import("express").Request} req
     * @param {import("express").Response} res
     * @param {import("express").NextFunction} next
     */
    validate(req, res, next) {
        const specPath = this.getSpecPath(req.baseUrl + req.route.path);

        if (specPath === undefined) {
            next();

            return;
        }

        this.validators[specPath] ??= this.compile({[specPath]: this.spec.paths[specPath]});

        this.validators[specPath].validate(req, res, next);
    }

    /**
     * @private
     * @param {object} paths
     */
    compile(paths) {
        // Without any $ref, the components would only slow this down
        return swaggerValidation.getNewMiddleware({...this.spec, components: {}, paths: paths});
    }

    /**
     * @private
     * @param {string} routePath
     * @returns {string|undefined}
     */
    getSpecPath(routePath) {
        const routeSegments = routePath.replace(/\/$/, "").split("/");
        const candidates = Object.keys(this.spec.paths).filter(specPath => {
            const specSegments = specPath.split("/");

            return specSegments.length === routeSegments.length && specSegments.every((segment, i) => {
                return segment === routeSegments[i] || PARAMETER_REGEX.test(segment);
            });
        });

        // E.g. /timers/properties is not the timer with the id properties
        return candidates.find(specPath => {
            return specPath.replaceAll(/\{(\w+)\}/g, ":$1") === routeSegments.join("/");
        }) ?? candidates[0];
    }
}

const PARAMETER_REGEX = /^\{\w+\}$/;

module.exports = RequestValidator;
