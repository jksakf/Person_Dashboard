/**
 * 個人資產一體化工作台 - 銀行資產視圖模組 (BankView: 銀行帳戶大表、存款機構分佈圖、月份快照切換)
 * 編碼：UTF-8 with BOM
 */

class BankView {
    constructor(app) {
        this.app = app;
    }

    get data() {
        if (this._data) return this._data;
        if (this.app && this.app.data) return this.app.data;
        if (typeof window !== 'undefined' && window.app && window.app.data) return window.app.data;
        return { bankAssets: [], meta: {} };
    }
    set data(val) {
        this._data = val;
    }

    // ==========================================
    // View 2: 銀行資產全表渲染
    // ==========================================
    getRealCurrentMonth() {
        const now = new Date();
        const y = now.getFullYear();
        const m = String(now.getMonth() + 1).padStart(2, '0');
        return `${y}/${m}`;
    }

    ensureBankAssetsForMonth(targetMonth) {
        if (!targetMonth) return [];
        const normalizedMonth = targetMonth.replace('-', '/');
        const existing = (this.data.bankAssets || []).filter(b => (b.date || '').startsWith(normalizedMonth));
        if (existing.length > 0) return existing;

        // 若當月尚無紀錄，尋找前一個最近的歷史月份進行結轉繼承
        const months = this.getAvailableBankMonths().filter(m => m < normalizedMonth);
        if (months.length === 0) return [];
        const prevMonth = months[0];
        const prevItems = (this.data.bankAssets || []).filter(b => (b.date || '').startsWith(prevMonth));
        if (prevItems.length === 0) return [];

        // 複製前月帳戶結餘作為新月份之期初開帳動態帳本 (納入迴圈索引與4位亂數確保同毫秒 100% 零碰撞)
        const newItems = [];
        const baseTs = Date.now();
        prevItems.forEach((item, idx) => {
            const clone = JSON.parse(JSON.stringify(item));
            const rand4 = Math.floor(Math.random() * 9000) + 1000;
            clone.id = `bank_${baseTs}_${String(idx).padStart(2, '0')}_${rand4}`;
            clone.date = `${normalizedMonth}/01`;
            this.data.bankAssets.unshift(clone);
            newItems.push(clone);
        });

        if (!this.selectedBankMonth || this.selectedBankMonth < normalizedMonth) {
            this.selectedBankMonth = normalizedMonth;
        }

        if (newItems.length > 0) {
            const app = this.app || (typeof window !== 'undefined' ? window.app : this);
            if (typeof app.scheduleAutoSave === 'function') {
                app.scheduleAutoSave();
            }
        }

        return newItems;
    }

    getAvailableBankMonths() {
        const months = new Set();
        (this.data.bankAssets || []).forEach(b => {
            const m = (b.date || '').slice(0, 7);
            if (m) months.add(m);
        });
        return Array.from(months).sort((a, b) => b.localeCompare(a));
    }

    getLatestBankAssets() {
        // 先確保當前真實月份已自動開帳
        const currentMonth = this.getRealCurrentMonth();
        this.ensureBankAssetsForMonth(currentMonth);

        const months = this.getAvailableBankMonths();
        if (months.length === 0) return this.data.bankAssets || [];
        const latestM = months[0];
        return (this.data.bankAssets || []).filter(b => (b.date || '').startsWith(latestM));
    }

    onBankMonthSelect(month) {
        this.selectedBankMonth = month;
        this.renderBankTable();
        this.renderMetrics();
    }

    createMonthlySnapshot() {
        const today = new Date().toISOString().slice(0, 10).replace(/-/g, '/');
        const currentMonth = today.slice(0, 7);

        const latestItems = this.getLatestBankAssets();
        if (latestItems.length === 0) {
            this.showToast('尚無銀行紀錄可供複製', 'info');
            return;
        }

        let copied = 0;
        const baseTs = Date.now();
        latestItems.forEach((item, idx) => {
            const newItem = JSON.parse(JSON.stringify(item));
            const rand4 = Math.floor(Math.random() * 9000) + 1000;
            newItem.id = `bank_${baseTs}_${String(idx).padStart(2, '0')}_${rand4}`;
            newItem.date = today;
            this.data.bankAssets.unshift(newItem);
            copied++;
        });

        this.selectedBankMonth = currentMonth;
        this.scheduleAutoSave();
        this.renderAll();
        this.showToast(`已複製最新餘額並建立 ${currentMonth} 新月度快照 (${copied} 筆)`, 'success');
    }

    isCreditCardAccount(item) {
        if (!item) return false;
        const name = item.bankName || '';
        const twdAmt = parseFloat(item.twdAmount) || parseFloat(item.originalAmount) || 0;
        return item.accountType === '負債' || name.includes('信用卡') || name.includes('負債') || twdAmt < 0;
    }

    getAccountTypeMeta(accountType, isNegative = false, isCreditCard = false) {
        if (isCreditCard && !isNegative) {
            return {
                icon: '✅',
                text: '本期帳單已繳清',
                tagClass: 'success',
                style: 'background:rgba(16,185,129,0.18); color:#34d399; border:1px solid rgba(16,185,129,0.4); font-weight:700;'
            };
        }
        if (isNegative || accountType === '負債' || isCreditCard) {
            return {
                icon: '💳',
                text: '本期帳單應繳',
                tagClass: 'danger',
                style: 'background:rgba(239,68,68,0.15); color:#ef4444; border:1px solid rgba(239,68,68,0.3);'
            };
        }
        switch (accountType) {
            case '定存':
                return {
                    icon: '🏦',
                    text: '定期存款',
                    tagClass: 'warning',
                    style: 'background:rgba(245,158,11,0.15); color:#f59e0b; border:1px solid rgba(245,158,11,0.3);'
                };
            case '證券交割':
                return {
                    icon: '📈',
                    text: '證券交割',
                    tagClass: 'primary',
                    style: 'background:rgba(56,189,248,0.15); color:#38bdf8; border:1px solid rgba(56,189,248,0.3);'
                };
            case '外幣':
                return {
                    icon: '🌐',
                    text: '外幣帳戶',
                    tagClass: 'info',
                    style: 'background:rgba(168,85,247,0.15); color:#c084fc; border:1px solid rgba(168,85,247,0.3);'
                };
            case '活存':
            default:
                return {
                    icon: '💰',
                    text: '活存',
                    tagClass: 'bank',
                    style: 'background:rgba(16,185,129,0.15); color:#34d399; border:1px solid rgba(16,185,129,0.3);'
                };
        }
    }

    renderCreditCardSafetyAlert(items = [], activeMonth = '') {
        const alertBox = document.getElementById('creditCardSafetyAlertBox');
        if (!alertBox) return;

        const app = this.app || (typeof window !== 'undefined' ? window.app : this);
        const cardItems = items.filter(b => this.isCreditCardAccount(b));
        if (cardItems.length === 0) {
            alertBox.style.display = 'none';
            alertBox.innerHTML = '';
            return;
        }

        // 找出對應的活存扣款銀行餘額（例如「富邦信用卡」對應「富邦」）
        const depositItems = items.filter(b => !this.isCreditCardAccount(b) && (parseFloat(b.twdAmount) || 0) >= 0);
        const warnings = [];
        let totalUnbilledAllCards = 0;
        let totalActivePlans = 0;

        cardItems.forEach(card => {
            const cardName = card.bankName || '';
            const bd = (typeof app.getCardCycleBreakdown === 'function')
                ? app.getCardCycleBreakdown(cardName, activeMonth)
                : null;
            const dueAmt = bd ? bd.statementDue : Math.abs(Math.min(0, parseFloat(card.twdAmount) || 0));
            const basePrefix = cardName.replace(/信用卡|卡|負債/g, '').trim();
            const matchedBank = (bd && bd.autoPayAccount)
                ? (depositItems.find(d => d.bankName === bd.autoPayAccount) || depositItems.find(d => (d.bankName || '').includes(basePrefix)))
                : (basePrefix ? depositItems.find(d => (d.bankName || '').includes(basePrefix) || basePrefix.includes(d.bankName || '')) : null);

            if (dueAmt > 0 && matchedBank) {
                const bankBal = parseFloat(matchedBank.twdAmount) || 0;
                if (bankBal < dueAmt) {
                    warnings.push({
                        cardName,
                        dueAmt,
                        bankName: matchedBank.bankName,
                        bankBal,
                        shortfall: dueAmt - bankBal
                    });
                }
            }

            if (bd && bd.activeInstallmentCount > 0) {
                totalUnbilledAllCards += bd.unbilledInstallments;
                totalActivePlans += bd.activeInstallmentCount;
            } else if (typeof app.getCardInstallmentSummary === 'function') {
                const sum = app.getCardInstallmentSummary(cardName, activeMonth);
                if (sum && sum.activeCount > 0) {
                    totalUnbilledAllCards += sum.totalUnbilled;
                    totalActivePlans += sum.activeCount;
                }
            }
        });

        if (warnings.length === 0 && totalActivePlans === 0) {
            alertBox.style.display = 'none';
            alertBox.innerHTML = '';
            return;
        }

        let boxHtml = '';
        if (warnings.length > 0) {
            const warnLines = warnings.map(w =>
                `<span>⚠️ <strong>${w.cardName}</strong> 目前應繳 <strong class="mono" style="color:#ef4444;">$${Math.round(w.dueAmt).toLocaleString()}</strong>，但扣款戶「<strong>${w.bankName}</strong>」活存僅 <strong class="mono">$${Math.round(w.bankBal).toLocaleString()}</strong>（不足 <strong class="mono" style="color:#ef4444;">$${Math.round(w.shortfall).toLocaleString()}</strong>）</span>`
            ).join('<br>');

            boxHtml += `
            <div style="background:linear-gradient(90deg, rgba(239,68,68,0.14) 0%, rgba(245,158,11,0.08) 100%); border:1px solid rgba(239,68,68,0.35); border-radius:8px; padding:0.7rem 1rem; display:flex; justify-content:space-between; align-items:center; gap:0.75rem; flex-wrap:wrap; margin-bottom:${totalActivePlans > 0 ? '0.5rem' : '0'};">
                <div style="font-size:0.83rem; line-height:1.5; color:var(--text-main);">
                    <div style="font-weight:700; color:#ef4444; margin-bottom:0.2rem;">🚨 信用卡扣款水位預警（活存餘額低於應繳卡費）</div>
                    ${warnLines}
                </div>
                <div style="display:flex; gap:0.5rem; align-items:center;">
                    <button type="button" class="wb-btn sm" onclick="app.openInstallmentModal('${warnings[0].cardName}')" style="background:rgba(245,158,11,0.18); color:#f59e0b; border:1px solid rgba(245,158,11,0.4); font-weight:700;">🔧 校準本期卡費</button>
                </div>
            </div>`;
        }

        if (totalActivePlans > 0) {
            boxHtml += `
            <div style="background:linear-gradient(90deg, rgba(245,158,11,0.12) 0%, rgba(14,165,233,0.08) 100%); border:1px solid rgba(245,158,11,0.3); border-radius:8px; padding:0.6rem 1rem; display:flex; justify-content:space-between; align-items:center; gap:0.75rem; flex-wrap:wrap;">
                <span style="font-size:0.82rem; color:var(--text-main);">
                    🔒 <strong>信用卡進行中分期備忘：</strong>目前共有 <strong>${totalActivePlans} 筆</strong>分期，尚未扣款之未來總尾款為 <strong class="mono" style="color:#f59e0b;">$${Math.round(totalUnbilledAllCards).toLocaleString()}</strong>。
                </span>
                <button type="button" class="wb-btn sm primary" onclick="app.openInstallmentModal()" style="font-size:0.76rem; padding:0.25rem 0.65rem;">📋 檢視分期備忘清單</button>
            </div>`;
        }

        alertBox.style.display = 'block';
        alertBox.innerHTML = boxHtml;
    }

    renderBankTable() {
        const monthSelect = document.getElementById('bankMonthSelect');
        const tbody = document.getElementById('bankTableBody');
        const summaryStats = document.getElementById('bankSummaryStats');
        if (!tbody) return;

        const currentRealMonth = this.getRealCurrentMonth();
        this.ensureBankAssetsForMonth(currentRealMonth);
        const months = this.getAvailableBankMonths();
        if (monthSelect) {
            monthSelect.innerHTML = months.map(m => {
                const isCurrent = m === currentRealMonth;
                const label = isCurrent ? `⚡ ${m} (當期即時動態帳本)` : `📁 ${m} (月末結算快照)`;
                return `<option value="${m}" ${m === this.selectedBankMonth ? 'selected' : ''}>${label}</option>`;
            }).join('');
        }

        const activeMonth = this.selectedBankMonth || (months.length > 0 ? months[0] : '');
        // 排除舊系統中的股票/ETF 虛擬帳戶，避免與股票現值重複統計
        const items = (this.data.bankAssets || [])
            .filter(b => (b.date || '').startsWith(activeMonth))
            .filter(b => {
                const name = b.bankName || '';
                return !(name.includes('股票') || name.includes('ETF'));
            });

        // 分類統計：存款 (正數) 與 負債/信用卡 (扣除未來分期尾款後之本期應繳)
        const app = this.app || (typeof window !== 'undefined' ? window.app : this);
        let depositTotal = 0, depositCount = 0;
        let liabilityTotal = 0, liabilityCount = 0;
        let totalFutureTail = 0;
        let totalCurrentTermInst = 0;

        items.forEach(b => {
            const isIncluded = b.includeInTotal !== false;
            const twdAmt = parseFloat(b.twdAmount) || parseFloat(b.originalAmount) || 0;
            const isCard = this.isCreditCardAccount(b);
            if (isIncluded) {
                if (twdAmt < 0 || isCard) {
                    liabilityCount++;
                    const bd = (isCard && typeof app.getCardCycleBreakdown === 'function')
                        ? app.getCardCycleBreakdown(b.bankName, activeMonth)
                        : null;
                    if (bd) {
                        liabilityTotal -= Math.max(0, bd.statementDue);
                        totalFutureTail += Math.max(0, bd.futureInstallmentTail);
                        totalCurrentTermInst += Math.max(0, bd.currentTermInstallments);
                    } else {
                        liabilityTotal += Math.min(0, twdAmt);
                    }
                } else {
                    depositTotal += twdAmt;
                    depositCount++;
                }
            }
        });

        const netLiquidCash = depositTotal + liabilityTotal;

        // 更新頂部 3 大流動性 KPI 看板
        const elDepTotal = document.getElementById('bankKpiDepositTotal');
        const elDepCount = document.getElementById('bankKpiDepositCount');
        const elLiabTotal = document.getElementById('bankKpiLiabilityTotal');
        const elLiabCount = document.getElementById('bankKpiLiabilityCount');
        const elNetCash = document.getElementById('bankKpiNetLiquidCash');

        if (elDepTotal) elDepTotal.textContent = `$${Math.round(depositTotal).toLocaleString()}`;
        if (elDepCount) elDepCount.textContent = `${depositCount} 個存款帳戶`;
        if (elLiabTotal) {
            elLiabTotal.textContent = liabilityTotal === 0 ? '✅ $0 (本期已繳清)' : `-$${Math.round(Math.abs(liabilityTotal)).toLocaleString()}`;
            elLiabTotal.style.color = liabilityTotal === 0 ? 'var(--success)' : 'var(--danger)';
        }
        if (elLiabCount) {
            if (totalFutureTail > 0) {
                elLiabCount.textContent = `${liabilityCount} 個信用卡帳戶 (未來尾款: $${Math.round(totalFutureTail).toLocaleString()})`;
            } else {
                elLiabCount.textContent = `${liabilityCount} 個信用卡/負債帳戶`;
            }
        }
        if (elNetCash) elNetCash.textContent = `$${Math.round(netLiquidCash).toLocaleString()}`;

        // 渲染信用卡扣款水位預警與分期雙軌隔離橫幅
        this.renderCreditCardSafetyAlert(items, activeMonth);

        // 依折合台幣金額由大到小降冪排序 (大額主力帳戶置頂)
        const sortedItems = [...items].sort((a, b) => {
            const amtA = parseFloat(a.twdAmount) || parseFloat(a.originalAmount) || 0;
            const amtB = parseFloat(b.twdAmount) || parseFloat(b.originalAmount) || 0;
            return amtB - amtA;
        });

        if (summaryStats) {
            const excludedCount = items.filter(b => b.includeInTotal === false).length;
            const excludedText = excludedCount > 0 ? ` ｜ 專款不計入: ${excludedCount} 帳戶` : '';
            const futureText = totalFutureTail > 0 ? ` ｜ 未來分期尾款: $${Math.round(totalFutureTail).toLocaleString()}` : '';
            summaryStats.textContent = `當期總計 ${items.length} 帳戶${excludedText} ｜ 純存款: $${Math.round(depositTotal).toLocaleString()} ｜ 本期應繳卡費: $${Math.round(liabilityTotal).toLocaleString()} ｜ 淨流動資金: $${Math.round(netLiquidCash).toLocaleString()}${futureText}`;
        }

        // 渲染各大銀行存款佔比甜甜圈圖與排行清單
        this.renderBankShareChart(sortedItems, depositTotal, liabilityTotal);

        if (sortedItems.length === 0) {
            tbody.innerHTML = `<tr><td colspan="9" style="text-align:center; padding:2rem; color:var(--text-muted);">本月快照尚無帳戶資料</td></tr>`;
            return;
        }

        let html = '';
        sortedItems.forEach(item => {
            const originalAmt = parseFloat(item.originalAmount) || 0;
            const twdAmt = parseFloat(item.twdAmount) || 0;
            const isNegative = twdAmt < 0;
            const isCard = this.isCreditCardAccount(item);
            const isExcluded = item.includeInTotal === false;
            const bd = (isCard && typeof app.getCardCycleBreakdown === 'function')
                ? app.getCardCycleBreakdown(item.bankName, activeMonth)
                : null;
            // 若本期已出帳應繳 (statementDue) 為 0，代表本期帳單已繳清
            const isStatementUnpaid = isCard ? (bd ? bd.statementDue > 0 : isNegative) : isNegative;
            const amtColor = isExcluded
                ? 'var(--text-muted)'
                : (isNegative ? 'var(--danger)' : (isCard && twdAmt === 0 ? 'var(--success)' : '#38bdf8'));
            const meta = this.getAccountTypeMeta(item.accountType, isStatementUnpaid, isCard);

            // 帳戶類型欄：統一只放類型主徽章 (與專款標記)，確保整欄寬度一致不歪斜
            const tagHtml = `<span class="wb-tag" style="${meta.style}; display:inline-flex; align-items:center; justify-content:center; min-width:110px;">${meta.icon} ${meta.text}</span>` +
                (isExcluded ? ` <span class="wb-tag" style="background:rgba(255,255,255,0.06); color:var(--text-muted); border:1px solid rgba(255,255,255,0.12);" title="此帳戶為專款或受限資金，不計入存款總額與淨值計算">專款/不計入</span>` : '');

            // 備註欄：針對信用卡顯示「🔒 進行中分期尾款」備忘與「🔧 快速校準」膠囊
            const noteParts = [];
            if (isCard) {
                if (bd && bd.futureInstallmentTail > 0) {
                    noteParts.push(`<span class="wb-tag" onclick="event.stopPropagation(); app.openInstallmentModal('${item.bankName}')" style="cursor:pointer; background:rgba(245,158,11,0.15); color:#f59e0b; border:1px solid rgba(245,158,11,0.35); font-size:0.72rem; padding:0.15rem 0.5rem;" title="點擊檢視進行中的分期備忘清單">🔒 未來尾款: $${Math.round(bd.futureInstallmentTail).toLocaleString()} (當期分期 $${Math.round(bd.currentTermInstallments).toLocaleString()} 已計入應繳) ▸</span>`);
                } else if (typeof app.getCardInstallmentSummary === 'function') {
                    const instSummary = app.getCardInstallmentSummary(item.bankName, activeMonth);
                    if (instSummary && instSummary.activeCount > 0) {
                        noteParts.push(`<span class="wb-tag" onclick="event.stopPropagation(); app.openInstallmentModal('${item.bankName}')" style="cursor:pointer; background:rgba(245,158,11,0.15); color:#f59e0b; border:1px solid rgba(245,158,11,0.35); font-size:0.72rem; padding:0.15rem 0.5rem;" title="點擊檢視進行中的分期備忘清單">🔒 進行中分期: $${Math.round(instSummary.totalUnbilled).toLocaleString()} (${instSummary.activeCount}筆) ▸</span>`);
                    }
                }
                noteParts.push(`<span class="wb-tag" onclick="event.stopPropagation(); app.openInstallmentModal('${item.bankName}')" style="cursor:pointer; background:rgba(56,189,248,0.1); color:#38bdf8; border:1px solid rgba(56,189,248,0.28); font-size:0.72rem; padding:0.15rem 0.45rem;" title="點擊校準卡面應繳餘額或管理分期備忘">🔧 校準/分期</span>`);
            }
            if (item.note) {
                noteParts.push(`<span>${item.note}</span>`);
            }
            const noteCellHtml = `<div style="display:flex; align-items:center; gap:0.4rem; flex-wrap:wrap;">${noteParts.join('')}</div>`;

            const rowStyle = isExcluded ? 'style="opacity: 0.72;"' : '';
            // 折合台幣欄：若是信用卡且已拆分本期應繳，優先呈現本期應繳，下方附註卡面總額
            let twdDisplay = '';
            if (isCard && bd && bd.statementDue !== undefined) {
                const dueDisplay = bd.statementDue === 0 ? '$0' : `-$${Math.round(bd.statementDue).toLocaleString()}`;
                const cardTotalSub = (bd.futureInstallmentTail > 0)
                    ? `<div style="font-size:0.7rem; color:var(--text-muted); font-weight:normal;">(卡面總欠款: -$${Math.round(Math.abs(twdAmt)).toLocaleString()})</div>`
                    : '';
                twdDisplay = `${dueDisplay}${cardTotalSub}`;
            } else {
                twdDisplay = `${isNegative ? '-' : ''}$${Math.round(Math.abs(twdAmt)).toLocaleString()}`;
            }

            html += `
            <tr class="wb-inventory-row" ${rowStyle} onclick="app.openBankDrawerForEdit('${item.id}')">
                <td class="mono">${item.date || ''}</td>
                <td><strong>${item.bankName || ''}</strong></td>
                <td style="white-space:nowrap;">${tagHtml}</td>
                <td class="mono">${item.currency || 'TWD'}</td>
                <td class="text-right mono">${isNegative ? '-' : ''}${Math.abs(originalAmt).toLocaleString()}</td>
                <td class="text-right mono">${item.exchangeRate || 1.0}</td>
                <td class="text-right mono" style="font-weight:700; color:${amtColor};">${twdDisplay}</td>
                <td style="color:var(--text-muted); font-size:0.82rem;">${noteCellHtml}</td>
                <td style="text-align:center; white-space:nowrap;">
                    <div style="display:inline-flex; align-items:center; justify-content:center; gap:0.35rem;">
                        <button class="wb-btn sm primary" onclick="event.stopPropagation(); app.openAccountReconDrawer('${item.bankName}')" title="查看該帳戶月度收支、轉帳與結餘對帳流水">📊 對帳</button>
                        <button class="wb-btn sm" onclick="event.stopPropagation(); app.openBankDrawerForEdit('${item.id}')">✏️ 編輯</button>
                        <button class="wb-btn sm danger" onclick="event.stopPropagation(); app.deleteBankAsset('${item.id}')">🗑️</button>
                    </div>
                </td>
            </tr>`;
        });
        tbody.innerHTML = html;
    }

    renderBankShareChart(sortedItems = [], totalDeposit = 0, totalLiability = 0) {
        const canvas = document.getElementById('bankShareChart');
        const rankList = document.getElementById('bankRankList');
        const badgeDeposit = document.getElementById('bankTotalDepositBadge');
        const badgeCount = document.getElementById('bankAccountCountBadge');
        if (!canvas) return;

        if (badgeDeposit) {
            badgeDeposit.textContent = `純存款: $${Math.round(totalDeposit).toLocaleString()}`;
        }
        if (badgeCount) {
            badgeCount.textContent = `共 ${sortedItems.length} 個帳戶`;
        }

        // 正數純存款 (僅計入勾選「列入總存款」之項目，用於圓餅圖切片分析與主力排行)
        const positiveItems = sortedItems.filter(item => item.includeInTotal !== false && !this.isCreditCardAccount(item) && (parseFloat(item.twdAmount) || 0) > 0);
        // 負債/信用卡帳戶 (含未繳與本期已繳清 $0 之信用卡)
        const debtItems = sortedItems.filter(item => item.includeInTotal !== false && (this.isCreditCardAccount(item) || (parseFloat(item.twdAmount) || 0) < 0));
        // 備用無餘額存款帳戶 ($0 且非信用卡)
        const zeroItems = sortedItems.filter(item => item.includeInTotal !== false && !this.isCreditCardAccount(item) && (parseFloat(item.twdAmount) || 0) === 0);
        // 專款不計入總額之帳戶
        const excludedItems = sortedItems.filter(item => item.includeInTotal === false);

        if (this.charts.bankShare) {
            this.charts.bankShare.destroy();
            this.charts.bankShare = null;
        }

        const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
        const textColor = isDark ? '#94a3b8' : '#64748b';

        const palette = [
            '#0ea5e9', '#3b82f6', '#6366f1', '#8b5cf6', '#a855f7',
            '#d946ef', '#ec4899', '#f43f5e', '#10b981', '#14b8a6',
            '#06b6d4', '#f59e0b', '#84cc16'
        ];

        const labels = positiveItems.map(item => {
            const val = parseFloat(item.twdAmount) || 0;
            const pct = totalDeposit > 0 ? ((val / totalDeposit) * 100).toFixed(1) : '0.0';
            return `${item.bankName} (${pct}%)`;
        });
        const dataValues = positiveItems.map(item => Math.round(parseFloat(item.twdAmount) || 0));
        const colors = positiveItems.map((_, i) => palette[i % palette.length]);

        // 圓心自訂插件：在甜甜圈圖中心繪製純存款總計
        const bankCenterPlugin = {
            id: 'bankCenterText',
            beforeDraw: (chart) => {
                const { width, height, ctx } = chart;
                ctx.save();
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                const centerX = width / 2;
                const chartArea = chart.chartArea;
                const centerY = chartArea ? (chartArea.top + chartArea.bottom) / 2 : height / 2;

                ctx.font = '500 11px "Noto Sans TC", sans-serif';
                ctx.fillStyle = textColor;
                ctx.fillText('純存款總額', centerX, centerY - 11);

                ctx.font = '700 16px "Roboto Mono", monospace';
                ctx.fillStyle = '#38bdf8';
                ctx.fillText(`$${Math.round(totalDeposit).toLocaleString()}`, centerX, centerY + 12);
                ctx.restore();
            }
        };

        const bankChartPlugins = [bankCenterPlugin];
        if (typeof ChartDataLabels !== 'undefined') {
            bankChartPlugins.push(ChartDataLabels);
        }

        const ctx = canvas.getContext('2d');
        if (positiveItems.length > 0) {
            this.charts.bankShare = new Chart(ctx, {
                type: 'doughnut',
                plugins: bankChartPlugins,
                data: {
                    labels: labels,
                    datasets: [{
                        data: dataValues,
                        backgroundColor: colors,
                        borderWidth: 2,
                        borderColor: isDark ? '#1e293b' : '#ffffff'
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    cutout: '62%',
                    plugins: {
                        legend: {
                            display: true,
                            position: 'bottom',
                            labels: {
                                color: textColor,
                                font: { family: "'Noto Sans TC', sans-serif", size: 11 },
                                boxWidth: 10,
                                padding: 8
                            }
                        },
                        tooltip: {
                            callbacks: {
                                label: (context) => {
                                    const val = context.raw || 0;
                                    const pct = totalDeposit > 0 ? ((val / totalDeposit) * 100).toFixed(1) : 0;
                                    const labelName = context.label ? context.label.split(' (')[0] : '';
                                    return ` ${labelName}: $${val.toLocaleString()} (${pct}%)`;
                                }
                            }
                        },
                        datalabels: {
                            display: (context) => {
                                const val = context.dataset.data[context.dataIndex] || 0;
                                const pct = totalDeposit > 0 ? (val / totalDeposit) * 100 : 0;
                                return pct >= 6; // 大於等於 6% 才在切片上繪製標籤，避免重疊
                            },
                            color: '#ffffff',
                            font: {
                                weight: 'bold',
                                size: 11,
                                family: "'Roboto Mono', 'Noto Sans TC', sans-serif"
                            },
                            formatter: (val) => {
                                const pct = totalDeposit > 0 ? ((val / totalDeposit) * 100).toFixed(1) : 0;
                                return `${pct}%`;
                            },
                            textShadowBlur: 3,
                            textShadowColor: 'rgba(0,0,0,0.7)'
                        }
                    }
                }
            });
        }

        // 渲染右側資金分佈排行清單 (主力存款、負債警戒、備用帳戶清晰分組)
        if (rankList) {
            if (sortedItems.length === 0) {
                rankList.innerHTML = `<div style="text-align:center; padding:2rem; color:var(--text-muted);">無帳戶資料</div>`;
                return;
            }

            let rankHtml = '';

            // 1. 主力正數存款排行 (依金額降冪置頂)
            positiveItems.forEach((item, idx) => {
                const amt = parseFloat(item.twdAmount) || 0;
                const pct = totalDeposit > 0 ? ((amt / totalDeposit) * 100).toFixed(1) : '0.0';
                const dotColor = palette[idx % palette.length];

                rankHtml += `
                <div style="background:rgba(255,255,255,0.02); padding:0.45rem 0.65rem; border-radius:6px; border:1px solid rgba(255,255,255,0.05);">
                    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.25rem;">
                        <div style="display:flex; align-items:center; gap:0.4rem;">
                            <span class="mono" style="font-size:0.75rem; font-weight:700; color:var(--text-muted); width:16px;">#${idx + 1}</span>
                            <span style="display:inline-block; width:8px; height:8px; border-radius:50%; background:${dotColor};"></span>
                            <span style="font-weight:600; font-size:0.85rem;">${item.bankName}</span>
                            <span class="wb-tag" style="${this.getAccountTypeMeta(item.accountType, false).style}; font-size:0.68rem; padding:0.1rem 0.35rem;">${this.getAccountTypeMeta(item.accountType, false).icon} ${this.getAccountTypeMeta(item.accountType, false).text}</span>
                        </div>
                        <div style="text-align:right;">
                            <span class="mono" style="font-weight:700; font-size:0.88rem; color:#38bdf8;">$${Math.round(amt).toLocaleString()}</span>
                            <span style="font-size:0.75rem; color:var(--text-muted); margin-left:0.3rem;">(${pct}%)</span>
                        </div>
                    </div>
                    <div style="height:4px; background:rgba(255,255,255,0.08); border-radius:2px; overflow:hidden;">
                        <div style="width:${pct}%; height:100%; background:${dotColor}; border-radius:2px;"></div>
                    </div>
                </div>`;
            });

            // 2. 信用卡應繳負債與繳清狀態專區 (若有信用卡或負債帳戶)
            if (debtItems.length > 0) {
                const absTotalLiab = Math.abs(totalLiability);
                const app = this.app || (typeof window !== 'undefined' ? window.app : this);
                const activeMonth = this.selectedBankMonth || this.getRealCurrentMonth();
                const headerColor = absTotalLiab === 0 ? 'var(--success)' : 'var(--danger)';
                const headerSummary = absTotalLiab === 0 ? '✅ 本期帳單全數繳清 ($0)' : `小計 -$${Math.round(absTotalLiab).toLocaleString()}`;

                rankHtml += `
                <div style="margin-top:0.35rem; padding-top:0.4rem; border-top:1px dashed rgba(239,68,68,0.3);">
                    <div style="font-size:0.75rem; font-weight:700; color:${headerColor}; margin-bottom:0.3rem; display:flex; justify-content:space-between;">
                        <span>💳 信用卡本期帳單與分期狀態</span>
                        <span class="mono">${headerSummary}</span>
                    </div>`;

                debtItems.forEach(item => {
                    const amt = parseFloat(item.twdAmount) || 0;
                    const absAmt = Math.abs(amt);
                    const isSettled = amt >= 0;
                    const debtPct = absTotalLiab > 0 ? ((absAmt / absTotalLiab) * 100).toFixed(1) : '0.0';

                    let instHint = '';
                    if (typeof app.getCardInstallmentSummary === 'function') {
                        const instSum = app.getCardInstallmentSummary(item.bankName, activeMonth);
                        if (instSum && instSum.activeCount > 0) {
                            instHint = ` <span class="wb-tag" style="background:rgba(245,158,11,0.15); color:#f59e0b; font-size:0.65rem; padding:0.06rem 0.3rem;">🔒未到期 $${Math.round(instSum.totalUnbilled).toLocaleString()}</span>`;
                        }
                    }

                    if (isSettled) {
                        rankHtml += `
                        <div style="background:rgba(16,185,129,0.06); padding:0.4rem 0.65rem; border-radius:6px; border:1px solid rgba(16,185,129,0.25); margin-bottom:0.35rem;">
                            <div style="display:flex; justify-content:space-between; align-items:center;">
                                <div style="display:flex; align-items:center; gap:0.4rem; flex-wrap:wrap;">
                                    <span style="display:inline-block; width:8px; height:8px; border-radius:50%; background:var(--success);"></span>
                                    <span style="font-weight:600; font-size:0.83rem;">${item.bankName}</span>
                                    <span class="wb-tag success" style="font-size:0.65rem; padding:0.08rem 0.35rem;">✅ 本期已繳清</span>
                                    ${instHint}
                                </div>
                                <div style="text-align:right;">
                                    <span class="mono" style="font-weight:700; font-size:0.85rem; color:var(--success);">$0</span>
                                </div>
                            </div>
                        </div>`;
                    } else {
                        rankHtml += `
                        <div style="background:rgba(239,68,68,0.04); padding:0.4rem 0.65rem; border-radius:6px; border:1px solid rgba(239,68,68,0.15); margin-bottom:0.35rem;">
                            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.2rem;">
                                <div style="display:flex; align-items:center; gap:0.4rem; flex-wrap:wrap;">
                                    <span style="display:inline-block; width:8px; height:8px; border-radius:50%; background:var(--danger);"></span>
                                    <span style="font-weight:600; font-size:0.83rem;">${item.bankName}</span>
                                    <span class="wb-tag danger" style="font-size:0.65rem; padding:0.08rem 0.3rem;">本期應繳</span>
                                    ${instHint}
                                </div>
                                <div style="text-align:right;">
                                    <span class="mono" style="font-weight:700; font-size:0.85rem; color:var(--danger);">-$${Math.round(absAmt).toLocaleString()}</span>
                                    <span style="font-size:0.73rem; color:var(--text-muted); margin-left:0.3rem;">(${debtPct}%)</span>
                                </div>
                            </div>
                            <div style="height:3px; background:rgba(239,68,68,0.15); border-radius:2px; overflow:hidden;">
                                <div style="width:${debtPct}%; height:100%; background:var(--danger); border-radius:2px;"></div>
                            </div>
                        </div>`;
                    }
                });

                rankHtml += `</div>`;
            }

            // 3. 備用零餘額帳戶 ($0)
            if (zeroItems.length > 0) {
                const zeroNames = zeroItems.map(z => z.bankName).join('、');
                rankHtml += `
                <div style="font-size:0.73rem; color:var(--text-muted); padding:0.25rem 0.4rem; background:rgba(255,255,255,0.01); border-radius:4px; border:1px solid rgba(255,255,255,0.03); margin-top:0.3rem;">
                    ⚪ 備用無餘額帳戶 (${zeroItems.length} 個): ${zeroNames} ($0)
                </div>`;
            }

            // 4. 專款與不計入總額之帳戶
            if (excludedItems.length > 0) {
                const excludedNames = excludedItems.map(z => `${z.bankName} ($${Math.round(parseFloat(z.twdAmount) || 0).toLocaleString()})`).join('、');
                rankHtml += `
                <div style="font-size:0.73rem; color:var(--text-muted); padding:0.25rem 0.4rem; background:rgba(255,255,255,0.02); border-radius:4px; border:1px solid rgba(255,255,255,0.06); margin-top:0.3rem;">
                    🔒 專款/不計入總額 (${excludedItems.length} 個): ${excludedNames}
                </div>`;
            }

            rankList.innerHTML = rankHtml;
            rankList.scrollTop = 0; // 確保滾動條預設置頂，優先看到排名第 1 的主力存款！
        }
    }

}

if (typeof window !== "undefined") {
    window.BankView = BankView;
}
