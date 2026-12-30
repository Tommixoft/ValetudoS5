const assert = require("node:assert");
const swaggerValidation = require("openapi-validator-middleware");
const { describe, it, mock } = require("node:test");

const Logger = require("../../../lib/Logger");
const RequestValidator = require("../../../lib/webserver/RequestValidator");

const SPEC = {
    openapi: "3.0.0",
    info: {title: "Test", version: "1"},
    paths: {
        "/api/things/{id}": {
            put: {
                parameters: [{name: "id", in: "path", required: true, schema: {type: "string"}}],
                requestBody: {content: {"application/json": {schema: {type: "object", required: ["level"], properties: {level: {type: "number"}}}}}},
                responses: {200: {description: "Ok"}}
            }
        },
        "/api/things/special": {
            put: {
                requestBody: {content: {"application/json": {schema: {type: "object", required: ["action"]}}}},
                responses: {200: {description: "Ok"}}
            }
        }
    }
};

/**
 * @param {RequestValidator} validator
 * @param {string} routePath
 * @param {object} body
 * @param {object} [params]
 * @returns {Error|undefined}
 */
function validate(validator, routePath, body, params = {}) {
    const next = mock.fn();

    validator.validate({
        baseUrl: "/api/things",
        route: {path: routePath},
        method: "PUT",
        headers: {"content-type": "application/json"},
        params: params,
        query: {},
        body: body
    }, {}, next);

    assert.strictEqual(next.mock.callCount(), 1);

    return next.mock.calls[0].arguments[0];
}

describe("RequestValidator", () => {
    it("accepts valid requests", () => {
        assert.strictEqual(validate(new RequestValidator({spec: SPEC}), "/:id", {level: 5}, {id: "a"}), undefined);
    });

    it("rejects invalid requests with every request", () => {
        const validator = new RequestValidator({spec: SPEC});

        for (let i = 0; i < 2; i++) {
            const error = validate(validator, "/:id", {level: "high"}, {id: "a"});

            assert.ok(error instanceof swaggerValidation.InputValidationError);
            assert.strictEqual(error.errors[0].dataPath, ".level");
        }
    });

    it("does not confuse a path with one that has a parameter in the same place", () => {
        const validator = new RequestValidator({spec: SPEC});

        assert.strictEqual(validate(validator, "/special", {action: "go"}), undefined);
        assert.ok(validate(validator, "/special", {level: 5}) instanceof swaggerValidation.InputValidationError);
    });

    it("does not validate endpoints that are not part of the specification", () => {
        assert.strictEqual(validate(new RequestValidator({spec: SPEC}), "/:id/unknown", {}, {id: "a"}), undefined);
    });

    it("neither prevents the startup nor accepts requests if the specification is broken", () => {
        const logError = mock.method(Logger, "error", () => {});

        try {
            const validator = new RequestValidator({spec: {...SPEC, info: undefined}});

            assert.strictEqual(logError.mock.callCount(), 1);
            assert.throws(() => validate(validator, "/:id", {level: 5}, {id: "a"}));
        } finally {
            logError.mock.restore();
        }
    });

    it("only compiles the validation of an endpoint once and not before it is needed", () => {
        const getNewMiddleware = mock.method(swaggerValidation, "getNewMiddleware");

        try {
            const validator = new RequestValidator({spec: SPEC});
            const callsAtStartup = getNewMiddleware.mock.callCount();
            assert.ok(getNewMiddleware.mock.calls.every(call => Object.keys(call.arguments[0].paths).length === 0));

            validate(validator, "/:id", {level: 5}, {id: "a"});
            validate(validator, "/:id", {level: 6}, {id: "b"});

            assert.strictEqual(getNewMiddleware.mock.callCount(), callsAtStartup + 1);
        } finally {
            getNewMiddleware.mock.restore();
        }
    });
});
