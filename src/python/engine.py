"""注音引擎完整版（Python 版）。

移植自 src/engine.js。對外 API:
	resolve(text, sandhi=True, folk=True) -> list[str]

行為遵守 SCHEMA.md 與 RULES.md:
	1. 全段最長詞優先斷詞（基於 WORDS）
	2. 命中詞:用其 std 或 folk;{} 段對每個字位置先找含該位置最長子詞 std,
	   沒才退到字 primary
	3. 未命中字:用該字 primary（folk 模式取字級 folk）
	4. 每個音節標 wordId（同詞同號）與 fromWordStd（讀音是否定案）
	5. 套變調:一、不（永遠）、三聲連讀（可選）

此模組獨立於資料來源——build-dist-py.js 會把 data/characters.json
與 data/words.json 內聯成 _DATA_CHARACTERS / _DATA_WORDS 字面量。
"""

import json
from .sandhi import apply_sandhi, Syllable


# 資料佔位（build-dist-py.js 會替換下方兩行）
_DATA_CHARACTERS = json.loads(r"""{}""")  # __DATA_CHARACTERS__
_DATA_WORDS = json.loads(r"""{}""")  # __DATA_WORDS__


def resolve(text, sandhi=True, folk=True, words=None, characters=None):
	"""把中文字串解析成逐字注音陣列。

	參數:
		text: 輸入字串（純漢字或混雜標點皆可;非漢字位置保留為空字串）
		sandhi: 是否套用三聲連讀變調（一、不變調永遠套用）
		folk: 是否優先採用台灣俗讀音（預設 True,與 JS 版一致）
		words / characters: 自訂資料（測試用）;省略則用內建資料

	回傳:
		與 text 各字一一對應的注音陣列
	"""
	if words is None:
		words = _DATA_WORDS
	if characters is None:
		characters = _DATA_CHARACTERS

	def char_reading(ch):
		e = characters.get(ch)
		if not e:
			return None
		if folk and e.get("folk"):
			return e["folk"]
		return e.get("std")

	chars = list(text)

	# 全段最長詞優先斷詞
	# segments: 每筆 {"start", "len", "entry"} 或 {"start", "len", "single": True}
	segments = []

	def segment(lo, hi):
		if lo >= hi:
			return
		best_start = -1
		best_len = 0
		best_entry = None
		for s in range(lo, hi):
			# 從最長往下找,找到就跳出（best_len + 1 起,因為要 > best_len 才更新）
			for e in range(hi, s + 1, -1):
				if e - s <= best_len:
					break
				cand = "".join(chars[s:e])
				entry = words.get(cand)
				if entry is None:
					continue
				best_start = s
				best_len = e - s
				best_entry = entry
				break  # 此起點已找到最長
		if best_start < 0:
			for p in range(lo, hi):
				segments.append({"start": p, "len": 1, "single": True})
			return
		segment(lo, best_start)
		segments.append({"start": best_start, "len": best_len, "entry": best_entry})
		segment(best_start + best_len, hi)

	segment(0, len(chars))

	syllables = []
	next_word_id = [0]
	for seg in segments:
		if seg.get("single"):
			ch = chars[seg["start"]]
			syllables.append(Syllable(
				char=ch,
				zhuyin=char_reading(ch) or "",
				word_id=next_word_id[0],
				from_word_std=False,
				no_sandhi=False,
			))
			next_word_id[0] += 1
			continue
		e = seg["entry"]
		reading = e.get("folk") if (folk and e.get("folk")) else e.get("std")
		wid = next_word_id[0]
		next_word_id[0] += 1
		# noSandhi: 詞條明文宣告不參與三聲變調（用於「喔喲」這類特例）
		no_sandhi = e.get("sandhi") is False
		if reading and len(reading) == seg["len"]:
			for k in range(seg["len"]):
				syllables.append(Syllable(
					char=chars[seg["start"] + k],
					zhuyin=reading[k],
					word_id=wid,
					from_word_std=True,
					no_sandhi=no_sandhi,
				))
		else:
			# {} 詞 fallback:對每個字位置先找含該位置最長子詞 std,沒才退到字 primary
			# 注意:子詞 std 不視為「定案」(from_word_std 仍 False),允許三聲連讀變調介入
			seg_readings = [None] * seg["len"]
			for ss in range(seg["len"]):
				for ll in range(seg["len"], ss + 1, -1):
					if ll - ss == seg["len"]:
						continue  # 整詞自己跳過（就是當前 {}）
					sub = "".join(chars[seg["start"] + ss:seg["start"] + ll])
					sub_entry = words.get(sub)
					if not sub_entry:
						continue
					sub_reading = sub_entry.get("folk") if (folk and sub_entry.get("folk")) else sub_entry.get("std")
					if not sub_reading or len(sub_reading) != ll - ss:
						continue
					for k in range(ss, ll):
						if seg_readings[k] is None:
							seg_readings[k] = sub_reading[k - ss]
					break  # 此起點已找到最長
			for k in range(seg["len"]):
				# 子詞讀音可能是空字串（兒化詞的「兒」併入前字，如「腦兒」ㄋㄠˇㄦ），
				# 只有 None 才退回字本調；不能用 `or`（同 JS 的 ??）
				z = seg_readings[k]
				if z is None:
					z = char_reading(chars[seg["start"] + k]) or ""
				syllables.append(Syllable(
					char=chars[seg["start"] + k],
					zhuyin=z,
					word_id=wid,
					from_word_std=False,
					no_sandhi=no_sandhi,
				))

	toned = apply_sandhi(syllables, skip_third_tone=not sandhi)
	return [s.zhuyin for s in toned]
