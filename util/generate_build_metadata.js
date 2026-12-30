const fs = require('fs');
const path = require("path");
const {execFileSync} = require("child_process");


function GET_VALETUDO_VERSION() {
    let valetudoVersion = "unknown";

    try {
        const rootDirectory = path.resolve(__dirname, "..");
        const packageContent = fs.readFileSync(rootDirectory + "/package.json", {"encoding": "utf-8"});

        if (packageContent) {
            valetudoVersion = JSON.parse(packageContent.toString()).version;
        }
    } catch (e) {
        //intentional
    }

    return valetudoVersion;
}

function GET_COMMIT_ID() {
    let commitId = "unknown";

    try {
        const rootDirectory = path.resolve(__dirname, "..");
        commitId = fs.readFileSync(rootDirectory + "/.git/HEAD", {"encoding": "utf-8"}).trim();

        const branch = commitId.match(/^ref: (?<ref>refs\/heads\/.+)$/)?.groups.ref;
        if (branch !== undefined) {
            commitId = fs.readFileSync(path.join(rootDirectory, ".git", branch), {"encoding": "utf-8"}).trim();
        }

        // The frontend uses the commit id to detect that it is outdated, so different builds of the same commit need different ones
        if (execFileSync("git", ["status", "--porcelain"], {cwd: rootDirectory}).toString().trim() !== "") {
            commitId += `-modified-${Date.now()}`;
        }
    } catch (e) {
        //intentional
    }

    return commitId;
}


const metadata = {
    version: GET_VALETUDO_VERSION(),
    commit:  GET_COMMIT_ID(),
    buildTimestamp: new Date().toISOString(),
};

fs.writeFileSync(
    path.join(__dirname, "../backend/lib/res/build_metadata.json"),
    JSON.stringify(metadata)
);
