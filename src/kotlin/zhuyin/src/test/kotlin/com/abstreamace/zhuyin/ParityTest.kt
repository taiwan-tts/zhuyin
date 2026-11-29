package com.abstreamace.zhuyin

import org.json.JSONObject
import org.junit.Assert.fail
import org.junit.Test

/**
 * 三語言一致性：逐筆比對 JS 引擎產生的標準答案 build/parity/golden.json
 * （由 tests/gen-parity.js 產生；pnpm test 會先產生它）。
 */
class ParityTest {
	@Test
	fun matchesJsEngine() {
		val file = TestData.root.resolve("build/parity/golden.json")
		if (!file.exists()) fail("找不到 build/parity/golden.json，請先執行 node tests/gen-parity.js")
		val golden = JSONObject(file.readText())
		val modes = golden.getJSONArray("modes")
		val inputs = golden.getJSONArray("inputs")
		val outputs = golden.getJSONArray("outputs")

		val failures = ArrayList<String>()
		var checks = 0
		for (m in 0 until modes.length()) {
			val mode = modes.getJSONObject(m)
			val folk = mode.getBoolean("folk")
			val sandhi = mode.getBoolean("sandhi")
			val modeOutputs = outputs.getJSONArray(m)
			for (i in 0 until inputs.length()) {
				checks++
				val text = inputs.getString(i)
				val expected = TestData.toList(modeOutputs.getJSONArray(i))
				val actual = TestData.dict.resolve(text, folk = folk, sandhi = sandhi)
				if (actual != expected) failures.add("$text (folk=$folk, sandhi=$sandhi)：JS $expected，Kotlin $actual")
			}
		}
		if (failures.isNotEmpty()) {
			fail(
				"${failures.size} / $checks 項與 JS 不符：\n" +
					failures.take(20).joinToString("\n") +
					(if (failures.size > 20) "\n……另有 ${failures.size - 20} 項" else ""),
			)
		}
	}
}
