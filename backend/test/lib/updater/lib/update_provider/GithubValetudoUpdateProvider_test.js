const assert = require("node:assert");
const { default: axios } = require("axios");
const { describe, it } = require("node:test");

const GithubValetudoUpdateProvider = require("../../../../../lib/updater/lib/update_provider/GithubValetudoUpdateProvider");
const path = require("path");
const UpdaterUtils = require("../../../../../lib/updater/lib/UpdaterUtils");
const {promises: fs} = require("fs");

describe("GithubValetudoUpdateProvider", () => {
    describe("releases based on the same upstream version", () => {
        function getOfferedVersions(currentVersion, versions) {
            const updateProvider = new GithubValetudoUpdateProvider();
            updateProvider.getCurrentVersion = () => currentVersion;

            return updateProvider.removeSupersededReleases(versions.map(version => ({version: version}))).map(r => r.version);
        }

        const VERSIONS = ["2027.02.0-s5.2", "2027.02.0-s5.1", "2027.01.0-s5.1", "2026.12.0-s5.10", "2026.12.0-s5.9", "2026.12.0-s5.1"];

        it("are skipped except for the latest one", () => {
            assert.deepStrictEqual(
                getOfferedVersions("2026.12.0-s5.dev", VERSIONS),
                ["2027.02.0-s5.2", "2027.01.0-s5.1", "2026.12.0-s5.10"]
            );
        });

        it("are skipped when fetching the releases", async (t) => {
            const get = t.mock.method(axios, "get", async () => ({
                data: VERSIONS.map((version, i) => ({
                    tag_name: version,
                    published_at: new Date(Date.UTC(2027, 0, 100 - i)).toISOString(),
                    prerelease: false,
                    draft: false
                }))
            }));
            const updateProvider = new GithubValetudoUpdateProvider();
            updateProvider.getCurrentVersion = () => "2026.12.0-s5.dev";
            const releases = await updateProvider.fetchReleases();

            assert.deepStrictEqual(releases.map(r => r.version), ["2027.02.0-s5.2", "2027.01.0-s5.1", "2026.12.0-s5.10"]);
            assert.match(get.mock.calls[0].arguments[0], /per_page=100$/);
        });

        it("keep the current one to be able to find the next one", () => {
            const releases = getOfferedVersions("2026.12.0-s5.1", VERSIONS).map(version => ({version: version}));

            assert.strictEqual(UpdaterUtils.determineReleaseToDownload(releases, "2026.12.0-s5.1").release.version, "2026.12.0-s5.10");
            assert.strictEqual(UpdaterUtils.determineReleaseToDownload(releases, "2026.12.0-s5.10").release.version, "2027.01.0-s5.1");
            assert.strictEqual(UpdaterUtils.determineReleaseToDownload(releases, "2027.02.0-s5.2").updateRequired, false);
        });
    });

    it("parses regular overview response correctly", async () => {
        const updateProvider = new GithubValetudoUpdateProvider();
        const data = JSON.parse(await fs.readFile(path.join(__dirname, "/res/GithubValetudoUpdateProvider/regular_overview_response.json"), { encoding: "utf-8" }));
        const expected = JSON.parse(await fs.readFile(path.join(__dirname, "/res/GithubValetudoUpdateProvider/correctly_parsed_regular_overview_response.json"), { encoding: "utf-8" }));
        const actual = updateProvider.parseReleaseOverviewApiResponse(data);

        assert.deepStrictEqual(JSON.parse(JSON.stringify(actual)), expected);
    });

    it("parses incorrectly sorted overview response correctly", async () => {
        const updateProvider = new GithubValetudoUpdateProvider();
        const data = JSON.parse(await fs.readFile(path.join(__dirname, "/res/GithubValetudoUpdateProvider/incorrectly_sorted_overview_response.json"), { encoding: "utf-8" }));
        const expected = JSON.parse(await fs.readFile(path.join(__dirname, "/res/GithubValetudoUpdateProvider/correctly_parsed_regular_overview_response.json"), { encoding: "utf-8" }));
        const actual = updateProvider.parseReleaseOverviewApiResponse(data);

        assert.deepStrictEqual(JSON.parse(JSON.stringify(actual)), expected);
    });
});
