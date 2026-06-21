// 打包單一 JS 檔到 dist/，內建 data/characters.json 與 data/words.json，
// 對外 export resolve(text, options)。
//
// 產出：
//   dist/index.js   ESM
//   dist/index.cjs  CommonJS
//
// 兩個檔都把 sandhi.js + engine.js + 兩份 JSON 資料內聯，無外部相依。

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const DIST_DIR = join(ROOT, "dist");

const sandhiSrc = readFileSync(join(ROOT, "src", "sandhi.js"), "utf8");
const engineSrc = readFileSync(join(ROOT, "src", "engine.js"), "utf8");
const charactersJson = readFileSync(join(ROOT, "data", "characters.json"), "utf8").trim();
const wordsJson = readFileSync(join(ROOT, "data", "words.json"), "utf8").trim();

// 移除原始檔的 import/export，因為要合併成單檔
function stripModuleSyntax(src) {
	return src
		.replace(/^\s*import\s+[^;]+;?\s*$/gm, "") // 移除 import 行
		.replace(/^\s*export\s+(function|const|class)/gm, "$1") // 移除 export 關鍵字
		.replace(/^\s*export\s+/gm, ""); // 移除單獨的 export
}

const sandhiCore = stripModuleSyntax(sandhiSrc);
const engineCore = stripModuleSyntax(engineSrc);

// 預先載入資料的 wrapper：把 characters/words 注入到 resolve 呼叫
const wrapperCommon = `
// 內建資料（從 data/characters.json 與 data/words.json 打包）
const __CHARACTERS__ = ${charactersJson};
const __WORDS__ = ${wordsJson};

// 對外 API：使用者只傳 text 與 options，characters/words 已內建
function resolveWithBuiltinData(text, options = {}) {
	return resolve(text, { ...options, characters: __CHARACTERS__, words: __WORDS__ });
}
`;

const header = `// zhuyin-tw-data 單檔打包版本（含內建資料）
// 由 scripts/build-dist.js 從 data/ 與 src/ 產生，請勿手動編輯。
// 來源：教育部《重編國語辭典修訂本》（CC BY-ND）+ 本專案維護的破音字 / folk 差異。
`;

// ESM 版
const esm = `${header}
${sandhiCore}
${engineCore}
${wrapperCommon}
export { resolveWithBuiltinData as resolve };
`;

// CJS 版
const cjs = `${header}
${sandhiCore}
${engineCore}
${wrapperCommon}
module.exports = { resolve: resolveWithBuiltinData };
`;

mkdirSync(DIST_DIR, { recursive: true });
writeFileSync(join(DIST_DIR, "index.js"), esm, "utf8");
writeFileSync(join(DIST_DIR, "index.cjs"), cjs, "utf8");

const esmBytes = Buffer.byteLength(esm);
const cjsBytes = Buffer.byteLength(cjs);
console.log(`已產生 dist/index.js（ESM，${(esmBytes / 1024 / 1024).toFixed(2)} MB）`);
console.log(`已產生 dist/index.cjs（CJS，${(cjsBytes / 1024 / 1024).toFixed(2)} MB）`);
