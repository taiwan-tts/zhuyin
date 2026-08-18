// 把 src/sandhi.py + src/engine.py + data/*.json 內聯成單檔 dist/zhuyin_tw_data.py。
// 對外 API:
//   from zhuyin_tw_data import resolve
//   resolve(text, sandhi=True) -> list[str]
//
// 機制:
//   - 把 sandhi.py 內容直接內嵌（去掉模組宣告層註解）
//   - 把 engine.py 內容內嵌，替換 _DATA_CHARACTERS / _DATA_WORDS 兩行佔位為實際 JSON
//   - 把 engine.py 內 `from .sandhi import ...` 改成本檔模組內直接呼叫（因合併成單檔）

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");

const sandhiSrc = readFileSync(join(ROOT, "src", "sandhi.py"), "utf8");
const engineSrc = readFileSync(join(ROOT, "src", "engine.py"), "utf8");
const charactersJson = readFileSync(join(ROOT, "data", "characters.json"), "utf8").trim();
const wordsJson = readFileSync(join(ROOT, "data", "words.json"), "utf8").trim();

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
const header = `"""zhuyin-tw-data Python 版單檔對外發布。

由 scripts/build-dist-py.js 從 src/sandhi.py + src/engine.py + data/*.json 內聯產生。
請勿手動編輯本檔;改邏輯請改 src/*.py,改資料請改 source/ + 跑 build。

對外 API:
	from zhuyin_tw_data import resolve
	resolve(text, sandhi=True) -> list[str]
"""

`;

// sandhi.py 的 docstring（首段三引號塊）已含,直接接;但會跟 header 的 docstring 衝突
// 解法:去除 sandhi.py 的 docstring 首段
const sandhiBody = sandhiSrc.replace(/^"""[\s\S]*?"""\s*\n/, "");
const engineBody = engineInlined.replace(/^"""[\s\S]*?"""\s*\n/, "");

const out = header + sandhiBody + "\n\n# ---- engine ----\n\n" + engineBody;

const distDir = join(ROOT, "dist");
mkdirSync(distDir, { recursive: true });
writeFileSync(join(distDir, "zhuyin_tw_data.py"), out, "utf8");

const sizeKb = (out.length / 1024).toFixed(0);
console.log(`已產生 dist/zhuyin_tw_data.py（${sizeKb} KB）`);
