/* eslint-disable */
// Runs inside the container started by run.js, which doesn't have any network access.
// Everything that Valetudo needs from the robot and from GitHub is simulated

const crypto = require("crypto");
const dgram = require("dgram");
const fs = require("fs");
const http = require("http");
const https = require("https");
const path = require("path");
const {spawn, spawnSync} = require("child_process");

const REPOSITORY = "/repo";
const Codec = require(`${REPOSITORY}/backend/lib/miio/Codec`);
const createMiioHeader = require(`${REPOSITORY}/backend/lib/miio/MiioHeader`);

const INSTALLED_BINARY = "/usr/local/bin/valetudo";
const CONFIG_FILE = "/mnt/data/valetudo/valetudo_config.json";
const LOG_FILE = "/tmp/valetudo.log";
const TLS_KEY = "/tmp/key.pem";
const TLS_CERTIFICATE = "/tmp/certificate.pem";

const DEVICE_ID = 123456;
const DEVICE_TOKEN = "0123456789abcdef";
const FRIENDLY_NAME = "Updater Test";

const STATE_CLEANING = 5;
const STATE_DOCKED = 8;

const RELEASE_FILES = {
    "valetudo-armv7": `${REPOSITORY}/build/armv7/valetudo`,
    "valetudo-armv7.upx": `${REPOSITORY}/build/armv7/valetudo.upx`,
    "valetudo_release_manifest.json": `${REPOSITORY}/build/valetudo_release_manifest.json`
};
const RELEASES_PATH = "/repos/Tommixoft/ValetudoS5/releases";

const manifest = JSON.parse(fs.readFileSync(RELEASE_FILES["valetudo_release_manifest.json"]).toString());
const startedAt = Date.now();
let robotState = STATE_DOCKED;
let valetudo;

function log(message) {
    console.log(`[${((Date.now() - startedAt) / 1000).toFixed(1).padStart(6)}s] ${message}`);
}

function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

function sha256(file) {
    return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

function assert(description, condition, details = "") {
    if (!condition) {
        throw new Error(`${description} ${details}`);
    }

    log(`OK: ${description}`);
}

/**
 * Requests fail while Valetudo restarts, so errors only matter if it never succeeds
 */
async function waitFor(description, getResult) {
    const deadline = Date.now() + 3 * 60 * 1000;
    let lastResult;

    while (Date.now() < deadline) {
        if (valetudo.exitCode !== null || valetudo.signalCode !== null) {
            throw new Error(`${description}: Valetudo exited with ${valetudo.exitCode ?? valetudo.signalCode}`);
        }

        try {
            lastResult = await getResult();

            if (lastResult) {
                return lastResult;
            }
        } catch (e) {
            lastResult = e.message;
        }

        await sleep(500);
    }

    throw new Error(`${description}: Timeout. Last result: ${lastResult}`);
}

function request(method, location, body, contentType = "application/json") {
    return new Promise((resolve, reject) => {
        const req = http.request({
            host: "127.0.0.1",
            path: `/api/v2${location}`,
            method: method,
            headers: body === undefined ? {} : {"content-type": contentType, "content-length": body.length},
            timeout: 60 * 1000
        }, res => {
            const chunks = [];
            res.on("data", chunk => chunks.push(chunk));
            res.on("end", () => {
                const text = Buffer.concat(chunks).toString();

                resolve({status: res.statusCode, body: res.headers["content-type"]?.includes("json") ? JSON.parse(text) : text});
            });
        });

        req.on("timeout", () => req.destroy(new Error("Timeout")));
        req.on("error", reject);
        req.end(body);
    });
}

async function get(location) {
    return (await request("GET", location)).body;
}

function put(location, body) {
    return request("PUT", location, Buffer.from(JSON.stringify(body)));
}

async function waitForUpdater(stateClass) {
    const state = await waitFor(stateClass, async () => {
        const currentState = await get("/updater/state");

        return !currentState.busy && [stateClass, "ValetudoUpdaterErrorState"].includes(currentState.__class) && currentState;
    });

    if (state.__class !== stateClass) {
        throw new Error(`The updater failed: ${state.message}`);
    }

    return state;
}

/**
 * The first one after the robot booted is 0. It increases every time that Valetudo restarts itself
 */
async function getGeneration() {
    return (await get("/system/runtime/info")).phoenix.generation;
}

function simulateRobot() {
    const socket = dgram.createSocket("udp4");
    const codec = new Codec({token: Buffer.from(DEVICE_TOKEN)});

    socket.on("message", (packet, {port, address}) => {
        if (packet.length === 32) {
            const handshake = createMiioHeader({timestamp: Math.floor(Date.now() / 1000), deviceId: DEVICE_ID});
            socket.send(handshake, port, address);

            return;
        }

        const {msg} = codec.decodeIncomingMiioPacket(packet);
        let result = ["ok"];

        if (msg.method === "get_status") {
            result = [{state: robotState, in_cleaning: 0, battery: 100, error_code: 0, fan_power: 102}];
        } else if (msg.method.includes("_map")) {
            result = ["retry"];
        }

        socket.send(codec.encodeOutgoingMiioPacket({id: msg.id, result: result}, DEVICE_ID), port, address);
    });
    socket.bind(54321, "127.0.0.1");

    fs.mkdirSync("/mnt/default", {recursive: true});
    fs.mkdirSync("/mnt/data/miio", {recursive: true});
    fs.writeFileSync("/mnt/default/device.conf", `did=${DEVICE_ID}\nkey=${DEVICE_TOKEN}\nmac=AA:BB:CC:DD:EE:FF\nmodel=roborock.vacuum.s5\n`);
    fs.writeFileSync("/mnt/data/miio/device.token", DEVICE_TOKEN);
}

function simulateGithub() {
    const openssl = spawnSync("openssl", [
        "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2",
        "-keyout", TLS_KEY, "-out", TLS_CERTIFICATE,
        "-subj", "/CN=api.github.com", "-addext", "subjectAltName=DNS:api.github.com"
    ]);

    if (openssl.status !== 0) {
        throw new Error(`Failed to create a certificate: ${openssl.stderr}`);
    }

    const release = {
        tag_name: manifest.version,
        prerelease: false,
        draft: false,
        published_at: new Date().toISOString(),
        body: "",
        url: `https://api.github.com${RELEASES_PATH}/1`,
        assets: Object.keys(RELEASE_FILES).map(name => {
            return {name: name, browser_download_url: `https://api.github.com/download/${name}`};
        })
    };

    https.createServer({key: fs.readFileSync(TLS_KEY), cert: fs.readFileSync(TLS_CERTIFICATE)}, (req, res) => {
        const {pathname} = new URL(req.url, "https://api.github.com");
        const file = RELEASE_FILES[path.basename(pathname)];

        if (pathname === RELEASES_PATH || pathname === `${RELEASES_PATH}/1`) {
            res.setHeader("content-type", "application/json");
            res.end(JSON.stringify(pathname === RELEASES_PATH ? [release] : release));
        } else if (file) {
            res.setHeader("content-type", file.endsWith(".json") ? "application/json" : "application/octet-stream");
            res.setHeader("content-length", fs.statSync(file).size);
            fs.createReadStream(file).pipe(res);
        } else {
            res.statusCode = 404;
            res.end();
        }
    }).listen(443);
}

async function boot() {
    valetudo = spawn(INSTALLED_BINARY, [], {
        env: {
            PATH: process.env.PATH,
            NODE_EXTRA_CA_CERTS: TLS_CERTIFICATE,
            VALETUDO_CONFIG_PATH: CONFIG_FILE,
            VALETUDO_LOG_PATH: LOG_FILE
        },
        stdio: "ignore"
    });
    valetudo.on("error", () => {
        // Handled by waitFor, as there will never be a response
    });

    await waitFor("start", async () => (await get("/valetudo/version")).release === manifest.version);
}

/**
 * @param {string} expectedHash Checksum of the binary that is supposed to be installed
 */
async function assertSurvivesPowerLoss(expectedHash) {
    valetudo.kill("SIGKILL");
    await sleep(1000);
    // Only exists in memory
    fs.rmSync("/tmp/valetudo_phnx_map.json", {force: true});
    fs.rmSync("/tmp/valetudo_phnx_events.json", {force: true});

    assert("The installed file is complete", sha256(INSTALLED_BINARY) === expectedHash);
    await boot();

    // Nothing else may be required before being able to update
    assert("Accepts the check for updates as the first command after a power loss", (await put("/updater", {action: "check"})).status === 200);
    await waitForUpdater("ValetudoUpdaterNoUpdateRequiredState");
    assert("The updater works after a power loss", true);
}

async function installAndRestart() {
    const generation = await getGeneration();

    assert("Accepts the installation", (await put("/updater", {action: "apply"})).status === 200);
    await waitFor("restart", async () => (await getGeneration()) === generation + 1);
}

async function test() {
    simulateRobot();
    simulateGithub();

    fs.mkdirSync(path.dirname(CONFIG_FILE), {recursive: true});
    fs.copyFileSync(RELEASE_FILES["valetudo-armv7.upx"], INSTALLED_BINARY);
    fs.chmodSync(INSTALLED_BINARY, 0o755);

    log(`Testing ${manifest.version}`);
    await boot();
    assert("Starts", true);
    assert("Detects the S5", (await get("/robot")).implementation === "RoborockS5ValetudoRobot");

    const page = await fetch("http://127.0.0.1/").then(response => response.text());
    assert("Serves the web interface", page.includes("id=\"root\""), page.slice(0, 200));
    assert("Changes a setting", (await put("/valetudo/config/customizations", {friendlyName: FRIENDLY_NAME})).status === 200);

    robotState = STATE_CLEANING;
    await put("/updater", {action: "check"});
    assert("Doesn't update while cleaning", (await waitForUpdater("ValetudoUpdaterErrorState")).type === "not_docked");
    robotState = STATE_DOCKED;

    log("Update from GitHub");
    // The installed version is the latest one already
    assert("Accepts the check for updates", (await put("/updater", {action: "check", force: true})).status === 200);
    const {version, downloadUrl, expectedHash} = await waitForUpdater("ValetudoUpdaterApprovalPendingState");
    const file = path.basename(downloadUrl);
    assert(`Finds ${file}`, version === manifest.version && expectedHash === manifest.sha256sums[file]);
    assert("Accepts the download", (await put("/updater", {action: "download"})).status === 200);
    await waitForUpdater("ValetudoUpdaterApplyPendingState");
    await installAndRestart();
    assert("Installs the update and restarts", sha256(INSTALLED_BINARY) === sha256(RELEASE_FILES[file]));
    assert("Keeps the settings", (await get("/valetudo/config/customizations")).friendlyName === FRIENDLY_NAME);
    await assertSurvivesPowerLoss(sha256(RELEASE_FILES[file]));

    log("Update with a file");
    const upload = content => request("PUT", "/updater/upload", content, "application/octet-stream");
    assert("Rejects a file that isn't a binary", (await upload(Buffer.from("This is not a binary, but some text"))).status === 400);
    const otherFile = file.endsWith(".upx") ? "valetudo-armv7" : "valetudo-armv7.upx";
    const response = await upload(fs.readFileSync(RELEASE_FILES[otherFile]));
    assert(`Accepts ${otherFile}`, response.status === 200, JSON.stringify(response.body));
    await installAndRestart();
    assert("Installs the file and restarts", sha256(INSTALLED_BINARY) === sha256(RELEASE_FILES[otherFile]));
    await assertSurvivesPowerLoss(sha256(RELEASE_FILES[otherFile]));
}

test().then(() => {
    log("The updater works");
    process.exit(0);
}).catch(e => {
    log(`FAILED: ${e.message}`);

    if (fs.existsSync(LOG_FILE)) {
        console.log(`\nLog of Valetudo:\n${fs.readFileSync(LOG_FILE).toString().split("\n").slice(-60).join("\n")}`);
    }

    process.exit(1);
});
