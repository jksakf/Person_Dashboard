/**
 * @file cloud-sync-service.js
 * @description 個人資產一體化工作台 - 雲端手機雙向同步服務
 * @author Antigravity
 * @version 1.0.0
 */

const fs = require('fs');
const path = require('path');
const https = require('https');
const WorkbenchEngine = require('./workbench-engine.js');

const engine = new WorkbenchEngine();

class CloudSyncService {
    constructor(rootDir) {
        this.rootDir = rootDir || path.resolve(__dirname, '../../');
        this.configFile = path.join(this.rootDir, 'cloud_sync_config.json');
        this.assetsDataFile = path.join(this.rootDir, 'assets_data.json');
    }

    /**
     * 讀取雲端同步配置
     */
    getConfig() {
        const defaultConfig = {
            gasUrl: '',
            syncToken: 'money_sync_secret_token',
            autoSyncOnStart: false,
            lastSyncTime: null,
            lastSyncStatus: '未同步'
        };

        if (fs.existsSync(this.configFile)) {
            try {
                const raw = fs.readFileSync(this.configFile, 'utf8').replace(/^\uFEFF/, '');
                return Object.assign(defaultConfig, JSON.parse(raw));
            } catch (err) {
                return defaultConfig;
            }
        }
        return defaultConfig;
    }

    /**
     * 儲存雲端同步配置
     */
    saveConfig(cfg) {
        const current = this.getConfig();
        const merged = Object.assign(current, cfg);
        const jsonStr = JSON.stringify(merged, null, 2);
        const bom = Buffer.from([0xEF, 0xBB, 0xBF]);
        const finalBuffer = Buffer.concat([bom, Buffer.from(jsonStr, 'utf8')]);
        fs.writeFileSync(this.configFile, finalBuffer);
        return merged;
    }

    /**
     * 組裝推送到 Google Apps Script 的最新鏡像資料
     */
    buildLatestMirror(data) {
        const metrics = engine.computeAssetMetrics(data, data.latestPrices || {});
        
        // 取得最新日期的銀行清單
        const dates = Array.from(new Set(data.bankAssets.map(b => b.date).filter(Boolean))).sort();
        const latestDate = dates[dates.length - 1];
        const latestBankAssets = data.bankAssets.filter(b => b.date === latestDate);

        const bankAccounts = latestBankAssets.map(b => ({
            name: b.bankName,
            balance: Math.round(Number(b.twdAmount) || Number(b.originalAmount) || 0),
            type: b.accountType || '活存',
            includeInTotal: b.includeInTotal !== false
        }));

        // 股票持倉簡介 (取前 20 檔或全部)
        const stockHoldings = (metrics.holdings || []).map(h => ({
            code: h.symbol,
            name: h.name,
            shares: h.shares,
            currentPrice: h.currentPrice,
            unrealizedPnL: Math.round(h.unrealizedPnL || 0),
            pnlPercent: Number(h.unrealizedRate || 0)
        }));

        return {
            updatedAt: new Date().toLocaleString('zh-TW', { hour12: false }),
            totalNetWorth: Math.round(metrics.netWorth || 0),
            totalStockValue: Math.round(metrics.stockMarketValue || 0),
            unrealizedPnL: Math.round(metrics.stockUnrealizedPnL || 0),
            unrealizedPnLPercent: metrics.stockTotalCost > 0 
                ? Number(((metrics.stockUnrealizedPnL / metrics.stockTotalCost) * 100).toFixed(2)) 
                : 0,
            totalBankCash: Math.round(metrics.bankTotalTwd || 0),
            bankAccounts: bankAccounts,
            stockHoldings: stockHoldings,
            expenseCategories: ['🍜 飲食', '🚌 交通', '🛍️ 購物', '🏠 居家', '🎮 娛樂', '🩺 醫療', '📈 投資收益', '💼 薪資', '🔄 帳戶互轉']
        };
    }

    /**
     * 防抖背景自動推送 (當本地資料庫有任何異動存檔時自動觸發)
     */
    triggerDebouncedAutoPush(delayMs = 1500) {
        if (this.autoPushTimer) clearTimeout(this.autoPushTimer);
        this.autoPushTimer = setTimeout(() => {
            const config = this.getConfig();
            if (config && config.gasUrl) {
                this.executeSync().catch(err => {
                    console.warn('[CloudSync] 背景自動同步推送通知:', err.message);
                });
            }
        }, delayMs);
    }

    /**
     * 執行雙向同步
     */
    async executeSync(saveAllDataFn) {
        if (this.isSyncing) {
            return { success: true, message: '同步進行中，略過重複呼叫' };
        }
        this.isSyncing = true;

        try {
            const config = this.getConfig();
            if (!config.gasUrl || !config.gasUrl.startsWith('https://script.google.com/')) {
                throw new Error('請先在設定中填寫正確的 Google Apps Script Web App 網址');
            }

            if (!fs.existsSync(this.assetsDataFile)) {
                throw new Error('找不到主要資料庫檔案 assets_data.json');
            }

            const rawContent = fs.readFileSync(this.assetsDataFile, 'utf8').replace(/^\uFEFF/, '');
            const data = JSON.parse(rawContent);

        // 1. 組裝最新鏡像
        const mirrorData = this.buildLatestMirror(data);

        // 2. 向 GAS 發送同步請求
        const requestPayload = {
            action: 'desktop_sync',
            token: config.syncToken,
            mirrorData: mirrorData
        };

        const response = await this.httpsPostFollowRedirect(config.gasUrl, requestPayload);
        if (!response || !response.data || !response.data.success) {
            const errMsg = response && response.data ? response.data.message : (response ? response.raw : '無效回應');
            this.saveConfig({ lastSyncStatus: `失敗: ${errMsg}` });
            throw new Error(`雲端同調失敗: ${errMsg}`);
        }

        const gasRes = response.data;
        const pendingRecords = gasRes.syncedRecords || [];
        let newAddedCount = 0;

        // 3. 合併手機送來的記帳到本機 dailyRecords
        if (pendingRecords.length > 0) {
            data.dailyRecords = data.dailyRecords || [];
            const existingIdMap = new Set(data.dailyRecords.map(r => r.id));

            // 尋找最新日期的銀行項目以便同步增減餘額
            const dates = Array.from(new Set(data.bankAssets.map(b => b.date).filter(Boolean))).sort();
            const latestDate = dates[dates.length - 1];

            for (const rec of pendingRecords) {
                if (!existingIdMap.has(rec.id)) {
                    data.dailyRecords.unshift({
                        id: rec.id,
                        date: rec.date,
                        type: rec.type,
                        category: rec.category,
                        amount: Number(rec.amount) || 0,
                        account: rec.account,
                        toAccount: rec.toAccount || '',
                        note: rec.note || ''
                    });
                    existingIdMap.add(rec.id);
                    newAddedCount++;

                    // 動態調整銀行活存餘額
                    const amt = Number(rec.amount) || 0;
                    if (rec.type === 'expense') {
                        const targetBank = data.bankAssets.find(b => b.date === latestDate && b.bankName === rec.account);
                        if (targetBank) {
                            targetBank.twdAmount = (Number(targetBank.twdAmount) || 0) - amt;
                            targetBank.originalAmount = (Number(targetBank.originalAmount) || 0) - amt;
                        }
                    } else if (rec.type === 'income') {
                        const targetBank = data.bankAssets.find(b => b.date === latestDate && b.bankName === rec.account);
                        if (targetBank) {
                            targetBank.twdAmount = (Number(targetBank.twdAmount) || 0) + amt;
                            targetBank.originalAmount = (Number(targetBank.originalAmount) || 0) + amt;
                        }
                    } else if (rec.type === 'transfer' && rec.toAccount) {
                        const fromBank = data.bankAssets.find(b => b.date === latestDate && b.bankName === rec.account);
                        const toBank = data.bankAssets.find(b => b.date === latestDate && b.bankName === rec.toAccount);
                        if (fromBank) {
                            fromBank.twdAmount = (Number(fromBank.twdAmount) || 0) - amt;
                            fromBank.originalAmount = (Number(fromBank.originalAmount) || 0) - amt;
                        }
                        if (toBank) {
                            toBank.twdAmount = (Number(toBank.twdAmount) || 0) + amt;
                            toBank.originalAmount = (Number(toBank.originalAmount) || 0) + amt;
                        }
                    }
                }
            }

            // 若有新記帳，調用原子化安全寫入
            if (newAddedCount > 0 && typeof saveAllDataFn === 'function') {
                saveAllDataFn(data);
            }
        }

        const nowIso = new Date().toLocaleString('zh-TW', { hour12: false });
        this.saveConfig({
            lastSyncTime: nowIso,
            lastSyncStatus: `成功 (拉取 ${newAddedCount} 筆，鏡像已更新)`
        });

            return {
                success: true,
                pulledCount: newAddedCount,
                mirrorUpdated: true,
                lastSyncTime: nowIso
            };
        } finally {
            this.isSyncing = false;
        }
    }

    /**
     * 發送 HTTPS POST 並支援自動跟隨 302 重新導向 (GAS 專用)
     */
    httpsPostFollowRedirect(urlStr, dataObj, maxRedirects = 5) {
        return new Promise((resolve, reject) => {
            if (maxRedirects <= 0) return reject(new Error('重新導向次數過多'));

            const u = new URL(urlStr);
            const postData = JSON.stringify(dataObj);

            const options = {
                hostname: u.hostname,
                path: u.pathname + u.search,
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Content-Length': Buffer.byteLength(postData),
                    'User-Agent': 'PersonalAssetWorkbench-SyncService/1.0'
                },
                timeout: 15000
            };

            const req = https.request(options, (res) => {
                if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
                    const redirectUrl = new URL(res.headers.location, urlStr).toString();
                    return this.httpsGetFollowRedirect(redirectUrl, maxRedirects - 1)
                        .then(resolve)
                        .catch(reject);
                }

                let body = '';
                res.on('data', chunk => body += chunk);
                res.on('end', () => {
                    try {
                        const parsed = JSON.parse(body);
                        resolve({ statusCode: res.statusCode, data: parsed, raw: body });
                    } catch (e) {
                        resolve({ statusCode: res.statusCode, raw: body });
                    }
                });
            });

            req.on('timeout', () => { req.destroy(); reject(new Error('連線逾時')); });
            req.on('error', reject);
            req.write(postData);
            req.end();
        });
    }

    /**
     * 發送 HTTPS GET 並支援自動跟隨重新導向
     */
    httpsGetFollowRedirect(urlStr, maxRedirects = 5) {
        return new Promise((resolve, reject) => {
            if (maxRedirects <= 0) return reject(new Error('重新導向次數過多'));

            const u = new URL(urlStr);
            const options = {
                hostname: u.hostname,
                path: u.pathname + u.search,
                method: 'GET',
                headers: {
                    'User-Agent': 'PersonalAssetWorkbench-SyncService/1.0'
                },
                timeout: 15000
            };

            const req = https.request(options, (res) => {
                if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
                    const redirectUrl = new URL(res.headers.location, urlStr).toString();
                    return this.httpsGetFollowRedirect(redirectUrl, maxRedirects - 1)
                        .then(resolve)
                        .catch(reject);
                }

                let body = '';
                res.on('data', chunk => body += chunk);
                res.on('end', () => {
                    try {
                        const parsed = JSON.parse(body);
                        resolve({ statusCode: res.statusCode, data: parsed, raw: body });
                    } catch (e) {
                        resolve({ statusCode: res.statusCode, raw: body });
                    }
                });
            });

            req.on('timeout', () => { req.destroy(); reject(new Error('連線逾時')); });
            req.on('error', reject);
            req.end();
        });
    }
}

module.exports = CloudSyncService;
