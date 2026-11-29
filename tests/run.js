// 三語言測試：任何一種實作的結果不同就失敗。
//
//   1. 產生一致性標準答案 build/parity/golden.json（以 JS 引擎為基準）
//   2. JS：rstest（tests/*.test.js）
//   3. Python：tests/test_python.py（測 dist/python/taiwan_tts_zhuyin.py）
//   4. Kotlin：src/kotlin/ 的 JVM 單元測試（測 AAR 的引擎）
//
// 用法：pnpm test            三種都跑
//       pnpm test js py      只跑指定的語言（js / py / kt）

import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { ROOT } from "../pipeline/lib/meta.js";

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
const only = process.argv.slice(2);
const want = (key) => only.length === 0 || only.includes(key);

/** 執行指令並回傳是否成功 */
function run(label, cmd, args, cwd = ROOT) {
	console.log(`\n── ${label} ──`);
	const r = spawnCmd(cmd, args, { cwd, stdio: "inherit" });
	if (r.error) console.error(r.error.message);
	return r.status === 0;
}

/** 找可用的 Python（Windows 多為 python，其他系統多為 python3） */
function pythonCommand() {
	for (const cmd of ["python3", "python"]) {
		const r = spawnCmd(cmd, ["--version"], { stdio: "ignore" });
		if (r.status === 0) return cmd;
	}
	return null;
}

const results = [];
const step = (key, label, fn) => {
	if (want(key)) results.push([label, fn()]);
};

// 標準答案每次都重新產生（Python、Kotlin 的一致性測試都依賴它，約數秒）
results.push(["一致性標準答案", run("產生一致性標準答案", "node", [join("tests", "gen-parity.js")])]);
step("js", "JavaScript", () => run("JavaScript（rstest）", "pnpm", ["exec", "rstest"]));
step("py", "Python", () => {
	const py = pythonCommand();
	if (!py) {
		console.error("找不到 Python（python3 / python）");
		return false;
	}
	return run("Python", py, ["-I", join("tests", "test_python.py")]);
});
// 非 Windows 用 sh 執行 gradlew：repo 在 Windows 上建立，gradlew 提交時不帶執行權限
const gradleArgs = [":zhuyin:testDebugUnitTest", "--console=plain", "-q"];
step("kt", "Kotlin", () =>
	isWindows
		? run("Kotlin（Gradle）", join(ROOT, "src", "kotlin", "gradlew.bat"), gradleArgs, join(ROOT, "src", "kotlin"))
		: run("Kotlin（Gradle）", "sh", ["./gradlew", ...gradleArgs], join(ROOT, "src", "kotlin")),
);

console.log("\n── 結果 ──");
for (const [label, ok] of results) console.log(`${ok ? "✓" : "✗"} ${label}`);
process.exit(results.every(([, ok]) => ok) ? 0 : 1);
