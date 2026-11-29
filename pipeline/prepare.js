// 建置前的準備：確保 build/cache/ 裡的 moedict 是 pipeline/lib/sources.js 鎖定的版本（核對 sha256）。
// 缺少或不符時自動下載；已就緒則什麼都不做。`pnpm run build` 的第一步。

import { cacheValid } from "./fetch-source.js";
import { MOEDICT } from "./lib/sources.js";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

if (!cacheValid(MOEDICT)) {
	console.log("moedict 快取缺少或不是鎖定的版本，下載中…");
	const here = dirname(fileURLToPath(import.meta.url));
	const r = spawnSync(process.execPath, [join(here, "fetch-source.js")], { stdio: "inherit" });
	if (r.status !== 0) process.exit(r.status ?? 1);
}
console.log("準備完成。");
