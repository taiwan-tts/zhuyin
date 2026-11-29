// 產生 GitHub Release 的附件到 build/release/（需先 pnpm run build）：
//   taiwan-tts-zhuyin-X.Y.Z.tgz               JS 套件（pnpm pack）
//   taiwan_tts_zhuyin-X.Y.Z-py3-none-any.whl  Python 套件（uv build）
//   zhuyin-data-X.Y.Z.zip                     消費端資料 dist/data/（JitPack 建置 Kotlin AAR 時下載）
//   notes.md                                  CHANGELOG.md 中這個版本的段落（release 說明）
//
// 本機與 CI（.github/workflows/release.yml）都用這支腳本。

import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { zipSync } from "fflate";
import { ROOT, BUILD, DATA } from "./lib/paths.js";
import { VERSION } from "./lib/meta.js";

const OUT = join(BUILD, "release");
const isWindows = process.platform === "win32";

/**
 * 執行外部指令。Windows 上 pnpm、gradlew.bat 等要透過 shell 才能執行；
 * shell 模式下由這裡組好整行指令（參數加引號），不把參數陣列交給 Node 拼接。
 */
function spawnCmd(cmd, args, opts) {
	if (!isWindows) return spawnSync(cmd, args, opts);
	const quote = (a) => (/[\s"]/.test(a) ?`"${a.replace(/"/g, '\\"')}"` : a);
	return spawnSync([cmd, ...args].map(quote).join(" "), { ...opts, shell: true });
}

function run(cmd, args) {
	const r = spawnCmd(cmd, args, { cwd: ROOT, stdio: "inherit" });
	if (r.status !== 0) throw new Error(`${cmd} ${args.join(" ")} 失敗`);
}

for (const f of ["js/index.js", "python/taiwan_tts_zhuyin.py", "data/words.json"]) {
	if (!existsSync(join(ROOT, "dist", f))) throw new Error(`找不到 dist/${f}，請先執行 pnpm run build`);
}
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

// JS
run("pnpm", ["pack", "--pack-destination", OUT]);

// Python wheel（建置用的暫存放在 build/，不弄髒 dist/python/）
run("uv", ["build", join("dist", "python"), "--wheel", "--out-dir", OUT]);
rmSync(join(ROOT, "dist", "python", "build"), { recursive: true, force: true });
for (const d of readdirSync(join(ROOT, "dist", "python"))) {
	if (d.endsWith(".egg-info")) rmSync(join(ROOT, "dist", "python", d), { recursive: true, force: true });
}

// 資料
const zip = zipSync(
	Object.fromEntries(["characters.json", "words.json"].map((f) => [f, readFileSync(join(DATA, f))])),
	{ level: 9 },
);
writeFileSync(join(OUT, `zhuyin-data-${VERSION}.zip`), zip);

// release 說明：CHANGELOG.md 中「## X.Y.Z」到下一個「## 」之間
const changelog = readFileSync(join(ROOT, "CHANGELOG.md"), "utf8");
const m = changelog.match(new RegExp(`^## ${VERSION.replace(/\./g, "\\.")}[^\\n]*\\n([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, "m"));
if (!m) throw new Error(`CHANGELOG.md 沒有 ${VERSION} 的段落`);
writeFileSync(join(OUT, "notes.md"), m[1].trim() + "\n", "utf8");

console.log(`\nbuild/release/：${readdirSync(OUT).join("、")}`);
