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
    constructor(rootDir, saveAllDataFn) {
        this.rootDir = rootDir || path.resolve(__dirname, '../../');
        this.configFile = path.join(this.rootDir, 'cloud_sync_config.json');
        this.assetsDataFile = path.join(this.rootDir, 'assets_data.json');
        this.saveAllDataFn = typeof saveAllDataFn === 'function' ? saveAllDataFn : null;
    }

    /**
     * 設定安全落盤回呼函式
     */
    setSaveAllDataFn(fn) {
        if (typeof fn === 'function') {
            this.saveAllDataFn = fn;
        }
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
            avgCost: Math.round((h.avgCost || 0) * 100) / 100,
            marketValue: Math.round(h.marketValue || 0),
            totalCost: Math.round(h.totalCost || 0),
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
            expenseCategories: (typeof CategoryConstants !== 'undefined' && CategoryConstants.EXPENSE_CATEGORIES) || 
                ['🍜 飲食日常', '🚗 交通通勤', '🛍️ 購物消費', '☕ 飲品點心', '🏋️ 運動健身', '🏠 居住水電', '🎬 休閒娛樂', '💊 醫療保健', '📚 學習教育', '📱 通信網路', '📦 其他支出']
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
                this.executeSync(this.saveAllDataFn).catch(err => {
                    console.warn('[CloudSync] 背景自動同步推送通知:', err.message);
                });
            }
        }, delayMs);
    }

    /**
     * 執行雙向同步 (支援兩階段 ACK 與全量歷史補拉)
     */
    async executeSync(saveAllDataFn, options = {}) {
        if (this.isSyncing) {
            return { success: true, message: '同步進行中，略過重複呼叫' };
        }
        this.isSyncing = true;

        const effectiveSaveFn = typeof saveAllDataFn === 'function' ? saveAllDataFn : this.saveAllDataFn;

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

            // 2. 向 GAS 發送同步請求 (拉取未同步或全量補拉)
            const requestPayload = {
                action: 'desktop_sync',
                token: config.syncToken,
                mirrorData: mirrorData,
                forceAll: !!options.forceAll
            };

            const response = await this.httpsPostFollowRedirect(config.gasUrl, requestPayload);
            if (!response || !response.data || !response.data.success) {
                const errMsg = response && response.data ? response.data.message : (response ? response.raw : '無效回應');
                this.saveConfig({ lastSyncStatus: `失敗: ${errMsg}` });
                throw new Error(`雲端同調失敗: ${errMsg}`);
            }

            const gasRes = response.data;
            const records = gasRes.syncedRecords || [];
            let newAddedCount = 0;
            const addedRecordIds = [];

            // 3. 冪等性查重並合併手機送來的記帳至本機 dailyRecords
            if (records.length > 0) {
                data.dailyRecords = data.dailyRecords || [];
                const existingIdMap = new Set(data.dailyRecords.map(r => r.id));

                // 尋找最新日期的銀行項目以便同步增減餘額
                const dates = Array.from(new Set(data.bankAssets.map(b => b.date).filter(Boolean))).sort();
                const latestDate = dates[dates.length - 1];

                for (const rec of records) {
                    if (!existingIdMap.has(rec.id)) {
                        data.dailyRecords.unshift({
                            id: rec.id,
                            date: this.normalizeDate(rec.date),
                            type: rec.type,
                            category: rec.category,
                            amount: Number(rec.amount) || 0,
                            reimbursableAmount: Number(rec.reimbursableAmount) || 0,
                            account: rec.account,
                            toAccount: rec.toAccount || '',
                            note: rec.note || ''
                        });
                        existingIdMap.add(rec.id);
                        addedRecordIds.push(rec.id);
                        newAddedCount++;

                        // 動態調整銀行活存餘額 (時序級聯向後滾動 Roll-Forward)
                        const recMonth = (rec.date || '').slice(0, 7).replace('-', '/') || new Date().toISOString().slice(0, 7).replace('-', '/');
                        const currentRealMonth = new Date().toISOString().slice(0, 7).replace('-', '/');
                        this.ensureBankAssetsForMonth(data, recMonth);
                        if (currentRealMonth > recMonth) {
                            this.ensureBankAssetsForMonth(data, currentRealMonth);
                        }

                        const amt = Number(rec.amount) || 0;
                        if (rec.type === 'expense') {
                            this.applyCascadingDelta(data, recMonth, rec.account, -amt);
                        } else if (rec.type === 'income') {
                            this.applyCascadingDelta(data, recMonth, rec.account, amt);
                        } else if (rec.type === 'transfer' && rec.toAccount) {
                            this.applyCascadingDelta(data, recMonth, rec.account, -amt);
                            this.applyCascadingDelta(data, recMonth, rec.toAccount, amt);
                        }
                    }
                }

                // 4. 原子化寫入磁碟落盤
                if (newAddedCount > 0) {
                    if (typeof effectiveSaveFn === 'function') {
                        effectiveSaveFn(data);

                        // 5. 兩階段確認 (ACK)：只有在本地落盤成功後，才通知 GAS 標記已同步
                        const ackPayload = {
                            action: 'desktop_ack',
                            token: config.syncToken,
                            ackIds: addedRecordIds
                        };
                        try {
                            await this.httpsPostFollowRedirect(config.gasUrl, ackPayload);
                        } catch (ackErr) {
                            console.warn('[CloudSync] 發送 ACK 確認警告 (下次同步將自動補標記):', ackErr.message);
                        }
                    } else {
                        console.warn('[CloudSync] 警告：未傳入有效 saveAllData 函式，資料未持久化，放棄發送 ACK');
                    }
                }
            }

            const nowIso = new Date().toLocaleString('zh-TW', { hour12: false });
            const statusMsg = options.forceAll
                ? `歷史補拉成功 (補入 ${newAddedCount} 筆，鏡像已更新)`
                : `成功 (拉取 ${newAddedCount} 筆，鏡像已更新)`;

            this.saveConfig({
                lastSyncTime: nowIso,
                lastSyncStatus: statusMsg
            });

            return {
                success: true,
                pulledCount: newAddedCount,
                mirrorUpdated: true,
                lastSyncTime: nowIso,
                statusMessage: statusMsg
            };
        } finally {
            this.isSyncing = false;
        }
    }

    /**
     * 【流量層即時中轉與自動落盤歸檔】(Rolling Buffer Archiver & GC)
     * 接收手機端由 Firestore 送來之即時流水，執行冪等去重、動態更新活存餘額並落盤至本地 assets_data.json
     * @param {Array} records 待落盤的流水陣列
     * @param {Function} [saveFn] 自訂保存函式
     * @returns {Object} 落盤結果
     */
    /**
     * 確保指定月份之銀行快照已存在，若無則自動自最近的前一個月份繼承開帳
     */
    ensureBankAssetsForMonth(data, targetMonth) {
        if (!targetMonth || !Array.isArray(data.bankAssets)) return;
        const normalized = targetMonth.replace('-', '/');
        const existing = data.bankAssets.filter(b => (b.date || '').startsWith(normalized));
        if (existing.length > 0) return;

        const months = Array.from(new Set(data.bankAssets.map(b => (b.date || '').slice(0, 7)).filter(Boolean)))
            .sort((a, b) => b.localeCompare(a))
            .filter(m => m < normalized);

        if (months.length === 0) return;
        const prevMonth = months[0];
        const prevItems = data.bankAssets.filter(b => (b.date || '').startsWith(prevMonth));
        if (prevItems.length === 0) return;

        const baseTs = Date.now();
        prevItems.forEach((item, idx) => {
            const clone = JSON.parse(JSON.stringify(item));
            const rand4 = Math.floor(Math.random() * 9000) + 1000;
            clone.id = `bank_${baseTs}_${String(idx).padStart(2, '0')}_${rand4}`;
            clone.date = normalized + '/01';
            data.bankAssets.unshift(clone);
        });
    }

    /**
     * 時序級聯帳戶餘額更新器 (Cascading Roll-Forward)
     * 凡是月份 >= recordMonth 之所有期別快照，皆同步更新 Delta，確保歷史記帳向後滾動
     */
    applyCascadingDelta(data, recordMonth, accName, delta) {
        if (!accName || !Array.isArray(data.bankAssets) || delta === 0) return null;
        const clean = String(accName).trim().toLowerCase();
        const normRecMonth = (recordMonth || '').slice(0, 7).replace('-', '/');

        const eligibleAssets = data.bankAssets.filter(b => {
            const bMonth = (b.date || '').slice(0, 7).replace('-', '/');
            return bMonth >= normRecMonth;
        });

        // 嚴格精確帳戶比對 (Exact Match)，禁止模糊包含誤扣相似名稱帳戶
        const exactItem = eligibleAssets.find(b => String(b.bankName || '').trim().toLowerCase() === clean);
        const targetBankName = exactItem ? exactItem.bankName : null;

        if (!targetBankName) {
            console.warn(`[CloudSync] 找不到精確匹配的銀行帳戶「${accName}」(>= ${normRecMonth})，已跳過級聯餘額更新。`);
            return null;
        }

        const matchingAssets = eligibleAssets.filter(b => String(b.bankName || '').trim().toLowerCase() === targetBankName.trim().toLowerCase());
        matchingAssets.forEach(target => {
            const currentTwd = Number(target.twdAmount) || Number(target.originalAmount) || 0;
            target.twdAmount = Math.round(currentTwd + delta);
            target.originalAmount = target.twdAmount;
        });

        return targetBankName;
    }

    async archiveAndCleanLedger(records = [], saveFn) {
        if (!Array.isArray(records) || records.length === 0) {
            return { success: true, count: 0, addedRecordIds: [] };
        }

        const effectiveSaveFn = typeof saveFn === 'function' ? saveFn : this.saveAllDataFn;
        if (typeof effectiveSaveFn !== 'function') {
            throw new Error('未提供有效的落盤保存函式 (saveAllDataFn)');
        }

        if (!fs.existsSync(this.assetsDataFile)) {
            throw new Error('找不到主要資料庫檔案 assets_data.json');
        }

        const rawContent = fs.readFileSync(this.assetsDataFile, 'utf8').replace(/^﻿/, '');
        const data = JSON.parse(rawContent);

        data.dailyRecords = data.dailyRecords || [];
        const existingIdMap = new Set(data.dailyRecords.map(r => r.id));

        // 尋找最新日期的銀行項目以便同步增減餘額
        const dates = Array.from(new Set((data.bankAssets || []).map(b => b.date).filter(Boolean))).sort();
        const latestDate = dates[dates.length - 1];

        let newAddedCount = 0;
        let revertedCount = 0;
        const addedRecordIds = [];
        const revertedRecordIds = [];

        // 嚴格精確帳戶尋找器 (Exact Match)
        const findBankInLatest = (accName) => {
            if (!accName || !Array.isArray(data.bankAssets) || !latestDate) return null;
            const clean = String(accName).trim().toLowerCase();
            const monthAssets = data.bankAssets.filter(b => b.date === latestDate);
            return monthAssets.find(b => (b.bankName || '').trim().toLowerCase() === clean) || null;
        };

        const adjustBankBalance = (targetBank, delta) => {
            if (!targetBank) return;
            targetBank.twdAmount = Math.round((Number(targetBank.twdAmount) || Number(targetBank.originalAmount) || 0) + delta);
            targetBank.originalAmount = targetBank.twdAmount;
        };

        for (const rec of records) {
            if (!rec || !rec.id) continue;

            // 情境 B：處理手機端發送之「已落盤撤回墓碑 (Tombstone / Deletion Notice)」
            const isDeleteAction = rec.deleted === true || rec.action === 'delete' || rec.type === 'delete';
            const targetId = rec.targetRecordId || (rec.id.startsWith('del_') ? rec.id.replace(/^del_/, '') : rec.id);

            const recMonth = (rec.date || '').slice(0, 7).replace('-', '/') || new Date().toISOString().slice(0, 7).replace('-', '/');
            const currentRealMonth = new Date().toISOString().slice(0, 7).replace('-', '/');
            this.ensureBankAssetsForMonth(data, recMonth);
            if (currentRealMonth > recMonth) {
                this.ensureBankAssetsForMonth(data, currentRealMonth);
            }

            if (isDeleteAction) {
                const existingIdx = data.dailyRecords.findIndex(r => r.id === targetId);
                if (existingIdx !== -1) {
                    const removed = data.dailyRecords[existingIdx];
                    const amt = Number(removed.amount) || 0;
                    const remMonth = (removed.date || '').slice(0, 7).replace('-', '/') || recMonth;
                    // 反向回補銀行餘額 (時序級聯向後滾動 Roll-Forward)
                    if (removed.type === 'expense') {
                        this.applyCascadingDelta(data, remMonth, removed.account, amt);
                    } else if (removed.type === 'income') {
                        this.applyCascadingDelta(data, remMonth, removed.account, -amt);
                    } else if (removed.type === 'transfer') {
                        this.applyCascadingDelta(data, remMonth, removed.account, amt);
                        if (removed.toAccount) this.applyCascadingDelta(data, remMonth, removed.toAccount, -amt);
                    }
                    data.dailyRecords.splice(existingIdx, 1);
                    existingIdMap.delete(targetId);
                    revertedCount++;
                    revertedRecordIds.push(targetId);
                }
                continue;
            }

            if (!existingIdMap.has(rec.id)) {
                const newRecord = {
                    id: rec.id,
                    date: this.normalizeDate(rec.date),
                    type: rec.type || 'expense',
                    category: rec.category || '未分類',
                    amount: Number(rec.amount) || 0,
                    reimbursableAmount: Number(rec.reimbursableAmount) || 0,
                    reimbursableTarget: rec.reimbursableTarget || '',
                    account: rec.account || '現金',
                    toAccount: rec.toAccount || '',
                    note: rec.note || ''
                };

                data.dailyRecords.unshift(newRecord);
                existingIdMap.add(rec.id);
                addedRecordIds.push(rec.id);
                newAddedCount++;

                // 動態調整銀行活存或信用卡負債餘額 (時序級聯向後滾動 Roll-Forward)
                const amt = Number(rec.amount) || 0;
                if (data.bankAssets) {
                    if (rec.type === 'expense') {
                        this.applyCascadingDelta(data, recMonth, rec.account, -amt);
                    } else if (rec.type === 'income') {
                        this.applyCascadingDelta(data, recMonth, rec.account, amt);
                    } else if (rec.type === 'transfer' && rec.toAccount) {
                        this.applyCascadingDelta(data, recMonth, rec.account, -amt);
                        this.applyCascadingDelta(data, recMonth, rec.toAccount, amt);
                    }
                }
            }
        }

        if (newAddedCount > 0 || revertedCount > 0) {
            effectiveSaveFn(data);
        }

        return {
            success: true,
            addedCount: newAddedCount,
            archivedCount: newAddedCount,
            revertedCount: revertedCount,
            addedRecordIds: addedRecordIds,
            revertedRecordIds: revertedRecordIds
        };
    }

    executeForceSync(saveAllDataFn) {
        return this.executeSync(saveAllDataFn, { forceAll: true });
    }

    /**
     * 正規化日期為 yyyy/MM/dd
     */
    normalizeDate(rawDate) {
        if (!rawDate) {
            const now = new Date();
            const y = now.getFullYear();
            const m = String(now.getMonth() + 1).padStart(2, '0');
            const d = String(now.getDate()).padStart(2, '0');
            return `${y}/${m}/${d}`;
        }
        const parsed = new Date(rawDate);
        if (!isNaN(parsed.getTime())) {
            const y = parsed.getFullYear();
            const m = String(parsed.getMonth() + 1).padStart(2, '0');
            const d = String(parsed.getDate()).padStart(2, '0');
            return `${y}/${m}/${d}`;
        }
        return String(rawDate).replace(/-/g, '/').split('T')[0];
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

                const chunks = [];
                res.on('data', chunk => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'utf8')));
                res.on('end', () => {
                    const body = Buffer.concat(chunks).toString('utf8');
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

                const chunks = [];
                res.on('data', chunk => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'utf8')));
                res.on('end', () => {
                    const body = Buffer.concat(chunks).toString('utf8');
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
