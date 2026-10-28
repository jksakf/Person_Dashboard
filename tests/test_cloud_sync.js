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

// 3. 測試 saveAllData 回呼注入與背景推送安全防呆
console.log('▶ [測試 3] saveAllDataFn 依賴注入與安全回呼');
let injectedCalled = false;
const mockSave = (d) => { injectedCalled = true; };
const testService = new CloudSyncService(rootDir, mockSave);
assert.strictEqual(typeof testService.saveAllDataFn, 'function', '建構時應正確注入 saveAllDataFn');
testService.setSaveAllDataFn(mockSave);
assert.strictEqual(typeof testService.saveAllDataFn, 'function', 'setSaveAllDataFn 應正確更新回呼');
console.log('  ✅ saveAllData 依賴注入與防呆機制驗證通過！\n');

// 4. 測試兩階段 ACK 協議與冪等性歷史補拉
console.log('▶ [測試 4] 兩階段 ACK 協議與冪等歷史去重');
const mockPostLogs = [];
testService.getConfig = () => ({
    gasUrl: 'https://script.google.com/macros/s/mock_test_url/exec',
    syncToken: 'mock_sync_token'
});
testService.httpsPostFollowRedirect = async (url, payload) => {
    mockPostLogs.push(payload);
    if (payload.action === 'desktop_sync') {
        return {
            statusCode: 200,
            data: {
                success: true,
                syncedRecords: [
                    { id: 'rec_mock_001', date: '2026/10/11', type: 'expense', category: '🍜 飲食', amount: 150, account: '現金', toAccount: '', note: '測試午餐' },
                    { id: 'rec_mock_002', date: '2026/10/11', type: 'income', category: '💼 薪資', amount: 50000, account: '現金', toAccount: '', note: '測試獎金' }
                ]
            }
        };
    }
    if (payload.action === 'desktop_ack') {
        return {
            statusCode: 200,
            data: { success: true, ackedCount: payload.ackIds.length }
        };
    }
    return { statusCode: 200, data: { success: true } };
};

(async () => {
    const mockTempFile = path.join(__dirname, 'mock_assets_test.json');
    try {
        // 建立隔離的測試資料庫快照
        fs.writeFileSync(mockTempFile, fs.readFileSync(assetsDataFile));
        testService.assetsDataFile = mockTempFile;

        const testSaveFn = (d) => {
            const jsonStr = JSON.stringify(d, null, 2);
            fs.writeFileSync(mockTempFile, Buffer.concat([Buffer.from([0xEF, 0xBB, 0xBF]), Buffer.from(jsonStr, 'utf8')]));
        };
        
        // 第一次同調 (應成功寫入 2 筆並送出 ACK)
        const result1 = await testService.executeSync(testSaveFn);
        assert.strictEqual(result1.pulledCount, 2, '第一次拉取應新增 2 筆');
        assert(mockPostLogs.some(p => p.action === 'desktop_ack' && p.ackIds.includes('rec_mock_001')), '落盤後必須送出 ACK');
        console.log('  • 第一次同調：成功拉取 2 筆並送出 ACK 確認');

        // 第二次同調模擬歷史補拉 (forceAll=true，但 ID 已存在於磁碟，冪等查重應為 0 筆新增)
        mockPostLogs.length = 0;
        const result2 = await testService.executeForceSync(testSaveFn);
        assert.strictEqual(result2.pulledCount, 0, '重複的記錄應被冪等查重過濾，新增筆數應為 0');
        console.log('  • 第二次補拉：冪等查重生效，重複帳目自動略過');

        console.log('  ✅ 兩階段 ACK 協議與歷史補拉冪等性驗證通過！\n');

        // 5. 測試 archiveAndCleanLedger 流量層即時落盤與清道夫
        console.log('▶ [測試 5] archiveAndCleanLedger 流量層即時落盤與清道夫');
        const testIncoming = [
            { id: 'rec_firestore_001', date: '2026/10/27', type: 'expense', category: '🍱 午餐', amount: 120, account: '現金', note: '便當' },
            { id: 'rec_firestore_002', date: '2026/10/27', type: 'expense', category: '☕ 飲料', amount: 65, reimbursableAmount: 65, reimbursableTarget: '同事', account: '現金', note: '[同事] 拿鐵' }
        ];
        const archiveRes = await testService.archiveAndCleanLedger(testIncoming, testSaveFn);
        assert.strictEqual(archiveRes.addedCount, 2, '應成功新增 2 筆');
        assert(archiveRes.addedRecordIds.includes('rec_firestore_001'), '應包含 rec_firestore_001');
        assert(archiveRes.addedRecordIds.includes('rec_firestore_002'), '應包含 rec_firestore_002');

        // 再次呼叫重複 ID 測試冪等性
        const duplicateRes = await testService.archiveAndCleanLedger(testIncoming, testSaveFn);
        assert.strictEqual(duplicateRes.addedCount, 0, '重複筆數應被查重過濾');
        console.log('  • Firestore 即時流水落盤與去重查驗通過 (2 筆寫入，0 筆重複)');
        console.log('  ✅ archiveAndCleanLedger 流量層即時落盤驗證通過！\n');

        console.log('🎉 所有雲端手機雙向同步增強單元測試全數順利通過！');
    } finally {
        if (fs.existsSync(mockTempFile)) {
            fs.unlinkSync(mockTempFile);
        }
    }
})();
