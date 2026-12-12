import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { env, ROOT } from "../config.ts";
import { sha1 } from "./text.ts";

const DIR = join(ROOT, "fixtures");

/**
 * Every Tavily/Claude call goes through here. `key` must be stable across runs
 * (no timestamps), otherwise replay can never find the recording.
 */
export async function withFixture<T>(kind: string, key: unknown, call: () => Promise<T>): Promise<T> {
  const file = join(DIR, `${sha1(kind + ":" + JSON.stringify(key))}.json`);
  if (env.fixtures === "replay") {
    if (!existsSync(file)) throw new Error(`fixture missing for ${kind} (${file})`);
    return (await Bun.file(file).json()).response as T;
  }
  const response = await call();
  if (env.fixtures === "record") {
    mkdirSync(DIR, { recursive: true });
    await Bun.write(file, JSON.stringify({ kind, key, response }, null, 2));
  }
  return response;
}

export const isReplay = () => env.fixtures === "replay";
