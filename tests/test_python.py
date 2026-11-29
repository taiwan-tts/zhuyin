"""Python 版（dist/python/taiwan_tts_zhuyin.py）的測試：與 JS、Kotlin 版跑同一份案例。

1. tests/fixtures/resolve-cases.json：預期值不含三聲連讀，以 sandhi=False 比對 folk／std 兩種模式。
2. build/parity/golden.json：JS 引擎產生的一致性標準答案（由 tests/gen-parity.js 產生），逐筆比對。

用法（不需安裝任何套件）：python -I tests/test_python.py
任何一項不符即以非零狀態結束。
"""

import json
import os
import sys

# Windows 主控台預設 CP950，-I 模式又會忽略 PYTHONIOENCODING，直接改用 UTF-8 輸出
sys.stdout.reconfigure(encoding="utf-8")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "dist", "python"))

import taiwan_tts_zhuyin as zhuyin  # noqa: E402


def read_json(*parts):
	with open(os.path.join(ROOT, *parts), encoding="utf-8") as f:
		return json.load(f)


def report(name, failures, checks):
	if failures:
		print(f"✗ {name}：{len(failures)} / {checks} 項不符")
		for line in failures[:20]:
			print("  " + line)
		if len(failures) > 20:
			print(f"  ……另有 {len(failures) - 20} 項")
		return False
	print(f"✓ {name}：{checks} 項全部符合")
	return True


def test_fixtures():
	cases = read_json("tests", "fixtures", "resolve-cases.json")["cases"]
	failures = []
	checks = 0
	for c in cases:
		for mode, folk in (("folk", True), ("std", False)):
			if mode not in c:
				continue
			checks += 1
			actual = zhuyin.resolve(c["input"], sandhi=False, folk=folk)
			if actual != c[mode]:
				failures.append(f"{c['input']} [{mode}]：預期 {c[mode]}，實際 {actual}")
	return report("resolve-cases.json", failures, checks)


def test_parity():
	path = os.path.join(ROOT, "build", "parity", "golden.json")
	if not os.path.exists(path):
		print("✗ 找不到 build/parity/golden.json，請先執行 node tests/gen-parity.js")
		return False
	golden = read_json("build", "parity", "golden.json")
	failures = []
	checks = 0
	for mode, outputs in zip(golden["modes"], golden["outputs"]):
		for text, expected in zip(golden["inputs"], outputs):
			checks += 1
			actual = zhuyin.resolve(text, sandhi=mode["sandhi"], folk=mode["folk"])
			if actual != expected:
				failures.append(f"{text} {mode}：JS {expected}，Python {actual}")
	return report("一致性語料（對照 JS）", failures, checks)


def test_version():
	expected = read_json("package.json")["version"]
	ok = zhuyin.VERSION == expected
	print(("✓" if ok else "✗") + f" VERSION：Python {zhuyin.VERSION}，package.json {expected}")
	return ok


if __name__ == "__main__":
	results = [test_version(), test_fixtures(), test_parity()]
	sys.exit(0 if all(results) else 1)
