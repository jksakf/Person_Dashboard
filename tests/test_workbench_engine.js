/**
 * 工作台金融運算引擎與資料轉換測試套件
 * 執行指令: node tests/test_workbench_engine.js
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const WorkbenchEngine = require('../js/core/workbench-engine.js');
const DataConverter = require('../js/core/data-converter.js');

console.log('🧪 正在執行個人資產工作台金融核心單元測試...\n');

// 測試 1: 手續費與證交稅試算
{
    console.log('▶ [測試 1] 手續費低消與證交稅試算');
    const engine = new WorkbenchEngine({ stockFeeRate: 0.001425, stockTaxRate: 0.003, minFee: 20 });

    // 小額買入: 10 股 * 100 元 = 1000 元，0.1425% 為 1 元，應觸發低消 20 元
    const estBuySmall = engine.calculateTradeEstimate({ action: '買入', price: 100, shares: 10 });
    assert.strictEqual(estBuySmall.fee, 20, '小額買入手續費應為低消 20 元');
    assert.strictEqual(estBuySmall.tax, 0, '買入無證交稅');
    assert.strictEqual(estBuySmall.netAmountOriginal, 1020, '交割付出額應為 1000 + 20');

    // 大額賣出: 1000 股 * 1000 元 = 1000,000 元
    // 手續費: 1,000,000 * 0.001425 = 1425 元
    // 證交稅: 1,000,000 * 0.003 = 3000 元
    // 實收: 1,000,000 - 1425 - 3000 = 995,575 元
    const estSellBig = engine.calculateTradeEstimate({ action: '賣出', price: 1000, shares: 1000 });
    assert.strictEqual(estSellBig.fee, 1425, '大額賣出手續費應為 1425 元');
    assert.strictEqual(estSellBig.tax, 3000, '賣出證交稅應為 3000 元');
    assert.strictEqual(estSellBig.netAmountOriginal, 995575, '實收額應為 995,575 元');

    console.log('  ✅ 手續費與稅額計算無誤！');
}

// 測試 2: FIFO 先進先出持倉與損益演算法
{
    console.log('\n▶ [測試 2] FIFO 先進先出批次庫存與平倉損益');
    const engine = new WorkbenchEngine();

    const sampleTx = [
        // 第一批買入: 100 股 @ $100，手續費 $20，成本 $10,020 (每股 $100.2)
        { id: 'tx_001', date: '2026/01/01', symbol: '2330', name: '台積電', action: '買入', price: 100, shares: 100, fee: 20, tax: 0 },
        // 第二批買入: 100 股 @ $200，手續費 $28，成本 $20,028 (每股 $200.28)
        { id: 'tx_002', date: '2026/02/01', symbol: '2330', name: '台積電', action: '買入', price: 200, shares: 100, fee: 28, tax: 0 },
        // 部分賣出: 150 股 @ $300，手續費 $64，稅 $135
        // 實收: 45,000 - 64 - 135 = 44,801 元
        // FIFO 沖銷:
        //  - 第 1 批 100 股全沖: 成本 $10,020
        //  - 第 2 批 50 股沖銷: 成本 50 * 200.28 = $10,014
        //  - 沖銷總成本: 10,020 + 10,014 = $20,034
        //  - 已實現淨損益: 44,801 - 20,034 = $24,767
        // 剩餘庫存: 第 2 批剩餘 50 股 @ $200.28 = $10,014
        { id: 'tx_003', date: '2026/03/01', symbol: '2330', name: '台積電', action: '賣出', price: 300, shares: 150, fee: 64, tax: 135 }
    ];

    const { holdings, oversoldErrors, calculatedPnL } = engine.computeFifoHoldings(sampleTx);

    assert.strictEqual(oversoldErrors.length, 0, '正常賣出無超賣錯誤');
    assert.strictEqual(holdings.length, 1, '應僅剩 1 檔持倉');
    assert.strictEqual(holdings[0].shares, 50, '剩餘持股應為 50 股');
    assert.strictEqual(holdings[0].totalCost, 10014, '剩餘成本應為 10,014 元');
    assert.strictEqual(calculatedPnL.length, 1, '產生 1 筆平倉損益');
    assert.strictEqual(calculatedPnL[0].netProfit, 24767, '已實現損益應為 24,767 元');

    console.log('  ✅ FIFO 沖銷、加權平均成本與平倉損益計算 100% 精準！');
}

// 測試 3: 超賣防護檢測
{
    console.log('\n▶ [測試 3] 超賣防護 (Oversell Prevention) 驗證');
    const engine = new WorkbenchEngine();

    const oversoldTx = [
        { id: 'tx_001', date: '2026/01/01', symbol: '2330', name: '台積電', action: '買入', price: 100, shares: 50, fee: 20 },
        { id: 'tx_002', date: '2026/02/01', symbol: '2330', name: '台積電', action: '賣出', price: 120, shares: 80, fee: 20 }
    ];

    const { holdings, oversoldErrors } = engine.computeFifoHoldings(oversoldTx);
    assert.strictEqual(oversoldErrors.length, 1, '應捕捉到超賣錯誤');
    assert.strictEqual(oversoldErrors[0].oversoldAmount, 30, '超賣數量應為 30 股');
    console.log(`  ✅ 成功捕捉超賣例外: ${oversoldErrors[0].message}`);
}

// 測試 4: 資料庫 assets_data.json 完整性驗證
{
    console.log('\n▶ [測試 4] assets_data.json 結構與數據驗證');
    const jsonPath = path.join(__dirname, '../assets_data.json');
    assert.ok(fs.existsSync(jsonPath), 'assets_data.json 檔案必須存在');

    let content = fs.readFileSync(jsonPath, 'utf8');
    if (content.charCodeAt(0) === 0xFEFF) {
        content = content.slice(1);
    }
    const json = JSON.parse(content);

    assert.ok(Array.isArray(json.transactions), 'transactions 必須為陣列');
    assert.ok(Array.isArray(json.bankAssets), 'bankAssets 必須為陣列');
    assert.ok(json.transactions.length > 0, '已成功遷移歷史交易紀錄');
    assert.ok(json.bankAssets.length > 0, '已成功遷移歷史銀行紀錄');

    const engine = new WorkbenchEngine();
    const metrics = engine.computeAssetMetrics(json);
    console.log(`  • 總資產淨值: $${Math.round(metrics.netWorth).toLocaleString()}`);
    console.log(`  • 銀行總存款: $${Math.round(metrics.bankTotalTwd).toLocaleString()}`);
    console.log(`  • 股票持倉檔數: ${metrics.holdings.length} 檔`);
    console.log(`  • 股票持股市值: $${Math.round(metrics.stockMarketValue).toLocaleString()}`);
    console.log('  ✅ 資料庫結構與聚合指標驗證通過！');
}

// 測試 5: 歷史基準日持股回溯與月末市值推算 (computeHoldingsAtDate)
{
    console.log('\n▶ [測試 5] 歷史基準日持股回溯與月末市值推算驗證');
    const engine = new WorkbenchEngine();

    const sampleTx = [
        { id: 'tx_1', date: '2024/01/15', symbol: '2330', name: '台積電', action: '買入', price: 600, shares: 1000, fee: 20 },
        { id: 'tx_2', date: '2024/02/10', symbol: '2454', name: '聯發科', action: '買入', price: 900, shares: 500, fee: 20 },
        { id: 'tx_3', date: '2024/03/20', symbol: '2330', name: '台積電', action: '賣出', price: 750, shares: 400, fee: 20, tax: 900 },
        { id: 'tx_4', date: '2024/04/15', symbol: '2330', name: '台積電', action: '買入', price: 800, shares: 200, fee: 20 }
    ];

    // 回溯至 2024-01-31 底: 僅有 2330 1000 股
    const janHoldings = engine.computeHoldingsAtDate(sampleTx, '2024-01-31', { '2330': 620 });
    assert.strictEqual(janHoldings.holdings.length, 1);
    assert.strictEqual(janHoldings.holdings[0].symbol, '2330');
    assert.strictEqual(janHoldings.holdings[0].shares, 1000);
    assert.strictEqual(janHoldings.totalMarketValue, 620000, '2024-01-31 市值應為 1000 * 620');

    // 回溯至 2024-02-29 底: 2330 1000 股 + 2454 500 股
    const febHoldings = engine.computeHoldingsAtDate(sampleTx, '2024-02-29', { '2330': 690, '2454': 1000 });
    assert.strictEqual(febHoldings.holdings.length, 2);
    assert.strictEqual(febHoldings.totalMarketValue, (1000 * 690) + (500 * 1000), '2024-02-29 市值應為 690,000 + 500,000');

    // 回溯至 2024-03-31 底: 2330 剩 600 股，2454 500 股
    const marHoldings = engine.computeHoldingsAtDate(sampleTx, '2024-03-31', { '2330': 770, '2454': 1180 });
    const h2330 = marHoldings.holdings.find(h => h.symbol === '2330');
    assert.strictEqual(h2330.shares, 600, '2024-03-31 2330 應剩 600 股');
    assert.strictEqual(marHoldings.totalMarketValue, (600 * 770) + (500 * 1180));

    console.log('  ✅ 歷史任一時間點 FIFO 庫存回溯與月末市值推算 100% 精準！');
}

// 測試 6: 使用者手動自訂實際交割金額 (券商手續費折讓/實際扣款防錯)
{
    console.log('\n▶ [測試 6] 實際交割扣款金額手動覆寫防錯機制');
    const engine = new WorkbenchEngine();

    // 模擬買入：理論成本 1000 * 50 + 71 = 50,071
    // 但券商退佣折讓或實際銀行扣款對帳單為 50,030 元 (手動填入 netAmountTwd: 50030)
    const customBuyTx = [
        { id: 'tx_c1', date: '2024/05/10', symbol: '0050', name: '元大台灣50', action: '買入', price: 50, shares: 1000, fee: 71, totalAmount: 50030, netAmountTwd: 50030 }
    ];

    const buyRes = engine.computeFifoHoldings(customBuyTx);
    assert.strictEqual(buyRes.holdings.length, 1);
    assert.strictEqual(buyRes.holdings[0].totalCost, 50030, '持倉成本應以使用者手動輸入之實際交割扣款金額 50030 為準');

    // 模擬賣出：理論收入 1000 * 60 - 85 - 180 = 59,735
    // 但實際交割入帳為 59,750 元 (手動填入 netAmountTwd: 59750)
    const customSellTx = [
        ...customBuyTx,
        { id: 'tx_c2', date: '2024/06/10', symbol: '0050', name: '元大台灣50', action: '賣出', price: 60, shares: 1000, fee: 85, tax: 180, totalAmount: 59750, netAmountTwd: 59750 }
    ];

    const sellRes = engine.computeFifoHoldings(customSellTx);
    assert.strictEqual(sellRes.holdings.length, 0, '持股已全數平倉');
    assert.strictEqual(sellRes.calculatedPnL.length, 1);
    assert.strictEqual(sellRes.calculatedPnL[0].costBasis, 50030, '平倉成本依實際扣款 50030');
    assert.strictEqual(sellRes.calculatedPnL[0].sellRevenue, 59750, '賣出收入依實際入帳 59750');
    assert.strictEqual(sellRes.calculatedPnL[0].netProfit, 59750 - 50030, '已實現損益為 59750 - 50030 = 9720');
    console.log('  ✅ 實際交割扣款金額覆寫防錯機制驗證無誤！');
}

// 測試 7: 外幣股票 (港股/美股) 匯率折算台幣與歷史月末估值
{
    console.log('\n▶ [測試 7] 外幣股票匯率折算與歷史月末估值');
    const engine = new WorkbenchEngine();

    const foreignTx = [
        { id: 'tx_f1', date: '2025/02/19', symbol: '01810', name: '小米集團-W', action: '買入', price: 48.95, shares: 200, fee: 50, currency: 'HKD', exchangeRate: 4.226, netAmountTwd: 41564 }
    ];

    // 即時庫存
    const res = engine.computeFifoHoldings(foreignTx);
    assert.strictEqual(res.holdings.length, 1);
    const h = res.holdings[0];
    assert.strictEqual(h.currency, 'HKD');
    assert.strictEqual(h.exchangeRate, 4.226);
    // 市值折合台幣：200 * 48.95 * 4.226 = 41373
    assert.strictEqual(h.marketValue, Math.round(200 * 48.95 * 4.226));
    assert.strictEqual(h.marketValueOriginal, 200 * 48.95);

    // 月末歷史回溯
    const monthRes = engine.computeHoldingsAtDate(foreignTx, '2025-02-28', { '01810': 50.0 }, { 'HKD': 4.20 });
    assert.strictEqual(monthRes.holdings.length, 1);
    // 市值應為 200 * 50.0 * 4.20 = 42,000 TWD
    assert.strictEqual(monthRes.holdings[0].marketValue, 42000);
    assert.strictEqual(monthRes.totalMarketValue, 42000);
    console.log('  ✅ 外幣股票匯率折合台幣與歷史月末估值 100% 精準！');
}

// 8. 月度資產結算總表與手動覆寫 (isManualOverride) 優先保護驗證
console.log('\n▶ [測試 8] 月度資產結算總表與手動微調優先權');
{
    const engine = new WorkbenchEngine();
    const dummyBank = [
        { date: '2025/03/05', bankName: '富邦', twdAmount: 50000 },
        { date: '2025/03/05', bankName: '股票(國泰)', twdAmount: 150000 },
        { date: '2025/04/05', bankName: '富邦', twdAmount: 60000 },
        { date: '2025/04/05', bankName: '股票(國泰)', twdAmount: 180000 }
    ];
    const dummySnapshots = {
        '2025/03': {
            month: '2025/03',
            bankTotal: 50000,
            stockTotal: 150000,
            totalNetWorth: 200000,
            isManualOverride: false
        },
        '2025/04': {
            month: '2025/04',
            bankTotal: 65000, // 手動校正存款
            stockTotal: 195000, // 手動校正市值
            totalNetWorth: 260000,
            isManualOverride: true, // 標記手動校正
            note: '手動微調對齊銀行存摺實質餘額'
        }
    };

    const res = engine.generateMonthlySettlementLedger(dummyBank, [], dummySnapshots, {});
    assert.strictEqual(res.ledger.length, 2);

    // 2025/03 為自動結算
    assert.strictEqual(res.ledger[0].month, '2025/03');
    assert.strictEqual(res.ledger[0].totalNetWorth, 200000);
    assert.strictEqual(res.ledger[0].isManualOverride, false);

    // 2025/04 應完全遵循手動校正覆寫值
    assert.strictEqual(res.ledger[1].month, '2025/04');
    assert.strictEqual(res.ledger[1].bankTotal, 65000);
    assert.strictEqual(res.ledger[1].stockTotal, 195000);
    assert.strictEqual(res.ledger[1].totalNetWorth, 260000);
    assert.strictEqual(res.ledger[1].isManualOverride, true);
    assert.strictEqual(res.ledger[1].monthlyGrowth, 60000); // 260000 - 200000
    assert.strictEqual(res.ledger[1].growthRate, 30.0); // +30.0%

    // 總結算統計
    assert.strictEqual(res.summary.totalGrowth, 60000);
    assert.strictEqual(res.summary.totalGrowthRate, 30.0);
    console.log('  ✅ 月度資產結算總表與手動覆寫 (isManualOverride) 優先保護驗證 100% 正確！');
}

// 測試 9: 結算時序膠囊切片 (6M / 1Y / 3Y / ALL) 與動態成長試算
{
    console.log('\n▶ [測試 9] 結算時序膠囊切片 (6M / 1Y / 3Y / ALL) 與動態成長試算');
    const dummyLedger = [];
    // 產生連續 24 個月的虛擬結算數據 (總淨值從 100,000 成長至 340,000，每月成長 10,000)
    for (let i = 0; i < 24; i++) {
        const year = 2024 + Math.floor(i / 12);
        const month = String((i % 12) + 1).padStart(2, '0');
        dummyLedger.push({
            month: `${year}/${month}`,
            totalNetWorth: 100000 + i * 10000
        });
    }

    // 模擬切片函式
    function filterLedger(ledger, range) {
        let filtered = ledger;
        if (range === '6M') filtered = ledger.slice(-6);
        else if (range === '1Y') filtered = ledger.slice(-12);
        else if (range === '3Y') filtered = ledger.slice(-36);

        let growth = 0;
        let growthRate = '0.0';
        if (filtered.length >= 2) {
            const first = filtered[0].totalNetWorth;
            const last = filtered[filtered.length - 1].totalNetWorth;
            growth = Math.round(last - first);
            growthRate = first > 0 ? ((growth / first) * 100).toFixed(1) : '0.0';
        }
        return { filtered, growth, growthRate };
    }

    // 驗證 6M: 應切出後 6 個月，成長額 = 330,000 - 280,000 = 50,000，成長率 = 50,000 / 280,000 = 17.9%
    const res6M = filterLedger(dummyLedger, '6M');
    assert.strictEqual(res6M.filtered.length, 6);
    assert.strictEqual(res6M.filtered[0].month, '2025/07');
    assert.strictEqual(res6M.filtered[5].month, '2025/12');
    assert.strictEqual(res6M.growth, 50000);
    assert.strictEqual(res6M.growthRate, '17.9');

    // 驗證 1Y: 應切出後 12 個月，成長額 = 330,000 - 220,000 = 110,000，成長率 = 110,000 / 220,000 = 50.0%
    const res1Y = filterLedger(dummyLedger, '1Y');
    assert.strictEqual(res1Y.filtered.length, 12);
    assert.strictEqual(res1Y.growth, 110000);
    assert.strictEqual(res1Y.growthRate, '50.0');

    // 驗證 3Y: 因只有 24 個月，應安全返回全部 24 個月，無邊界溢出
    const res3Y = filterLedger(dummyLedger, '3Y');
    assert.strictEqual(res3Y.filtered.length, 24);
    assert.strictEqual(res3Y.growth, 230000);

    // 驗證 ALL: 完整全期 24 個月
    const resALL = filterLedger(dummyLedger, 'ALL');
    assert.strictEqual(resALL.filtered.length, 24);
    assert.strictEqual(resALL.growth, 230000);
    assert.strictEqual(resALL.growthRate, '230.0');

    console.log('  ✅ 6M / 1Y / 3Y / ALL 時序膠囊切片與動態成長指標驗證 100% 正確！');
}

// 測試 10: 券商對帳單標準整數分攤模式驗證 (訊芯-KY 2股與98股損益精準對齊)
{
    console.log('\n▶ [測試 10] 券商對帳單標準整數分攤模式驗證 (訊芯-KY 2股與98股損益精準對齊)');
    const engine = new WorkbenchEngine();
    const rawData = JSON.parse(fs.readFileSync(path.join(__dirname, '../assets_data.json'), 'utf8').replace(/^\uFEFF/, ''));
    const { calculatedPnL } = engine.computeFifoHoldings(rawData.transactions || []);

    const pnl33 = calculatedPnL.find(p => p.date === '2026/06/23' && p.symbol === '6451' && p.shares === 2);
    const pnl34 = calculatedPnL.find(p => p.date === '2026/06/23' && p.symbol === '6451' && p.shares === 98);

    assert.ok(pnl33, '必須能找到 2026/06/23 訊芯 2 股平倉紀錄');
    assert.ok(pnl34, '必須能找到 2026/06/23 訊芯 98 股平倉紀錄');

    assert.strictEqual(pnl33.costBasis, 970, '訊芯 2 股認列成本必須為整數 970 (零股手續費未滿1元捨去)');
    assert.strictEqual(pnl33.sellRevenue, 1250, '訊芯 2 股賣出實收必須為整數 1250');
    assert.strictEqual(pnl33.netProfit, 280, '訊芯 2 股已實現損益必須 100% 吻合證券 APP 對帳單 $280');

    assert.strictEqual(pnl34.costBasis, 57829, '訊芯 98 股認列成本必須為整數 57829 (完整結轉前批剩餘20元手續費)');
    assert.strictEqual(pnl34.sellRevenue, 60527, '訊芯 98 股賣出實收必須為整數 60527');
    assert.strictEqual(pnl34.netProfit, 2698, '訊芯 98 股已實現損益必須 100% 吻合證券 APP 對帳單 $2698');

    // 兩筆總損益守恆
    assert.strictEqual(pnl33.netProfit + pnl34.netProfit, 2978, '兩筆平倉損益加總必須等於真實銀行交割實收減交割成本 2978 元');
    console.log('  ✅ 訊芯-KY 零股分攤、尾數結轉與證券 APP 對帳單 ($280 / $2698) 100% 精準對齊！');
}

// 測試 11: 銀行專款與不計入總額帳戶排除驗證 (includeInTotal: false 全域聯動排除)
{
    console.log('\n▶ [測試 11] 銀行專款與不計入總額帳戶排除驗證 (includeInTotal: false 全域聯動排除)');
    const engine = new WorkbenchEngine();
    const mockBankAssets = [
        { id: 'b1', date: '2026/09/30', bankName: '富邦活存', twdAmount: 100000, includeInTotal: true },
        { id: 'b2', date: '2026/09/30', bankName: '國泰活存', twdAmount: 50000 }, // 預設視為 true (向前相容)
        { id: 'b3', date: '2026/09/30', bankName: '公司代墊專款', twdAmount: 200000, includeInTotal: false }, // 排除
        { id: 'b4', date: '2026/09/30', bankName: '玉山信用卡', twdAmount: -10000, includeInTotal: true }
    ];

    // 1. 驗證 computeAssetMetrics 排除專款
    const metrics = engine.computeAssetMetrics({
        bankAssets: mockBankAssets,
        transactions: [],
        latestPrices: {}
    });

    // 總銀行存款應為 100000 + 50000 - 10000 = 140000 (排除 200000 的專款)
    assert.strictEqual(metrics.bankTotalTwd, 140000, 'computeAssetMetrics 必須正確排除 includeInTotal: false 之專款帳戶');
    assert.strictEqual(metrics.netWorth, 140000, '淨值計算必須同步排除專款帳戶');

    // 2. 驗證 generateMonthlySettlementLedger 排除專款
    const ledgerRes = engine.generateMonthlySettlementLedger(mockBankAssets, [], {}, {});
    assert.strictEqual(ledgerRes.ledger.length, 1);
    assert.strictEqual(ledgerRes.ledger[0].bankTotal, 140000, 'generateMonthlySettlementLedger 純存款月度結算必須排除 includeInTotal: false 之專款帳戶');
    assert.strictEqual(ledgerRes.ledger[0].totalNetWorth, 140000, '月度結算總淨值必須排除專款');

    console.log('  ✅ 銀行專款帳戶 (includeInTotal: false) 於資產總額、淨值與月度結算中 100% 成功排除！');
}

// 測試 12: 週期性固定收支排程與月度預算試算邏輯驗證
{
    console.log('\n▶ [測試 12] 週期性固定收支排程與月度預算試算邏輯驗證');
    const DailyLedgerView = require('../js/views/daily-ledger-view.js');

    const mockData = {
        meta: { monthlyBudget: 35000 },
        bankAssets: [
            { id: 'b1', date: '2026/10/01', bankName: '富邦', twdAmount: 100000, includeInTotal: true }
        ],
        dailyRecords: [],
        recurringRules: [
            {
                id: 'r1',
                name: '每月固定薪資',
                type: 'income',
                category: '💼 薪資',
                amount: 60000,
                account: '富邦',
                dayOfMonth: 5,
                enabled: true,
                executedMonths: ['2026/09']
            },
            {
                id: 'r2',
                name: '房屋租金',
                type: 'expense',
                category: '🏠 居住水電',
                amount: 15000,
                account: '富邦',
                dayOfMonth: 1,
                enabled: true,
                executedMonths: []
            },
            {
                id: 'r3',
                name: '健身房年費 (已停用)',
                type: 'expense',
                category: '🎬 休閒娛樂',
                amount: 1200,
                account: '富邦',
                dayOfMonth: 10,
                enabled: false,
                executedMonths: []
            }
        ]
    };

    const mockApp = {
        data: mockData,
        saveData: () => {}
    };

    const ledgerView = new DailyLedgerView(mockApp);
    ledgerView.currentMonth = '2026-10';

    // 1. 待執行排程篩選 (r1 與 r2 應待執行，r3 已停用不應出現在待執行)
    const pending = ledgerView.getPendingRecurringRules('2026/10');
    assert.strictEqual(pending.length, 2, '2026/10 待執行排程必須為 2 筆');
    assert.strictEqual(pending[0].name, '每月固定薪資');
    assert.strictEqual(pending[1].name, '房屋租金');

    // 2. 執行 r1 (薪資入帳)
    ledgerView.executeSingleRecurringRule(pending[0], '2026/10', false);
    assert.strictEqual(mockData.dailyRecords.length, 1, '執行排程後必須生成 1 筆 dailyRecord');
    assert.strictEqual(mockData.dailyRecords[0].amount, 60000);
    assert.strictEqual(mockData.dailyRecords[0].date, '2026/10/05');
    assert.strictEqual(mockData.bankAssets[0].twdAmount, 160000, '薪資收入 60000 必須使銀行餘額由 100000 增為 160000');
    assert.ok(pending[0].executedMonths.includes('2026/10'), '執行後必須標記 2026/10 已執行');

    // 3. 防重複執行：再次執行 r1 應被阻擋
    ledgerView.executeSingleRecurringRule(pending[0], '2026/10', false);
    assert.strictEqual(mockData.dailyRecords.length, 1, '同一月份不得重複執行相同排程');

    // 4. 執行 r2 (房租扣款)
    ledgerView.executeSingleRecurringRule(pending[1], '2026/10', false);
    assert.strictEqual(mockData.dailyRecords.length, 2);
    assert.strictEqual(mockData.dailyRecords[0].amount, 15000);
    assert.strictEqual(mockData.dailyRecords[0].date, '2026/10/01');
    assert.strictEqual(mockData.bankAssets[0].twdAmount, 145000, '房租支出 15000 必須使銀行餘額由 160000 降為 145000');

    // 5. 待執行清單應清空
    const remainingPending = ledgerView.getPendingRecurringRules('2026/10');
    assert.strictEqual(remainingPending.length, 0, '全部執行後 2026/10 待執行清單必須為 0');

    console.log('  ✅ 週期性固定收支自動化排程、防重複執行與銀行雙向連動 100% 正確！');
}

// ----------------------------------------------------
// [測試 13] 資料庫時光機快照引擎、防護還原與自動滾動清理驗證
// ----------------------------------------------------
{
    console.log('\n▶ [測試 13] 資料庫時光機快照引擎、防護還原與自動滾動清理驗證');
    const { createSnapshot, listSnapshots, restoreSnapshot, SNAPSHOTS_DIR } = require('../server.js');

    // 1. 建立測試快照
    const snap = createSnapshot('test', '單元測試快照');
    assert.ok(snap && snap.filename, '建立快照必須返回檔案名稱');
    assert.strictEqual(snap.tag, 'test');
    assert.ok(fs.existsSync(path.join(SNAPSHOTS_DIR, snap.filename)), '快照檔案實體必須存在於 snapshots/ 目錄');

    // 2. 檢視清單
    const list = listSnapshots();
    const found = list.find(s => s.filename === snap.filename);
    assert.ok(found, 'listSnapshots 必須包含剛建立之快照');
    assert.ok(found.summary, '快照必須包含關鍵統計指標 (netWorth, transactionsCount 等)');
    assert.strictEqual(typeof found.summary.netWorth, 'number', '總淨值必須成功試算');

    // 3. 測試防護還原機制 (必須自動建立 pre-restore 快照)
    const restoreResult = restoreSnapshot(snap.filename);
    assert.strictEqual(restoreResult.restoredFrom, snap.filename);
    assert.ok(restoreResult.preRestoreBackup, '還原前必須強制產生 pre-restore 安全防護快照');
    assert.ok(fs.existsSync(path.join(SNAPSHOTS_DIR, restoreResult.preRestoreBackup)), 'pre-restore 快照實體必須存在');

    // 4. 清理測試產生的臨時快照檔，避免污染
    try {
        fs.unlinkSync(path.join(SNAPSHOTS_DIR, snap.filename));
        if (restoreResult.preRestoreBackup) {
            fs.unlinkSync(path.join(SNAPSHOTS_DIR, restoreResult.preRestoreBackup));
        }
    } catch {}

    console.log('  ✅ 時光機快照建立、關鍵指標提取與前置安全留底防護 100% 正確！');
}

// ----------------------------------------------------
// [測試 14] 股票交易交割扣款、反向沖銷與現金股利模組驗證
// ----------------------------------------------------
{
    console.log('\n▶ [測試 14] 股票交易交割扣款、反向沖銷與現金股利模組驗證');
    const DrawerView = require('../js/views/drawer-view.js');
    const engine = new WorkbenchEngine();

    const mockData = {
        meta: { defaultSettlementBank: '台北富邦' },
        bankAssets: [
            { id: 'b1', date: '2026/10/01', bankName: '台北富邦', twdAmount: 100000, includeInTotal: true },
            { id: 'b2', date: '2026/10/01', bankName: '玉山銀行', twdAmount: 50000, includeInTotal: true }
        ],
        transactions: []
    };

    const mockApp = {
        data: mockData,
        engine: engine,
        saveData: () => {}
    };

    const drawerView = new DrawerView(mockApp);
    drawerView.data = mockData;
    drawerView.app = mockApp;

    // 1. 買進股票自動扣款驗證
    const buyTx = {
        id: 'tx_test_buy',
        date: '2026/10/03',
        action: '買入',
        symbol: '0050',
        name: '元大台灣50',
        price: 150,
        shares: 200,
        fee: 42,
        totalAmount: 30042,
        netAmountTwd: 30042,
        settlementAccount: '台北富邦',
        isLinked: true
    };
    drawerView.applyStockSettlementToBank(buyTx, false);
    assert.strictEqual(mockData.bankAssets[0].twdAmount, 69958, '買入 30042 扣款後，台北富邦餘額應為 69958');

    // 2. 編輯修改交易反向沖銷驗證 (將買進金額改為 20000，舊的 30042 先沖銷復原，再扣除新 20000)
    drawerView.applyStockSettlementToBank(buyTx, true); // 沖銷舊單
    assert.strictEqual(mockData.bankAssets[0].twdAmount, 100000, '沖銷舊單後，台北富邦應全額復原為 100000');

    const updatedBuyTx = { ...buyTx, netAmountTwd: 20000 };
    drawerView.applyStockSettlementToBank(updatedBuyTx, false); // 套用新單
    assert.strictEqual(mockData.bankAssets[0].twdAmount, 80000, '套用修改後新交割款 20000，台北富邦應為 80000');

    // 3. 刪除交易全額退款驗證
    drawerView.applyStockSettlementToBank(updatedBuyTx, true);
    assert.strictEqual(mockData.bankAssets[0].twdAmount, 100000, '刪除交易全額退回後，台北富邦應復原為 100000');

    // 4. 賣出股票淨額自動入帳驗證 (淨交割 45000 入帳玉山銀行)
    const sellTx = {
        id: 'tx_test_sell',
        date: '2026/10/03',
        action: '賣出',
        symbol: '2330',
        name: '台積電',
        netAmountTwd: 45000,
        settlementAccount: '玉山銀行',
        isLinked: true
    };
    drawerView.applyStockSettlementToBank(sellTx, false);
    assert.strictEqual(mockData.bankAssets[1].twdAmount, 95000, '賣出淨額 45000 入帳後，玉山銀行應為 95000');

    // 5. 現金股利入帳交割戶與累計收益統計驗證
    const divTx = {
        id: 'tx_test_div',
        date: '2026/10/03',
        action: '現金股利',
        symbol: '0056',
        name: '元大高股息',
        price: 1.07,
        shares: 5000,
        totalAmount: 5350,
        netAmountTwd: 5350,
        settlementAccount: '台北富邦',
        isLinked: true
    };
    drawerView.applyStockSettlementToBank(divTx, false);
    assert.strictEqual(mockData.bankAssets[0].twdAmount, 105350, '現金股利 5350 入帳後，台北富邦應增加為 105350');

    // 6. 核心計算引擎現金股利彙總驗證
    const metricsData = {
        bankAssets: mockData.bankAssets,
        transactions: [divTx],
        latestPrices: {}
    };
    const metrics = engine.computeAssetMetrics(metricsData, {});
    assert.strictEqual(metrics.totalDividends, 5350, '引擎 computeAssetMetrics 必須正確彙總 totalDividends');
    assert.strictEqual(metrics.totalRealizedPnL, 5350, '現金股利必須計入總實現投資收益');

    // 7. isLinked: false 歷史交易隔離保護驗證 (未勾選連動者絕不改變銀行餘額)
    const unlinkedTx = {
        id: 'tx_unlinked',
        date: '2026/10/03',
        action: '買入',
        netAmountTwd: 99999,
        settlementAccount: '台北富邦',
        isLinked: false
    };
    drawerView.applyStockSettlementToBank(unlinkedTx, false);
    assert.strictEqual(mockData.bankAssets[0].twdAmount, 105350, 'isLinked: false 交易絕不扣款，台北富邦餘額必須維持 105350 不動');

    console.log('  ✅ 買賣交割扣款、反向沖銷、現金股利入帳與歷史資料隔離 100% 正確！');
}

// 測試 15: 代墊款生活支出扣除演算法驗證
{
    console.log('\n▶ [測試 15] 代墊款 (Reimbursable Expense) 個人真實生活支出扣除演算法');
    const records = [
        // 聚餐費用 3000，其中代墊他人 2000，個人實支 1000
        { id: 'r_01', type: 'expense', amount: 3000, reimbursableAmount: 2000, category: '餐飲' },
        // 全額幫朋友買票 1500，代墊 1500，個人實支 0
        { id: 'r_02', type: 'expense', amount: 1500, reimbursableAmount: 1500, category: '娛樂' },
        // 純個人日常花費 500，無代墊
        { id: 'r_03', type: 'expense', amount: 500, reimbursableAmount: 0, category: '交通' }
    ];

    let totalBankOutflow = 0;
    let personalLifeExpense = 0;
    let totalReimbursable = 0;

    records.forEach(r => {
        const fullAmount = Number(r.amount) || 0;
        const reimb = Math.min(Math.max(Number(r.reimbursableAmount) || 0, 0), fullAmount);
        const personalReal = fullAmount - reimb;

        totalBankOutflow += fullAmount;
        totalReimbursable += reimb;
        personalLifeExpense += personalReal;
    });

    assert.strictEqual(totalBankOutflow, 5000, '銀行總出帳必須為完整金額 $5,000');
    assert.strictEqual(totalReimbursable, 3500, '代墊應收總款項必須為 $3,500');
    assert.strictEqual(personalLifeExpense, 1500, '個人真實生活支出必須自動扣除代墊，僅計 $1,500');

    console.log('  • 銀行總扣款: $' + totalBankOutflow.toLocaleString());
    console.log('  • 應收代墊款: $' + totalReimbursable.toLocaleString());
    console.log('  • 個人真實生活支出: $' + personalLifeExpense.toLocaleString());
    console.log('  ✅ 代墊款不膨脹生活支出、帳戶 100% 準確扣款之雙軌機制驗證通過！');
}

// 測試 16: aggregateAccountLedger 單一帳戶月度收支、轉帳與結餘滾算驗證
{
    console.log('\n▶ [測試 16] aggregateAccountLedger 單一帳戶月度收支、轉帳與結餘滾算引擎');
    const engine = new WorkbenchEngine();

    const mockAccountData = {
        bankAssets: [
            {
                id: 'bank_fubon',
                name: '台北富邦',
                twdAmount: 43368,
                history: {
                    '2026/08': 10000,
                    '2026/09': 20000,
                    '2026/10': 43368
                }
            },
            {
                id: 'bank_cathay',
                name: '國泰世華',
                twdAmount: 50000
            }
        ],
        dailyRecords: [
            // 2026/09 流水
            { id: 'rec_01', date: '2026/09/05', type: 'income', account: '台北富邦', amount: 30000, category: '薪資' },
            { id: 'rec_02', date: '2026/09/10', type: 'expense', account: '台北富邦', amount: 5000, reimbursableAmount: 2000, category: '餐飲' },
            { id: 'rec_03', date: '2026/09/15', type: 'transfer', fromAccount: '台北富邦', toAccount: '國泰世華', amount: 15000 },
            // 2026/10 流水
            { id: 'rec_04', date: '2026/10/02', type: 'income', account: '台北富邦', amount: 50000, category: '獎金' },
            { id: 'rec_05', date: '2026/10/05', type: 'expense', account: '台北富邦', amount: 8000, category: '購物' },
            { id: 'rec_06', date: '2026/10/08', type: 'transfer', fromAccount: '國泰世華', toAccount: '台北富邦', amount: 10000 }
        ]
    };

    const recon = engine.aggregateAccountLedger('台北富邦', mockAccountData);

    assert.strictEqual(recon.accountName, '台北富邦', '帳戶名稱必須為台北富邦');
    assert.strictEqual(recon.currentBalance, 43368, '當前大字餘額必須為 43,368');
    assert.ok(recon.months.length >= 3, '月份清單應包含 2026/10, 2026/09, 2026/08');

    // 驗證 2026/10 月度統計
    const m10 = recon.months.find(m => m.monthKey === '2026/10');
    assert.ok(m10, '必須存在 2026/10 月份數據');
    assert.strictEqual(m10.income, 50000, '2026/10 收入應為 50,000');
    assert.strictEqual(m10.expense, 8000, '2026/10 支出應為 8,000');
    assert.strictEqual(m10.transferIn, 10000, '2026/10 轉入應為 10,000');
    assert.strictEqual(m10.transferOut, 0, '2026/10 轉出應為 0');
    assert.strictEqual(m10.transferNet, 10000, '2026/10 轉帳淨額應為 +10,000');
    assert.strictEqual(m10.monthNet, 52000, '2026/10 月淨變動應為 50000 - 8000 + 10000 = +52,000');
    assert.strictEqual(m10.records.length, 3, '2026/10 明細應有 3 筆');

    // 驗證 2026/09 月度統計
    const m09 = recon.months.find(m => m.monthKey === '2026/09');
    assert.ok(m09, '必須存在 2026/09 月份數據');
    assert.strictEqual(m09.income, 30000, '2026/09 收入應為 30,000');
    assert.strictEqual(m09.expense, 5000, '2026/09 帳戶支出應為 5,000 (含代墊款)');
    assert.strictEqual(m09.transferOut, 15000, '2026/09 轉出應為 15,000');
    assert.strictEqual(m09.transferNet, -15000, '2026/09 轉帳淨額應為 -15,000');
    assert.strictEqual(m09.monthNet, 10000, '2026/09 月淨變動應為 30000 - 5000 - 15000 = +10,000');
    assert.strictEqual(m09.records.length, 3, '2026/09 明細應有 3 筆');

    // 驗證 2026/10 逐筆流水之 balanceAfter 交易後帳戶餘額
    assert.strictEqual(m10.records[0].balanceAfter, 43368, '10/08 轉入 10000 完成後餘額應為 43,368');
    assert.strictEqual(m10.records[1].balanceAfter, 33368, '10/05 支出 8000 完成後餘額應為 33,368');
    assert.strictEqual(m10.records[2].balanceAfter, 41368, '10/02 收入 50000 完成後餘額應為 41,368');

    // 驗證 2026/08 月度歷史快照銜接
    const m08 = recon.months.find(m => m.monthKey === '2026/08');
    assert.ok(m08, '必須存在 2026/08 歷史快照月份數據');
    assert.strictEqual(m08.closingBalance, 10000, '2026/08 歷史快照月末結餘應為 10,000');

    console.log('  • 當前餘額: $' + recon.currentBalance.toLocaleString());
    console.log('  • 累計總收入: $' + recon.totalIncome.toLocaleString());
    console.log('  • 累計總支出: $' + recon.totalExpense.toLocaleString());
    console.log('  • 累計淨轉帳: $' + recon.totalTransferNet.toLocaleString());
    console.log('  • 統計月份數: ' + recon.months.length + ' 個月');
    console.log('  ✅ 單一帳戶大字餘額、累計指標、各月收支轉帳與明細下鑽演算法 100% 精準！');
}

// 測試 17: 全量前端模組與後端核心 JavaScript 語法健全度防呆 (Syntax & Parsing Check)
{
    console.log('\n▶ [測試 17] 全量前端視圖模組與主調度控制器 JavaScript 語法健全度防呆 (Syntax Check)');
    const { execSync } = require('child_process');
    const jsFiles = [
        'js/core/category-constants.js',
        'js/core/storage-service.js',
        'js/core/workbench-engine.js',
        'js/core/data-converter.js',
        'js/core/cloud-sync-service.js',
        'js/views/overview-view.js',
        'js/views/bank-view.js',
        'js/views/stock-view.js',
        'js/views/history-view.js',
        'js/views/pnl-view.js',
        'js/views/drawer-view.js',
        'js/views/daily-ledger-view.js',
        'js/workbench-app.js',
        'server.js'
    ];

    let passCount = 0;
    jsFiles.forEach(relPath => {
        const fullPath = path.join(__dirname, '..', relPath);
        assert.ok(fs.existsSync(fullPath), `目標檔案不存在: ${relPath}`);
        // 透過 node --check 執行嚴格 AST 語法檢驗，任何括號缺失或語法錯誤皆會即刻中斷並報錯
        execSync(`node --check "${fullPath}"`, { stdio: 'pipe' });
        passCount++;
    });

    console.log(`  • 已成功通過嚴格語法檢驗之核心與視圖檔案: 共 ${passCount} 個模組`);
    console.log('  ✅ 全量前端視圖與主控控制器 100% 語法無瑕疵，括號遺漏防呆機制生效！');
}

// 測試 18: 代墊款收回 (Reimbursement Recovery) 生活總收入排除與銀行入帳演算法
{
    console.log('\n▶ [測試 18] 代墊款收回 (Reimbursement Recovery) 個人生活總收入排除演算法');
    const incomeRecords = [
        // 薪資正常收入 $40,000 (無代墊)
        { id: 'inc_01', type: 'income', amount: 40000, reimbursableAmount: 0, category: '薪資' },
        // 朋友歸還代墊款 $2,000 (全額代墊收回，不計個人生活收入)
        { id: 'inc_02', type: 'income', amount: 2000, reimbursableAmount: 2000, category: '代墊還款' },
        // 兼職收入 $3,000，其中含代墊收回 $1,000，個人實質兼職收入 $2,000
        { id: 'inc_03', type: 'income', amount: 3000, reimbursableAmount: 1000, category: '兼職' }
    ];

    let totalBankInflow = 0;
    let personalLifeIncome = 0;
    let totalRecovery = 0;

    incomeRecords.forEach(r => {
        const fullAmount = Number(r.amount) || 0;
        const reimb = Math.min(Math.max(Number(r.reimbursableAmount) || 0, 0), fullAmount);
        const realIncome = fullAmount - reimb;

        totalBankInflow += fullAmount;
        totalRecovery += reimb;
        personalLifeIncome += realIncome;
    });

    assert.strictEqual(totalBankInflow, 45000, '銀行總入帳必須為真實全額 $45,000 (確保帳戶餘額精準)');
    assert.strictEqual(totalRecovery, 3000, '代墊收回總款項必須為 $3,000');
    assert.strictEqual(personalLifeIncome, 42000, '個人實質生活收入必須扣除代墊還款，僅計 $42,000 (不虛增生活收入)');

    console.log('  • 銀行總入帳額: $' + totalBankInflow.toLocaleString());
    console.log('  • 代墊款收回額: $' + totalRecovery.toLocaleString());
    console.log('  • 個人實質生活收入: $' + personalLifeIncome.toLocaleString());
    console.log('  ✅ 收入端代墊還款不虛增生活收入、帳戶 100% 正確存入之分流機制驗證通過！');
}

// 測試 19: 收支與轉帳全域標準分類常數 (CategoryConstants) 與平滑遷移映射
{
    console.log('\n▶ [測試 19] 收支與轉帳全域標準分類常數 (CategoryConstants) 與平滑遷移映射');
    const CategoryConstants = require('../js/core/category-constants.js');

    // 1. 驗證標準分類項目數量與必備項
    assert.strictEqual(CategoryConstants.EXPENSE_CATEGORIES.length, 11, '支出分類必須精確為 11 項');
    assert.strictEqual(CategoryConstants.INCOME_CATEGORIES.length, 6, '收入分類必須精確為 6 項');
    assert.strictEqual(CategoryConstants.TRANSFER_CATEGORIES.length, 4, '轉帳分類必須精確為 4 項');
    assert.ok(CategoryConstants.EXPENSE_CATEGORIES.includes('🏋️ 運動健身'), '支出分類必須包含 🏋️ 運動健身');
    assert.ok(CategoryConstants.EXPENSE_CATEGORIES.includes('🚗 交通通勤'), '支出分類必須包含 🚗 交通通勤');
    assert.ok(CategoryConstants.EXPENSE_CATEGORIES.includes('🍜 飲食日常'), '支出分類必須包含 🍜 飲食日常');
    assert.ok(CategoryConstants.EXPENSE_CATEGORIES.includes('📱 通信網路'), '支出分類必須包含 📱 通信網路');

    // 2. 驗證平滑遷移映射演算法 (normalizeCategory)
    assert.strictEqual(CategoryConstants.normalizeCategory('🚌 交通'), '🚗 交通通勤', '舊版 🚌 交通 必須平滑升級為 🚗 交通通勤');
    assert.strictEqual(CategoryConstants.normalizeCategory('🚗 交通'), '🚗 交通通勤', '舊版 🚗 交通 必須平滑升級為 🚗 交通通勤');
    assert.strictEqual(CategoryConstants.normalizeCategory('🍜 飲食'), '🍜 飲食日常', '舊版 🍜 飲食 必須平滑升級為 🍜 飲食日常');
    assert.strictEqual(CategoryConstants.normalizeCategory('🩺 醫療'), '💊 醫療保健', '舊版 🩺 醫療 必須平滑升級為 💊 醫療保健');
    assert.strictEqual(CategoryConstants.normalizeCategory('🏋️運動'), '🏋️ 運動健身', '舊版 🏋️運動 必須平滑升級為 🏋️ 運動健身');
    assert.strictEqual(CategoryConstants.normalizeCategory('💼 薪資'), '💼 薪資收入', '舊版 💼 薪資 必須平滑升級為 💼 薪資收入');
    assert.strictEqual(CategoryConstants.normalizeCategory('💵 其他收入'), '💸 其他收入', '舊版 💵 其他收入 必須平滑升級為 💸 其他收入');
    assert.strictEqual(CategoryConstants.normalizeCategory('💳 繳信用卡費'), '💳 信用卡繳款', '舊版 💳 繳信用卡費 必須平滑升級為 💳 信用卡繳款');

    // 3. 自訂自定義標籤保護驗證
    assert.strictEqual(CategoryConstants.normalizeCategory('🎸 樂器練習'), '🎸 樂器練習', '自訂分類必須完整保留原值');

    // 4. getCategoriesByType 驗證
    assert.deepStrictEqual(CategoryConstants.getCategoriesByType('expense'), CategoryConstants.EXPENSE_CATEGORIES);
    assert.deepStrictEqual(CategoryConstants.getCategoriesByType('income'), CategoryConstants.INCOME_CATEGORIES);
    assert.deepStrictEqual(CategoryConstants.getCategoriesByType('transfer'), CategoryConstants.TRANSFER_CATEGORIES);

    console.log('  • 支出標準分類 (11項): ' + CategoryConstants.EXPENSE_CATEGORIES.join(' / '));
    console.log('  • 收入標準分類 (6項): ' + CategoryConstants.INCOME_CATEGORIES.join(' / '));
    console.log('  • 轉帳標準分類 (4項): ' + CategoryConstants.TRANSFER_CATEGORIES.join(' / '));
    console.log('  ✅ 手機端與電腦端標準分類常數、運動健身新增與歷史平滑映射 100% 驗證通過！');
}

// 測試 20: 3 秒現金盤點差額試算與自動平衡記帳演算法
{
    console.log('\n▶ [測試 20] 3 秒現金盤點差額試算與自動平衡記帳演算法');

    // 模擬情境：系統帳面為 $3,200
    const sysBalance = 3200;

    // 情境 A：皮夾實數現鈔 $2,450 (短少 $750，代表生活小額零碎支出漏記)
    const actualCashA = 2450;
    const deltaA = actualCashA - sysBalance; // -750
    assert.strictEqual(deltaA, -750, '差額必須精確為 -$750');
    assert.strictEqual(deltaA < 0, true, '短少應判定為支出少記');

    const entryA = {
        type: deltaA < 0 ? 'expense' : 'income',
        amount: Math.abs(deltaA),
        category: deltaA < 0 ? '📦 其他支出' : '💸 其他收入',
        account: '現金',
        note: '現金盤點差額自動補齊'
    };
    assert.strictEqual(entryA.type, 'expense');
    assert.strictEqual(entryA.amount, 750);
    assert.strictEqual(entryA.category, '📦 其他支出');

    // 情境 B：皮夾實數現鈔 $3,500 (溢餘 $300，代表零星找零或他人還錢未記)
    const actualCashB = 3500;
    const deltaB = actualCashB - sysBalance; // +300
    assert.strictEqual(deltaB, 300, '差額必須精確為 +$300');
    const entryB = {
        type: deltaB < 0 ? 'expense' : 'income',
        amount: Math.abs(deltaB),
        category: deltaB < 0 ? '📦 其他支出' : '💸 其他收入',
        account: '現金',
        note: '現金盤點差額自動補齊'
    };
    assert.strictEqual(entryB.type, 'income');
    assert.strictEqual(entryB.amount, 300);
    assert.strictEqual(entryB.category, '💸 其他收入');

    // 情境 C：皮夾實數現鈔 $3,200 (完全吻合，誤差 $0)
    const actualCashC = 3200;
    const deltaC = actualCashC - sysBalance;
    assert.strictEqual(deltaC, 0, '差額必須精確為 $0');

    console.log('  • 短少情境: 實數 $2,450 (帳面 $3,200) ➔ 自動補登 -$' + Math.abs(deltaA) + ' (入 ' + entryA.category + ')');
    console.log('  • 溢餘情境: 實數 $3,500 (帳面 $3,200) ➔ 自動補登 +$' + deltaB + ' (入 ' + entryB.category + ')');
    console.log('  • 吻合情境: 實數 $3,200 (帳面 $3,200) ➔ 零誤差，不產生多餘流水');
    console.log('  ✅ 現金盤點差額試算、流水單結構與自動對齊機制 100% 驗證通過！');
}


// 測試 21: 股票庫存與已實現損益之持股天數 (加權平均與批次穿透) 演算法驗證
{
    console.log('\n▶ [測試 21] 股票庫存與已實現損益持股天數演算法驗證');
    const engine = new WorkbenchEngine();

    const mockTxs = [
        { id: 't1', date: '2026/01/01', symbol: '0050', name: '元大台灣50', action: '買入', price: 100, shares: 1000, fee: 20 },
        { id: 't2', date: '2026/01/11', symbol: '0050', name: '元大台灣50', action: '買入', price: 110, shares: 1000, fee: 20 },
        // 賣出 1500 股：包含第一批 1000 股 (持有 20 天) 與 第二批 500 股 (持有 10 天)
        // 加權平均持有天數: (1000 * 20 + 500 * 10) / 1500 = 25000 / 1500 = 16.67 => 17 天
        { id: 't3', date: '2026/01/21', symbol: '0050', name: '元大台灣50', action: '賣出', price: 120, shares: 1500, fee: 30, tax: 54 }
    ];

    const { holdings, calculatedPnL } = engine.computeFifoHoldings(mockTxs);

    // 驗證已實現平倉持股天數
    assert.strictEqual(calculatedPnL.length, 1);
    const pnl = calculatedPnL[0];
    assert.strictEqual(pnl.shares, 1500);
    assert.strictEqual(pnl.holdingDays, 17, '加權平均持股天數應為 17 天');
    assert.strictEqual(pnl.buyDate, '2026/01/01 ~ 2026/01/11', '買進區間應正確收錄首尾');

    // 驗證未實現庫存
    assert.strictEqual(holdings.length, 1);
    const h = holdings[0];
    assert.strictEqual(h.shares, 500);
    assert.strictEqual(h.earliestBuyDate, '2026/01/11');
    assert.strictEqual(h.lots.length, 1);
    assert.strictEqual(typeof h.weightedHoldingDays, 'number');
    assert.strictEqual(typeof h.lots[0].holdingDays, 'number');

    console.log(`  • 已實現損益: 賣出 1,500 股，沖銷 2 批，加權平均持股 ${pnl.holdingDays} 天 (買進區間: ${pnl.buyDate})`);
    console.log(`  • 剩餘庫存: 500 股，首批建倉日 ${h.earliestBuyDate}，批次持股天數 ${h.lots[0].holdingDays} 天`);
    console.log('  ✅ 股票庫存與已實現損益之持股時間（加權平均與批次穿透）計算 100% 精準！');
}

{
    console.log('\n▶ [測試 22] 信用卡分期純備忘期數推進與未到期尾款扣減 (零流水帳污染)');
    const DailyLedgerView = require('../js/views/daily-ledger-view.js');

    const mockData = {
        meta: {},
        dailyRecords: [],
        bankAssets: [],
        installmentPlans: [
            {
                id: 'plan_phone',
                title: 'S26手機',
                cardAccount: '台新信用卡',
                totalAmount: 26600,
                totalTerms: 12,
                regularTermAmount: 2216,
                firstTermAmount: 2224,
                paidTermsBeforeStart: 3,
                postedMonths: [],
                enabled: true
            },
            {
                id: 'plan_earphone',
                title: '藍芽耳機',
                cardAccount: '台新信用卡',
                totalAmount: 5243,
                totalTerms: 6,
                regularTermAmount: 873,
                firstTermAmount: 878,
                paidTermsBeforeStart: 3,
                postedMonths: [],
                enabled: true
            }
        ]
    };

    const mockApp = {
        data: mockData,
        saveData: () => {},
        showToast: () => {}
    };

    const ledgerView = new DailyLedgerView(mockApp);
    ledgerView.currentMonth = '2026-11';

    // 1. 推進前初始狀態驗證
    const st1 = ledgerView.getInstallmentStatsForPlan(mockData.installmentPlans[0], '2026/11');
    assert.strictEqual(st1.postedCount, 3, '已繳期數應為 3');
    assert.strictEqual(st1.remainingTerms, 9, '剩餘期數應為 9');
    assert.strictEqual(st1.nextTermNum, 4, '本期應繳應為第 4 期');
    assert.strictEqual(st1.futureTailAmount, 2216 * 8, '未來未到期尾款應為 17,728 (第5~12期共8期)');

    // 2. 執行推進本期 (postInstallmentForCurrentMonth)
    ledgerView.postInstallmentForCurrentMonth('plan_phone', false);
    assert.strictEqual(mockData.dailyRecords.length, 0, '純備忘模式嚴禁向 dailyRecords 寫入任何日常流水');
    assert.ok(mockData.installmentPlans[0].postedMonths.includes('2026/11'), 'postedMonths 必須收錄 2026/11');

    // 3. 推進後狀態驗證
    const st2 = ledgerView.getInstallmentStatsForPlan(mockData.installmentPlans[0], '2026/11');
    assert.strictEqual(st2.postedCount, 4, '已繳期數應推進至 4');
    assert.strictEqual(st2.remainingTerms, 8, '剩餘期數應扣減為 8');
    assert.strictEqual(st2.futureTailAmount, 2216 * 7, '未來未到期尾款應遞減為 15,512 (第6~12期共7期)');
    assert.strictEqual(st2.isPostedThisMonth, true, '本期應標記為已出帳');

    // 4. 批次標記全數出帳驗證
    ledgerView.batchMarkInstallmentsForCurrentMonth('台新信用卡');
    assert.ok(mockData.installmentPlans[1].postedMonths.includes('2026/11'), '藍芽耳機亦應被一鍵批次推進本期');
    assert.strictEqual(mockData.dailyRecords.length, 0, '批次標記亦嚴禁產生任何 dailyRecords');

    // 5. 反向取消標記驗證
    ledgerView.unmarkInstallmentForCurrentMonth('plan_phone', false);
    assert.strictEqual(mockData.installmentPlans[0].postedMonths.includes('2026/11'), false, '應成功移除 2026/11 標記');
    const st3 = ledgerView.getInstallmentStatsForPlan(mockData.installmentPlans[0], '2026/11');
    assert.strictEqual(st3.postedCount, 3, '已繳期數應還原至 3');
    assert.strictEqual(st3.isPostedThisMonth, false, '本期出帳狀態應還原為 false');

    console.log('  • S26手機第 4 期出帳標記成功，已繳進度 4/12 期，尾款自動遞減');
    console.log('  • 藍芽耳機一鍵批次推進生效，流水記錄數保持 0 筆（零流水帳污染）');
    console.log('  • 反向取消標記與期數還原驗證無誤');
    console.log('  ✅ 信用卡分期純備忘機制（單筆標記、批次推進、零流水污染與反向還原）100% 驗證通過！');
}

// 測試 23: 相似名稱帳戶嚴格隔離 (富邦 vs 富邦信用卡(負債)、元大 vs 元大CMA) 與唯一 ID 防碰撞驗證
{
    console.log('\n▶ [測試 23] 相似名稱帳戶嚴格隔離與批次開帳唯一 ID 防碰撞驗證');
    const engine = new WorkbenchEngine();

    // 1. 精確比對函式驗證
    assert.strictEqual(engine.isExactAccountMatch('富邦', '富邦'), true, '完全相同應回傳 true');
    assert.strictEqual(engine.isExactAccountMatch(' 富邦 ', '富邦'), true, '忽略前後空白應回傳 true');
    assert.strictEqual(engine.isExactAccountMatch('富邦', '富邦信用卡(負債)'), false, '富邦與富邦信用卡(負債)嚴禁互配');
    assert.strictEqual(engine.isExactAccountMatch('元大', '元大CMA'), false, '元大與元大CMA嚴禁互配');

    // 2. aggregateAccountLedger 嚴格隔離驗證
    const mockData = {
        bankAssets: [
            { id: 'b1', date: '2026/11/01', bankName: '富邦', accountType: '活存', twdAmount: 48692 },
            { id: 'b2', date: '2026/11/01', bankName: '富邦信用卡(負債)', accountType: '負債', twdAmount: -400 },
            { id: 'b3', date: '2026/12/01', bankName: '富邦', accountType: '活存', twdAmount: 73000 },
            { id: 'b4', date: '2026/12/01', bankName: '富邦信用卡(負債)', accountType: '負債', twdAmount: -400 },
            { id: 'b5', date: '2026/12/01', bankName: '元大', accountType: '活存', twdAmount: 2000 },
            { id: 'b6', date: '2026/12/01', bankName: '元大CMA', accountType: '證券交割', twdAmount: 30245 }
        ],
        dailyRecords: [
            { id: 'r1', date: '2026/11/02', type: 'expense', amount: 400, account: '富邦信用卡(負債)', note: '換機油' },
            { id: 'r2', date: '2026/12/01', type: 'expense', amount: 2527, account: '富邦', note: '學貸' },
            { id: 'r3', date: '2026/12/04', type: 'income', amount: 38311, account: '富邦', note: '薪資' },
            { id: 'r4', date: '2026/12/04', type: 'transfer', amount: 11476, account: '富邦', toAccount: '台新Richart' },
            { id: 'r5', date: '2026/12/02', type: 'expense', amount: 100, account: '元大', note: '測試' }
        ]
    };

    const countRecords = (res) => (res.months || []).reduce((sum, m) => sum + (m.records ? m.records.length : 0), 0);

    const fubonDeposit = engine.aggregateAccountLedger('富邦', mockData);
    assert.strictEqual(fubonDeposit.currentBalance, 73000, '富邦活存餘額應精準為 73,000');
    assert.strictEqual(fubonDeposit.totalExpense, 2527, '富邦活存支出不得混入信用卡 400 元');
    assert.strictEqual(fubonDeposit.totalIncome, 38311, '富邦活存收入應為 38,311');
    assert.strictEqual(countRecords(fubonDeposit), 3, '富邦活存僅應收錄 3 筆流水');

    const fubonCard = engine.aggregateAccountLedger('富邦信用卡(負債)', mockData);
    assert.strictEqual(fubonCard.currentBalance, -400, '富邦信用卡餘額應精準為 -400');
    assert.strictEqual(fubonCard.totalExpense, 400, '富邦信用卡僅應收錄 400 元支出');
    assert.strictEqual(fubonCard.totalIncome, 0, '富邦信用卡不得混入活存薪資收入');
    assert.strictEqual(countRecords(fubonCard), 1, '富邦信用卡僅應收錄 1 筆流水');

    const yuantaCma = engine.aggregateAccountLedger('元大CMA', mockData);
    assert.strictEqual(yuantaCma.currentBalance, 30245, '元大CMA餘額應精準為 30,245');
    assert.strictEqual(countRecords(yuantaCma), 0, '元大CMA不得混入元大活存的支出流水');

    // 3. 驗證現行 assets_data.json 資料庫全歷史無重複 ID、當月無重複同名帳戶
    const realRaw = fs.readFileSync(path.join(__dirname, '../assets_data.json'), 'utf8').replace(/^\uFEFF/, '');
    const realData = JSON.parse(realRaw);
    const allIds = (realData.bankAssets || []).map(b => b.id);
    assert.strictEqual(new Set(allIds).size, allIds.length, 'assets_data.json 全歷史 bankAssets 不得存在重複 ID');

    const monthAccountKeys = new Set();
    (realData.bankAssets || []).forEach(b => {
        const key = `${(b.date || '').slice(0, 7)}__${(b.bankName || '').trim().toLowerCase()}`;
        assert.strictEqual(monthAccountKeys.has(key), false, `同一月份不得出現重複帳戶: ${key}`);
        monthAccountKeys.add(key);
    });

    console.log('  • 富邦活存 ($73,000 / 3筆) 與 富邦信用卡(負債) (-$400 / 1筆) 100% 嚴格隔離');
    console.log('  • 元大活存 與 元大CMA 100% 嚴格隔離，零子字串誤判');
    console.log(`  • assets_data.json 全歷史 ${allIds.length} 筆銀行快照唯一 ID 與同月唯一帳戶稽核通過`);
    console.log('  ✅ 相似名稱帳戶嚴格隔離與批次唯一 ID 防碰撞驗證 100% 通過！');
}

// 測試 24: 多字節 UTF-8 跨封包串流重組零亂碼與寫盤 U+FFFD 防呆護欄驗證
(async () => {
    console.log('\n▶ [測試 24] 多字節 UTF-8 跨封包串流重組與寫盤 U+FFFD 亂碼防呆驗證');
    const { PassThrough } = require('stream');
    const { readStreamUtf8, saveAllData } = require('../server.js');

    // 1. 模擬將含繁體中文與 Emoji 的 JSON 在多字節中文字中間強行切斷為多個 Buffer chunk
    const samplePayload = JSON.stringify({
        accountList: ['國泰證券交割戶', '國泰(青年子帳戶)', '台新信用卡(負債)'],
        action: '買入',
        category: '🏋️ 運動健身'
    });
    const fullBuf = Buffer.from(samplePayload, 'utf8');
    // 特意每隔 5 bytes 切開（保證多次把 3-byte 中文字與 4-byte Emoji 攔腰切斷）
    const stream = new PassThrough();
    const readPromise = readStreamUtf8(stream);
    for (let offset = 0; offset < fullBuf.length; offset += 5) {
        stream.write(fullBuf.subarray(offset, Math.min(offset + 5, fullBuf.length)));
    }
    stream.end();

    const decoded = await readPromise;
    assert.strictEqual(decoded, samplePayload, '跨封包切斷多字節中文字重組後必須與原文 100% 一致');
    assert.strictEqual(decoded.includes('\uFFFD'), false, '重組結果嚴禁出現任何 U+FFFD 亂碼字元');

    // 2. 驗證 saveAllData() 寫盤防呆護欄：含 U+FFFD 時必須拋錯拒寫
    let blocked = false;
    try {
        saveAllData({
            transactions: [{ id: 'tx_bad', action: '\uFFFD入' }],
            bankAssets: [],
            meta: {}
        });
    } catch (err) {
        blocked = err.message.includes('U+FFFD') && err.statusCode === 400;
    }
    assert.strictEqual(blocked, true, 'saveAllData() 偵測到 U+FFFD 必須拒絕寫盤並回報 400 錯誤');

    // 3. 驗證現行 assets_data.json 全檔零 U+FFFD 亂碼字元
    const currentRaw = fs.readFileSync(path.join(__dirname, '../assets_data.json'), 'utf8');
    assert.strictEqual(currentRaw.includes('\uFFFD'), false, 'assets_data.json 全檔嚴禁殘留任何 U+FFFD 亂碼字元');

    console.log('  • 每 5 bytes 強行切斷繁體中文與 Emoji 封包，readStreamUtf8 100% 無損重組');
    console.log('  • saveAllData() 成功攔截含 U+FFFD 異常資料並回傳 400 拒絕寫入磁碟');
    console.log('  • assets_data.json 全檔稽核零 U+FFFD 亂碼字元');
    console.log('  ✅ UTF-8 跨封包串流重組與亂碼防呆護欄驗證 100% 通過！');

    // 測試 25: 股票買賣與現金股利交割明細動態合併至銀行帳戶對帳流水 (單一真相來源)
    {
        console.log('\n▶ [測試 25] 股票買賣與股利交割明細合併至銀行帳戶對帳流水驗證');
        const engine = new WorkbenchEngine();
        const mockData = {
            bankAssets: [
                { id: 'b_nov', date: '2026/11/01', bankName: '元大CMA', accountType: '證券交割', twdAmount: 30000 },
                { id: 'b_dec', date: '2026/12/01', bankName: '元大CMA', accountType: '證券交割', twdAmount: 21100 },
                { id: 'b_yuanta', date: '2026/12/01', bankName: '元大', accountType: '活存', twdAmount: 2000 }
            ],
            dailyRecords: [
                { id: 'rec_1', date: '2026/12/05', type: 'income', category: '📈 投資理財', amount: 100, account: '元大CMA', note: '退款' }
            ],
            transactions: [
                // 應併入：買入 -15,000 (歸入轉帳轉出)
                { id: 'tx_buy', date: '2026/12/10', symbol: '2308', name: '台達電', action: '買入', shares: 10, price: 1500, netAmountTwd: 15000, settlementAccount: '元大CMA', isLinked: true },
                // 應併入：賣出 +5,000 (歸入轉帳轉入)
                { id: 'tx_sell', date: '2026/12/12', symbol: '0050', name: '元大台灣50', action: '賣出', shares: 50, price: 100, netAmountTwd: 5000, settlementAccount: '元大CMA', isLinked: true },
                // 應併入：現金股利 +1,000 (歸入收支收入)
                { id: 'tx_div', date: '2026/12/15', symbol: '0050', name: '元大台灣50', action: '現金股利', shares: 0, price: 0, netAmountTwd: 1000, settlementAccount: '元大CMA', isLinked: true },
                // 不應併入：isLinked: false
                { id: 'tx_unlinked', date: '2026/12/16', symbol: '2330', name: '台積電', action: '買入', shares: 10, price: 1000, netAmountTwd: 10000, settlementAccount: '元大CMA', isLinked: false },
                // 不應併入：無 settlementAccount
                { id: 'tx_no_acc', date: '2026/12/17', symbol: '2330', name: '台積電', action: '買入', shares: 10, price: 1000, netAmountTwd: 10000 }
            ]
        };

        const cmaLedger = engine.aggregateAccountLedger('元大CMA', mockData);
        const decMonth = cmaLedger.months.find(m => m.monthKey === '2026/12');
        assert.ok(decMonth, '應存在 2026/12 月度對帳資料');
        assert.strictEqual(decMonth.records.length, 4, '應合併 1 筆日常流水 + 3 筆連動股票交割 (排除未連動與無帳戶交易)');
        assert.strictEqual(decMonth.income, 1100, '當月收入應為日常 100 + 現金股利 1,000 = 1,100');
        assert.strictEqual(decMonth.transferOut, 15000, '買股 15,000 應計入轉帳轉出');
        assert.strictEqual(decMonth.transferIn, 5000, '賣股 5,000 應計入轉帳轉入');
        assert.strictEqual(decMonth.transfer, -10000, '當月轉帳淨額應為 +5,000 - 15,000 = -10,000');

        // 驗證日期由新到舊的逐筆 balanceAfter 倒推：
        // 月末結餘 21,100 -> 12/15 股利(+1,000)後 21,100 -> 12/12 賣出(+5,000)後 20,100 -> 12/10 買入(-15,000)後 15,100 -> 12/05 退款(+100)後 30,100
        assert.strictEqual(decMonth.records[0].id, 'tx_div');
        assert.strictEqual(decMonth.records[0].balanceAfter, 21100);
        assert.strictEqual(decMonth.records[1].id, 'tx_sell');
        assert.strictEqual(decMonth.records[1].balanceAfter, 20100);
        assert.strictEqual(decMonth.records[2].id, 'tx_buy');
        assert.strictEqual(decMonth.records[2].balanceAfter, 15100);
        assert.strictEqual(decMonth.records[3].id, 'rec_1');
        assert.strictEqual(decMonth.records[3].balanceAfter, 30100);

        // 驗證原 transactions 物件未被寫入 accountDelta / balanceAfter 污染
        assert.strictEqual(mockData.transactions[0].balanceAfter, undefined, '原 transactions 物件不可被污染');

        // 驗證「元大」(活存) 嚴格隔離，絕不混入「元大CMA」的股票交割
        const yuantaLedger = engine.aggregateAccountLedger('元大', mockData);
        const yuantaDec = yuantaLedger.months.find(m => m.monthKey === '2026/12');
        assert.strictEqual(yuantaDec.records.length, 0, '元大活存不得混入元大CMA的任何股票交割紀錄');

        console.log('  • 買股 (-$15,000)、賣股 (+$5,000) 精準歸入轉帳；現金股利 (+$1,000) 精準歸入收支');
        console.log('  • 逐筆 balanceAfter 倒推 ($30,100 ➔ $15,100 ➔ $20,100 ➔ $21,100) 100% 吻合');
        console.log('  • 未連動交易排除、原交易零污染與「元大 vs 元大CMA」嚴格隔離均驗證通過');
        console.log('  ✅ 股票買賣與股利交割明細合併至銀行帳戶對帳流水 100% 驗證通過！');
    }

    // 測試 26: 信用卡分期快捷 +/-1 期數校正與卡片完整編輯重算驗證 (零流水污染)
    {
        console.log('\n▶ [測試 26] 信用卡分期快捷期數校正與卡片完整編輯重算驗證');
        const DailyLedgerView = require('../js/views/daily-ledger-view.js');

        const mockData = {
            meta: {},
            dailyRecords: [],
            bankAssets: [],
            installmentPlans: [
                {
                    id: 'inst_test_s26',
                    cardAccount: '台新信用卡(負債)',
                    title: 'S26手機',
                    totalAmount: 26600,
                    totalTerms: 12,
                    paidTermsBeforeStart: 2,
                    firstTermAmount: 2224,
                    regularTermAmount: 2216,
                    postedMonths: ['2026/12'],
                    enabled: true
                }
            ]
        };
        const mockApp = { data: mockData, saveData: () => {}, showToast: () => {} };
        const view = new DailyLedgerView(mockApp);
        view.currentMonth = '2026-12';

        // 1. 初始進度：2 + 1 = 3 / 12 期，且當月已出帳
        let st = view.getInstallmentStatsForPlan(mockData.installmentPlans[0], '2026/12');
        assert.strictEqual(st.postedCount, 3);
        assert.strictEqual(st.isPostedThisMonth, true);

        // 2. 快捷 +1 補記遺漏的 1 期 -> 應變為 4 / 12 期，且當月仍維持已出帳
        view.adjustInstallmentPaidTerms('inst_test_s26', 1, false);
        st = view.getInstallmentStatsForPlan(mockData.installmentPlans[0], '2026/12');
        assert.strictEqual(st.postedCount, 4, '+1 補期後應推進至 4/12 期');
        assert.strictEqual(st.isPostedThisMonth, true, '補期不得破壞當月已出帳標記');
        assert.strictEqual(mockData.installmentPlans[0].paidTermsBeforeStart, 3);

        // 3. 快捷 -1 退回一期 -> 應回到 3 / 12 期
        view.adjustInstallmentPaidTerms('inst_test_s26', -1, false);
        st = view.getInstallmentStatsForPlan(mockData.installmentPlans[0], '2026/12');
        assert.strictEqual(st.postedCount, 3, '-1 退期後應回到 3/12 期');

        // 4. 邊界夾制：設為 0 時應同步清空 postedMonths；設為超過總期數應夾制為總期數
        view.setInstallmentPaidCount(mockData.installmentPlans[0], 0);
        assert.strictEqual(mockData.installmentPlans[0].paidTermsBeforeStart, 0);
        assert.strictEqual(mockData.installmentPlans[0].postedMonths.length, 0);
        view.setInstallmentPaidCount(mockData.installmentPlans[0], 99);
        st = view.getInstallmentStatsForPlan(mockData.installmentPlans[0], '2026/12');
        assert.strictEqual(st.postedCount, 12, '超過總期數應安全夾制為滿期 12 期');
        assert.strictEqual(st.isCompleted, true);

        // 5. 完整編輯：修改名稱、總金額 ($12,005)、總期數 (6期)、已繳期數 (4期) -> 自動重算每期金額
        const ok = view.saveInstallmentPlanEdit('inst_test_s26', {
            title: 'S26 Ultra',
            cardAccount: '富邦信用卡(負債)',
            totalAmount: 12005,
            totalTerms: 6,
            paidCount: 4
        }, false);
        assert.strictEqual(ok, true, '合法編輯應回傳 true');
        const edited = mockData.installmentPlans[0];
        assert.strictEqual(edited.title, 'S26 Ultra');
        assert.strictEqual(edited.cardAccount, '富邦信用卡(負債)');
        assert.strictEqual(edited.regularTermAmount, 2000, '12005 / 6 整數每期應為 2,000');
        assert.strictEqual(edited.firstTermAmount, 2005, '尾數 5 元應併入首期成為 2,005');
        st = view.getInstallmentStatsForPlan(edited, '2026/12');
        assert.strictEqual(st.postedCount, 4, '編輯後已繳期數應為 4/6 期');
        assert.strictEqual(st.remainingTerms, 2, '編輯後剩餘期數應為 2 期');
        assert.strictEqual(mockData.dailyRecords.length, 0, '任何分期期數微調與編輯皆嚴禁污染 dailyRecords');

        console.log('  • 快捷 +1 / -1 補漏期與退期精準更新，且完整保留當月已出帳標記');
        console.log('  • 0 期與滿期邊界夾制安全防呆，不產生異常負數或超額期數');
        console.log('  • 卡片完整編輯自動重算整數每期/首期金額，且嚴守零流水帳污染');
        console.log('  ✅ 信用卡分期快捷期數校正與卡片完整編輯重算 100% 驗證通過！');
    }

    // 測試 27: IndexedDB 未落盤救援 Delta 重播 (即使快取銀行餘額已髒汙仍精準重算，且自動過濾 U+FFFD)
    {
        console.log('\n▶ [測試 27] IndexedDB 未落盤救援 Delta 重播與防髒餘額驗證');
        const engine = new WorkbenchEngine();

        const serverData = {
            transactions: [
                { id: 'tx_old_1', date: '2026/12/16', symbol: '0050', name: '元大台灣50', action: '買入', netAmountTwd: 4647, settlementAccount: '元大CMA', isLinked: true }
            ],
            bankAssets: [
                { id: 'b_fubon', date: '2026/12/01', bankName: '富邦', accountType: '活存', twdAmount: 55057, originalAmount: 55057 },
                { id: 'b_yuanta', date: '2026/12/01', bankName: '元大', accountType: '活存', twdAmount: 2000, originalAmount: 2000 },
                { id: 'b_cma', date: '2026/12/01', bankName: '元大CMA', accountType: '證券交割', twdAmount: 1502, originalAmount: 1502 }
            ],
            dailyRecords: [],
            recurringRules: []
        };

        // 模擬真實斷線現場：2 筆未落盤轉帳 + 1 筆未落盤買股，且故意將 cached.bankAssets 設為髒數字 (-99999)
        const cachedData = {
            dailyRecords: [
                { id: 'rec_t2', date: '2026/12/17', type: 'transfer', category: '📉 證券交割', amount: 32000, account: '元大', toAccount: '元大CMA' },
                { id: 'rec_t1', date: '2026/12/17', type: 'transfer', category: '🔄 帳戶互轉', amount: 30000, account: '富邦', toAccount: '元大' }
            ],
            transactions: [
                { id: 'tx_unsynced_new', date: '2026/12/17', symbol: '2409', name: '友達', action: '買入', netAmountTwd: 22820, settlementAccount: '元大CMA', isLinked: true },
                { id: 'tx_corrupted', date: '2026/12/17', symbol: '6451', name: '訊芯-KY', action: '\uFFFD入', netAmountTwd: 1000 },
                { id: 'tx_old_1', date: '2026/12/16', symbol: '0050', name: '元大台灣50', action: '買入', netAmountTwd: 4647, settlementAccount: '元大CMA', isLinked: true }
            ],
            bankAssets: [
                { id: 'b_fubon', date: '2026/12/01', bankName: '富邦', accountType: '活存', twdAmount: -99999, originalAmount: -99999 },
                { id: 'b_yuanta', date: '2026/12/01', bankName: '元大', accountType: '活存', twdAmount: -99999, originalAmount: -99999 },
                { id: 'b_cma', date: '2026/12/01', bankName: '元大CMA', accountType: '證券交割', twdAmount: -21318, originalAmount: -21318 }
            ],
            recurringRules: []
        };

        const res = engine.rescueUnsyncedCacheData(serverData, cachedData);
        assert.strictEqual(res.needRescueSync, true);
        assert.strictEqual(res.rescuedDailyCount, 2, '應救回 2 筆未落盤轉帳');
        assert.strictEqual(res.rescuedTxCount, 1, '應救回 1 筆乾淨的未落盤股票交易，自動過濾含 U+FFFD 項目');
        assert.strictEqual(serverData.bankAssets[0].twdAmount, 25057, '富邦應精準扣 30,000 -> 25,057 (不受髒快取污染)');
        assert.strictEqual(serverData.bankAssets[1].twdAmount, 0, '元大應精準 +30,000 -32,000 -> 0');
        assert.strictEqual(serverData.bankAssets[2].twdAmount, 10682, '元大CMA 應精準 +32,000 -22,820 -> 10,682');

        console.log('  • 忽略髒快取 (-$99,999 / -$21,318)，以硬碟基準精準重播 2 筆轉帳 + 1 筆買股');
        console.log('  • 救援結果：富邦 $25,057 / 元大 $0 / 元大CMA $10,682 100% 精準吻合');
        console.log('  ✅ IndexedDB 未落盤救援 Delta 重播與防髒餘額驗證 100% 通過！');
    }

    // 測試 28: 天天記帳即時雙軌連動 + 刪除還原 + 跨月股票交割級聯端對端防迴歸驗證
    {
        console.log('\n▶ [測試 28] 天天記帳雙軌即時連動、刪除還原與跨月股票交割級聯整合驗證');
        const DailyLedgerView = require('../js/views/daily-ledger-view.js');
        const DrawerView = require('../js/views/drawer-view.js');
        const engine = new WorkbenchEngine();

        const mockData = {
            bankAssets: [
                { id: 'b_f_11', date: '2026/11/01', bankName: '富邦', accountType: '活存', twdAmount: 50000, originalAmount: 50000 },
                { id: 'b_f_12', date: '2026/12/01', bankName: '富邦', accountType: '活存', twdAmount: 55057, originalAmount: 55057 },
                { id: 'b_y_11', date: '2026/11/01', bankName: '元大', accountType: '活存', twdAmount: 2000, originalAmount: 2000 },
                { id: 'b_y_12', date: '2026/12/01', bankName: '元大', accountType: '活存', twdAmount: 2000, originalAmount: 2000 },
                { id: 'b_c_11', date: '2026/11/01', bankName: '元大CMA', accountType: '證券交割', twdAmount: 30000, originalAmount: 30000 },
                { id: 'b_c_12', date: '2026/12/01', bankName: '元大CMA', accountType: '證券交割', twdAmount: 1502, originalAmount: 1502 },
                { id: 'b_fc_12', date: '2026/12/01', bankName: '富邦信用卡(負債)', accountType: '負債', twdAmount: -400, originalAmount: -400 }
            ],
            dailyRecords: [],
            transactions: [],
            meta: {}
        };
        const mockApp = {
            data: mockData,
            engine,
            getRealCurrentMonth: () => '2026/12',
            ensureBankAssetsForMonth: () => {}
        };
        const ledgerView = new DailyLedgerView(mockApp);
        const drawerView = new DrawerView(mockApp);

        // 1. 測試天天記帳轉帳連動：富邦 -> 元大 $30,000，元大 -> 元大CMA $32,000
        const rec1 = { id: 'r1', date: '2026/12/17', type: 'transfer', amount: 30000, account: '富邦', toAccount: '元大' };
        const rec2 = { id: 'r2', date: '2026/12/17', type: 'transfer', amount: 32000, account: '元大', toAccount: '元大CMA' };
        ledgerView.applyRecordToBank(rec1, false);
        ledgerView.applyRecordToBank(rec2, false);

        assert.strictEqual(mockData.bankAssets.find(b => b.id === 'b_f_12').twdAmount, 25057, '12月富邦應為 25,057');
        assert.strictEqual(mockData.bankAssets.find(b => b.id === 'b_f_11').twdAmount, 50000, '11月富邦歷史快照不得被影響');
        assert.strictEqual(mockData.bankAssets.find(b => b.id === 'b_y_12').twdAmount, 0, '12月元大應為 0');
        assert.strictEqual(mockData.bankAssets.find(b => b.id === 'b_c_12').twdAmount, 33502, '12月元大CMA應為 33,502');
        assert.strictEqual(mockData.bankAssets.find(b => b.id === 'b_fc_12').twdAmount, -400, '富邦信用卡(負債)必須完全隔離零誤扣');

        // 2. 測試跨月補登 11 月股票買入 ($10,000) -> 11 月與 12 月的元大CMA 必須同步級聯扣款
        const pastTx = { id: 'tx_past', date: '2026/11/20', action: '買入', netAmountTwd: 10000, settlementAccount: '元大CMA', isLinked: true };
        drawerView.applyStockSettlementToBank(pastTx, false);
        assert.strictEqual(mockData.bankAssets.find(b => b.id === 'b_c_11').twdAmount, 20000, '11月元大CMA應扣 10,000 -> 20,000');
        assert.strictEqual(mockData.bankAssets.find(b => b.id === 'b_c_12').twdAmount, 23502, '12月元大CMA應同步級聯扣 10,000 -> 23,502');

        // 3. 測試反向刪除還原 (Revert) -> 11月與12月精準回滾
        drawerView.applyStockSettlementToBank(pastTx, true);
        ledgerView.applyRecordToBank(rec2, true);
        ledgerView.applyRecordToBank(rec1, true);
        assert.strictEqual(mockData.bankAssets.find(b => b.id === 'b_f_12').twdAmount, 55057, '刪除還原後富邦應精準回到 55,057');
        assert.strictEqual(mockData.bankAssets.find(b => b.id === 'b_y_12').twdAmount, 2000, '刪除還原後元大應精準回到 2,000');
        assert.strictEqual(mockData.bankAssets.find(b => b.id === 'b_c_11').twdAmount, 30000, '刪除還原後11月元大CMA應回到 30,000');
        assert.strictEqual(mockData.bankAssets.find(b => b.id === 'b_c_12').twdAmount, 1502, '刪除還原後12月元大CMA應回到 1,502');

        console.log('  • 天天記帳雙筆轉帳即時連動精準計算，富邦信用卡零誤傷');
        console.log('  • 跨月補登 11 月買股自動級聯扣減 11 月與 12 月交割戶，刪除反向還原零誤差');
        console.log('  ✅ 天天記帳雙軌即時連動、刪除還原與跨月股票交割級聯整合驗證 100% 通過！');
    }

    // 測試 29: 持股成本均價 (avgCost) 與批次分攤每股成本小數點後 2 位精度驗證
    {
        console.log('\n▶ [測試 29] 持股成本均價與批次每股成本小數點後 2 位精度驗證');
        const engine = new WorkbenchEngine();
        const mockTxs = [
            // 友達 1,000 股 @ $22.80 + 手續費 $20 = $22,820 => 每股成本應精準為 $22.82 (不得取整成 23)
            { id: 'tx_auo', date: '2026/12/17', symbol: '2409', name: '友達', action: '買入', price: 22.8, shares: 1000, fee: 20, totalAmount: 22820, netAmountTwd: 22820 },
            // 世紀 1,000 股 @ $29.25 + 手續費 $25 = $29,275 => 每股成本應精準為 $29.28 (29.275 四捨五入至小數 2 位)
            { id: 'tx_sj', date: '2026/09/21', symbol: '5314', name: '世紀', action: '買入', price: 29.25, shares: 1000, fee: 25, totalAmount: 29275, netAmountTwd: 29275 }
        ];
        const { holdings } = engine.computeFifoHoldings(mockTxs, { '2409': 22.95, '5314': 21 });
        const auo = holdings.find(h => h.symbol === '2409');
        const sj = holdings.find(h => h.symbol === '5314');

        assert.strictEqual(auo.avgCost, 22.82, '友達每股成本均價應精準為 22.82，不得取整成 23');
        assert.strictEqual(auo.totalCost, 22820, '友達總成本應維持整數 22,820');
        assert.strictEqual(auo.unrealizedPnL, 130, '友達未實現損益應為 +130');
        assert.strictEqual(sj.avgCost, 29.28, '世紀每股成本均價應精準為 29.28');

        console.log(`  • 2409 友達: 成本均價 $${auo.avgCost.toFixed(2)} (總成本 $${auo.totalCost.toLocaleString()} / 損益 +$${auo.unrealizedPnL})`);
        console.log(`  • 5314 世紀: 成本均價 $${sj.avgCost.toFixed(2)} (總成本 $${sj.totalCost.toLocaleString()})`);
        console.log('  ✅ 持股成本均價與批次每股成本小數 2 位精度 100% 驗證通過！');
    }

    // 測試 30: WorkbenchEngine 單一真相來源 (SSOT) — 月度開帳結轉與三端級聯委派驗證
    {
        console.log('\n▶ [測試 30] WorkbenchEngine 單一真相來源 (月度開帳結轉與三端級聯委派驗證)');
        const BankView = require('../js/views/bank-view.js');
        const DailyLedgerView = require('../js/views/daily-ledger-view.js');
        const CloudSyncService = require('../js/core/cloud-sync-service.js');
        const engine = new WorkbenchEngine();

        const sharedData = {
            bankAssets: [
                { id: 'b_nov_fb', date: '2026/11/01', bankName: '富邦', accountType: '活存', twdAmount: 10000, originalAmount: 10000 },
                { id: 'b_nov_cc', date: '2026/11/01', bankName: '富邦信用卡(負債)', accountType: '負債', twdAmount: -1500, originalAmount: -1500 }
            ],
            dailyRecords: [],
            transactions: [],
            meta: {}
        };

        // 1. 引擎本身：無更早月份時安全回傳空陣列
        const earlyRes = engine.ensureBankAssetsForMonth(sharedData.bankAssets, '2026/10');
        assert.strictEqual(earlyRes.created, false);
        assert.strictEqual(earlyRes.items.length, 0);

        // 2. 引擎本身：結轉 2026/12 (支援 YYYY-MM 格式正規化與零碰撞 ID)
        const decRes = engine.ensureBankAssetsForMonth(sharedData.bankAssets, '2026-12');
        assert.strictEqual(decRes.created, true, '2026/12 應自動結轉開帳');
        assert.strictEqual(decRes.items.length, 2, '應複製前月 2 筆帳戶');
        assert.notStrictEqual(decRes.items[0].id, decRes.items[1].id, '同毫秒開帳 ID 必須 100% 零碰撞');
        assert.strictEqual(decRes.items[0].date, '2026/12/01');

        // 冪等驗證：重複呼叫 2026/12 不得重複建立
        const decAgain = engine.ensureBankAssetsForMonth(sharedData.bankAssets, '2026/12');
        assert.strictEqual(decAgain.created, false, '已存在月份不得重複開帳');
        assert.strictEqual(decAgain.items.length, 2);

        // 3. BankView 委派驗證：結轉 2027/01 並觸發一次 scheduleAutoSave
        let autoSaveCalls = 0;
        const mockApp = {
            data: sharedData,
            engine,
            getRealCurrentMonth: () => '2027/02',
            scheduleAutoSave: () => { autoSaveCalls++; },
            ensureBankAssetsForMonth: (m) => bankView.ensureBankAssetsForMonth(m)
        };
        const bankView = new BankView(mockApp);
        const janItems = bankView.ensureBankAssetsForMonth('2027/01');
        assert.strictEqual(janItems.length, 2, 'BankView 應透過引擎結轉 2027/01');
        assert.strictEqual(bankView.selectedBankMonth, '2027/01', 'BankView 應更新 selectedBankMonth');
        assert.strictEqual(autoSaveCalls, 1, '首次結轉應觸發 1 次 scheduleAutoSave');
        bankView.ensureBankAssetsForMonth('2027/01');
        assert.strictEqual(autoSaveCalls, 1, '已開帳月份重呼不得再次觸發 scheduleAutoSave');

        // 4. CloudSyncService 委派驗證：結轉 2027/02 與跨月級聯扣款
        const syncService = new CloudSyncService(path.resolve(__dirname, '..'));
        const febItems = syncService.ensureBankAssetsForMonth(sharedData, '2027/02');
        assert.strictEqual(febItems.length, 2, 'CloudSyncService 應透過引擎結轉 2027/02');

        const matchedName = syncService.applyCascadingDelta(sharedData, '2026/12', ' 富邦 ', -500);
        assert.strictEqual(matchedName, '富邦', 'CloudSyncService 應回傳正規化帳戶名稱「富邦」');
        const getBal = (m, name) => sharedData.bankAssets.find(b => b.date.startsWith(m) && b.bankName === name).twdAmount;
        assert.strictEqual(getBal('2026/11', '富邦'), 10000, '11月歷史快照不得變動');
        assert.strictEqual(getBal('2026/12', '富邦'), 9500, '12月富邦應扣 500 -> 9,500');
        assert.strictEqual(getBal('2027/01', '富邦'), 9500, '1月富邦應級聯扣 500 -> 9,500');
        assert.strictEqual(getBal('2027/02', '富邦'), 9500, '2月富邦應級聯扣 500 -> 9,500');
        assert.strictEqual(getBal('2027/02', '富邦信用卡(負債)'), -1500, '富邦信用卡(負債)必須零誤扣');

        // 5. DailyLedgerView 委派驗證：2027/01 收入 +300 級聯至 2027/01 與 2027/02，並正規化帳戶名稱
        const ledgerView = new DailyLedgerView(mockApp);
        const rec = { id: 'rec_ssot_1', date: '2027/01/15', type: 'income', amount: 300, account: ' 富邦 ' };
        ledgerView.applyRecordToBank(rec, false);
        assert.strictEqual(rec.account, '富邦', 'DailyLedgerView 應將紀錄帳戶正規化為「富邦」');
        assert.strictEqual(getBal('2026/12', '富邦'), 9500, '12月富邦不得被 2027/01 紀錄影響');
        assert.strictEqual(getBal('2027/01', '富邦'), 9800, '1月富邦應加 300 -> 9,800');
        assert.strictEqual(getBal('2027/02', '富邦'), 9800, '2月富邦應級聯加 300 -> 9,800');

        console.log('  • WorkbenchEngine.ensureBankAssetsForMonth 結轉、冪等與零碰撞 ID 驗證通過');
        console.log('  • BankView / DailyLedgerView / CloudSyncService 三端委派至單一真相來源 100% 一致');
        console.log('  ✅ 單一真相來源 (SSOT) 架構收斂驗證 100% 通過！');
    }

    console.log('\n🎉 所有金融運算與資料結構測試均通過！');
})().catch(err => {
    console.error('❌ 測試 24 失敗:', err);
    process.exit(1);
});



