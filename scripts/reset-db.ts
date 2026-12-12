import { rmSync } from "node:fs";
import { env } from "../src/config.ts";

for (const suffix of ["", "-wal", "-shm"]) rmSync(env.dbPath + suffix, { force: true });
console.log(`deleted ${env.dbPath}`);
