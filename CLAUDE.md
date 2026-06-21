# CLAUDE.md — zhuyin-tw-data 專案指引

本檔給接手本專案的 AI agent。請先讀完再動手。全專案以**台灣正體中文**撰寫。

## 專案目標

建立一個**語言無關**（可編譯成任何程式語言套件）的**台灣繁體中文注音資料庫**。
**只處理注音，不含拼音。** 用途是「在中文字旁標注注音」與 TTS 破音字修正，
特別著重**破音字**與**台灣標準音／俗讀音**的區分。

這是某 Android App（語言障礙兒童選擇輔助工具）的姊妹專案——該 App 目前用
簡體語境的 pinyin-pro，未來要換成本資料庫。**本專案先做到成熟，App 端的替換是之後另一段工作。**

## 現況（已完成且驗證）

核心資料管線完成，標準音可靠：

- **規格文件**：[SCHEMA.md](./SCHEMA.md)（資料格式）、[RULES.md](./RULES.md)（變調規則）。**動手前必讀這兩份。**
- **變調引擎** [src/sandhi.js](./src/sandhi.js)：規則性變調（一、不、三聲連讀）的參考實作。`Syllable` 含
  `{ char, zhuyin, wordId?, fromWordStd?, noSandhi? }`；三聲連讀分兩階段（同 wordId 內 ≥ 3 連續三聲整段處理 + 全串反掃）；
  `noSandhi` 旗標來自詞 entry 的 `sandhi: false`（例「喔喲」ㄛˇㄧㄡˇ 兩三聲連念、打破規則）。
- **對外引擎** [src/engine.js](./src/engine.js)：完整 `resolve(text, { sandhi?, folk? })`，含 wordId 斷詞與兩階段變調。
- **打包產物** `dist/index.js`（ESM）+ `dist/index.cjs`（CJS）：由 `pnpm run build-dist` 產生，內建資料、無外部相依，使用者 `import { resolve }` 即可。
- **腳本**：
  - `pnpm run fetch`（[scripts/fetch-source.js](./scripts/fetch-source.js)）：下載 moedict-data 原始辭典到 `source/cache/`。
  - `pnpm run build`（[scripts/build.js](./scripts/build.js)）：解壓、抽取，產生 `build/characters.full.json` 與 `build/words.full.json`（建置中間檔；含所有 heteronyms / primary 旗標等中介資訊）。pass 1 後合入 `manual-char-additions.json`（注入 moedict 沒收的字）與 `manual-word-additions.json`（補入詞）。
  - `pnpm run folk-candidates`（[scripts/build-folk-candidates.js](./scripts/build-folk-candidates.js)）：第1類，從**教育部官方原始檔**（語音/讀音標籤）抽對立字，產生審定表 `review/folk-candidates.json`。
  - `pnpm run folk2-candidates`（[scripts/build-folk2-candidates.js](./scripts/build-folk2-candidates.js)）：第2類，從維基誤讀表＋官方又音抽「正音 vs 俗讀」，產生審定表 `review/folk2-candidates.json`。
  - `node scripts/parse-folk3-source.js`：第3類，從國教院 2024 PDF 抽結構化候選 → `build/folk3-source.json`。
  - `node scripts/build-folk3-candidates.js`：聚合第3類候選並分類 A/B/C/D，產生審定表 `review/folk3-candidates.json`。保留既有審定狀態（重生不洗掉人工決定）。
  - `pnpm run review`（[scripts/review-server.js](./scripts/review-server.js)）：啟動遠端審核網頁（配 ngrok），逐字審定三份候選表。
  - `pnpm run build-folk-overrides`（[scripts/build-folk-overrides.js](./scripts/build-folk-overrides.js)）：把審定後的三份候選表 + `manual-char-folk.json` + `manual-word-folk.json` 轉成 `build/folk-overrides.json`（建置中間檔，characters + words 區塊）。manual-char-folk 支援 `propagateToWords`（字級 folk 派生到所有含該字的詞）與 `excludeWords`（白名單排除非方言詞、自動鎖定）；manual-word-folk 支援 `sandhi: false`（喔喲這類打破變調規則的詞）。cat3 propagate 之間可疊加（同詞被多字 propagate 影響）；manual / cat1 / cat2 寫入的詞級則優先於後續 propagate。
  - `pnpm run merge-folk`（[scripts/merge-folk.js](./scripts/merge-folk.js)）：把 `build/folk-overrides.json` 合併進 `build/*.full.json` 的 `folk`/`sandhi` 欄位；末段並做 **cascade**：把每個 folk 詞自動派生到含它作子串的更長詞（例「殯儀」folk → 「殯儀館」自動繼承）。
  - `pnpm run compact`（[scripts/emit-compact.js](./scripts/emit-compact.js)）：從 `build/*.full.json` 派生消費端用的精簡版 `data/characters.json`（只取 primary、結構為 `{字: {std, folk?}}`）與 `data/words.json`（移除「整個拿掉後引擎重切仍能得到相同 std/folk」的詞；148872 → 約 22000 詞）。
  - `pnpm run official-hints`（[scripts/build-official-hints.js](./scripts/build-official-hints.js)）：從教育部官方檔抽 po=1 主要讀音，產生 `build/official-primary-hints.json` 供 build.js 矯正 moedict 順序（一次矯正 1700+ 字）。
  - `pnpm run build-dist`（[scripts/build-dist.js](./scripts/build-dist.js)）：把 `src/sandhi.js` + `src/engine.js` + `data/*.json` 內聯成單檔 `dist/index.js` 與 `dist/index.cjs`。對外 API：`resolve(text, { sandhi?, folk? })`。
  - `pnpm run sync-app`（[scripts/sync-app.js](./scripts/sync-app.js)）：先跑 `compact` 確保 `data/` 最新，再複製到 kid-choice Android app 的 assets 資料夾。
  - `pnpm test`：跑 Rstest。整合測試以 JSON 表驅動，新增測試案例直接編輯 [tests/fixtures/resolve-cases.json](./tests/fixtures/resolve-cases.json) 即可；另有 [tests/sandhi.test.js](./tests/sandhi.test.js)（變調規則單元測試）、[tests/dist.test.js](./tests/dist.test.js)（dist API 整合測試）。
- **產出**：9,916 字（含 manual-char-additions 補入）、148,922 詞（約 87% 詞讀音可推算、省略 `std`）；消費端精簡版約 25,700 詞。
  **folk 已落地**：70 字 folk + 約 1,600 詞 folk（含 `propagateToWords`、`cascade` 派生、第三類 cat3 propagate 與 word folk）。

### 重建資料的流程

```bash
pnpm install
pnpm run fetch                 # 下載 moedict + 教育部官方檔 + 國教院 2024 PDF 到 source/cache/（已下載過可略過）
pnpm run official-hints        # 由官方檔抽 po=1 → build/official-primary-hints.json（fetch 後跑一次即可）
pnpm run build                 # 從 moedict 乾淨建 build/characters.full.json + words.full.json
pnpm run build-folk-overrides  # 由已審定的 review/*.json + source/manual-char-folk.json 產生 build/folk-overrides.json（含 cat3 落地）
pnpm run merge-folk            # 疊加 folk（含 cascade）進 build/*.full.json
pnpm run compact               # 從 build/ 派生消費端用的 data/characters.json + data/words.json
pnpm run build-dist            # 把 src/engine.js + data/ 內聯成 dist/index.js（ESM）/ index.cjs
pnpm run sync-app              # （選）同步到 kid-choice app（會自動先跑 compact）
```

cat3 候選重生（僅在要加新詞例或重審時）：
```bash
node scripts/parse-folk3-source.js       # PDF → build/folk3-source.json
node scripts/build-folk3-candidates.js   # 聚合 → review/folk3-candidates.json（自動保留既有審定狀態）
pnpm run review                          # 啟動審定 UI
```

主檔可隨時由 `build` 從 moedict 來源乾淨重建；`folk` 與 `primary 矯正` 是獨立維護、最後疊加的層。
（folk 三類候選表皆已審定完成；若要重審或補充，跑 `folk-candidates` / `folk2-candidates`
或 `parse-folk3-source.js` + `build-folk3-candidates.js` 重生候選表後用 `review` 審。
cat3 重生會自動保留既有審定狀態，不會洗掉人工決定。）

### 目錄結構與 git 追蹤

- **`source/`** 入 git：人工維護資料源——`manual-char-primary.json`、`manual-char-folk.json`、
  `manual-char-additions.json`、`manual-word-folk.json`、`manual-word-additions.json`、`wiktionary-misreadings.json`。
- **`source/cache/`** 不入 git：fetch 下載的原始檔。
- **`build/`** 不入 git：建置中間檔。包含**完整版主檔**（`characters.full.json` 含所有 heteronyms 與 primary 旗標、`words.full.json` 含全部 148872 詞）、`folk-overrides.json`、`official-primary-hints.json` 等。審定腳本與人工審查讀這層。
- **`data/`** 入 git：**消費端最終產物（精簡版）**。`characters.json` 為 `{字: {std, folk?}}` 物件（只含 primary，無破音 heteronyms 陣列、無 primary 旗標）；`words.json` 約 22,000 詞（移除「整個拿掉後引擎重切仍能得到相同 std/folk」的詞），詞 entry 可含 `sandhi: false`。`src/engine.js` 與姊妹專案 ZhuyinDict.kt 讀這層；[src/resolver.js](./src/resolver.js) 為測試用的最簡引擎模擬（刻意關閉三聲連讀）。
- **`dist/`** 入 git：對外打包單檔（`index.js` ESM + `index.cjs` CJS），由 `build-dist` 產生。內建 `data/` 資料、無外部相依。
- **`review/`** 入 git：審定表（包含人工審定狀態，重生會覆蓋）；輔助開發的中間檔（如 `frequency.json`、`top-polyphones.json`）也放這。

## folk 俗讀音：三類已完成、已落地

folk 抽取＋人工審定＋落地皆完成。主檔已含大量 folk（含 cascade 自動派生）。分**三類**：

### 第 1 類：語音／讀音（已完成）

教育部辭典明確標「語音 vs 讀音」。**方向：語音＝std、讀音＝folk。**
官方原始檔（**非** moedict 重排版）保留 `(語音)/(讀音)` 標籤且未重排序，由 `fetch` 自動下載解壓：
- 來源 zip：<https://language.moe.gov.tw/001/Upload/Files/site_content/M0001/respub/dict_reviseddict_download.html>
  （`dict_revised_2015_…zip`，內含 xlsx；解壓後存為 `source/cache/dict-revised-official.xlsx`）。
- 關鍵欄位（見官方「欄位說明」）：欄9 注音一式、欄10 變體類型（`1:變 2:又音 3:語音 4:讀音`）、欄16 釋義、欄17 多音參見。
- 授權：教育部 CC BY-ND，**明示允許「格式轉換及後續應用」**，故抽取合法（須標示來源）。
- 抽出 98 個對立字 → 審定後 11 字有差異。審定表 `review/folk-candidates.json`。

### 第 2 類：正音 vs 約定俗成俗讀（已完成）

教育部只標一個標準音、不標這類（如 期ㄑㄧˊ→ㄑㄧ），無單一權威來源，故彙整多來源、全部待審：
- 來源 A：維基詞典《台灣常見誤讀字列表》（`source/wiktionary-misreadings.json`，已排除人名地名）。
- 來源 B：官方檔「又音」（429 字，作交叉印證）。
- 取音差異表 PDF 未用：字型無 Unicode、需 OCR、投報低。
- 維基表為「詞」，腳本拆字鎖定差異字（詞內某字主檔 std === 表中 std）；保留來源詞供判斷。
- 45 筆審定後：accept 18（字級通用）、word-only 8（僅特定詞）、no-folk 18、skip 1。
  審定表 `review/folk2-candidates.json`。

### 第 3 類：2024 國家教育研究院常用語音調查報告（已完成）

國教院 2024 出版的《一字多音審訂表常用語音調查報告》提供大規模語料統計，
每個多音字／詞列出實際調查筆數與占比，是目前最權威的「台灣口語主流讀音」量化來源。

- 來源 PDF：[國教院 2024 報告](https://www.naer.edu.tw/) → `source/cache/yiziduo-survey-2024.pdf`。
  授權同教育部辭典（CC BY-ND，允許格式轉換）。
- 解析難點：PDF 表格跨頁、字頭/詞名常被斷字、注音/註記（閩）等黏附讀音數據，
  [scripts/parse-folk3-source.js](./scripts/parse-folk3-source.js) 有大量啟發式規則處理。
- 流程：
  1. `parse-folk3-source.js`：PDF → `build/folk3-source.json`（結構化候選 ≈ 32 個表、4000+ 詞例）
  2. `build-folk3-candidates.js`：候選聚合分類 A/B/C/D（按 PRO 共識），輸出 `review/folk3-candidates.json`
  3. 審定 UI（`pnpm run review`）逐字審定 → kind=propagate / words / skip
  4. `build-folk-overrides.js` 的 `processCat3` 落地
- 審定結果：264 字候選 → propagate 34 字、詞級 word folk 193 筆，其餘 skip／已被 manual 涵蓋。
- 特殊處理：
  - 字級 propagate 結構性偵測（`propagateInfeasible`）：當 PRO 共識讀音不在字主檔
    heteronyms 中（即「詞中變調後讀音」），自動降級為詞級 ── 避免「處」std=ㄔㄨˇ 但
    詞表是 ㄔㄨˊ 導致字級 propagate 整段失效。
  - 多次出現對齊：詞中該字出現 N 次時（例「纍纍」「傷痕纍纍」），逐位置比對
    `actuals/dicts`，任一不等就標 ★。

### 重要原則（務必遵守）

- **任何 folk 來源都只能產候選、不能機械定案**：來源「收錄」≠ 台灣主流唸法
  （又音多為冷僻；維基表會掛錯詞，例原「處理 ㄔㄨˋ」是錯的，真正俗讀是「用處」念四聲）。
  一律經遠端審核網頁人工審定。
- **審定動作語意**：第1類 accept(語音=std)/swap/only-yu/only-du；
  第2類 accept(字級通用)/word-only(勾選適用詞，進 words)/no-folk(非主流不收)/skip；
  第3類 propagate(字級派生)/words(逐詞列出)/skip。
- **manual 例外覆蓋 propagate 通則**：`manual-word-folk.json` / 早期 cat1/cat2 寫入的詞級
  覆寫，propagate 不會蓋過（個案決定優先於通則）；後續 cat3 propagate 之間則可疊加（例
  「骨頭」由「骨」「頭」兩個 propagate 共同產生 ㄍㄨˇㄊㄡˊ）。
- **folk 與 primary 是兩件事**：`merge-folk` 只加 `folk`、不改 `primary`（見下方坑 5）。
- **絕對不要憑記憶填注音**（見坑 6）。

## primary 的選擇原則：選「最難覆蓋」的讀音，不是「最常見」的（核心設計）

引擎的 resolve 流程是「詞庫最長匹配 → 未命中字用 primary fallback」（folk 模式下若字有字級 folk，
fallback 取字級 folk）。所以 primary 的真正角色是**兜底**：詞庫沒收的組合會用它。判斷標準應該倒過來：哪個讀音的用法**最開放、
最難窮舉**？那個就該當 primary，因為剩下的封閉用法可以靠詞庫補。

具體例子（皆已落地於 [source/manual-char-primary.json](./source/manual-char-primary.json)）：
- **「了」** primary=ㄌㄜ˙：句尾語助詞（吃了、來了、走了…）開放、跟任何動詞組合都行；
  ㄌㄧㄠˇ（了解、了當）封閉可詞庫補。教育部 po=1 為 ㄌㄧㄠˇ，被 manual 覆蓋。
- **「為」** primary=ㄨㄟˋ：口語介詞用法（為了、為何、為愛、為自由…）後接任何詞，無法窮舉；
  ㄨㄟˊ（作為、認為、行為）多為書面/詞庫可收。教育部 po=1 為 ㄨㄟˊ，被 manual 覆蓋。
- **「還」** primary=ㄏㄞˊ：副詞用法（還是、還想、還要、還在…）開放；返回義（歸還、還鄉）封閉。
- **「更」** primary=ㄍㄥˋ：副詞用法（更好、更多、更快…）開放；改換義（更換、變更）封閉。

實際做法：
- 新增 primary 矯正前，自問：「這個讀音的用法能列出來嗎？」能列盡 → **不該**當 primary；
  列不盡 → **該**當 primary 兜底。
- 「教育部 po=1 是哪個讀音」「moedict 第一筆是哪個讀音」「使用頻率」都不是最終標準。
- 改 primary 後，build 會自動把該字相關詞重新判定 `{}` vs `{std}`；詞庫已收的特殊讀音詞會
  繼續保有 std，新增的開放用法（如「我為人人」蓋過「為人」）只要補進 [source/manual-word-additions.json](./source/manual-word-additions.json) 即可。

## 五個人工資料源檔（[source/](./source/) 底下）

依職責清楚分檔，build/merge 流程自動引用：

1. **`manual-char-primary.json`**：字 primary 矯正清單（**最高優先**，蓋過 cat1/cat2 審定與教育部 po=1）。
   用於「連教育部官方排序都不符台灣口語主流」的個案（例「了 ㄌㄜ˙」「為 ㄨㄟˋ」「骨 ㄍㄨˇ」「嗄 ㄚˊ」）。每筆需附 `why`。
2. **`manual-char-additions.json`**：字注入清單。用於 **moedict 完全未收的字**（例日文造字「峠」ㄑㄧㄚˇ）。
   build.js 在處理完 moedict 後注入，結構為 `[{ std, folk?, primary: true }]`。
3. **`manual-char-folk.json`**：字級 folk 清單。用於「審定表沒有但人工判斷該字需要 folk」。
   可加 `propagateToWords: true` 把字 folk 自動派生到所有含該字的詞（例「頭」ㄊㄡ˙→ㄊㄡˊ 派生到 245 詞、
   「骨」ㄍㄨˊ→ㄍㄨˇ 派生 30 詞、「髓」ㄙㄨㄟˇ→ㄙㄨㄟˊ 派生 36 詞）；`excludeWords` 排除非方言用法
   （該排除詞會被「鎖定」std=folk、防止字級 folk 派生）。
4. **`manual-word-additions.json`**：詞庫補入清單。用於 moedict 未收、但選定 primary 後
   靠字直拼會誤讀的詞（例「為人」當「為」改 ㄨㄟˋ primary 後，要補一條 ㄨㄟˊ ㄖㄣˊ；
   「展覽館」整詞 ≥ 3 連續三聲）。
5. **`manual-word-folk.json`**：詞級 folk 清單。用於 wiktionary-misreadings 沒收、需人工
   判斷的詞層級俗讀（例「舒服」ㄈㄨ˙ vs ㄈㄨˊ、「什麼」ㄕㄣˊㄇㄜ˙ vs ㄕㄜˇㄇㄜˊ、「載體」ㄗㄞˋ vs ㄗㄞˇ）。
   可加 `sandhi: false` 標示「實際音、勿再變調」（例「喔喲」ㄛˇㄧㄡˇ）。

## primary 矯正的四層機制（[scripts/build.js](./scripts/build.js) `loadPrimaryHints`）

優先級由高到低，前面已設過的字不會被後面覆蓋：

1. **手動清單**（`source/manual-char-primary.json`）— **最高優先**。用於審定方向錯或審定未涵蓋的字
   （例「骨」cat2 把 std=ㄍㄨˊ folk=ㄍㄨˇ 搞反，靠 manual 強制 ㄍㄨˇ；「嗄 ㄚˊ」「踹 ㄔㄨㄞˋ」等）。
2. **審定表第 1 類**（`review/folk-candidates.json`）— 教育部官方語音/讀音對立的個案精細審定
3. **審定表第 2 類**（`review/folk2-candidates.json`）— 正音 vs 俗讀的人工審定
4. **官方 po=1**（`build/official-primary-hints.json`）— 批量矯正 moedict 順序（silent 模式）

目前 1774+ 字被矯正，無衝突警告。

## 關鍵設計決策與踩過的坑（務必理解，勿重蹈）

1. **三聲連讀變調兩階段（見 RULES.md 規則 C）**：
   - **階段 1**：同 wordId 內 ≥ 3 連續三聲 → 前 N-1 全變二、末字維持
     （例「展覽館」三三三 → 二二三、「總統府」同此）。
   - **階段 2**：全串右→左反掃（不分詞邊界），處理一般「3+3」情形。
     反掃的精妙：跨詞處因右鄰已變二而中斷鏈，自然處理：
     - 「我｜很好」=3|33：好不變、很→二、我看「很」最終值=二 → 不變 → **ㄨㄛˇㄏㄣˊㄏㄠˇ**
     - 跨詞 [甲乙]|[丙丁]=33|33 → **2323**（鏈在跨詞處斷）
   - **錯誤的單階段做法**：（a）「除末字外全變二」會誤判我很好；（b）「同詞才反掃、跨詞不變」
     會誤判你好（兩單字跨詞、但本就該 23）；（c）只做階段 1 不做反掃，會漏處理一般 3+3。
2. **整詞變調域涵蓋整詞的詞（≥ 3 字皆三聲且屬同詞），moedict 未收的需顯式補進** `source/manual-word-additions.json`
   （例「展覽館」moedict 收了「展覽」「展覽品」「展覽會」卻沒收「展覽館」，須補）。
   寫**本調 std**，build pass 2 會把它簡化成 `{}`，引擎命中後同 wordId 由階段 1 算出實際音。
3. **詞可否推算的判定基準**（build.js 核心）：
   moedict 詞條存的是**本調**（非變調後音）。
   - pass 1：moedict 詞讀音 **===** 各字 primary 本調相加（**任一 heteronym 等於即可**，
     不能只看第一筆，因 moedict 會把次要讀音排前面，例「知道」第一筆為輕聲 ㄓ ㄉㄠ˙、
     第二筆 ㄓ ㄉㄠˋ 才是主要）→ 可推算 → 值為 `{}`（省 `std`）。
   - **不等**（詞內某字用了非主要讀音，即破音字選擇）→ 對 moedict 本調**套變調規則後**存入 `std`。
   - pass 2 簡化：再掃一遍有 std 的詞，若 std === 「字 primary（含子詞 std fallback）+ 不/一變調規則」
     推算結果，改 `{}`。**判定須與引擎行為一致**：引擎遇 `{}` 詞 fallback 時，會對每個字位置
     先找含該位置最長有 std 的子詞、用其對應位置；沒才退到字 primary（見下方 `{}` 語義）。
     `manual-word-additions` 補入的詞會被打上 `_pin: true`，pass 2 與 `emit-compact` 都跳過簡化
     （這類詞的存在本身就是覆蓋字 primary 直拼會誤讀的情境，例「我為人人」std 不可被簡掉）。
4. **輕聲符號 `˙`**：moedict 置於音節**前**（˙ㄉㄜ），本資料庫規範置於**末尾**（ㄉㄜ˙），
   抽取時已正規化。產生新資料時務必維持末尾規範。
5. **primary 的選擇**：build 取 moedict heteronyms 第一筆當預設，但實測顯示 862 個多音字 moedict 順序與
   教育部 po=1 不符。已用四層 hint 機制矯正（見上方「primary 矯正的四層機制」，**manual 最高優先**），目前
   1774+ 字被矯正。primary 的選擇標準是**「最難覆蓋的讀音」**，不是「最常見的讀音」（見上方「primary 的選擇原則」）。
6. **絕對不要憑記憶填注音**。任何 folk／注音資料都必須有可查證的來源（教育部辭典原文）。
7. **`{}` 的真正語義**：「字本調 + 規則可推得」。引擎最長匹配命中 `{}` 後，對每個字位置會
   **先找含該位置最長有 std 的子詞、用其對應位置的 std**；沒子詞才退到字 primary。例：
   「阿根廷共和國」`{}` 走「共和國」子詞 std=ㄍㄨㄥˋ ㄏㄜˊ ㄍㄨㄛˊ，不會被字 primary（「和」
   primary=ㄏㄢˋ）污染；「便宜行事」`{}` 走「便宜」子詞 std=ㄆㄧㄢˊ ㄧˊ。注意這個 fallback
   **只影響注音值，不影響詞邊界**：整個 `{}` 詞仍是單一 wordId（變調域不被切分）。
   folk 不會自動從子詞遞移到更長詞——這由 `merge-folk` 的 cascade 邏輯顯式處理
   （例「殯儀」folk → 「殯儀館」自動繼承）。
   若某詞**不該**走子詞 fallback（例：長詞特殊義跟子詞義不同），補進 `manual-word-additions`
   並打 `_pin`，pass 2 與 emit-compact 都會跳過簡化，引擎走整詞 std。
8. **`std` 是教育部標準音、不該被人為改動**：folk 才是俗讀差異。曾誤設計過 `replaceStds` 機制
   把整批詞的 std 改寫成俗讀（為了讓「骨頭」std=ㄍㄨˇ ㄊㄡ˙），違反此原則、已撤銷。正確做法是：
   字級 folk 配 `propagateToWords` 自動派生詞級 folk，std 保留 moedict 原音。
9. **`sandhi: false` 旗標**：少數詞（如「喔喲」folk=ㄛˇㄧㄡˇ）的讀音是「實際音」、不該再被變調規則動。
   在 `manual-word-folk.json` 標 `sandhi: false`，build-folk-overrides 會把這旗標一路傳到主檔 entry
   與精簡版；引擎 Syllable 的 `noSandhi=true` 時，三聲連讀兩階段都跳過。`emit-compact` 也不會精簡掉
   這類詞（它的特殊行為靠詞表本身存在）。
10. **fromWordStd 仍參與變調**：早期設計認為「詞表 std 已含變調、不該重算」，但實際 moedict 詞 std 多為
    本調（如「就得」std=ㄐㄧㄡˋ ㄉㄟˇ），若保護不變調會讓「你就得走」算錯（「得」應變二聲）。現行設計
    fromWordStd 仍參與反掃，只有 `noSandhi` 才真正跳過。

## 程式風格（沿用使用者全域偏好）

- ESM 語法、PNPM 套件管理。
- 字串用雙引號 `"`、每行結尾保留 `;`。
- 縮排用 **tab**（JSON 輸出也用 tab，見現有腳本的 `JSON.stringify(obj, null, "\t")`）。
- 註解用中文。
- 第三方套件 / 新 Web API 的型別盡量用現成的，勿自行宣告。

## 授權

產出資料以 CC BY 4.0 釋出，須標示來源（教育部辭典 + 本專案）。見 [LICENSE](./LICENSE)。
