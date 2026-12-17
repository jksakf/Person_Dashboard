/**
 * 個人資產一體化工作台 - 金融運算核心引擎 (WorkbenchEngine)
 * 職責：FIFO 先進先出持倉成本演算、手續費/證交稅試算、超賣檢核、跨幣別匯率折算
 * 編碼：UTF-8 with BOM
 */

class WorkbenchEngine {
    constructor(config = {}) {
        this.stockFeeRate = config.stockFeeRate !== undefined ? config.stockFeeRate : 0.001425;
        this.stockTaxRate = config.stockTaxRate !== undefined ? config.stockTaxRate : 0.003;
        this.minFee = config.minFee !== undefined ? config.minFee : 20; // 手續費低消 20 元
    }

    /**
     * 試算股票交易手續費與交割稅費
     * @param {Object} params
     * @returns {Object} 試算結果
     */
    calculateTradeEstimate(params = {}) {
        const action = params.action;
        const price = params.price;
        const shares = params.shares;
        const currency = params.currency || 'TWD';
        const exchangeRate = params.exchangeRate || 1.0;
        const customFee = params.customFee !== undefined ? params.customFee : null;
        const customTax = params.customTax !== undefined ? params.customTax : null;

        const p = parseFloat(price) || 0;
        const s = parseInt(shares, 10) || 0;
        const rate = parseFloat(exchangeRate) || 1.0;
        const grossAmount = Math.round(p * s);

        // 手續費計算：若有手動自訂手續費則優先使用
        let fee = 0;
        if (customFee !== null && customFee !== undefined && customFee !== '') {
            fee = parseFloat(customFee) || 0;
        } else if (grossAmount > 0) {
            fee = Math.max(this.minFee, Math.floor(grossAmount * this.stockFeeRate));
        }

        // 證交稅計算：僅賣出時課徵
        let tax = 0;
        if (action === '賣出') {
            if (customTax !== null && customTax !== undefined && customTax !== '') {
                tax = parseFloat(customTax) || 0;
            } else if (grossAmount > 0) {
                tax = Math.floor(grossAmount * this.stockTaxRate);
            }
        }

        // 原幣交割總額
        let netAmountOriginal = 0;
        if (action === '買入') {
            netAmountOriginal = grossAmount + fee;
        } else if (action === '賣出') {
            netAmountOriginal = grossAmount - fee - tax;
        }

        // 折合台幣交割額
        const netAmountTwd = Math.round(netAmountOriginal * rate);

        return {
            grossAmount,
            fee,
            tax,
            netAmountOriginal,
            netAmountTwd
        };
    }

    /**
     * 核心 FIFO 先進先出持倉與損益結算
     * @param {Array} transactions 歷史交易流水帳陣列
     * @returns {Object} { holdings, fifoQueues, oversoldErrors, calculatedPnL }
     */
    computeFifoHoldings(transactions = [], priceMap = {}) {
        // 依日期與流水排序 (舊 -> 新)
        const sortedTx = [...transactions].sort((a, b) => {
            const dateA = (a.date || '').replace(/[\/\-]/g, '');
            const dateB = (b.date || '').replace(/[\/\-]/g, '');
            if (dateA !== dateB) return dateA.localeCompare(dateB);
            return (a.id || '').localeCompare(b.id || '');
        });

        // 依股票代號分組維護隊列
        const symbolGroups = {};
        const oversoldErrors = [];
        const calculatedPnL = [];

        for (const tx of sortedTx) {
            const symbol = (tx.symbol || '').trim();
            if (!symbol) continue;

            if (!symbolGroups[symbol]) {
                symbolGroups[symbol] = {
                    symbol: symbol,
                    name: tx.name || '',
                    lots: [], // 隊列：{ date, shares, price, costPerShare, originalShares, fee }
                    lastPrice: tx.price || 0
                };
            }

            const group = symbolGroups[symbol];
            group.lastPrice = tx.price || group.lastPrice;
            if (tx.name && !group.name) group.name = tx.name;

            const shares = parseInt(tx.shares, 10) || 0;
            const price = parseFloat(tx.price) || 0;
            const fee = parseFloat(tx.fee) || 0;
            const fxRate = parseFloat(tx.exchangeRate) || 1.0;
            const currency = tx.currency || 'TWD';

            if (tx.action === '買入') {
                if (shares <= 0) continue;
                // 買進計入成本 (優先採用使用者手動自訂之實際交割金額，若無則依單價*股數+手續費試算)
                const totalCostOriginal = parseFloat(tx.totalAmount) || ((shares * price) + fee);
                const costPerShareOriginal = totalCostOriginal / shares;
                const totalCostTwd = parseFloat(tx.netAmountTwd) || Math.round(totalCostOriginal * fxRate);
                const costPerShareTwd = totalCostTwd / shares;

                group.lots.push({
                    date: tx.date || '',
                    shares: shares,
                    price: price,
                    currency: currency,
                    exchangeRate: fxRate,
                    costPerShare: costPerShareOriginal,
                    costPerShareTwd: costPerShareTwd,
                    originalShares: shares,
                    fee: fee,
                    totalCostOriginal: totalCostOriginal,
                    remainingCostOriginal: totalCostOriginal,
                    totalCostTwd: totalCostTwd,
                    remainingCostTwd: totalCostTwd
                });
            } else if (tx.action === '賣出') {
                if (shares <= 0) continue;
                let remainingToSell = shares;
                let costOfSoldSharesOriginal = 0;
                let costOfSoldSharesTwd = 0;
                const sellTax = parseFloat(tx.tax) || 0;
                const sellFee = parseFloat(tx.fee) || 0;
                // 賣出收入 (優先採用使用者手動自訂之實際交割金額，若無則依單價*股數-手續費-證交稅試算)
                const sellRevenueOriginal = parseFloat(tx.totalAmount) || ((shares * price) - sellFee - sellTax);
                const sellRevenueTwd = parseFloat(tx.netAmountTwd) || Math.round(sellRevenueOriginal * fxRate);
                const matchedLotsInfo = [];

                while (remainingToSell > 0 && group.lots.length > 0) {
                    const currentLot = group.lots[0];
                    const sharesFromThisLot = Math.min(currentLot.shares, remainingToSell);

                    // 計算該批次持有天數 (平倉賣出日 - 買進日)
                    const buyDateStr = currentLot.date || tx.date;
                    const sellDateStr = tx.date;
                    const bTime = new Date(buyDateStr.replace(/-/g, '/')).getTime();
                    const sTime = new Date(sellDateStr.replace(/-/g, '/')).getTime();
                    const lotHoldingDays = isNaN(bTime) || isNaN(sTime) ? 0 : Math.max(0, Math.floor((sTime - bTime) / 86400000));

                    matchedLotsInfo.push({
                        date: buyDateStr,
                        shares: sharesFromThisLot,
                        holdingDays: lotHoldingDays
                    });

                    let lotCostOriginal = 0;
                    let lotCostTwd = 0;

                    if (sharesFromThisLot >= currentLot.shares) {
                        // 1. 全數清空此 lot：完全繼承剩餘全部成本，徹底杜絕浮點數除法殘留誤差
                        lotCostOriginal = currentLot.remainingCostOriginal != null ? currentLot.remainingCostOriginal : (sharesFromThisLot * currentLot.costPerShare);
                        lotCostTwd = currentLot.remainingCostTwd != null ? currentLot.remainingCostTwd : Math.round(sharesFromThisLot * currentLot.costPerShareTwd);

                        currentLot.shares = 0;
                        currentLot.remainingCostOriginal = 0;
                        currentLot.remainingCostTwd = 0;
                        group.lots.shift(); // 移出隊列
                    } else {
                        // 2. 部分賣出此 lot：依券商對帳單標準分攤 (未滿 1 元手續費無條件捨去，由後續末筆繼承)
                        const partialRawOriginal = Math.round(sharesFromThisLot * currentLot.price * 100) / 100;
                        const partialFeeOriginal = currentLot.originalShares > 0
                            ? Math.floor((currentLot.fee || 0) * (sharesFromThisLot / currentLot.originalShares) * 100) / 100
                            : 0;
                        lotCostOriginal = Math.round((partialRawOriginal + partialFeeOriginal) * 100) / 100;

                        const partialRawTwd = sharesFromThisLot * currentLot.price * (currentLot.exchangeRate || 1.0);
                        const partialFeeTwd = currentLot.originalShares > 0
                            ? Math.floor((currentLot.fee || 0) * (sharesFromThisLot / currentLot.originalShares) * (currentLot.exchangeRate || 1.0))
                            : 0;
                        lotCostTwd = Math.round(partialRawTwd + partialFeeTwd);

                        currentLot.shares -= sharesFromThisLot;
                        if (currentLot.remainingCostOriginal != null) currentLot.remainingCostOriginal -= lotCostOriginal;
                        if (currentLot.remainingCostTwd != null) currentLot.remainingCostTwd -= lotCostTwd;
                    }

                    costOfSoldSharesOriginal += lotCostOriginal;
                    costOfSoldSharesTwd += lotCostTwd;
                    remainingToSell -= sharesFromThisLot;
                }

                // 檢查是否超賣
                if (remainingToSell > 0) {
                    oversoldErrors.push({
                        date: tx.date,
                        symbol: symbol,
                        name: group.name,
                        attemptedShares: shares,
                        oversoldAmount: remainingToSell
                    });
                }

                // 計算該筆賣出的已實現淨損益 (原幣與台幣)
                const netProfitOriginal = Math.round((sellRevenueOriginal - costOfSoldSharesOriginal) * 100) / 100;
                const netProfitTwd = Math.round(sellRevenueTwd - costOfSoldSharesTwd);
                const profitRate = costOfSoldSharesOriginal > 0 ? ((netProfitOriginal / costOfSoldSharesOriginal) * 100).toFixed(2) : '0.00';
                const market = currency === 'HKD' ? '港股' : (currency === 'USD' ? '美股' : '台股');

                // 計算加權平均持股天數與買進日期區間
                const actualSoldShares = shares - remainingToSell;
                let holdingDays = 0;
                let buyDateStr = '';
                if (matchedLotsInfo.length > 0 && actualSoldShares > 0) {
                    const totalLotDays = matchedLotsInfo.reduce((acc, m) => acc + (m.shares * m.holdingDays), 0);
                    holdingDays = Math.round(totalLotDays / actualSoldShares);
                    const buyDates = Array.from(new Set(matchedLotsInfo.map(m => m.date))).sort();
                    buyDateStr = buyDates.length === 1 ? buyDates[0] : `${buyDates[0]} ~ ${buyDates[buyDates.length - 1]}`;
                }

                calculatedPnL.push({
                    id: 'pnl_' + (tx.id || (tx.date || '').replace(/[\/\-]/g, '')),
                    transactionId: tx.id,
                    date: tx.date,
                    closeDate: tx.date,
                    symbol: symbol,
                    name: group.name,
                    market: market,
                    shares: actualSoldShares,
                    currency: currency,
                    exchangeRate: fxRate,
                    costBasisOriginal: Math.round(costOfSoldSharesOriginal * 100) / 100,
                    sellRevenueOriginal: Math.round(sellRevenueOriginal * 100) / 100,
                    netProfitOriginal: netProfitOriginal,
                    costBasis: Math.round(costOfSoldSharesTwd),
                    sellRevenue: Math.round(sellRevenueTwd),
                    netProfit: netProfitTwd,
                    profitRate: parseFloat(profitRate),
                    fee: sellFee,
                    tax: sellTax,
                    holdingDays: holdingDays,
                    buyDate: buyDateStr,
                    note: tx.note || ''
                });
            }
        }

        // 彙整最終持倉清單
        const holdings = [];
        const fifoQueues = {};

        for (const sym in symbolGroups) {
            const grp = symbolGroups[sym];
            const remainingShares = grp.lots.reduce((acc, lot) => acc + lot.shares, 0);

            if (remainingShares > 0) {
                // 計算各剩餘批次截至今日之持有天數
                const nowTime = new Date().setHours(0, 0, 0, 0);
                grp.lots.forEach(lot => {
                    const bTime = new Date((lot.date || '').replace(/-/g, '/')).setHours(0, 0, 0, 0);
                    lot.holdingDays = isNaN(bTime) ? 0 : Math.max(0, Math.floor((nowTime - bTime) / 86400000));
                });

                // 計算該標的整體加權平均持股天數與首批建倉日
                let weightedHoldingDays = 0;
                let earliestBuyDate = '';
                if (remainingShares > 0 && grp.lots.length > 0) {
                    const totalDays = grp.lots.reduce((acc, lot) => acc + (lot.shares * lot.holdingDays), 0);
                    weightedHoldingDays = Math.round(totalDays / remainingShares);
                    const validDates = grp.lots.map(l => l.date).filter(Boolean).sort();
                    earliestBuyDate = validDates.length > 0 ? validDates[0] : '';
                }

                // 判斷幣別與適用匯率
                const lastLot = grp.lots[grp.lots.length - 1] || {};
                const currency = lastLot.currency || 'TWD';
                const exchangeRate = parseFloat(lastLot.exchangeRate) || 1.0;

                // 原幣成本與折合台幣成本
                const totalCostOriginal = grp.lots.reduce((acc, lot) => acc + (lot.remainingCostOriginal != null ? lot.remainingCostOriginal : (lot.shares * lot.costPerShare)), 0);
                const totalCostTwd = grp.lots.reduce((acc, lot) => acc + (lot.remainingCostTwd != null ? lot.remainingCostTwd : (lot.shares * (lot.costPerShareTwd || (lot.costPerShare * (lot.exchangeRate || 1.0))))), 0);
                const avgCostOriginal = remainingShares > 0 ? (totalCostOriginal / remainingShares) : 0;
                const avgCostTwd = remainingShares > 0 ? (totalCostTwd / remainingShares) : 0;

                let currentPrice = grp.lastPrice;
                if (priceMap && priceMap[grp.symbol] != null && !isNaN(priceMap[grp.symbol])) {
                    currentPrice = parseFloat(priceMap[grp.symbol]);
                }

                // 市值計算：原幣與折合台幣 (TWD)
                const marketValOriginal = Math.round(remainingShares * currentPrice * 100) / 100;
                const marketValTwd = currency === 'TWD' ? Math.round(remainingShares * currentPrice) : Math.round(marketValOriginal * exchangeRate);

                // 未實現損益一律以折合台幣（TWD）衡量，維持全資產組合指標一致
                const unrealizedPnL = marketValTwd - Math.round(totalCostTwd);
                const unrealizedRate = totalCostTwd > 0 ? ((unrealizedPnL / totalCostTwd) * 100).toFixed(2) : '0.00';

                const h = {
                    symbol: grp.symbol,
                    name: grp.name,
                    currency: currency,
                    exchangeRate: exchangeRate,
                    shares: remainingShares,
                    avgCost: Math.round(avgCostTwd * 100) / 100,
                    avgCostOriginal: Math.round(avgCostOriginal * 100) / 100,
                    totalCost: Math.round(totalCostTwd),
                    totalCostOriginal: Math.round(totalCostOriginal * 100) / 100,
                    lastPrice: grp.lastPrice,
                    currentPrice: currentPrice,
                    marketValue: marketValTwd,
                    marketValueOriginal: marketValOriginal,
                    unrealizedPnL: unrealizedPnL,
                    unrealizedRate: parseFloat(unrealizedRate),
                    weightedHoldingDays: weightedHoldingDays,
                    earliestBuyDate: earliestBuyDate,
                    lots: grp.lots
                };

                holdings.push(h);
                fifoQueues[grp.symbol] = grp.lots;
            }
        }

        const stockTotalMarketValue = holdings.reduce((sum, h) => sum + (parseFloat(h.marketValue) || 0), 0);
        const stockTotalCost = holdings.reduce((sum, h) => sum + (parseFloat(h.totalCost) || 0), 0);

        return {
            holdings,
            totalMarketValue: stockTotalMarketValue,
            totalCost: stockTotalCost,
            fifoQueues,
            oversoldErrors,
            calculatedPnL
        };
    }

    /**
     * 檢核某標的在指定交易發生前，最大可賣出庫存股數
     * @param {Array} transactions 既有交易陣列
     * @param {string} symbol 標的代號
     * @param {string} currentTxId 正在編輯的交易 ID (若是修改則排除本身)
     * @returns {number} 目前可用庫存股數
     */
    getAvailableShares(transactions, symbol, currentTxId = null) {
        if (!symbol) return 0;
        const filteredTx = (transactions || []).filter(t => t.id !== currentTxId);
        const { holdings } = this.computeFifoHoldings(filteredTx);
        const found = holdings.find(h => h.symbol.trim() === symbol.trim());
        return found ? found.shares : 0;
    }

    /**
     * 彙總全資產現況 (淨值、銀行資產、股票持倉、總損益)
     * @param {Object} data 包括 bankAssets, transactions, realizedPnL
     * @returns {Object} 全域指標統計
     */
    computeAssetMetrics(data = {}, priceMap = null) {
        const bankAssets = data.bankAssets || [];
        const transactions = data.transactions || [];
        const manualPnL = data.realizedPnL || [];
        const effectivePriceMap = (priceMap && Object.keys(priceMap).length > 0) ? priceMap : (data.latestPrices || {});

        // 1. 銀行總資產折合台幣 (若存在多個歷史月份快照，以最新月份快照計入當前淨值)
        let activeBankAssets = bankAssets;
        if (bankAssets.length > 0) {
            const sortedDates = Array.from(new Set(bankAssets.map(b => b.date).filter(Boolean))).sort().reverse();
            if (sortedDates.length > 0) {
                const latestDatePrefix = sortedDates[0].slice(0, 7);
                const distinctMonths = new Set(sortedDates.map(d => (d || '').slice(0, 7)));
                if (distinctMonths.size > 1) {
                    activeBankAssets = bankAssets.filter(b => (b.date || '').startsWith(latestDatePrefix));
                }
            }
        }

        // 排除舊系統中的股票/ETF 虛擬帳戶，避免與股票市值重複計算，並排除標記不計入總額之專款帳戶
        const bankTotalTwd = activeBankAssets.filter(item => {
            if (item.includeInTotal === false) return false;
            const name = item.bankName || '';
            return !(name.includes('股票') || name.includes('ETF'));
        }).reduce((sum, item) => {
            const amount = parseFloat(item.twdAmount) || parseFloat(item.originalAmount) || 0;
            return sum + amount;
        }, 0);

        // 2. 股票持倉 FIFO 計算
        const { holdings, fifoQueues, oversoldErrors, calculatedPnL } = this.computeFifoHoldings(transactions, effectivePriceMap);

        const stockTotalCost = holdings.reduce((sum, h) => sum + h.totalCost, 0);
        const stockMarketValue = holdings.reduce((sum, h) => sum + h.marketValue, 0);
        const stockUnrealizedPnL = stockMarketValue - stockTotalCost;

        // 3. 已實現損益加總 (以交易紀錄自動 FIFO 沖銷為主，避免與手動快取重複計算)
        const fifoTotalPnL = calculatedPnL.reduce((sum, p) => sum + p.netProfit, 0);
        const manualUnlinked = manualPnL.filter(m => !calculatedPnL.some(c => (c.transactionId && c.transactionId === m.transactionId) || c.id === m.id));
        const manualTotalPnL = manualUnlinked.reduce((sum, p) => sum + (parseFloat(p.netProfit) || 0), 0);

        // 4. 現金股利收益彙總 (累積實收股利)
        const totalDividends = transactions
            .filter(t => t.action === '現金股利' || t.action === '股利')
            .reduce((sum, t) => sum + (parseFloat(t.netAmountTwd) || parseFloat(t.totalAmount) || 0), 0);

        // 總資產淨值 = 銀行總資產 + 股票現值
        const netWorth = bankTotalTwd + stockMarketValue;

        const totalRealizedPnL = fifoTotalPnL + manualTotalPnL + totalDividends;

        return {
            netWorth,
            bankTotalTwd,
            stockTotalCost,
            stockMarketValue,
            stockUnrealizedPnL,
            manualTotalPnL,
            fifoTotalPnL,
            totalDividends,
            totalRealizedPnL,
            holdings,
            fifoQueues,
            oversoldErrors,
            calculatedPnL
        };
    }

    /**
     * 回溯計算指定歷史基準日（如月底 YYYY-MM-DD 或 YYYY/MM/DD）在庫持股與估值
     * @param {Array} transactions 歷史完整交易明細
     * @param {string} targetDate 基準日期 (例如 '2024-03-31' 或 '2024/03/31')
     * @param {Object} priceMap 可選：當日/當月各標的收盤價映射 { [symbol]: price }
     * @param {Object} fxRateMap 可選：各幣別折合台幣匯率映射 { 'HKD': 4.1, 'USD': 32.0 }
     * @returns {Object} { holdings, totalCost, totalMarketValue, totalUnrealizedPnL }
     */
    computeHoldingsAtDate(transactions = [], targetDate = '', priceMap = {}, fxRateMap = {}) {
        if (!targetDate) return this.computeFifoHoldings(transactions);

        // 正規化 targetDate 為 YYYYMMDD
        const normTarget = targetDate.replace(/[\/\-]/g, '').slice(0, 8);

        // 僅篩選日期 <= targetDate 的交易
        const filteredTx = (transactions || []).filter(tx => {
            const txDate = (tx.date || '').replace(/[\/\-]/g, '').slice(0, 8);
            if (!txDate) return false;
            return txDate <= normTarget;
        });

        const { holdings, fifoQueues } = this.computeFifoHoldings(filteredTx, priceMap);

        // 若有傳入 priceMap，以此計算月末市值；若無則以該持股 lastPrice，若仍無則以平均成本保底
        let totalCost = 0;
        let totalMarketValue = 0;

        const evaluatedHoldings = holdings.map(h => {
            const costTwd = h.totalCost; // 已經是折合台幣
            totalCost += costTwd;

            let evalPrice = null;
            if (priceMap && priceMap[h.symbol] != null && !isNaN(priceMap[h.symbol])) {
                evalPrice = parseFloat(priceMap[h.symbol]);
            } else if (h.currentPrice && !isNaN(h.currentPrice)) {
                evalPrice = parseFloat(h.currentPrice);
            } else {
                evalPrice = h.avgCostOriginal || h.avgCost; // 保底回退為買入成本
            }

            // 取得適用匯率 (若外部傳入 fxRateMap 優先，否則取持股批次匯率，再保底)
            let fxRate = 1.0;
            if (h.currency && h.currency !== 'TWD') {
                if (fxRateMap && fxRateMap[h.currency] != null && !isNaN(fxRateMap[h.currency])) {
                    fxRate = parseFloat(fxRateMap[h.currency]);
                } else if (h.exchangeRate && !isNaN(h.exchangeRate)) {
                    fxRate = parseFloat(h.exchangeRate);
                } else if (h.currency === 'HKD') {
                    fxRate = 4.05;
                } else if (h.currency === 'USD') {
                    fxRate = 32.0;
                }
            }

            const mValOriginal = Math.round(h.shares * evalPrice * 100) / 100;
            const mValTwd = h.currency === 'TWD' ? Math.round(h.shares * evalPrice) : Math.round(mValOriginal * fxRate);
            totalMarketValue += mValTwd;

            const pnl = mValTwd - costTwd;
            const pnlRate = costTwd > 0 ? ((pnl / costTwd) * 100).toFixed(2) : 0;

            return {
                ...h,
                evalPrice: evalPrice,
                marketValue: mValTwd,
                marketValueOriginal: mValOriginal,
                exchangeRate: fxRate,
                unrealizedPnL: pnl,
                profitRate: parseFloat(pnlRate)
            };
        });

        const totalUnrealizedPnL = totalMarketValue - totalCost;

        return {
            date: targetDate,
            holdings: evaluatedHoldings,
            fifoQueues: fifoQueues,
            totalCost: totalCost,
            totalMarketValue: totalMarketValue,
            totalUnrealizedPnL: totalUnrealizedPnL
        };
    }

    /**
     * 生成月度資產結算總表 (Monthly Net Worth Ledger)
     * 支援月末自動結算、手動校正覆寫保護 (isManualOverride) 與月成長率試算
     * @param {Array} bankAssets 銀行資產清單
     * @param {Array} transactions 交易紀錄清單
     * @param {Object} snapshots 現有月度快照映射 (month -> snapshot)
     * @param {Object} latestPrices 當前最新股票現價映射
     * @returns {Object} { ledger: Array, summary: Object }
     */
    generateMonthlySettlementLedger(bankAssets = [], transactions = [], snapshots = {}, latestPrices = {}) {
        // 1. 整理銀行資產各月份純存款與舊留存股票
        const monthlyBankPure = {};
        const monthlyStockLegacy = {};
        const monthlyReconDate = {};

        (bankAssets || []).forEach(b => {
            const m = (b.date || '').slice(0, 7);
            if (!m) return;
            if (!monthlyReconDate[m] || b.date > monthlyReconDate[m]) {
                monthlyReconDate[m] = b.date;
            }
            const amt = parseFloat(b.twdAmount) || parseFloat(b.originalAmount) || 0;
            const isStockAcc = b.bankName && (b.bankName.includes('股票') || b.bankName.includes('ETF'));
            if (isStockAcc) {
                monthlyStockLegacy[m] = (monthlyStockLegacy[m] || 0) + amt;
            } else if (b.includeInTotal !== false) {
                monthlyBankPure[m] = (monthlyBankPure[m] || 0) + amt;
            }
        });

        // 2. 彙整所有出現的月份
        const allMonthsSet = new Set(Object.keys(monthlyBankPure));
        if (snapshots) {
            Object.keys(snapshots).forEach(m => allMonthsSet.add(m));
        }
        const sortedMonths = Array.from(allMonthsSet).sort();
        if (sortedMonths.length === 0) {
            return { ledger: [], summary: { totalGrowth: 0, totalGrowthRate: 0, currentNetWorth: 0 } };
        }

        // 3. 當前即時股票總市值 (防禦性計算，確保為精確數值)
        const currentHoldingsRes = this.computeFifoHoldings(transactions || [], latestPrices || {});
        const currentStockValue = currentHoldingsRes.totalMarketValue != null && !isNaN(currentHoldingsRes.totalMarketValue)
            ? currentHoldingsRes.totalMarketValue
            : (currentHoldingsRes.holdings || []).reduce((sum, h) => sum + (parseFloat(h.marketValue) || 0), 0);

        const ledger = [];
        let prevNetWorth = null;

        sortedMonths.forEach((m, idx) => {
            const isLatest = idx === sortedMonths.length - 1;
            // 計算該月份最後一天 (YYYY/MM/DD)
            const [yStr, mStr] = m.split(/[\/\-]/);
            const yNum = parseInt(yStr, 10);
            const mNum = parseInt(mStr, 10);
            const lastDay = new Date(yNum, mNum, 0).getDate();
            const lastDayFormatted = `${yStr}/${String(mNum).padStart(2, '0')}/${String(lastDay).padStart(2, '0')}`;

            // 判斷是否為當前進行中最新月份 (當期月未完結時以即時日期呈現，歷史已完結月份一律鎖定為月末最後一天！)
            const now = new Date();
            const realCurrentMonthStr = `${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, '0')}`;
            const isOngoingMonth = isLatest && (m.replace('-', '/') === realCurrentMonthStr);
            const reconDate = isOngoingMonth
                ? (monthlyReconDate[m] || `${realCurrentMonthStr}/${String(now.getDate()).padStart(2, '0')}`)
                : lastDayFormatted;
            const pureBank = Math.round(monthlyBankPure[m] || 0);
            const snap = snapshots ? snapshots[m] : null;

            let bankTotal = pureBank;
            let stockTotal = 0;
            let totalNetWorth = 0;
            let isManual = false;
            let status = 'auto';
            let note = snap ? (snap.note || '') : '';

            // A. 最高優先權：手動校正標記 (isManualOverride)
            if (snap && snap.isManualOverride === true) {
                isManual = true;
                status = 'manual';
                bankTotal = snap.bankTotal != null ? Math.round(snap.bankTotal) : pureBank;
                stockTotal = snap.stockTotal != null ? Math.round(snap.stockTotal) : 0;
                totalNetWorth = snap.totalNetWorth != null ? Math.round(snap.totalNetWorth) : (bankTotal + stockTotal);
            }
            // B. 次高優先權：已有月度結算快照（依使用者需求：以結算基準日數值為主，優先於盤中即時估算）
            else if (snap && snap.totalNetWorth != null && !isNaN(snap.totalNetWorth)) {
                status = 'auto';
                totalNetWorth = Math.round(snap.totalNetWorth);
                bankTotal = snap.bankTotal != null ? Math.round(snap.bankTotal) : pureBank;
                stockTotal = snap.stockTotal != null ? Math.round(snap.stockTotal) : Math.max(0, totalNetWorth - bankTotal);
            }
            // C. 最新月份且無結算快照：純存款 + 當前即時持股市值 (即時動態)
            else if (isLatest) {
                status = 'current';
                bankTotal = pureBank;
                stockTotal = Math.round(currentStockValue);
                totalNetWorth = bankTotal + stockTotal;
            }
            // D. 歷史月份無快照：若舊留存有股票則採用舊留存，否則以對帳日回溯
            else {
                status = 'auto';
                if (monthlyStockLegacy[m] != null && monthlyStockLegacy[m] > 0) {
                    stockTotal = Math.round(monthlyStockLegacy[m]);
                } else {
                    const hist = this.computeHoldingsAtDate(transactions || [], reconDate, latestPrices || {});
                    stockTotal = Math.round(hist.totalMarketValue || 0);
                }
                bankTotal = pureBank;
                totalNetWorth = bankTotal + stockTotal;
            }

            // 月成長金額與成長率計算
            let monthlyGrowth = 0;
            let growthRate = 0;
            if (prevNetWorth !== null && !isNaN(prevNetWorth) && !isNaN(totalNetWorth)) {
                monthlyGrowth = totalNetWorth - prevNetWorth;
                growthRate = prevNetWorth > 0 ? parseFloat(((monthlyGrowth / prevNetWorth) * 100).toFixed(1)) : 0;
            }
            prevNetWorth = !isNaN(totalNetWorth) ? totalNetWorth : prevNetWorth;

            ledger.push({
                month: m,
                date: reconDate,
                bankTotal: bankTotal,
                stockTotal: stockTotal,
                totalNetWorth: totalNetWorth,
                monthlyGrowth: monthlyGrowth,
                growthRate: growthRate,
                isManualOverride: isManual,
                status: status,
                note: note,
                updatedAt: snap ? snap.updatedAt : null
            });
        });

        const firstNetWorth = ledger.length > 0 ? ledger[0].totalNetWorth : 0;
        const lastNetWorth = ledger.length > 0 ? ledger[ledger.length - 1].totalNetWorth : 0;
        const totalGrowth = lastNetWorth - firstNetWorth;
        const totalGrowthRate = firstNetWorth > 0 ? parseFloat(((totalGrowth / firstNetWorth) * 100).toFixed(1)) : 0;

        return {
            ledger: ledger,
            summary: {
                totalGrowth: totalGrowth,
                totalGrowthRate: totalGrowthRate,
                currentNetWorth: lastNetWorth,
                firstNetWorth: firstNetWorth
            }
        };
    }

    /**
     * 嚴格精確帳戶名稱比對 (Exact Match，忽略前後空白與英文字母大小寫)
     * 避免子字串模糊包含造成「富邦」與「富邦信用卡(負債)」或「元大」與「元大CMA」互相混算
     */
    isExactAccountMatch(nameA, nameB) {
        if (!nameA || !nameB) return false;
        return String(nameA).trim().toLowerCase() === String(nameB).trim().toLowerCase();
    }

    /**
     * 聚合單一銀行帳戶之月度收支、轉帳(含股票交割)與月末結餘流水對帳視圖
     * @param {string} targetAccountName 帳戶名稱 (如 '富邦'、'元大CMA')
     * @param {Object} data 包含 bankAssets、dailyRecords 與 transactions 之資產數據
     * @returns {Object} 包含頂部指標 (當前餘額、初始餘額、累計收支、累計轉帳) 與各月明細清單
     */
    aggregateAccountLedger(targetAccountName, data = {}) {
        if (!targetAccountName) return null;
        const bankAssets = data.bankAssets || [];
        const dailyRecords = data.dailyRecords || [];
        const transactions = data.transactions || [];

        // 嚴格精確帳戶比對輔助函式
        const isMatch = (acc) => this.isExactAccountMatch(acc, targetAccountName);

        // 1. 整理歷史月末快照 (bankAssets)
        const matchedSnapshots = bankAssets.filter(b => isMatch(b.bankName || b.name));
        const snapshotMap = {}; // '2026/08': balance
        matchedSnapshots.forEach(b => {
            const m = (b.date || '').slice(0, 7).replace('-', '/');
            if (m) {
                snapshotMap[m] = Math.round(parseFloat(b.twdAmount) || parseFloat(b.originalAmount) || 0);
            }
            // 若包含 history 歷史月度快照映射表，亦同步解析
            if (b.history && typeof b.history === 'object') {
                Object.entries(b.history).forEach(([hMonth, hVal]) => {
                    const normMonth = hMonth.slice(0, 7).replace('-', '/');
                    if (/^\d{4}\/\d{2}$/.test(normMonth)) {
                        snapshotMap[normMonth] = Math.round(parseFloat(hVal) || 0);
                    }
                });
            }
        });

        // 2. 篩選屬於該帳戶的逐筆流水 (支出扣款、收入存入、跨帳戶轉出/轉入)
        const relevantRecords = dailyRecords.filter(r => {
            const fromAcc = r.account || r.fromAccount;
            if (isMatch(fromAcc)) return true;
            if (r.type === 'transfer' && isMatch(r.toAccount)) return true;
            return false;
        });

        // 按月份分組流水
        const monthlyGroups = {};
        relevantRecords.forEach(r => {
            const m = (r.date || '').slice(0, 7).replace('-', '/');
            if (!m) return;
            if (!monthlyGroups[m]) {
                monthlyGroups[m] = {
                    income: 0,
                    expense: 0,
                    transferIn: 0,
                    transferOut: 0,
                    records: []
                };
            }
            const amt = parseFloat(r.amount) || 0;
            const fromAcc = r.account || r.fromAccount;
            if (r.type === 'expense' && isMatch(fromAcc)) {
                monthlyGroups[m].expense += amt;
            } else if (r.type === 'income' && isMatch(fromAcc)) {
                monthlyGroups[m].income += amt;
            } else if (r.type === 'transfer') {
                if (isMatch(r.toAccount)) {
                    monthlyGroups[m].transferIn += amt;
                }
                if (isMatch(fromAcc)) {
                    monthlyGroups[m].transferOut += amt;
                }
            }
            monthlyGroups[m].records.push(r);
        });

        // 2.5 併入已連動該交割帳戶之股票買賣與現金股利紀錄 (單一真相來源，不重複污染 dailyRecords)
        transactions.forEach(tx => {
            if (!tx || tx.isLinked === false || !tx.settlementAccount) return;
            if (!isMatch(tx.settlementAccount)) return;

            const netTwd = Math.abs(parseFloat(tx.netAmountTwd) || parseFloat(tx.totalAmount) || 0);
            if (netTwd <= 0) return;

            const normDate = (tx.date || '').replace(/-/g, '/');
            const m = normDate.slice(0, 7);
            if (!m) return;

            const action = (tx.action || '').trim();
            const isBuy = action === '買入' || action === '買進';
            const isSell = action === '賣出';
            const isDiv = action === '現金股利' || action === '股利';
            if (!isBuy && !isSell && !isDiv) return;

            if (!monthlyGroups[m]) {
                monthlyGroups[m] = {
                    income: 0,
                    expense: 0,
                    transferIn: 0,
                    transferOut: 0,
                    records: []
                };
            }

            const symbol = tx.symbol || '';
            const name = tx.name || '';
            const titleLabel = [symbol, name].filter(Boolean).join(' ');
            const sharesNum = parseFloat(tx.shares) || 0;
            const priceNum = parseFloat(tx.price) || 0;
            const detailParts = [];
            if (sharesNum > 0) detailParts.push(`${sharesNum.toLocaleString()} 股`);
            if (priceNum > 0) detailParts.push(`$${priceNum.toLocaleString()}`);
            if (tx.note && String(tx.note).trim()) detailParts.push(String(tx.note).trim());
            const combinedNote = detailParts.join(' · ');

            let entryType = 'transfer';
            let fixedDelta = 0;
            let categoryLabel = '';

            if (isBuy) {
                monthlyGroups[m].transferOut += netTwd;
                fixedDelta = -netTwd;
                categoryLabel = `📉 買入 ${titleLabel}`.trim();
            } else if (isSell) {
                monthlyGroups[m].transferIn += netTwd;
                fixedDelta = netTwd;
                categoryLabel = `📈 賣出 ${titleLabel}`.trim();
            } else if (isDiv) {
                entryType = 'income';
                monthlyGroups[m].income += netTwd;
                fixedDelta = netTwd;
                categoryLabel = `💰 現金股利 ${titleLabel}`.trim();
            }

            monthlyGroups[m].records.push({
                id: tx.id || `tx_ledger_${normDate}_${symbol}_${netTwd}`,
                date: normDate,
                type: entryType,
                source: 'stockTransaction',
                stockAction: action,
                symbol,
                stockName: name,
                category: categoryLabel,
                amount: Math.round(netTwd),
                account: tx.settlementAccount,
                toAccount: '',
                note: combinedNote,
                fixedDelta: fixedDelta
            });
        });

        // 3. 收集所有出現過的月份並由舊到新時序排序
        const allMonths = Array.from(new Set([
            ...Object.keys(snapshotMap),
            ...Object.keys(monthlyGroups)
        ])).filter(m => /^\d{4}\/\d{2}$/.test(m)).sort();

        let runningBalance = 0;
        let initialBalance = 0;
        if (allMonths.length > 0 && snapshotMap[allMonths[0]] !== undefined) {
            initialBalance = snapshotMap[allMonths[0]];
            runningBalance = initialBalance;
        }

        const monthlyLedger = [];
        let cumIncomeExpense = 0;
        let cumTransfers = 0;

        allMonths.forEach((m, idx) => {
            const group = monthlyGroups[m] || { income: 0, expense: 0, transferIn: 0, transferOut: 0, records: [] };
            const inc = group.income;
            const exp = group.expense;
            const transIn = group.transferIn;
            const transOut = group.transferOut;
            const netIncExp = inc - exp;
            const netTrans = transIn - transOut;

            let monthEndBal = runningBalance;

            // 若有實體快照，優先以此為基準點校正
            if (snapshotMap[m] !== undefined) {
                monthEndBal = snapshotMap[m];
            } else {
                monthEndBal = runningBalance + netIncExp + netTrans;
            }

            // 若為歷史無流水月份但有前後快照，倒推淨變動
            let displayIncExp = netIncExp;
            let displayTrans = netTrans;
            if (group.records.length === 0 && idx > 0 && snapshotMap[allMonths[idx - 1]] !== undefined && snapshotMap[m] !== undefined) {
                const diff = snapshotMap[m] - snapshotMap[allMonths[idx - 1]];
                displayIncExp = diff;
                displayTrans = 0;
            }

            cumIncomeExpense += displayIncExp;
            cumTransfers += displayTrans;
            runningBalance = monthEndBal;

            // 將當月流水依日期倒序排列（最新交易在前；同日再依 ID 倒序保持順序穩定）
            group.records.sort((a, b) => {
                const cmpDate = (b.date || '').localeCompare(a.date || '');
                if (cmpDate !== 0) return cmpDate;
                return String(b.id || '').localeCompare(String(a.id || ''));
            });

            // 依月末結餘由新到舊倒推每筆交易完成後之「帳戶餘額 (balanceAfter)」
            let currentCursorBal = monthEndBal;
            group.records.forEach(r => {
                const amt = parseFloat(r.amount) || 0;
                let delta = 0;
                if (r.source === 'stockTransaction' && typeof r.fixedDelta === 'number') {
                    delta = r.fixedDelta;
                } else {
                    const fromAcc = r.account || r.fromAccount;
                    if (r.type === 'expense' && isMatch(fromAcc)) {
                        delta = -amt;
                    } else if (r.type === 'income' && isMatch(fromAcc)) {
                        delta = amt;
                    } else if (r.type === 'transfer') {
                        if (isMatch(r.toAccount)) {
                            delta += amt;
                        }
                        if (isMatch(fromAcc)) {
                            delta -= amt;
                        }
                    }
                }
                r.accountDelta = delta;
                r.balanceAfter = Math.round(currentCursorBal);
                // 倒推前一筆交易發生前之餘額
                currentCursorBal -= delta;
            });

            const [year, monthNum] = m.split('/');
            monthlyLedger.push({
                monthKey: m,
                displayMonth: `${year}年${parseInt(monthNum, 10)}月`,
                income: Math.round(inc),
                expense: Math.round(exp),
                transferIn: Math.round(transIn),
                transferOut: Math.round(transOut),
                incomeExpense: Math.round(displayIncExp),
                monthNet: Math.round(displayIncExp + displayTrans),
                transfer: Math.round(displayTrans),
                transferNet: Math.round(displayTrans),
                balance: Math.round(monthEndBal),
                closingBalance: Math.round(monthEndBal),
                records: group.records
            });
        });

        // 倒序排列月份（最新月份在最前）
        monthlyLedger.reverse();

        const latestBalance = monthlyLedger.length > 0 ? monthlyLedger[0].balance : 0;

        let totalInc = 0;
        let totalExp = 0;
        monthlyLedger.forEach(item => {
            totalInc += item.income;
            totalExp += item.expense;
        });

        return {
            accountName: targetAccountName,
            currentBalance: latestBalance,
            initialBalance: Math.round(initialBalance),
            totalIncome: Math.round(totalInc),
            totalExpense: Math.round(totalExp),
            totalIncomeExpense: Math.round(cumIncomeExpense),
            totalTransfers: Math.round(cumTransfers),
            totalTransferNet: Math.round(cumTransfers),
            months: monthlyLedger
        };
    }

    /**
     * 確保指定月份之銀行資產快照已存在，若無則自動自最近的前一個歷史月份結轉開帳 (單一真相來源)
     * 納入迴圈索引與 4 位亂數確保同毫秒產生多帳戶 ID 100% 零碰撞
     * @param {Array} bankAssets 銀行資產快照陣列 (原地 unshift 寫入)
     * @param {string} targetMonth 目標月份 (YYYY/MM 或 YYYY-MM)
     * @returns {{ created: boolean, items: Array }} 是否新建立開帳快照與該月快照清單
     */
    ensureBankAssetsForMonth(bankAssets, targetMonth) {
        if (!targetMonth || !Array.isArray(bankAssets)) {
            return { created: false, items: [] };
        }
        const normalizedMonth = String(targetMonth).slice(0, 7).replace('-', '/');
        if (!normalizedMonth) {
            return { created: false, items: [] };
        }

        const existing = bankAssets.filter(b => (b && b.date || '').replace('-', '/').startsWith(normalizedMonth));
        if (existing.length > 0) {
            return { created: false, items: existing };
        }

        // 尋找嚴格早於目標月份之最近一期歷史快照作為期初繼承基準
        const months = Array.from(new Set(
            bankAssets.map(b => (b && b.date || '').slice(0, 7).replace('-', '/')).filter(Boolean)
        )).sort((a, b) => b.localeCompare(a)).filter(m => m < normalizedMonth);

        if (months.length === 0) {
            return { created: false, items: [] };
        }

        const prevMonth = months[0];
        const prevItems = bankAssets.filter(b => (b && b.date || '').replace('-', '/').startsWith(prevMonth));
        if (prevItems.length === 0) {
            return { created: false, items: [] };
        }

        const newItems = [];
        const baseTs = Date.now();
        prevItems.forEach((item, idx) => {
            const clone = JSON.parse(JSON.stringify(item));
            const rand4 = Math.floor(Math.random() * 9000) + 1000;
            clone.id = `bank_${baseTs}_${String(idx).padStart(2, '0')}_${rand4}`;
            clone.date = `${normalizedMonth}/01`;
            bankAssets.unshift(clone);
            newItems.push(clone);
        });

        return { created: true, items: newItems };
    }

    /**
     * 在月份 >= recordMonth 之銀行快照中精確尋找指定帳戶的正規名稱 (Exact Match)
     * @param {Array} bankAssets 銀行資產快照陣列
     * @param {string} recordMonth 異動所屬月份 (YYYY/MM 或 YYYY-MM)
     * @param {string} accountName 待比對帳戶名稱
     * @returns {string|null} 匹配到的正規銀行帳戶名稱，無匹配時回傳 null
     */
    findExactBankAccountName(bankAssets, recordMonth, accountName) {
        if (!Array.isArray(bankAssets) || !accountName) return null;
        const normMonth = (recordMonth || '').slice(0, 7).replace('-', '/');
        if (!normMonth) return null;

        const exactItem = bankAssets.find(b => {
            if (!b || !this.isExactAccountMatch(b.bankName, accountName)) return false;
            const bMonth = (b.date || '').slice(0, 7).replace('-', '/');
            return Boolean(bMonth && bMonth >= normMonth);
        });
        return exactItem ? exactItem.bankName : null;
    }

    /**
     * 統一銀行帳戶時序級聯餘額更新器 (Cascading Roll-Forward)
     * 採嚴格精確名稱比對 (Exact Match)，對月份 >= recordMonth 之所有該帳戶快照同步增減 delta
     * @param {Array} bankAssets 銀行資產快照陣列
     * @param {string} recordMonth 異動所屬月份 (YYYY/MM 或 YYYY-MM)
     * @param {string} accountName 精確帳戶名稱
     * @param {number} delta 餘額增減量 (正數增加、負數扣除)
     * @returns {number} 實際更新的期別快照筆數
     */
    applyBankDeltaCascading(bankAssets, recordMonth, accountName, delta) {
        if (!Array.isArray(bankAssets) || !accountName || !delta) return 0;
        const normMonth = (recordMonth || '').slice(0, 7).replace('-', '/');
        if (!normMonth) return 0;

        let updatedCount = 0;
        bankAssets.forEach(b => {
            if (!b || !this.isExactAccountMatch(b.bankName, accountName)) return;
            const bMonth = (b.date || '').slice(0, 7).replace('-', '/');
            if (bMonth && bMonth >= normMonth) {
                const cur = parseFloat(b.twdAmount) || parseFloat(b.originalAmount) || 0;
                const nextVal = Math.round(cur + delta);
                b.twdAmount = nextVal;
                b.originalAmount = nextVal;
                updatedCount++;
            }
        });
        return updatedCount;
    }

    /**
     * 智慧救援瀏覽器快取 (IndexedDB) 中尚未成功落盤至實體磁碟的新增紀錄
     * 採「數學 Delta 重播模式」：以硬碟真實快照為唯一基準，對每一筆救回的未落盤
     * dailyRecords 與 transactions 精準重播加減款至 serverData.bankAssets，
     * 徹底杜絕「有流水沒扣款」與「抄到舊快取髒餘額」的風險
     * @param {Object} serverData 實體磁碟 assets_data.json 載入資料
     * @param {Object} cached 瀏覽器 IndexedDB 本地快取資料
     * @returns {{ needRescueSync: boolean, rescuedDailyCount: number, rescuedRuleCount: number, rescuedTxCount: number, syncedBankCount: number }}
     */
    rescueUnsyncedCacheData(serverData, cached) {
        const summary = {
            needRescueSync: false,
            rescuedDailyCount: 0,
            rescuedRuleCount: 0,
            rescuedTxCount: 0,
            syncedBankCount: 0
        };
        if (!serverData || !cached || typeof serverData !== 'object' || typeof cached !== 'object') {
            return summary;
        }

        const containsReplacementChar = (obj) => {
            try {
                return JSON.stringify(obj).includes('\uFFFD');
            } catch {
                return false;
            }
        };

        // 1. 救援尚未寫入磁碟之日常記帳流水 (dailyRecords)，並逐筆精準重播其對銀行餘額的加減款
        if (Array.isArray(cached.dailyRecords) && Array.isArray(serverData.dailyRecords)) {
            const serverIdSet = new Set(serverData.dailyRecords.map(r => r && r.id).filter(Boolean));
            const unsyncedRecords = cached.dailyRecords.filter(r => r && r.id && !serverIdSet.has(r.id) && !containsReplacementChar(r));
            if (unsyncedRecords.length > 0) {
                for (let i = unsyncedRecords.length - 1; i >= 0; i--) {
                    const rec = unsyncedRecords[i];
                    serverData.dailyRecords.unshift(rec);

                    const amt = Math.abs(parseFloat(rec.amount) || 0);
                    const recMonth = (rec.date || '').slice(0, 7).replace('-', '/');
                    if (amt > 0 && recMonth && Array.isArray(serverData.bankAssets)) {
                        if (rec.type === 'expense') {
                            summary.syncedBankCount += this.applyBankDeltaCascading(serverData.bankAssets, recMonth, rec.account, -amt);
                        } else if (rec.type === 'income') {
                            summary.syncedBankCount += this.applyBankDeltaCascading(serverData.bankAssets, recMonth, rec.account, amt);
                        } else if (rec.type === 'transfer') {
                            summary.syncedBankCount += this.applyBankDeltaCascading(serverData.bankAssets, recMonth, rec.account, -amt);
                            summary.syncedBankCount += this.applyBankDeltaCascading(serverData.bankAssets, recMonth, rec.toAccount, amt);
                        }
                    }
                }
                summary.rescuedDailyCount = unsyncedRecords.length;
                summary.needRescueSync = true;
            }
        }

        // 2. 救援尚未寫入磁碟之週期性固定排程 (recurringRules)
        if (Array.isArray(cached.recurringRules) && Array.isArray(serverData.recurringRules)) {
            const serverRuleIds = new Set(serverData.recurringRules.map(r => r && r.id).filter(Boolean));
            const unsyncedRules = cached.recurringRules.filter(r => r && r.id && !serverRuleIds.has(r.id) && !containsReplacementChar(r));
            if (unsyncedRules.length > 0) {
                unsyncedRules.forEach(r => serverData.recurringRules.push(r));
                summary.rescuedRuleCount = unsyncedRules.length;
                summary.needRescueSync = true;
            }
        }

        // 3. 救援尚未寫入磁碟之股票交易紀錄 (transactions)，並逐筆精準重播連動交割戶加減款
        if (Array.isArray(cached.transactions) && Array.isArray(serverData.transactions)) {
            const serverTxIds = new Set(serverData.transactions.map(t => t && t.id).filter(Boolean));
            const unsyncedTxs = cached.transactions.filter(t => t && t.id && !serverTxIds.has(t.id) && !containsReplacementChar(t));
            if (unsyncedTxs.length > 0) {
                for (let i = unsyncedTxs.length - 1; i >= 0; i--) {
                    const tx = unsyncedTxs[i];
                    serverData.transactions.unshift(tx);

                    if (tx.isLinked !== false && tx.settlementAccount && Array.isArray(serverData.bankAssets)) {
                        const netTwd = Math.abs(parseFloat(tx.netAmountTwd) || parseFloat(tx.totalAmount) || 0);
                        const txMonth = (tx.date || '').slice(0, 7).replace('-', '/');
                        if (netTwd > 0 && txMonth) {
                            let delta = 0;
                            if (tx.action === '買入' || tx.action === '買進') {
                                delta = -netTwd;
                            } else if (tx.action === '賣出' || tx.action === '現金股利' || tx.action === '股利') {
                                delta = netTwd;
                            }
                            if (delta !== 0) {
                                summary.syncedBankCount += this.applyBankDeltaCascading(serverData.bankAssets, txMonth, tx.settlementAccount, delta);
                            }
                        }
                    }
                }
                summary.rescuedTxCount = unsyncedTxs.length;
                summary.needRescueSync = true;
            }
        }

        return summary;
    }
}

// 支援 Node.js CommonJS 環境與瀏覽器全域
if (typeof module !== 'undefined' && module.exports) {
    module.exports = WorkbenchEngine;
}
if (typeof window !== 'undefined') {
    window.WorkbenchEngine = WorkbenchEngine;
}
