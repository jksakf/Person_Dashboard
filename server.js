/*
 * 個人資產一體化工作台 - 本地原生微服務 (server.js)
 * 職責：
 *   1. 本地靜態檔案服務 (workbench.html, index.html 等)
 *   2. 台灣證交所 (TWSE) 即時行情 API 轉發 (/api/stock-price/realtime)
 *   3. 台灣證券交易所/Yahoo 歷史月末收盤價查詢 (/api/stock-price/historical)
 *   4. 全量原子化安全儲存 (/api/save-all-data)
 * 編碼標準: UTF-8 with BOM
 */

const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 8080;
const ROOT_DIR = __dirname;
const ASSETS_DATA_FILE = path.join(ROOT_DIR, 'assets_data.json');
const ASSETS_DATA_TEMPLATE_FILE = path.join(ROOT_DIR, 'assets_data.template.json');

// 若本地 assets_data.json 不存在，自動從 template 初始化
if (!fs.existsSync(ASSETS_DATA_FILE) && fs.existsSync(ASSETS_DATA_TEMPLATE_FILE)) {
    try {
        fs.copyFileSync(ASSETS_DATA_TEMPLATE_FILE, ASSETS_DATA_FILE);
        console.log('[server.js] 已從 assets_data.template.json 初始化本地資料庫');
    } catch (e) {
        console.warn('[server.js] 初始化 template 失敗:', e.message);
    }
}

const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon',
    '.txt': 'text/plain; charset=utf-8',
    '.csv': 'text/csv; charset=utf-8'
};

// 輔助函式：安全讀取 HTTP/HTTPS 二進位串流並以 UTF-8 完整重組 (預設 20MB 上限防記憶體耗盡)
// 嚴禁使用 `body += chunk`，避免多字節繁體中文字在 TCP 封包邊界被切斷而產生 U+FFFD 亂碼
function readStreamUtf8(stream, maxBytes = 20 * 1024 * 1024) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        let totalBytes = 0;
        let aborted = false;
        stream.on('data', chunk => {
            if (aborted) return;
            const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'utf8');
            totalBytes += buf.length;
            if (maxBytes > 0 && totalBytes > maxBytes) {
                aborted = true;
                const err = new Error(`請求資料超過安全上限 (${Math.round(maxBytes / 1024 / 1024)}MB)`);
                err.statusCode = 413;
                if (typeof stream.destroy === 'function') stream.destroy();
                reject(err);
                return;
            }
            chunks.push(buf);
        });
        stream.on('end', () => {
            if (!aborted) {
                resolve(Buffer.concat(chunks).toString('utf8'));
            }
        });
        stream.on('error', err => {
            if (!aborted) reject(err);
        });
    });
}

// 輔助函式：發送 HTTPS GET 請求
function httpsGet(reqUrl, headers = {}) {
    return new Promise((resolve, reject) => {
        const u = new URL(reqUrl);
        const options = {
            hostname: u.hostname,
            path: u.pathname + u.search,
            method: 'GET',
            headers: Object.assign({
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
            }, headers),
            timeout: 9000
        };

        const req = https.request(options, (res) => {
            readStreamUtf8(res)
                .then(body => resolve({ statusCode: res.statusCode, body }))
                .catch(reject);
        });

        req.on('timeout', () => { req.destroy(); reject(new Error('HTTPS request timeout')); });
        req.on('error', reject);
        req.end();
    });
}

// 1. 抓取即時行情 (TWSE MIS API，同時涵蓋上市 tse 與上櫃 otc)
async function fetchRealtimePrices(symbols) {
    if (!symbols || symbols.length === 0) return {};

    // 組裝 channel list: tse_2330.tw|otc_2330.tw|...
    const channels = symbols.map(s => `tse_${s}.tw|otc_${s}.tw`).join('|');
    const ts = Date.now();
    const apiUrl = `https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch=${encodeURIComponent(channels)}&json=1&delay=0&_=${ts}`;

    const res = await httpsGet(apiUrl);
    const json = JSON.parse(res.body);
    const result = {};

    if (json && Array.isArray(json.msgArray)) {
        json.msgArray.forEach(item => {
            const sym = item.c;
            if (!sym) return;

            let price = null;
            if (item.z && item.z !== '-' && item.z !== '') {
                price = parseFloat(item.z);
            } else if (item.y && item.y !== '-' && item.y !== '') {
                price = parseFloat(item.y);
            }

            const prevClose = (item.y && item.y !== '-') ? parseFloat(item.y) : null;
            const open = (item.o && item.o !== '-') ? parseFloat(item.o) : null;
            const high = (item.h && item.h !== '-') ? parseFloat(item.h) : null;
            const low = (item.l && item.l !== '-') ? parseFloat(item.l) : null;

            result[sym] = {
                symbol: sym,
                name: item.n || '',
                price: price,
                previousClose: prevClose,
                open: open,
                high: high,
                low: low,
                time: item.t || '',
                date: item.d || '',
                rawStatus: item.z !== '-' ? 'trading' : 'closed'
            };
        });
    }

    return result;
}

// 2. 抓取歷史月份最後交易日收盤價 (優先 TWSE STOCK_DAY，備援 Yahoo Finance)
async function fetchHistoricalMonthClose(symbol, yearMonth) {
    const ym = yearMonth.replace(/[^0-9]/g, ''); // e.g. 202403
    if (ym.length !== 6) return null;
    const targetYm = `${ym.slice(0, 4)}-${ym.slice(4, 6)}`;

    // 嘗試 1: TWSE 官方月成交日報表 (上市)
    try {
        const twseUrl = `https://www.twse.com.tw/rwd/zh/afterTrading/STOCK_DAY?date=${ym}01&stockNo=${symbol}&response=json`;
        const res = await httpsGet(twseUrl);
        const json = JSON.parse(res.body);
        if (json.stat === 'OK' && Array.isArray(json.data) && json.data.length > 0) {
            const lastRow = json.data[json.data.length - 1];
            const closeStr = (lastRow[6] || '').replace(/,/g, '').trim();
            const close = parseFloat(closeStr);
            if (!isNaN(close) && close > 0) {
                return {
                    symbol: symbol,
                    month: yearMonth,
                    closePrice: close,
                    tradeDate: lastRow[0],
                    source: 'TWSE'
                };
            }
        }
    } catch (e) {
        // 進入備援
    }

    // 嘗試 2: Yahoo Finance (支援台股 .TWO, .TW 與港股 .HK)
    const isHk = (symbol.length === 5 && symbol.startsWith('0')) || symbol.endsWith('.HK');
    let candidateSymbols = [];
    if (isHk) {
        const cleanSym = symbol.replace(/\.HK$/i, '');
        candidateSymbols = [cleanSym.replace(/^0+/, '') + '.HK', cleanSym + '.HK'];
    } else {
        candidateSymbols = [symbol + '.TWO', symbol + '.TW'];
    }

    for (const ySymbol of candidateSymbols) {
        try {
            const yUrl = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ySymbol)}?interval=1d&range=5y`;
            const yRes = await httpsGet(yUrl);
            const yJson = JSON.parse(yRes.body);
            if (yJson && yJson.chart && Array.isArray(yJson.chart.result) && yJson.chart.result.length > 0) {
                const r = yJson.chart.result[0];
                const timestamps = r.timestamp || [];
                const quoteObj = (r.indicators && r.indicators.quote && r.indicators.quote[0]) || {};
                const closes = quoteObj.close || [];

                let lastClose = null;
                let lastDate = null;
                for (let i = timestamps.length - 1; i >= 0; i--) {
                    const d = new Date(timestamps[i] * 1000);
                    const isoMonth = d.toISOString().slice(0, 7);
                    if (isoMonth === targetYm && closes[i] !== null && !isNaN(closes[i])) {
                        lastClose = closes[i];
                        lastDate = d.toISOString().slice(0, 10);
                        break;
                    }
                }

                if (lastClose !== null) {
                    return {
                        symbol: symbol,
                        month: yearMonth,
                        closePrice: Math.round(lastClose * 100) / 100,
                        tradeDate: lastDate,
                        source: 'Yahoo:' + ySymbol
                    };
                }
            }
        } catch (err) { }
    }

    return null;
}

// 3. 全量原子化儲存 assets_data.json (含安全備份與 UTF-8 BOM)
const ASSETS_DATA_BACKUP_FILE = path.join(ROOT_DIR, 'assets_data.backup.json');
const ASSETS_DATA_TMP_FILE = path.join(ROOT_DIR, 'assets_data.json.tmp');
const CloudSyncService = require('./js/core/cloud-sync-service.js');
const cloudSyncService = new CloudSyncService(ROOT_DIR);

function saveAllData(newData) {
    if (!newData || typeof newData !== 'object') {
        throw new Error('無效的資料格式');
    }

    // 防呆校驗：確保核心欄位齊全，嚴防被意外覆寫為空
    if (!Array.isArray(newData.transactions) || !Array.isArray(newData.bankAssets)) {
        throw new Error('資料結構不完整，缺少 transactions 或 bankAssets 陣列');
    }

    // 2. 更新元數據最後修改時間
    newData.meta = newData.meta || {};
    newData.meta.lastUpdated = new Date().toISOString();

    // 3. 序列化並執行亂碼防呆護欄 (偵測到 U+FFFD 替代字元即中止寫入，嚴防污染硬碟與備份)
    const jsonStr = JSON.stringify(newData, null, 2);
    if (jsonStr.includes('\uFFFD')) {
        const err = new Error('偵測到異常亂碼字元 (U+FFFD)，已阻擋寫入以保護資料庫完整性');
        err.statusCode = 400;
        throw err;
    }

    // 1. 若既有檔案存在，先建立安全備份 assets_data.backup.json (僅於資料檢驗通過後才輪換備份)
    if (fs.existsSync(ASSETS_DATA_FILE)) {
        try {
            fs.copyFileSync(ASSETS_DATA_FILE, ASSETS_DATA_BACKUP_FILE);
        } catch (backupErr) {
            console.warn('[server.js] 建立備份檔失敗:', backupErr.message);
        }
    }

    const bom = Buffer.from([0xEF, 0xBB, 0xBF]);
    const finalBuffer = Buffer.concat([bom, Buffer.from(jsonStr, 'utf8')]);

    // 4. 原子化寫入：先寫入 .tmp 再 rename 覆蓋
    fs.writeFileSync(ASSETS_DATA_TMP_FILE, finalBuffer);
    fs.renameSync(ASSETS_DATA_TMP_FILE, ASSETS_DATA_FILE);

    // 5. 自動觸發防抖背景雲端手機推送 (本機有任何異動，背景全自動發布至手機)
    if (typeof cloudSyncService !== 'undefined') {
        cloudSyncService.triggerDebouncedAutoPush(1500);
    }

    return {
        transactionsCount: newData.transactions.length,
        bankAssetsCount: newData.bankAssets.length,
        timestamp: newData.meta.lastUpdated
    };
}

// 確保 cloudSyncService 具備安全落盤回呼
cloudSyncService.setSaveAllDataFn(saveAllData);

// ==========================================
// 6. 全域資料庫歷史快照與時光機引擎 (Time Machine Snapshot Engine)
// ==========================================
const SNAPSHOTS_DIR = path.join(ROOT_DIR, 'snapshots');
const WorkbenchEngine = require('./js/core/workbench-engine.js');
const snapshotEngine = new WorkbenchEngine();

function ensureSnapshotsDir() {
    if (!fs.existsSync(SNAPSHOTS_DIR)) {
        fs.mkdirSync(SNAPSHOTS_DIR, { recursive: true });
    }
}

function parseSnapshotData(content) {
    try {
        const clean = content.replace(/^\uFEFF/, '');
        const data = JSON.parse(clean);
        
        let bankTotal = 0;
        let stockMarketValue = 0;
        let netWorth = 0;

        try {
            const metrics = snapshotEngine.computeAssetMetrics(data, data.latestPrices || {});
            bankTotal = Math.round(metrics.bankTotalTwd || 0);
            stockMarketValue = Math.round(metrics.stockMarketValue || 0);
            netWorth = bankTotal + stockMarketValue;
        } catch {
            // fallback: 最新日期之銀行存款
            if (Array.isArray(data.bankAssets) && data.bankAssets.length > 0) {
                const dates = Array.from(new Set(data.bankAssets.map(b => b.date).filter(Boolean))).sort();
                const latestDate = dates[dates.length - 1];
                data.bankAssets.forEach(b => {
                    if (b.date === latestDate && b.includeInTotal !== false) {
                        bankTotal += (parseFloat(b.twdAmount) || parseFloat(b.originalAmount) || 0);
                    }
                });
            }
            netWorth = Math.round(bankTotal);
        }

        return {
            netWorth,
            bankTotal,
            stockMarketValue,
            transactionsCount: Array.isArray(data.transactions) ? data.transactions.length : 0,
            bankAssetsCount: Array.isArray(data.bankAssets) ? data.bankAssets.length : 0,
            dailyRecordsCount: Array.isArray(data.dailyRecords) ? data.dailyRecords.length : 0,
            recurringRulesCount: Array.isArray(data.recurringRules) ? data.recurringRules.length : 0,
            lastUpdated: data.meta?.lastUpdated || null,
            data
        };
    } catch {
        return null;
    }
}

function cleanOldSnapshots() {
    ensureSnapshotsDir();
    const files = fs.readdirSync(SNAPSHOTS_DIR).filter(f => f.startsWith('snapshot_') && f.endsWith('.json'));
    const dailyFiles = [];
    const otherFiles = [];

    files.forEach(f => {
        if (f.includes('_daily')) dailyFiles.push(f);
        else otherFiles.push(f);
    });

    dailyFiles.sort();
    while (dailyFiles.length > 14) {
        const toRemove = dailyFiles.shift();
        try { fs.unlinkSync(path.join(SNAPSHOTS_DIR, toRemove)); } catch {}
    }

    otherFiles.sort();
    while (otherFiles.length > 20) {
        const toRemove = otherFiles.shift();
        try { fs.unlinkSync(path.join(SNAPSHOTS_DIR, toRemove)); } catch {}
    }
}

function createSnapshot(tag = 'manual', note = '') {
    ensureSnapshotsDir();
    if (!fs.existsSync(ASSETS_DATA_FILE)) {
        throw new Error('找不到主要資料庫檔案 assets_data.json');
    }

    const now = new Date();
    const yyyy = now.getFullYear();
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const dd = String(now.getDate()).padStart(2, '0');
    const hh = String(now.getHours()).padStart(2, '0');
    const mi = String(now.getMinutes()).padStart(2, '0');
    const ss = String(now.getSeconds()).padStart(2, '0');
    
    const cleanNote = note ? '_' + note.replace(/[\\/:*?"<>| ]/g, '').slice(0, 15) : '';
    const filename = `snapshot_${yyyy}-${mm}-${dd}_${hh}-${mi}-${ss}_${tag}${cleanNote}.json`;
    const targetPath = path.join(SNAPSHOTS_DIR, filename);

    const rawContent = fs.readFileSync(ASSETS_DATA_FILE, 'utf8');
    const bom = Buffer.from([0xEF, 0xBB, 0xBF]);
    const cleanStr = rawContent.replace(/^\uFEFF/, '');
    const finalBuffer = Buffer.concat([bom, Buffer.from(cleanStr, 'utf8')]);

    fs.writeFileSync(targetPath, finalBuffer);
    cleanOldSnapshots();

    const meta = parseSnapshotData(rawContent);
    return {
        filename,
        tag,
        note,
        createdAt: now.toISOString(),
        size: finalBuffer.length,
        summary: meta ? {
            netWorth: meta.netWorth,
            bankTotal: meta.bankTotal,
            stockMarketValue: meta.stockMarketValue,
            transactionsCount: meta.transactionsCount,
            bankAssetsCount: meta.bankAssetsCount,
            dailyRecordsCount: meta.dailyRecordsCount
        } : null
    };
}

function listSnapshots() {
    ensureSnapshotsDir();
    const files = fs.readdirSync(SNAPSHOTS_DIR).filter(f => f.startsWith('snapshot_') && f.endsWith('.json'));
    files.sort().reverse();

    return files.map(filename => {
        const filePath = path.join(SNAPSHOTS_DIR, filename);
        const stats = fs.statSync(filePath);
        let tag = 'manual';
        if (filename.includes('_daily')) tag = 'daily';
        else if (filename.includes('_pre-restore')) tag = 'pre-restore';

        let note = '';
        const match = filename.match(/snapshot_\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}_[a-zA-Z0-9-]+_(.+)\.json$/);
        if (match) note = match[1];

        let summary = null;
        try {
            const content = fs.readFileSync(filePath, 'utf8');
            const parsed = parseSnapshotData(content);
            if (parsed) {
                summary = {
                    netWorth: parsed.netWorth,
                    bankTotal: parsed.bankTotal,
                    stockMarketValue: parsed.stockMarketValue,
                    transactionsCount: parsed.transactionsCount,
                    bankAssetsCount: parsed.bankAssetsCount,
                    dailyRecordsCount: parsed.dailyRecordsCount,
                    recurringRulesCount: parsed.recurringRulesCount,
                    lastUpdated: parsed.lastUpdated
                };
            }
        } catch {}

        return {
            filename,
            tag,
            note,
            createdAt: stats.mtime.toISOString(),
            size: stats.size,
            summary
        };
    });
}

function restoreSnapshot(filename) {
    ensureSnapshotsDir();
    const safeFilename = path.basename(filename);
    const targetPath = path.join(SNAPSHOTS_DIR, safeFilename);

    if (!fs.existsSync(targetPath)) {
        throw new Error(`快照檔案不存在: ${safeFilename}`);
    }

    let preRestoreFilename = null;
    if (fs.existsSync(ASSETS_DATA_FILE)) {
        const preBackup = createSnapshot('pre-restore', '還原前系統留底');
        preRestoreFilename = preBackup.filename;
    }

    const snapshotContent = fs.readFileSync(targetPath, 'utf8');
    const parsedData = parseSnapshotData(snapshotContent);
    if (!parsedData || !parsedData.data) {
        throw new Error('快照資料毀損或格式無效');
    }

    const bom = Buffer.from([0xEF, 0xBB, 0xBF]);
    const cleanStr = JSON.stringify(parsedData.data, null, 2);
    const finalBuffer = Buffer.concat([bom, Buffer.from(cleanStr, 'utf8')]);

    fs.writeFileSync(ASSETS_DATA_TMP_FILE, finalBuffer);
    fs.renameSync(ASSETS_DATA_TMP_FILE, ASSETS_DATA_FILE);

    return {
        restoredFrom: safeFilename,
        preRestoreBackup: preRestoreFilename,
        restoredAt: new Date().toISOString(),
        summary: {
            netWorth: parsedData.netWorth,
            transactionsCount: parsedData.transactionsCount,
            bankAssetsCount: parsedData.bankAssetsCount,
            dailyRecordsCount: parsedData.dailyRecordsCount
        }
    };
}

// ==========================================
// 5 分鐘無心跳自動終止守護邏輯 (Graceful Auto-Shutdown)
// ==========================================
const INACTIVITY_TIMEOUT_MS = 5 * 60 * 1000; // 5 分鐘無心跳即自動安全關閉，迅速釋放資源與端口
let inactivityTimer = null;

function resetInactivityTimer() {
    if (inactivityTimer) {
        clearTimeout(inactivityTimer);
    }
    inactivityTimer = setTimeout(() => {
        console.log(`[server.js] 已超過 ${INACTIVITY_TIMEOUT_MS / 60000} 分鐘未收到網頁心跳，自動安全關閉服務 (PID: ${process.pid})...`);
        process.exit(0);
    }, INACTIVITY_TIMEOUT_MS);
}

// 伺服器啟動時即開啟初始保護計時器 (僅在直接執行時啟動)
if (require.main === module) {
    resetInactivityTimer();
}

// 建立 HTTP 伺服器
const server = http.createServer(async (req, res) => {
    const requestUrl = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`);
    const pathname = decodeURIComponent(requestUrl.pathname);
    const query = Object.fromEntries(requestUrl.searchParams.entries());

    // 處理 API 端點
    if (pathname.startsWith('/api/')) {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

        if (req.method === 'OPTIONS') {
            res.writeHead(204);
            res.end();
            return;
        }

        try {
            // API 0: POST/GET /api/heartbeat (前端網頁心跳續約)
            if (pathname === '/api/heartbeat') {
                resetInactivityTimer();
                res.writeHead(200);
                res.end(JSON.stringify({ success: true, timestamp: Date.now(), pid: process.pid }));
                return;
            }

            // API 1: GET /api/stock-price/realtime?symbols=2330,2454
            if (pathname === '/api/stock-price/realtime' && req.method === 'GET') {
                const syms = (query.symbols || '').split(',').map(s => s.trim()).filter(Boolean);
                const prices = await fetchRealtimePrices(syms);
                res.writeHead(200);
                res.end(JSON.stringify({ success: true, data: prices, count: Object.keys(prices).length, timestamp: new Date().toISOString() }));
                return;
            }

            // API 2: GET /api/stock-price/historical?symbol=2330&month=2024-03
            if (pathname === '/api/stock-price/historical' && req.method === 'GET') {
                const sym = (query.symbol || '').trim();
                const m = (query.month || '').trim();
                if (!sym || !m) {
                    res.writeHead(400);
                    res.end(JSON.stringify({ success: false, error: '缺少 symbol 或 month 參數' }));
                    return;
                }

                const result = await fetchHistoricalMonthClose(sym, m);
                if (result) {
                    res.writeHead(200);
                    res.end(JSON.stringify({ success: true, data: result }));
                } else {
                    res.writeHead(404);
                    res.end(JSON.stringify({ success: false, error: `無法取得 ${sym} 於 ${m} 之歷史收盤價` }));
                }
                return;
            }

            // API 3: POST /api/save-all-data
            if (pathname === '/api/save-all-data' && req.method === 'POST') {
                try {
                    const body = await readStreamUtf8(req);
                    const parsed = JSON.parse(body);
                    const result = saveAllData(parsed);
                    res.writeHead(200);
                    res.end(JSON.stringify({
                        success: true,
                        message: '已全量同步寫入實體磁碟 (含 assets_data.backup.json 備份)',
                        result: result
                    }));
                } catch (err) {
                    res.writeHead(err.statusCode || 500);
                    res.end(JSON.stringify({ success: false, error: err.message }));
                }
                return;
            }

            // API 6: GET /api/snapshots/list
            if (pathname === '/api/snapshots/list' && req.method === 'GET') {
                try {
                    const list = listSnapshots();
                    res.writeHead(200);
                    res.end(JSON.stringify({ success: true, snapshots: list }));
                } catch (err) {
                    res.writeHead(500);
                    res.end(JSON.stringify({ success: false, error: err.message }));
                }
                return;
            }

            // API 5: GET /api/snapshots/detail?file=xxx
            if (pathname === '/api/snapshots/detail' && req.method === 'GET') {
                try {
                    const filename = query.file;
                    if (!filename) throw new Error('缺少 file 參數');
                    const safeName = path.basename(filename);
                    const targetPath = path.join(SNAPSHOTS_DIR, safeName);
                    if (!fs.existsSync(targetPath)) throw new Error('快照檔案不存在');
                    const content = fs.readFileSync(targetPath, 'utf8');
                    const parsed = parseSnapshotData(content);
                    if (!parsed) throw new Error('快照解析失敗');
                    res.writeHead(200);
                    res.end(JSON.stringify({ success: true, filename: safeName, data: parsed.data, summary: parsed }));
                } catch (err) {
                    res.writeHead(500);
                    res.end(JSON.stringify({ success: false, error: err.message }));
                }
                return;
            }

            // API 8: POST /api/snapshots/create
            if (pathname === '/api/snapshots/create' && req.method === 'POST') {
                try {
                    const body = await readStreamUtf8(req);
                    const payload = body ? JSON.parse(body) : {};
                    const result = createSnapshot(payload.tag || 'manual', payload.note || '');
                    res.writeHead(200);
                    res.end(JSON.stringify({ success: true, snapshot: result }));
                } catch (err) {
                    res.writeHead(500);
                    res.end(JSON.stringify({ success: false, error: err.message }));
                }
                return;
            }

            // API 9: POST /api/snapshots/restore
            if (pathname === '/api/snapshots/restore' && req.method === 'POST') {
                try {
                    const body = await readStreamUtf8(req);
                    const payload = JSON.parse(body);
                    if (!payload.filename) throw new Error('缺少要還原的快照檔名 (filename)');
                    const result = restoreSnapshot(payload.filename);
                    res.writeHead(200);
                    res.end(JSON.stringify({ success: true, result }));
                } catch (err) {
                    res.writeHead(500);
                    res.end(JSON.stringify({ success: false, error: err.message }));
                }
                return;
            }

            // API 10: GET /api/cloud-sync/config
            if (pathname === '/api/cloud-sync/config' && req.method === 'GET') {
                try {
                    const cfg = cloudSyncService.getConfig();
                    res.writeHead(200);
                    res.end(JSON.stringify({ success: true, config: cfg }));
                } catch (err) {
                    res.writeHead(500);
                    res.end(JSON.stringify({ success: false, error: err.message }));
                }
                return;
            }

            // API 11: POST /api/cloud-sync/config
            if (pathname === '/api/cloud-sync/config' && req.method === 'POST') {
                try {
                    const body = await readStreamUtf8(req);
                    const payload = JSON.parse(body || '{}');
                    const updated = cloudSyncService.saveConfig(payload);
                    res.writeHead(200);
                    res.end(JSON.stringify({ success: true, config: updated }));
                } catch (err) {
                    res.writeHead(500);
                    res.end(JSON.stringify({ success: false, error: err.message }));
                }
                return;
            }

            // API 12: POST /api/cloud-sync/execute
            if (pathname === '/api/cloud-sync/execute' && req.method === 'POST') {
                try {
                    const body = await readStreamUtf8(req);
                    const payload = JSON.parse(body || '{}');
                    const syncResult = await cloudSyncService.executeSync(saveAllData, payload);
                    res.writeHead(200);
                    res.end(JSON.stringify(syncResult));
                } catch (err) {
                    res.writeHead(500);
                    res.end(JSON.stringify({ success: false, error: err.message }));
                }
                return;
            }

            // API 13: POST /api/cloud-sync/archive-ledger (接收手機 Firestore 即時流水落盤)
            if (pathname === '/api/cloud-sync/archive-ledger' && req.method === 'POST') {
                try {
                    const body = await readStreamUtf8(req);
                    const payload = JSON.parse(body || '{}');
                    const records = Array.isArray(payload.records) ? payload.records : (payload.record ? [payload.record] : []);
                    const result = await cloudSyncService.archiveAndCleanLedger(records, saveAllData);
                    res.writeHead(200);
                    res.end(JSON.stringify(result));
                } catch (err) {
                    res.writeHead(500);
                    res.end(JSON.stringify({ success: false, error: err.message }));
                }
                return;
            }

            res.writeHead(404);
            res.end(JSON.stringify({ success: false, error: 'API 端點不存在' }));
            return;
        } catch (err) {
            res.writeHead(500);
            res.end(JSON.stringify({ success: false, error: err.message }));
            return;
        }
    }

    // 處理靜態檔案服務
    let filePath = path.join(ROOT_DIR, pathname === '/' ? 'workbench.html' : pathname);

    if (!filePath.startsWith(ROOT_DIR)) {
        res.writeHead(403);
        res.end('403 Forbidden');
        return;
    }

    if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
        filePath = path.join(filePath, 'workbench.html');
    }

    fs.readFile(filePath, (err, data) => {
        if (err) {
            res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('404 Not Found: ' + pathname);
            return;
        }

        const ext = path.extname(filePath).toLowerCase();
        const contentType = MIME_TYPES[ext] || 'application/octet-stream';
        res.writeHead(200, {
            'Content-Type': contentType,
            'Cache-Control': 'no-cache'
        });
        res.end(data);
    });
});

if (require.main === module) {
    server.listen(PORT, '127.0.0.1', () => {
        console.log(`[Personal Asset Workbench] 服務已在 http://127.0.0.1:${PORT} 啟動`);
        console.log(`[Personal Asset Workbench] 靜態根目錄: ${ROOT_DIR}`);
        console.log(`[Personal Asset Workbench] 即時報價端點: http://127.0.0.1:${PORT}/api/stock-price/realtime`);
    });
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        readStreamUtf8,
        saveAllData,
        createSnapshot,
        listSnapshots,
        restoreSnapshot,
        cleanOldSnapshots,
        SNAPSHOTS_DIR,
        server
    };
}
