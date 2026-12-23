import { execFileSync } from "node:child_process";

/** Existing demo DBs predate ingest marks; migrate + seed keep the home wall filled. */
export default function setup() {
  execFileSync("npm", ["run", "migrate"], { stdio: "inherit" });
  execFileSync("npm", ["run", "seed"], { stdio: "inherit" });
}
