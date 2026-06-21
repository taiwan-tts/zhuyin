// folk 候選表的遠端審核伺服器。
//
// 提供一個簡單網頁介面，讓使用者逐字審定 review/folk-candidates.json：
//   - 核定（accept）：接受預填（語音=std、讀音=folk）
//   - 交換（swap）：把 std/folk 對調（如「我」moedict 把讀音排成 primary 的例外）
//   - 手動（manual）：直接輸入 std/folk 注音
//   - 跳過（skip）：排除此字（設 skip=true）
// 每次動作即時 PATCH 寫回 JSON，隨時中斷不遺失進度。
//
// 用法：
//   node scripts/review-server.js            # 預設埠 4321
//   PORT=5000 node scripts/review-server.js
// 再以 ngrok 曝露：
//   ngrok http 4321 --domain=rested-engaged-platypus.ngrok-free.app

import { createServer } from "node:http";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { allWordOccurrences } from "./word-occurrences.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const CLIENT = join(__dirname, "review-client.html");

// 三份候選表：cat1=語音/讀音對立、cat2=正音 vs 俗讀、cat3=2024 調查報告字級彙整
const DATASETS = {
	cat1: {
		file: join(ROOT, "review", "folk-candidates.json"),
		label: "第1類：語音／讀音",
	},
	cat2: {
		file: join(ROOT, "review", "folk2-candidates.json"),
		label: "第2類：正音／俗讀",
	},
	cat3: {
		file: join(ROOT, "review", "folk3-candidates.json"),
		label: "第3類：2024 調查報告",
	},
};

const PORT = Number(process.env.PORT) || 4321;

// 寫檔以序列化佇列保護，避免並發 PATCH 互相覆蓋
let writeChain = Promise.resolve();

function datasetFile(set) {
	const ds = DATASETS[set];
	if (!ds) throw new Error(`未知的資料集：${set}`);
	return ds.file;
}

async function readData(set) {
	return JSON.parse(await readFile(datasetFile(set), "utf8"));
}

function writeData(set, data) {
	const file = datasetFile(set);
	writeChain = writeChain.then(() =>
		writeFile(file, JSON.stringify(data, null, "\t") + "\n", "utf8")
	);
	return writeChain;
}

function sendJson(res, status, obj) {
	const body = JSON.stringify(obj);
	res.writeHead(status, {
		"Content-Type": "application/json; charset=utf-8",
		"Content-Length": Buffer.byteLength(body),
	});
	res.end(body);
}

async function readBody(req) {
	const chunks = [];
	for await (const chunk of req) chunks.push(chunk);
	const raw = Buffer.concat(chunks).toString("utf8");
	return raw ? JSON.parse(raw) : {};
}

// 套用一筆審核決定到候選條目（就地修改 candidate 物件）
function applyDecision(c, body) {
	const { decision, std, folk } = body;
	c.decision = decision;
	c.decided = true;
	delete c.skip;
	delete c.wordOnly;
	delete c.folkWords;

	switch (decision) {
		// ===== 第 1 類（語音/讀音）動作 =====
		case "accept-cat1":
			// 接受預填（語音=std、讀音=folk）
			c.suggestedStd = c.語音;
			c.suggestedFolk = c.讀音;
			break;
		case "swap":
			// 對調（如「我」：口語常用是語音，但 moedict 排反）
			c.suggestedStd = c.讀音;
			c.suggestedFolk = c.語音;
			break;
		case "only-yu":
			// 無俗讀差異，統一用語音：std===folk，merge 不會記錄 folk
			c.suggestedStd = c.語音;
			c.suggestedFolk = c.語音;
			break;
		case "only-du":
			// 無俗讀差異，統一用讀音
			c.suggestedStd = c.讀音;
			c.suggestedFolk = c.讀音;
			break;

		// ===== 第 2 類（正音/俗讀）動作 =====
		case "accept":
			// 確認此俗讀成立：維持預填的 suggestedStd（標準）/ suggestedFolk（俗讀）
			// suggested 已是來源值，不改
			break;
		case "no-folk":
			// 判定無俗讀差異（此俗讀非主流，不收）：folk=std
			c.suggestedFolk = c.suggestedStd;
			break;
		case "word-only":
			// 俗讀僅限特定詞、非該字通用：標 wordOnly，並記下要套用此俗讀的詞列表。
			// folkWords 由前端勾選/輸入；空陣列則退回僅來源詞 sourceWords。
			c.wordOnly = true;
			c.folkWords =
				Array.isArray(body.folkWords) && body.folkWords.length
					? [...new Set(body.folkWords.map((w) => String(w).trim()).filter(Boolean))]
					: [...(c.sourceWords ?? [])];
			break;

		// ===== 共用動作 =====
		case "manual":
			// 手動輸入：採前端傳來的注音（已 trim）
			c.suggestedStd = (std ?? "").trim();
			c.suggestedFolk = (folk ?? "").trim();
			break;
		case "skip":
			c.skip = true;
			break;

		// ===== 第 3 類（2024 調查報告字級彙整）動作 =====
		// 將決策結果寫入 c.finalAction = { kind, ... },供 build-folk-overrides 讀取。
		case "cat3-propagate": {
			// kind=propagate:字級 propagate(可含 excludeWords)
			// body 應提供 std、folk、excludeWords?
			c.finalAction = {
				kind: "propagate",
				std: (body.std ?? "").trim(),
				folk: (body.folk ?? "").trim(),
				excludeWords: Array.isArray(body.excludeWords)
					? [...new Set(body.excludeWords.map((w) => String(w).trim()).filter(Boolean))]
					: [],
			};
			break;
		}
		case "cat3-words": {
			// kind=words:逐詞 word folk
			// body.wordFolks = [{ word, std?, folk }]
			c.finalAction = {
				kind: "words",
				wordFolks: Array.isArray(body.wordFolks)
					? body.wordFolks
						.map((w) => ({
							word: String(w.word ?? "").trim(),
							std: Array.isArray(w.std) ? w.std : (w.std ? String(w.std).trim() : null),
							folk: Array.isArray(w.folk) ? w.folk : (w.folk ? String(w.folk).trim() : null),
						}))
						.filter((w) => w.word && w.folk)
					: [],
			};
			break;
		}
		case "cat3-skip": {
			c.finalAction = { kind: "skip" };
			c.skip = true;
			break;
		}

		default:
			throw new Error(`未知的 decision：${decision}`);
	}
	return c;
}

const server = createServer(async (req, res) => {
	try {
		const url = new URL(req.url, `http://${req.headers.host}`);

		// 首頁：審核介面
		if (req.method === "GET" && url.pathname === "/") {
			const html = await readFile(CLIENT, "utf8");
			res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
			res.end(html);
			return;
		}

		// 取某字「全部出現詞」（供前端展開勾選要列入詞俗讀的詞）
		const wm = url.pathname.match(/^\/api\/words-of\/(.+)$/);
		if (req.method === "GET" && wm) {
			const char = decodeURIComponent(wm[1]);
			sendJson(res, 200, { char, words: allWordOccurrences(char) });
			return;
		}

		// 列出可用資料集
		if (req.method === "GET" && url.pathname === "/api/datasets") {
			sendJson(
				res,
				200,
				Object.entries(DATASETS).map(([key, v]) => ({ key, label: v.label }))
			);
			return;
		}

		// set 參數選資料集，預設 cat1
		const set = url.searchParams.get("set") || "cat1";
		if (!DATASETS[set]) {
			sendJson(res, 400, { error: `未知的資料集：${set}` });
			return;
		}

		// 取得全部候選資料
		if (req.method === "GET" && url.pathname === "/api/candidates") {
			sendJson(res, 200, await readData(set));
			return;
		}

		// 審核某字：PATCH /api/candidates/<char>?set=...
		const m = url.pathname.match(/^\/api\/candidates\/(.+)$/);
		if (req.method === "PATCH" && m) {
			const char = decodeURIComponent(m[1]);
			const body = await readBody(req);
			const data = await readData(set);
			const c = data.candidates.find((x) => x.char === char);
			if (!c) {
				sendJson(res, 404, { error: `找不到字「${char}」` });
				return;
			}
			applyDecision(c, body);
			await writeData(set, data);
			sendJson(res, 200, { ok: true, candidate: c });
			return;
		}

		sendJson(res, 404, { error: "Not Found" });
	} catch (err) {
		console.error(err);
		sendJson(res, 500, { error: String(err?.message ?? err) });
	}
});

server.listen(PORT, () => {
	console.log(`審核伺服器已啟動：http://localhost:${PORT}`);
	for (const [key, v] of Object.entries(DATASETS)) {
		console.log(`  資料集 ${key}（${v.label}）：${v.file}`);
	}
	console.log(
		`遠端曝露：ngrok http ${PORT} --domain=rested-engaged-platypus.ngrok-free.app`
	);
});
