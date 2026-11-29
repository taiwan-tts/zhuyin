// 各語言產物共用的中繼資訊：版本號（以 package.json 為唯一來源）與授權檔頭。
// Kotlin 端（kotlin/zhuyin/build.gradle.kts）另行讀取同一份 package.json。

import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
export const ROOT = join(__dirname, "..", "..");

export const VERSION = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).version;

/** 授權說明（每行不含註解符號，由各語言自行加上） */
export const LICENSE_LINES = [
	`TaiwanTTS/zhuyin v${VERSION}`,
	"Copyright (c) 2026 Mu-Tsun Tsai",
	"程式碼：PolyForm Noncommercial License 1.0.0",
	"資料：本專案的貢獻（俗讀音、primary 矯正、詞庫編排等）為 CC BY-NC 4.0；",
	"      取自教育部《重編國語辭典修訂本》的內容仍依其原始授權 CC BY-ND 3.0 TW。",
	"詳見 https://github.com/taiwan-tts/zhuyin/blob/main/LICENSE",
];

/** 以指定前綴產生註解形式的授權檔頭 */
export function licenseHeader(prefix) {
	return LICENSE_LINES.map((l) => `${prefix} ${l}`.trimEnd()).join("\n") + "\n";
}
