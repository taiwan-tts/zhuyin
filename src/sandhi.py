"""變調規則的參考實作（Python 版）。

移植自 src/sandhi.js（語言無關規則的參考實作）。
規則對應 RULES.md。
"""


# 聲調符號常數
TONE_FIRST = ""
TONE_SECOND = "ˊ"
TONE_THIRD = "ˇ"
TONE_FOURTH = "ˋ"
TONE_NEUTRAL = "˙"

# 數字符號集合：用於偵測「數字串」（逐字唸法）情境，數字串中的「一」保持本調，
# 不套用規則 A（見 RULES.md 規則 A「單念、序數、詞尾、數字串」例外）。
# 例：一〇一（大樓）、二一〇、一一九（純數字唸法）。
# 注意：不含「十百千萬億」等位值單位字——「一千」「一百」是有效數值組合詞，
# 「一」須正常變調，不屬於逐字唸法。
DIGIT_CHARS = frozenset([
	"〇", "一", "二", "三", "四", "五", "六", "七", "八", "九", "零",
])


def _tone_of(zhuyin):
	"""取最後一個字元；若是聲調符號回傳之，否則回傳 ""（一聲）"""
	if not zhuyin:
		return ""
	last = zhuyin[-1]
	if last in (TONE_SECOND, TONE_THIRD, TONE_FOURTH, TONE_NEUTRAL):
		return last
	return ""


def _base_of(zhuyin):
	"""去掉末尾聲調符號"""
	if _tone_of(zhuyin):
		return zhuyin[:-1]
	return zhuyin


def _with_tone(zhuyin, tone_mark):
	return _base_of(zhuyin) + tone_mark


def _is_first(z): return _tone_of(z) == ""
def _is_second(z): return _tone_of(z) == TONE_SECOND
def _is_third(z): return _tone_of(z) == TONE_THIRD
def _is_fourth(z): return _tone_of(z) == TONE_FOURTH
def _is_neutral(z): return _tone_of(z) == TONE_NEUTRAL


class Syllable:
	"""音節資料結構（對應 JS 的 syllable 物件）"""
	__slots__ = ("char", "zhuyin", "word_id", "from_word_std", "no_sandhi")

	def __init__(self, char, zhuyin, word_id=None, from_word_std=False, no_sandhi=False):
		self.char = char
		self.zhuyin = zhuyin
		self.word_id = word_id
		self.from_word_std = from_word_std
		self.no_sandhi = no_sandhi


def apply_sandhi(syllables, skip_third_tone=False):
	"""對音節串套用規則性變調（一、不、可選三聲連讀）。

	不改動傳入資料；回傳新串。
	"""
	s = [Syllable(char=x.char, zhuyin=x.zhuyin, word_id=x.word_id,
				  from_word_std=x.from_word_std, no_sandhi=x.no_sandhi) for x in syllables]
	_apply_yi(s)
	_apply_bu(s)
	if not skip_third_tone:
		_apply_third_tone(s)
	return s


def _apply_yi(s):
	"""規則 A：「一」後接四聲變二聲，後接其他聲調變四聲（序數/單念維持本調）"""
	for i in range(len(s)):
		if s[i].char != "一":
			continue
		if i + 1 >= len(s):
			continue
		nxt = s[i + 1]
		# 序數語境：「第+一」結構（第一名、第一班、第一次、第一個…），「一」保留本調
		if i > 0 and s[i - 1].char == "第":
			continue
		# 數字串語境：下一字為數字符號（電話號碼/門牌/樓名等逐字唸法），「一」保留本調。
		# 「十一月」不受影響：「一」下一字是「月」，不在數字符號集合中。
		if nxt.char in DIGIT_CHARS:
			continue
		if _is_fourth(nxt.zhuyin):
			s[i].zhuyin = _with_tone(s[i].zhuyin, TONE_SECOND)
		elif _is_first(nxt.zhuyin) or _is_second(nxt.zhuyin) or _is_third(nxt.zhuyin):
			s[i].zhuyin = _with_tone(s[i].zhuyin, TONE_FOURTH)


def _apply_bu(s):
	"""規則 B：「不」後接四聲變二聲，否則維持四聲"""
	for i in range(len(s)):
		if s[i].char != "不":
			continue
		if i + 1 >= len(s):
			continue
		if _is_fourth(s[i + 1].zhuyin):
			s[i].zhuyin = _with_tone(s[i].zhuyin, TONE_SECOND)


def _apply_third_tone(s):
	"""規則 C：三聲連讀變調（兩階段）

	階段 1：同 wordId 內連續 ≥ 3 個三聲（且非 fromWordStd）→ 前 N-1 全變二、末字維持。
	階段 2：全串右→左反掃，補處理「3+3」一般情形。
	         「詞內擴散」：當 s[i] 因右鄰三聲變二、且 s[i] 非詞首（同 wordId），
	         同詞前一字也視為「右鄰三聲」繼續往前變，直到詞首為止。
	"""
	has_word_id = any(x.word_id is not None for x in s)

	# 階段 1
	if has_word_id:
		i = 0
		while i < len(s):
			if s[i].no_sandhi or s[i].from_word_std or not _is_third(s[i].zhuyin):
				i += 1
				continue
			wid = s[i].word_id
			j = i
			while (j < len(s)
				   and s[j].word_id == wid
				   and not s[j].no_sandhi
				   and not s[j].from_word_std
				   and _is_third(s[j].zhuyin)):
				j += 1
			run_len = j - i
			if run_len >= 3:
				for k in range(i, j - 1):
					s[k].zhuyin = _with_tone(s[k].zhuyin, TONE_SECOND)
				i = j
			else:
				i += 1

	# 階段 2：全串右→左反掃
	i = len(s) - 2
	while i >= 0:
		if s[i].no_sandhi:
			i -= 1
			continue
		if _is_third(s[i].zhuyin) and _is_third(s[i + 1].zhuyin):
			s[i].zhuyin = _with_tone(s[i].zhuyin, TONE_SECOND)
			# 詞內擴散：往左把同詞且為三聲的字一併變二
			k = i - 1
			while (k >= 0
				   and not s[k].no_sandhi
				   and s[k].word_id is not None
				   and s[k].word_id == s[i].word_id
				   and _is_third(s[k].zhuyin)):
				s[k].zhuyin = _with_tone(s[k].zhuyin, TONE_SECOND)
				k -= 1
			i = k + 1  # 外層 i -= 1 會繼續往左
		i -= 1
