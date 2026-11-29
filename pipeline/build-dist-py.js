// 把 src/python/sandhi.py + src/python/engine.py + dist/data/*.json 內聯成單檔 dist/python/taiwan_tts_zhuyin.py，並以 src/python/pyproject.toml 為範本產生 dist/python/pyproject.toml（可安裝的套件）。
// 對外 API:
//   from taiwan_tts_zhuyin import resolve
//   resolve(text, sandhi=True, folk=True) -> list[str]
//   VERSION（與 package.json 相同；pyproject.toml 的 version 也依 package.json 填入）
//
// 機制:
//   - 把 sandhi.py 內容直接內嵌（去掉模組宣告層註解）
//   - 把 engine.py 內容內嵌，替換 _DATA_CHARACTERS / _DATA_WORDS 兩行佔位為實際 JSON
//   - 把 engine.py 內 `from .sandhi import ...` 改成本檔模組內直接呼叫（因合併成單檔）

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { VERSION, licenseHeader } from "./lib/meta.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");

const sandhiSrc = readFileSync(join(ROOT, "src", "python", "sandhi.py"), "utf8");
const engineSrc = readFileSync(join(ROOT, "src", "python", "engine.py"), "utf8");
const charactersJson = readFileSync(join(ROOT, "dist", "data", "characters.json"), "utf8").trim();
const wordsJson = readFileSync(join(ROOT, "dist", "data", "words.json"), "utf8").trim();

// Python raw string r""" 不能含 """;data JSON 已知不會含三引號（純漢字/注音/數字），可直接內嵌。
// 但保險起見:把 `"""` 替換成 `"" + chr(34) + "`(極罕見) ── 我們已知 data JSON 不含,簡化處理:檢查即可。
for (const [name, src] of [["characters.json", charactersJson], ["words.json", wordsJson]]) {
	if (src.includes('"""')) {
		throw new Error(`${name} 含三引號,無法安全內嵌進 Python raw string;需特殊處理`);
	}
}

// engine.py 的 _DATA_CHARACTERS / _DATA_WORDS 佔位行 → 替換成實際 JSON
let engineInlined = engineSrc
	.replace(
		/_DATA_CHARACTERS = json\.loads\(r"""\{\}"""\)\s*# __DATA_CHARACTERS__/,
		`_DATA_CHARACTERS = json.loads(r"""${charactersJson}""")  # __DATA_CHARACTERS__`,
	)
	.replace(
		/_DATA_WORDS = json\.loads\(r"""\{\}"""\)\s*# __DATA_WORDS__/,
		`_DATA_WORDS = json.loads(r"""${wordsJson}""")  # __DATA_WORDS__`,
	);

// engine.py 內的 `from .sandhi import apply_sandhi, Syllable` 改掉（合併成單檔後 sandhi 函式/類別已在同檔）
engineInlined = engineInlined.replace(
	/^from \.sandhi import .*$/m,
	"# sandhi 函式與 Syllable 類別定義在本檔上半部",
);

// 合併輸出:檔頭 + sandhi.py 內容（去除 import json 重複） + engine.py 內容
// sandhi.py 沒有 import json,直接接;engine.py 自己 import json
// 為了避免重複定義,我們把 sandhi.py 的內容嵌進來、移除其 docstring 開頭
// 簡單作法:兩個檔的內容依序拼接,加分隔註解
const header = `"""TaiwanTTS/zhuyin 的 Python 版單檔對外發布。

由 pipeline/build-dist-py.js 從 src/python/sandhi.py + src/python/engine.py + data/*.json 內聯產生。
請勿手動編輯本檔;改邏輯請改 src/python/*.py,改資料請改 src/assets/ + 跑 build。

對外 API:
	from taiwan_tts_zhuyin import resolve, VERSION
	resolve(text, sandhi=True, folk=True) -> list[str]
"""

${licenseHeader("#")}
VERSION = ${JSON.stringify(VERSION)}
__version__ = VERSION

`;

// sandhi.py 的 docstring（首段三引號塊）已含,直接接;但會跟 header 的 docstring 衝突
// 解法:去除 sandhi.py 的 docstring 首段
const sandhiBody = sandhiSrc.replace(/^"""[\s\S]*?"""\s*\n/, "");
const engineBody = engineInlined.replace(/^"""[\s\S]*?"""\s*\n/, "");

const out = header + sandhiBody + "\n\n# ---- engine ----\n\n" + engineBody;

const pyDir = join(ROOT, "dist", "python");
mkdirSync(pyDir, { recursive: true });
writeFileSync(join(pyDir, "taiwan_tts_zhuyin.py"), out, "utf8");

// pyproject.toml：以 src/python/pyproject.toml 為範本，version 依 package.json 填入
const pyproject = readFileSync(join(ROOT, "src", "python", "pyproject.toml"), "utf8");
if (!/^version = ".*"$/m.test(pyproject)) throw new Error("src/python/pyproject.toml 找不到 version 欄位");
writeFileSync(join(pyDir, "pyproject.toml"), pyproject.replace(/^version = ".*"$/m, `version = "${VERSION}"`), "utf8");

const sizeKb = (out.length / 1024).toFixed(0);
console.log(`已產生 dist/python/taiwan_tts_zhuyin.py（v${VERSION}，${sizeKb} KB）`);
