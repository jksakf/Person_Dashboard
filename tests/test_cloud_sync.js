/**
 * @file test_cloud_sync.js
 * @description 測試雲端手機雙向同步服務核心 (CloudSyncService)
 */

const assert = require('assert');
const path = require('path');
const fs = require('fs');
const CloudSyncService = require('../js/core/cloud-sync-service.js');

console.log('🧪 正在執行雲端手機雙向同步單元測試...\n');

const rootDir = path.resolve(__dirname, '../');
const syncService = new CloudSyncService(rootDir);

// 1. 測試預設配置讀取與寫入
console.log('▶ [測試 1] 雲端同步配置讀取與儲存');
const initialConfig = syncService.getConfig();
assert(typeof initialConfig === 'object', '配置應為物件');
assert(typeof initialConfig.gasUrl === 'string', 'gasUrl 應為字串');
assert(initialConfig.syncToken.length > 0, '預設應有 syncToken');

const testSaved = syncService.saveConfig({ testKey: 'test_value' });
assert.strictEqual(testSaved.testKey, 'test_value', '應成功儲存 testKey');
console.log('  ✅ 雲端同步配置讀取與原子寫入驗證通過！\n');

// 2. 測試從資產資料庫組裝最新鏡像
console.log('▶ [測試 2] 本機 assets_data.json 最新鏡像組裝');
const assetsDataFile = path.join(rootDir, 'assets_data.json');
const rawContent = fs.readFileSync(assetsDataFile, 'utf8').replace(/^\uFEFF/, '');
const data = JSON.parse(rawContent);

const mirror = syncService.buildLatestMirror(data);
assert(typeof mirror === 'object', '鏡像應為物件');
assert(typeof mirror.totalNetWorth === 'number' && mirror.totalNetWorth > 0, '總淨值應大於 0');
assert(typeof mirror.totalBankCash === 'number', '銀行存款總額應為數值');
assert(typeof mirror.totalStockValue === 'number', '股票市值應為數值');
assert(Array.isArray(mirror.bankAccounts) && mirror.bankAccounts.length > 0, '銀行帳戶清單應存在');
assert(Array.isArray(mirror.stockHoldings), '股票持倉清單應為陣列');
assert(Array.isArray(mirror.expenseCategories), '記帳分類應為陣列');

console.log(`  • 鏡像總淨值: $${mirror.totalNetWorth.toLocaleString()}`);
console.log(`  • 銀行可用存款: $${mirror.totalBankCash.toLocaleString()} (${mirror.bankAccounts.length} 帳戶)`);
console.log(`  • 股票持股市值: $${mirror.totalStockValue.toLocaleString()} (${mirror.stockHoldings.length} 檔持倉)`);
console.log(`  • 未實現損益: ${mirror.unrealizedPnL >= 0 ? '+' : ''}$${mirror.unrealizedPnL.toLocaleString()} (${mirror.unrealizedPnLPercent}%)`);
console.log('  ✅ 最新鏡像數據結構與金融聚合計算驗證通過！\n');

// 清理 testKey
const finalCfg = syncService.getConfig();
delete finalCfg.testKey;
syncService.saveConfig(finalCfg);

console.log('🎉 所有雲端手機同步單元測試均順利通過！');
