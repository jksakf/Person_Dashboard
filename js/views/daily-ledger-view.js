/**
 * 個人資產一體化工作台 - 天天記帳視圖模組 (DailyLedgerView: 收支月曆熱力圖、當日時間軸明細與雙軌銀行連動)
 * 編碼：UTF-8 with BOM
 */

class DailyLedgerView {
    constructor(app) {
        this.app = app;
        this.currentMonth = this.getCurrentMonthStr();
        this.selectedDate = this.getTodayDateStr();
        
        // 常用分類定義
        this.categories = {
            expense: ['🍜 飲食', '🚗 交通', '🛍️ 購物', '☕ 飲品點心', '🏠 居住水電', '🎬 休閒娛樂', '💊 醫療保健', '📚 學習教育', '📱 通信網路', '📦 其他支出'],
            income: ['💼 薪資', '🎁 年終獎金', '📈 投資收益', '🤝 兼職外快', '🧧 禮金紅包', '💵 其他收入'],
            transfer: ['🔄 帳戶互轉', '💳 繳信用卡費', '📉 證券交割存入', '💰 提領現金']
        };
        this.categoryChart = null;
        this.selectedReimbIds = new Set();
        this.reimbGroupCollapsed = {};
    }

    get data() {
        if (this._data) return this._data;
        if (this.app && this.app.data) return this.app.data;
        if (typeof window !== 'undefined' && window.app && window.app.data) return window.app.data;
        return { dailyRecords: [], meta: {} };
    }
    set data(val) {
        this._data = val;
    }

    getTodayDateStr() {
        const now = new Date();
        const y = now.getFullYear();
        const m = String(now.getMonth() + 1).padStart(2, '0');
        const d = String(now.getDate()).padStart(2, '0');
        return `${y}/${m}/${d}`;
    }

    getCurrentMonthStr() {
        const now = new Date();
        const y = now.getFullYear();
        const m = String(now.getMonth() + 1).padStart(2, '0');
        return `${y}-${m}`;
    }

    // ==========================================
    // 渲染天天記帳主畫面 (月曆 + 當日流水)
    // ==========================================
    renderDailyLedger() {
        if (!this.currentMonth) this.currentMonth = this.getCurrentMonthStr();
        if (!this.selectedDate) this.selectedDate = this.getTodayDateStr();
        const records = this.data.dailyRecords || [];
        const monthPrefix = this.currentMonth.replace('-', '/'); // '2026/10'

        // 1. 當月收支指標彙總計算
        let totalExpense = 0;
        let totalIncome = 0;
        let monthRecordCount = 0;

        records.forEach(r => {
            if ((r.date || '').startsWith(monthPrefix)) {
                monthRecordCount++;
                const amt = parseFloat(r.amount) || 0;
                if (r.type === 'expense') {
                    const reimb = Math.min(amt, Math.max(0, parseFloat(r.reimbursableAmount) || 0));
                    totalExpense += (amt - reimb);
                } else if (r.type === 'income') {
                    const reimb = Math.min(amt, Math.max(0, parseFloat(r.reimbursableAmount) || 0));
                    totalIncome += (amt - reimb);
                }
            }
        });

        const netSavings = totalIncome - totalExpense;
        const savingsRate = totalIncome > 0 ? ((netSavings / totalIncome) * 100).toFixed(1) : '0.0';

        // 2. 更新頂部月度戰報看板
        const titleEl = document.getElementById('calMonthTitle');
        if (titleEl) {
            const [y, m] = this.currentMonth.split('-');
            titleEl.textContent = `${y} 年 ${parseInt(m, 10)} 月`;
        }

        const expEl = document.getElementById('calTotalExpense');
        const incEl = document.getElementById('calTotalIncome');
        const savEl = document.getElementById('calNetSavings');
        const rateEl = document.getElementById('calSavingsRate');
        const countEl = document.getElementById('calRecordCount');

        if (expEl) expEl.textContent = `-$${Math.round(totalExpense).toLocaleString()}`;
        if (incEl) incEl.textContent = `+$${Math.round(totalIncome).toLocaleString()}`;
        if (savEl) {
            savEl.textContent = `${netSavings >= 0 ? '+' : '-'}$${Math.abs(Math.round(netSavings)).toLocaleString()}`;
            savEl.style.color = netSavings >= 0 ? 'var(--success)' : 'var(--danger)';
        }
        if (rateEl) rateEl.textContent = `${savingsRate}%`;
        if (countEl) countEl.textContent = `${monthRecordCount} 筆`;

        // 3. 方案 A：整合月度預算至支出膠囊
        this.renderBudgetMiniStats(totalExpense);

        // 4. 方案 A：更新待執行排程紅點徽章 (不佔用版面高度)
        this.renderRecurringBadge(monthPrefix);

        // 5. 渲染月曆網格 (直接位於頂部核心主視覺)
        this.renderCalendarGrid(records, monthPrefix);

        // 6. 渲染右側當日時間軸流水
        this.renderTimelineFeed(records);

        // 7. 渲染當月支出分類結構分析圖與排行榜
        this.renderCategoryAnalytics(records, monthPrefix);

        // 8. 渲染代墊款待核銷中心看板 (按對象分組折疊 ＋ 批次浮動結算條)
        this.renderReimbursementCenter(records);
    }

    // ==========================================
    // 渲染當月月曆網格 (含熱力圖邊線與金額)
    // ==========================================
    renderCalendarGrid(records, monthPrefix) {
        const gridEl = document.getElementById('calendarDaysGrid');
        if (!gridEl) return;

        const [yearStr, monthStr] = this.currentMonth.split('-');
        const year = parseInt(yearStr, 10);
        const month = parseInt(monthStr, 10); // 1-12

        // 本月第一天與最後一天
        const firstDayIndex = new Date(year, month - 1, 1).getDay(); // 0(日) - 6(六)
        const daysInMonth = new Date(year, month, 0).getDate();
        const daysInPrevMonth = new Date(year, month - 1, 0).getDate();

        // 整理當月各日期的支出、收入與轉帳
        const dailySummary = {};
        records.forEach(r => {
            if ((r.date || '').startsWith(monthPrefix)) {
                const d = r.date;
                if (!dailySummary[d]) {
                    dailySummary[d] = { expense: 0, income: 0, hasTransfer: false };
                }
                const amt = parseFloat(r.amount) || 0;
                if (r.type === 'expense') {
                    const reimb = Math.min(amt, Math.max(0, parseFloat(r.reimbursableAmount) || 0));
                    dailySummary[d].expense += (amt - reimb);
                } else if (r.type === 'income') {
                    const reimb = Math.min(amt, Math.max(0, parseFloat(r.reimbursableAmount) || 0));
                    dailySummary[d].income += (amt - reimb);
                } else if (r.type === 'transfer') {
                    dailySummary[d].hasTransfer = true;
                }
            }
        });

        const todayStr = new Date().toISOString().slice(0, 10).replace(/-/g, '/');
        let html = '';

        // 1. 上個月填充格子
        for (let i = firstDayIndex - 1; i >= 0; i--) {
            const prevDayNum = daysInPrevMonth - i;
            html += `
            <div class="wb-calendar-day other-month">
                <div class="wb-day-header">
                    <span class="wb-day-number">${prevDayNum}</span>
                </div>
            </div>`;
        }

        // 2. 本月各日期格子
        for (let day = 1; day <= daysInMonth; day++) {
            const dayFormatted = day < 10 ? `0${day}` : `${day}`;
            const fullDateStr = `${monthPrefix}/${dayFormatted}`;
            const summary = dailySummary[fullDateStr] || { expense: 0, income: 0, hasTransfer: false };
            const isSelected = this.selectedDate === fullDateStr;
            const isToday = todayStr === fullDateStr;

            const exp = summary.expense || 0;
            const inc = summary.income || 0;
            const net = inc - exp;
            const hasExp = exp > 0;
            const hasInc = inc > 0;

            // 組織當日金額與乾淨直觀排版
            let amountHtml = '';
            let titleText = `${fullDateStr}`;

            if (hasInc && hasExp) {
                // 雙向收支：淨額為主視覺，下方纖細並列收支明細
                const netSign = net >= 0 ? '+' : '-';
                const netClass = net >= 0 ? 'net-positive' : 'net-negative';
                titleText += ` ｜ 收入: +$${Math.round(inc).toLocaleString()} ｜ 支出: -$${Math.round(exp).toLocaleString()} ｜ 淨收支: ${netSign}$${Math.round(Math.abs(net)).toLocaleString()}`;
                amountHtml = `
                <div class="wb-day-hero-net ${netClass}">
                    ${netSign}$${Math.round(Math.abs(net)).toLocaleString()}
                </div>
                <div class="wb-day-hairline-breakdown">
                    <span class="wb-hairline-inc">+${Math.round(inc).toLocaleString()}</span>
                    <span class="wb-hairline-sep">｜</span>
                    <span class="wb-hairline-exp">-${Math.round(exp).toLocaleString()}</span>
                </div>`;
            } else if (hasInc) {
                // 純收入
                titleText += ` ｜ 當日收入: +$${Math.round(inc).toLocaleString()}`;
                amountHtml = `
                <div class="wb-day-hero-net net-positive">
                    +$${Math.round(inc).toLocaleString()}
                </div>`;
            } else if (hasExp) {
                // 純支出
                titleText += ` ｜ 當日支出: -$${Math.round(exp).toLocaleString()}`;
                amountHtml = `
                <div class="wb-day-hero-net net-negative">
                    -$${Math.round(exp).toLocaleString()}
                </div>`;
            } else if (summary.hasTransfer) {
                titleText += ` ｜ 帳戶轉帳`;
                amountHtml = `<div class="wb-day-transfer-tag">🔄 轉帳</div>`;
            }

            html += `
            <div class="wb-calendar-day ${isSelected ? 'selected' : ''} ${isToday ? 'today' : ''}" 
                 onclick="app.selectLedgerDate('${fullDateStr}')"
                 title="${titleText}">
                <div class="wb-day-header">
                    <span class="wb-day-number">${day}</span>
                </div>
                <div class="wb-day-body">
                    ${amountHtml}
                </div>
            </div>`;
        }

        // 3. 次月填充格子 (維持完整 35 或 42 格)
        const totalRendered = firstDayIndex + daysInMonth;
        const totalCells = totalRendered > 35 ? 42 : 35;
        const nextMonthPadding = totalCells - totalRendered;
        for (let j = 1; j <= nextMonthPadding; j++) {
            html += `
            <div class="wb-calendar-day other-month">
                <div class="wb-day-header">
                    <span class="wb-day-number">${j}</span>
                </div>
            </div>`;
        }

        gridEl.innerHTML = html;
    }

    // ==========================================
    // 渲染右側選中日期的時間軸流水明細
    // ==========================================
    renderTimelineFeed(records) {
        const feedEl = document.getElementById('timelineRecordFeed');
        const titleEl = document.getElementById('timelineSelectedDateTitle');
        const dayTotalEl = document.getElementById('timelineDayTotal');
        if (!feedEl) return;

        // 計算選中日期的星期幾
        const [y, m, d] = this.selectedDate.split('/').map(n => parseInt(n, 10));
        const dateObj = new Date(y, m - 1, d);
        const weekdays = ['日', '一', '二', '三', '四', '五', '六'];
        const weekdayStr = weekdays[dateObj.getDay()] || '';

        if (titleEl) {
            titleEl.textContent = `📝 ${this.selectedDate} (${weekdayStr}) 記帳明細`;
        }

        // 篩選當日明細
        const dayRecords = records.filter(r => r.date === this.selectedDate);
        let dayExpense = 0;
        let dayIncome = 0;

        dayRecords.forEach(r => {
            const amt = parseFloat(r.amount) || 0;
            if (r.type === 'expense') dayExpense += amt;
            else if (r.type === 'income') dayIncome += amt;
        });

        if (dayTotalEl) {
            let parts = [];
            if (dayExpense > 0) parts.push(`支出: -$${Math.round(dayExpense).toLocaleString()}`);
            if (dayIncome > 0) parts.push(`收入: +$${Math.round(dayIncome).toLocaleString()}`);
            if (dayExpense > 0 && dayIncome > 0) {
                const net = dayIncome - dayExpense;
                parts.push(`淨現金流: ${net >= 0 ? '+' : '-'}$${Math.round(Math.abs(net)).toLocaleString()}`);
            } else if (dayExpense === 0 && dayIncome === 0) {
                parts.push(`無收支`);
            }
            dayTotalEl.innerHTML = parts.map(p => `<span>${p}</span>`).join(' <span style="opacity:0.4;">｜</span> ');
        }

        if (dayRecords.length === 0) {
            // 尋找最近一筆記帳日期提供捷徑
            let recentTipHtml = '';
            if (records && records.length > 0) {
                const datesWithRecords = Array.from(new Set(records.map(r => r.date).filter(Boolean))).sort();
                const latestDate = datesWithRecords[datesWithRecords.length - 1];
                if (latestDate && latestDate !== this.selectedDate) {
                    recentTipHtml = `
                    <div style="margin-top:0.75rem;">
                        <button type="button" class="wb-btn sm" onclick="app.selectLedgerDate('${latestDate}')" style="font-size:0.75rem; padding:0.25rem 0.6rem; border-color:var(--border-focus); color:var(--accent-blue);">
                            📅 快速檢視前次記帳日 (${latestDate})
                        </button>
                    </div>`;
                }
            }

            feedEl.innerHTML = `
            <div class="wb-empty-state">
                <div style="font-size:2rem; margin-bottom:0.5rem;">🎉</div>
                <div>本日尚無任何收支紀錄</div>
                <div style="font-size:0.75rem; margin-top:0.25rem;">享受無消費生活，或點擊下方按鈕開始記帳！</div>
                ${recentTipHtml}
            </div>`;
            return;
        }

        let html = '';
        dayRecords.forEach(r => {
            const amt = parseFloat(r.amount) || 0;
            let icon = '💵';
            let amtClass = 'expense';
            let amtPrefix = '-$';

            if (r.type === 'income') {
                amtClass = 'income';
                amtPrefix = '+$';
                icon = '💰';
            } else if (r.type === 'transfer') {
                amtClass = 'transfer';
                amtPrefix = '$';
                icon = '🔄';
            }

            // 提取分類圖示
            const catStr = r.category || '';
            const match = catStr.match(/^(\p{Emoji_Presentation}|\p{Extended_Pictographic})/u);
            if (match) {
                icon = match[0];
            }

            const reimbAmount = Math.max(0, parseFloat(r.reimbursableAmount) || 0);
            const personalExpense = Math.max(0, amt - reimbAmount);
            let reimbBadge = '';
            let metaTip = '';
            if (reimbAmount > 0) {
                if (r.type === 'expense') {
                    reimbBadge = `<span class="wb-tag warning" style="font-size:0.7rem; padding:1px 6px; margin-left:6px;" title="代墊 $${Math.round(reimbAmount).toLocaleString()}，個人實支 $${Math.round(personalExpense).toLocaleString()}">🤝 代墊 $${Math.round(reimbAmount).toLocaleString()}</span>`;
                    metaTip = `<span style="color:var(--accent-blue);">實支 $${Math.round(personalExpense).toLocaleString()}</span>`;
                } else if (r.type === 'income') {
                    reimbBadge = `<span class="wb-tag info" style="font-size:0.7rem; padding:1px 6px; margin-left:6px; background:rgba(56,189,248,0.15); color:#38bdf8; border:1px solid rgba(56,189,248,0.3);" title="代墊款收回，不計入生活收入">🤝 代墊收回</span>`;
                    metaTip = `<span style="color:var(--text-muted); font-size:0.75rem;">不計入生活收入</span>`;
                }
            }

            html += `
            <div class="wb-record-card">
                <div class="wb-record-left">
                    <div class="wb-record-cat-icon">${icon}</div>
                    <div class="wb-record-info">
                        <div class="wb-record-title">
                            ${r.category || (r.type === 'income' ? '日常收入' : '一般支出')} 
                            ${r.note ? `<span class="wb-record-note">· ${r.note}</span>` : ''}
                            ${reimbBadge}
                        </div>
                        <div class="wb-record-meta">
                            <span>💳 ${r.account || '未指定帳戶'}</span>
                            ${r.toAccount ? `<span>➔ ${r.toAccount}</span>` : ''}
                            ${metaTip}
                        </div>
                    </div>
                </div>
                <div class="wb-record-right">
                    <div class="wb-record-amount ${amtClass}">${amtPrefix}${Math.round(amt).toLocaleString()}</div>
                    <div class="wb-record-actions">
                        <button type="button" class="wb-btn xs" onclick="app.openDailyDrawerForEdit('${r.id}')" title="編輯此筆記帳">✏️</button>
                        <button type="button" class="wb-btn xs danger" onclick="app.deleteDailyRecord('${r.id}')" title="刪除此筆記帳">🗑️</button>
                    </div>
                </div>
            </div>`;
        });

        feedEl.innerHTML = html;
    }

    // ==========================================
    // 月曆與日期切換互動
    // ==========================================
    selectLedgerDate(dateStr) {
        this.selectedDate = dateStr;
        this.renderDailyLedger();
    }

    prevLedgerMonth() {
        const [y, m] = this.currentMonth.split('-').map(n => parseInt(n, 10));
        let prevYear = y;
        let prevMonth = m - 1;
        if (prevMonth < 1) {
            prevMonth = 12;
            prevYear--;
        }
        this.currentMonth = `${prevYear}-${prevMonth < 10 ? '0' + prevMonth : prevMonth}`;
        this.selectedDate = `${this.currentMonth.replace('-', '/')}/01`;
        this.renderDailyLedger();
    }

    nextLedgerMonth() {
        const [y, m] = this.currentMonth.split('-').map(n => parseInt(n, 10));
        let nextYear = y;
        let nextMonth = m + 1;
        if (nextMonth > 12) {
            nextMonth = 1;
            nextYear++;
        }
        this.currentMonth = `${nextYear}-${nextMonth < 10 ? '0' + nextMonth : nextMonth}`;
        this.selectedDate = `${this.currentMonth.replace('-', '/')}/01`;
        this.renderDailyLedger();
    }

    jumpToToday() {
        this.currentMonth = this.getCurrentMonthStr();
        this.selectedDate = this.getTodayDateStr();
        this.renderDailyLedger();
    }

    // ==========================================
    // 記帳抽屜表單調度 (呼叫右側抽屜)
    // ==========================================
    openDailyDrawerForCreate(type = 'expense') {
        const randId = Math.floor(Math.random() * 900) + 100;
        const app = this.app || (typeof window !== 'undefined' ? window.app : this);
        app.editingType = 'dailyRecord';
        app.editingItem = {
            id: `rec_${Date.now()}_${randId}`,
            date: this.selectedDate || this.getTodayDateStr(),
            type: type,
            category: type === 'expense' ? '🍜 飲食' : (type === 'income' ? '💼 薪資' : '🔄 帳戶互轉'),
            amount: '',
            account: (this.data.meta && this.data.meta.accountList && this.data.meta.accountList[0]) || '台新Richart',
            toAccount: '',
            note: ''
        };
        if (typeof app.renderDrawerForm === 'function') app.renderDrawerForm();
        if (typeof app.openDrawer === 'function') app.openDrawer();
    }

    openDailyDrawerForEdit(id) {
        const app = this.app || (typeof window !== 'undefined' ? window.app : this);
        const found = (this.data.dailyRecords || []).find(r => r.id === id);
        if (!found) return;
        app.editingType = 'dailyRecord';
        app.editingItem = JSON.parse(JSON.stringify(found));
        if (typeof app.renderDrawerForm === 'function') app.renderDrawerForm();
        if (typeof app.openDrawer === 'function') app.openDrawer();
    }

    // ==========================================
    // 雙軌銀行帳戶即時連動核心邏輯 (Option 3)
    // ==========================================
    applyRecordToBank(record, isRevert = false) {
        if (!record || !record.account || !record.amount) return;
        const amt = parseFloat(record.amount) || 0;
        if (amt === 0) return;

        // 取得該筆記帳所屬月份 (例如 '2026/10')
        const recordMonth = (record.date || '').slice(0, 7).replace('-', '/') || this.getCurrentMonthStr().replace('-', '/');
        
        // 確保該月份已自動開帳 (保護歷史月份快照，不竄改前月)
        const app = this.app || (typeof window !== 'undefined' ? window.app : this);
        if (typeof app.ensureBankAssetsForMonth === 'function') {
            app.ensureBankAssetsForMonth(recordMonth);
        }

        // 取得該月份專屬之帳戶清單
        let targetMonthAssets = (this.data.bankAssets || []).filter(b => (b.date || '').startsWith(recordMonth));
        if (targetMonthAssets.length === 0) {
            const getLatest = typeof this.getLatestBankAssets === 'function'
                ? this.getLatestBankAssets.bind(this)
                : (this.app && typeof this.app.getLatestBankAssets === 'function' ? this.app.getLatestBankAssets.bind(this.app) : null);
            targetMonthAssets = getLatest ? getLatest() : [];
        }
        if (!targetMonthAssets || targetMonthAssets.length === 0) return;

        // 智慧帳戶尋找器：支援完全相等、忽略大小寫與包含字串（例如 Richart 自動匹配 台新Richart）
        const findAccount = (accName) => {
            if (!accName) return null;
            const clean = accName.trim().toLowerCase();
            return targetMonthAssets.find(b => (b.bankName || '').trim().toLowerCase() === clean)
                || targetMonthAssets.find(b => (b.bankName || '').toLowerCase().includes(clean))
                || targetMonthAssets.find(b => clean.includes((b.bankName || '').toLowerCase()));
        };

        const updateAccountBalance = (target, delta) => {
            if (target) {
                const currentTwd = parseFloat(target.twdAmount) || parseFloat(target.originalAmount) || 0;
                target.twdAmount = Math.round(currentTwd + delta);
                target.originalAmount = target.twdAmount;
            }
        };

        const factor = isRevert ? -1 : 1;

        if (record.type === 'expense') {
            // 支出：扣減帳戶 (若帳戶為信用卡負債，減去負值等於負債增加)
            const target = findAccount(record.account);
            if (target) {
                if (!isRevert) record.account = target.bankName; // 正規化帳戶名稱
                const isDebt = target.accountType === '負債' || (target.bankName || '').includes('信用卡') || (target.bankName || '').includes('負債');
                if (isDebt) {
                    // 刷信用卡：負債增加 (數字變得更負)
                    updateAccountBalance(target, -amt * factor);
                } else {
                    // 活存扣除
                    updateAccountBalance(target, -amt * factor);
                }
            }
        } else if (record.type === 'income') {
            // 收入：帳戶增加
            const target = findAccount(record.account);
            if (target) {
                if (!isRevert) record.account = target.bankName;
                updateAccountBalance(target, amt * factor);
            }
        } else if (record.type === 'transfer') {
            // 轉帳：來源扣除，目的增加
            const fromTarget = findAccount(record.account);
            const toTarget = findAccount(record.toAccount);
            if (fromTarget) {
                if (!isRevert) record.account = fromTarget.bankName;
                updateAccountBalance(fromTarget, -amt * factor);
            }
            if (toTarget) {
                if (!isRevert) record.toAccount = toTarget.bankName;
                updateAccountBalance(toTarget, amt * factor);
            }
        }
    }

    // 刪除記帳紀錄
    deleteDailyRecord(id) {
        if (!confirm('確定要刪除此筆記帳嗎？')) return;
        const idx = (this.data.dailyRecords || []).findIndex(r => r.id === id);
        if (idx === -1) return;

        const deleted = this.data.dailyRecords[idx];
        // 1. 自動反向還原銀行帳戶金額
        this.applyRecordToBank(deleted, true);

        // 2. 若為固定排程生成的項目，自動清除該規則在當月的執行標記以允許重新執行
        if (deleted.note && deleted.note.startsWith('(固定排程) ')) {
            const ruleName = deleted.note.replace('(固定排程) ', '').trim();
            const recMonth = (deleted.date || '').slice(0, 7).replace('-', '/');
            const matchedRule = (this.data.recurringRules || []).find(r => r.name === ruleName);
            if (matchedRule && Array.isArray(matchedRule.executedMonths)) {
                matchedRule.executedMonths = matchedRule.executedMonths.filter(m => m !== recMonth);
            }
        }

        // 2b. 若為信用卡分期入帳項目，清除該分期計畫在當月的已入帳標記以允許重新入帳
        if (deleted.installmentPlanId) {
            const recMonth = (deleted.date || '').slice(0, 7).replace('-', '/');
            const matchedPlan = (this.data.installmentPlans || []).find(p => p.id === deleted.installmentPlanId);
            if (matchedPlan && Array.isArray(matchedPlan.postedMonths)) {
                matchedPlan.postedMonths = matchedPlan.postedMonths.filter(m => m !== recMonth);
            }
        }

        // 3. 移除紀錄
        this.data.dailyRecords.splice(idx, 1);

        // 3. 儲存並刷新畫面
        const app = this.app || (typeof window !== 'undefined' ? window.app : this);
        if (typeof app.saveData === 'function') app.saveData();
        this.renderDailyLedger();
        if (typeof app.renderBankTable === 'function') app.renderBankTable();
        if (typeof app.renderTacticalCards === 'function') app.renderTacticalCards();
        if (typeof app.renderMetrics === 'function') app.renderMetrics();
        if (typeof app.showToast === 'function') app.showToast('🗑️ 記帳已刪除，帳戶餘額已自動還原！', 'info');
    }

    // ==========================================
    // 方案 A：月度預算微型看板整合 (Budget Mini Stats)
    // ==========================================
    renderBudgetMiniStats(totalExpense) {
        const budget = (this.data.meta && this.data.meta.monthlyBudget != null) ? parseFloat(this.data.meta.monthlyBudget) : 30000;
        const percent = budget > 0 ? (totalExpense / budget) * 100 : 0;
        const remaining = budget - totalExpense;

        const infoEl = document.getElementById('calBudgetSummaryText');
        const barFill = document.getElementById('calBudgetMiniBarFill');

        if (infoEl) {
            const statusColor = percent >= 100 ? 'var(--danger)' : (percent >= 80 ? 'var(--warning)' : 'var(--text-muted)');
            const remainingSign = remaining >= 0 ? '餘' : '超支';
            infoEl.innerHTML = `預算 $${Math.round(budget).toLocaleString()} (<span style="color:${statusColor}; font-weight:600;">${remainingSign} $${Math.abs(Math.round(remaining)).toLocaleString()}</span>)`;
            infoEl.title = `月度預算使用率: ${percent.toFixed(1)}%`;
        }

        if (barFill) {
            barFill.style.width = `${Math.min(100, Math.max(0, percent))}%`;
            barFill.style.backgroundColor = percent >= 100 ? '#ef4444' : (percent >= 80 ? '#f59e0b' : '#10b981');
        }
    }

    promptEditMonthlyBudget() {
        const curBudget = (this.data.meta && this.data.meta.monthlyBudget != null) ? this.data.meta.monthlyBudget : 30000;
        const input = prompt('請輸入每月份支出預算上限 (TWD)：', curBudget);
        if (input === null) return;
        const num = parseFloat(input);
        if (isNaN(num) || num <= 0) {
            alert('請輸入大於 0 的有效預算金額');
            return;
        }
        if (!this.data.meta) this.data.meta = {};
        this.data.meta.monthlyBudget = Math.round(num);
        const app = this.app || (typeof window !== 'undefined' ? window.app : this);
        if (typeof app.saveData === 'function') app.saveData();
        this.renderDailyLedger();
        if (typeof app.showToast === 'function') app.showToast(`🎯 月度支出預算已更新為 $${Math.round(num).toLocaleString()}`, 'success');
    }

    // ==========================================
    // 週期性收支排程自動化模組 (Recurring Schedule)
    // ==========================================
    getPendingRecurringRules(monthPrefix) {
        const rules = this.data.recurringRules || [];
        return rules.filter(r => r.enabled !== false && !(r.executedMonths || []).includes(monthPrefix));
    }

    renderRecurringBadge(monthPrefix) {
        const badgeEl = document.getElementById('calPendingRecBadge');
        const pending = this.getPendingRecurringRules(monthPrefix);
        if (badgeEl) {
            if (pending.length > 0) {
                badgeEl.textContent = pending.length;
                badgeEl.style.display = 'inline-block';
            } else {
                badgeEl.style.display = 'none';
            }
        }
    }

    executeAllPendingRecurring() {
        const monthPrefix = this.currentMonth.replace('-', '/');
        const pending = this.getPendingRecurringRules(monthPrefix);
        if (pending.length === 0) return;

        pending.forEach(rule => {
            this.executeSingleRecurringRule(rule, monthPrefix, false);
        });

        const app = this.app || (typeof window !== 'undefined' ? window.app : this);
        if (typeof app.saveData === 'function') app.saveData();

        this.renderDailyLedger();
        if (typeof app.renderBankTable === 'function') app.renderBankTable();
        if (typeof app.renderMetrics === 'function') app.renderMetrics();
        if (typeof app.renderTacticalCards === 'function') app.renderTacticalCards();
        if (typeof app.showToast === 'function') {
            app.showToast(`⚡ 已成功批次執行 ${pending.length} 筆固定收支，並已自動連動銀行餘額！`, 'success');
        }
    }

    executeSingleRecurringRule(rule, monthPrefix, autoSave = true) {
        if (!rule) return;
        if (!rule.executedMonths) rule.executedMonths = [];
        if (rule.executedMonths.includes(monthPrefix)) return;

        // 推算當月扣款日
        const [yStr, mStr] = monthPrefix.split('/');
        const daysInMonth = new Date(parseInt(yStr, 10), parseInt(mStr, 10), 0).getDate();
        const day = Math.min(rule.dayOfMonth || 1, daysInMonth);
        const dayFormatted = day < 10 ? `0${day}` : `${day}`;
        const recordDate = `${monthPrefix}/${dayFormatted}`;

        const newRec = {
            id: `rec_${Date.now()}_${Math.floor(Math.random() * 900) + 100}`,
            date: recordDate,
            type: rule.type || 'expense',
            category: rule.category || '📦 其他支出',
            amount: parseFloat(rule.amount) || 0,
            account: rule.account || '富邦',
            toAccount: rule.toAccount || '',
            note: `(固定排程) ${rule.name}`
        };

        if (!this.data.dailyRecords) this.data.dailyRecords = [];
        this.data.dailyRecords.unshift(newRec);

        // 連動銀行餘額
        this.applyRecordToBank(newRec, false);

        // 標記本月已執行
        rule.executedMonths.push(monthPrefix);

        if (autoSave) {
            const app = this.app || (typeof window !== 'undefined' ? window.app : this);
            if (typeof app.saveData === 'function') app.saveData();
            this.renderDailyLedger();
            this.renderRecurringModalList();
            if (typeof app.renderBankTable === 'function') app.renderBankTable();
            if (typeof app.renderMetrics === 'function') app.renderMetrics();
            if (typeof app.renderTacticalCards === 'function') app.renderTacticalCards();
            if (typeof app.showToast === 'function') {
                app.showToast(`⚡ 已成功執行「${rule.name}」入帳！`, 'success');
            }
        }
    }

    getCategoriesForType(type) {
        const defaultCats = {
            expense: ['🍜 飲食', '🚗 交通', '🛍️ 購物', '☕ 飲品點心', '🏠 居住水電', '🎬 休閒娛樂', '💊 醫療保健', '📚 學習教育', '📱 通信網路', '📦 其他支出'],
            income: ['💼 薪資', '🎁 年終獎金', '📈 投資收益', '🤝 兼職外快', '🧧 禮金紅包', '💵 其他收入'],
            transfer: ['🔄 帳戶互轉', '💳 繳信用卡費', '📉 證券交割存入', '💰 提領現金']
        };
        const app = this.app || (typeof window !== 'undefined' ? window.app : this);
        const view = app.dailyLedgerView || this;
        return (view && view.categories && view.categories[type]) || (this.categories && this.categories[type]) || defaultCats[type] || [];
    }

    openRecurringModal() {
        const backdrop = document.getElementById('recurringScheduleBackdrop');
        const modal = document.getElementById('recurringScheduleModal');
        if (backdrop) backdrop.classList.add('active');
        if (modal) modal.classList.add('active');

        // 初始化帳戶下拉選單
        let accounts = [];
        if (this.data && this.data.meta && Array.isArray(this.data.meta.accountList) && this.data.meta.accountList.length > 0) {
            accounts = this.data.meta.accountList;
        } else if (this.data && Array.isArray(this.data.bankAssets)) {
            accounts = Array.from(new Set(this.data.bankAssets.map(b => b.bankName).filter(Boolean)));
        }
        if (accounts.length === 0) accounts = ['富邦', '台新Richart', '國泰證券交割戶'];

        const accSelect = document.getElementById('newRecAccount');
        const toAccSelect = document.getElementById('newRecToAccount');
        if (accSelect) {
            accSelect.innerHTML = accounts.map(a => `<option value="${a}">${a}</option>`).join('');
        }
        if (toAccSelect) {
            toAccSelect.innerHTML = accounts.map(a => `<option value="${a}">${a}</option>`).join('');
        }

        const typeSelect = document.getElementById('newRecType');
        const currentType = typeSelect ? typeSelect.value : 'expense';
        this.onRecurringTypeChange(currentType);
        this.renderRecurringModalList();
    }

    closeRecurringModal() {
        const backdrop = document.getElementById('recurringScheduleBackdrop');
        const modal = document.getElementById('recurringScheduleModal');
        if (backdrop) backdrop.classList.remove('active');
        if (modal) modal.classList.remove('active');
    }

    onRecurringTypeChange(type) {
        const catSelect = document.getElementById('newRecCategory');
        const toAccGroup = document.getElementById('group_rec_to_account');
        const fromLabel = document.getElementById('label_rec_from_account');
        const cats = this.getCategoriesForType(type);

        if (catSelect) {
            catSelect.innerHTML = cats.map(c => `<option value="${c}">${c}</option>`).join('');
        }
        if (toAccGroup) {
            toAccGroup.style.display = type === 'transfer' ? 'flex' : 'none';
        }
        if (fromLabel) {
            fromLabel.textContent = type === 'transfer' ? '來源轉出帳戶' : (type === 'income' ? '入帳帳戶' : '扣款帳戶');
        }
    }

    renderRecurringModalList() {
        const tbody = document.getElementById('recurringRulesTableBody');
        const countEl = document.getElementById('recurringRuleCount');
        const modalAlert = document.getElementById('modalPendingRecurringAlert');
        if (!tbody) return;

        const rules = this.data.recurringRules || [];
        if (countEl) countEl.textContent = rules.length;

        const monthPrefix = this.currentMonth.replace('-', '/');
        const pending = this.getPendingRecurringRules(monthPrefix);

        // 彈窗頂部待入帳快捷處理通知
        if (modalAlert) {
            if (pending.length > 0) {
                const itemSummary = pending.map(p => `${p.name} ($${Math.round(p.amount).toLocaleString()})`).join('、');
                modalAlert.innerHTML = `
                <div style="background:linear-gradient(90deg, rgba(14,165,233,0.15) 0%, rgba(99,102,241,0.1) 100%); border:1px solid rgba(56,189,248,0.3); border-radius:6px; padding:0.65rem 0.85rem; display:flex; justify-content:space-between; align-items:center; gap:0.5rem; flex-wrap:wrap;">
                    <span style="font-size:0.82rem; color:#38bdf8;">
                        💡 <strong>本月有 ${pending.length} 筆固定收支待執行：</strong> ${itemSummary}
                    </span>
                    <button type="button" class="wb-btn sm primary" onclick="app.executeAllPendingRecurring()" style="font-weight:700; padding:0.25rem 0.75rem; white-space:nowrap;">
                        ⚡ 一鍵全部入帳 (${pending.length})
                    </button>
                </div>`;
            } else {
                modalAlert.innerHTML = '';
            }
        }

        if (rules.length === 0) {
            tbody.innerHTML = `<tr><td colspan="9" style="text-align:center; padding:2rem; color:var(--text-muted);">尚未建立週期性收支規則，請從上方新增</td></tr>`;
            return;
        }

        let html = '';
        rules.forEach(rule => {
            const isExecuted = (rule.executedMonths || []).includes(monthPrefix);
            const isEnabled = rule.enabled !== false;
            const amt = parseFloat(rule.amount) || 0;
            const typeBadges = {
                expense: '<span class="wb-tag danger" style="font-size:0.7rem; padding:0.1rem 0.35rem;">💸 支出</span>',
                income: '<span class="wb-tag success" style="font-size:0.7rem; padding:0.1rem 0.35rem;">💰 收入</span>',
                transfer: '<span class="wb-tag primary" style="font-size:0.7rem; padding:0.1rem 0.35rem;">🔄 轉帳</span>'
            };
            const typeBadge = typeBadges[rule.type] || rule.type;
            const statusHtml = isExecuted
                ? '<span class="wb-tag success" style="font-size:0.7rem; padding:0.1rem 0.35rem; white-space:nowrap;">✅ 本月已入帳</span>'
                : (isEnabled ? '<span class="wb-tag warning" style="font-size:0.7rem; padding:0.1rem 0.35rem; white-space:nowrap;">⏳ 本月待執行</span>' : '<span class="wb-tag" style="font-size:0.7rem; color:var(--text-muted); white-space:nowrap;">⏸️ 已停用</span>');

            const amtColor = rule.type === 'expense' ? 'var(--danger)' : (rule.type === 'income' ? 'var(--success)' : 'var(--primary)');
            const accountDisplay = rule.type === 'transfer' ? `${rule.account} ➔ ${rule.toAccount || '?'}` : rule.account;

            html += `
            <tr style="${!isEnabled ? 'opacity:0.55;' : ''}">
                <td style="text-align:center; white-space:nowrap;">
                    <label class="wb-switch">
                        <input type="checkbox" ${isEnabled ? 'checked' : ''} onchange="app.toggleRecurringRule('${rule.id}', this.checked)">
                        <span class="wb-switch-slider"></span>
                    </label>
                </td>
                <td style="white-space:nowrap;"><strong>${rule.name}</strong></td>
                <td style="text-align:center; white-space:nowrap;">${typeBadge}</td>
                <td style="white-space:nowrap;">${rule.category}</td>
                <td style="font-size:0.82rem; white-space:nowrap;">${accountDisplay}</td>
                <td class="text-right mono" style="font-weight:700; color:${amtColor}; white-space:nowrap;">$${Math.round(amt).toLocaleString()}</td>
                <td style="text-align:center; white-space:nowrap;" class="mono">${rule.dayOfMonth} 號</td>
                <td style="text-align:center; white-space:nowrap;">${statusHtml}</td>
                <td style="text-align:center; white-space:nowrap;">
                    <div style="display:inline-flex; align-items:center; gap:0.35rem;">
                        ${!isExecuted && isEnabled ? `<button class="wb-btn sm primary" onclick="app.executeSingleRecurringRuleById('${rule.id}')" style="font-size:0.72rem; padding:0.2rem 0.5rem; white-space:nowrap;">⚡ 入帳</button>` : ''}
                        <button class="wb-btn sm danger" onclick="app.deleteRecurringRule('${rule.id}')" style="font-size:0.72rem; padding:0.2rem 0.5rem;" title="刪除排程">🗑️</button>
                    </div>
                </td>
            </tr>`;
        });
        tbody.innerHTML = html;
    }

    addRecurringRule() {
        const nameInput = document.getElementById('newRecName');
        const typeSelect = document.getElementById('newRecType');
        const catSelect = document.getElementById('newRecCategory');
        const amtInput = document.getElementById('newRecAmount');
        const accSelect = document.getElementById('newRecAccount');
        const toAccSelect = document.getElementById('newRecToAccount');
        const dayInput = document.getElementById('newRecDay');

        const name = (nameInput?.value || '').trim();
        const type = typeSelect?.value || 'expense';
        const category = catSelect?.value || '📦 其他支出';
        const amount = parseFloat(amtInput?.value) || 0;
        const account = accSelect?.value || '富邦';
        const toAccount = toAccSelect?.value || '';
        const day = parseInt(dayInput?.value, 10) || 1;

        if (!name) {
            alert('請輸入排程規則名稱（例如：每月薪資、房租、電話費）');
            return;
        }
        if (amount <= 0) {
            alert('請輸入大於 0 的金額');
            return;
        }

        if (!this.data.recurringRules) this.data.recurringRules = [];
        const newRule = {
            id: `rec_rule_${Date.now()}_${Math.floor(Math.random() * 900) + 100}`,
            name,
            type,
            category,
            amount,
            account,
            toAccount: type === 'transfer' ? toAccount : '',
            dayOfMonth: Math.min(31, Math.max(1, day)),
            enabled: true,
            executedMonths: []
        };

        this.data.recurringRules.push(newRule);

        // 清空輸入框
        if (nameInput) nameInput.value = '';
        if (amtInput) amtInput.value = '';

        const app = this.app || (typeof window !== 'undefined' ? window.app : this);
        if (typeof app.saveData === 'function') app.saveData();

        this.renderRecurringModalList();
        this.renderDailyLedger();
        if (typeof app.showToast === 'function') app.showToast(`✅ 已新增固定排程: ${name}`, 'success');
    }

    toggleRecurringRule(ruleId, enabled) {
        const rule = (this.data.recurringRules || []).find(r => r.id === ruleId);
        if (!rule) return;
        rule.enabled = enabled;
        const app = this.app || (typeof window !== 'undefined' ? window.app : this);
        if (typeof app.saveData === 'function') app.saveData();
        this.renderRecurringModalList();
        this.renderDailyLedger();
    }

    executeSingleRecurringRuleById(ruleId) {
        const rule = (this.data.recurringRules || []).find(r => r.id === ruleId);
        if (!rule) return;
        const monthPrefix = this.currentMonth.replace('-', '/');
        this.executeSingleRecurringRule(rule, monthPrefix, true);
    }

    deleteRecurringRule(ruleId) {
        if (!confirm('確定要刪除這條排程規則嗎？')) return;
        const idx = (this.data.recurringRules || []).findIndex(r => r.id === ruleId);
        if (idx === -1) return;
        this.data.recurringRules.splice(idx, 1);
        const app = this.app || (typeof window !== 'undefined' ? window.app : this);
        if (typeof app.saveData === 'function') app.saveData();
        this.renderRecurringModalList();
        this.renderDailyLedger();
        if (typeof app.showToast === 'function') app.showToast('🗑️ 已刪除排程規則', 'info');
    }

    // ==========================================
    // 支出分類結構分析圖表模組 (Top 5 圓環圖 ＋ 其他 Others 聚合)
    // ==========================================
    renderCategoryAnalytics(records, monthPrefix) {
        const container = document.getElementById('dailyCategoryAnalytics');
        if (!container) return;

        // 統計當月支出依分類彙總
        const catMap = {};
        let totalExpense = 0;

        records.forEach(r => {
            if ((r.date || '').startsWith(monthPrefix) && r.type === 'expense') {
                const cat = r.category || '📦 其他支出';
                const amt = parseFloat(r.amount) || 0;
                totalExpense += amt;
                if (!catMap[cat]) catMap[cat] = { total: 0, count: 0 };
                catMap[cat].total += amt;
                catMap[cat].count++;
            }
        });

        // 依金額降冪排序
        const allSorted = Object.entries(catMap)
            .map(([cat, data]) => ({ cat, total: data.total, count: data.count }))
            .sort((a, b) => b.total - a.total);

        // Top 5 規則：前 5 名獨立，第 6 名及以後聚合為「其他 (Others)」
        let displayCats = [];
        if (allSorted.length <= 5) {
            displayCats = allSorted;
        } else {
            displayCats = allSorted.slice(0, 5);
            let othersTotal = 0;
            let othersCount = 0;
            for (let i = 5; i < allSorted.length; i++) {
                othersTotal += allSorted[i].total;
                othersCount += allSorted[i].count;
            }
            displayCats.push({
                cat: '📦 其他 (Others)',
                total: othersTotal,
                count: othersCount
            });
        }

        // 精緻金融語義調色盤：翡翠綠、蔚藍、琥珀黃、珊瑚粉、紫羅蘭、冷灰
        const palette = [
            '#10b981', '#38bdf8', '#f59e0b', '#f43f5e', '#8b5cf6', '#64748b'
        ];

        // 構建右側排行列表 HTML
        let rankListHtml = '';
        if (displayCats.length === 0) {
            rankListHtml = `<div style="text-align:center; padding:2rem; color:var(--text-muted); font-size:0.85rem;">本月尚無支出紀錄</div>`;
        } else {
            displayCats.forEach((item, idx) => {
                const pct = totalExpense > 0 ? ((item.total / totalExpense) * 100).toFixed(1) : '0.0';
                const color = palette[idx % palette.length];
                rankListHtml += `
                <div class="wb-category-rank-item" 
                     data-chart-idx="${idx}"
                     onmouseenter="if(app.dailyView && app.dailyView.highlightChartSlice) app.dailyView.highlightChartSlice(${idx})"
                     onmouseleave="if(app.dailyView && app.dailyView.resetChartSlice) app.dailyView.resetChartSlice()"
                     style="cursor:pointer; transition:transform 0.15s ease;">
                    <div class="wb-category-rank-item-header">
                        <div style="display:flex; align-items:center; gap:0.45rem;">
                            <span class="mono" style="font-size:0.75rem; font-weight:700; color:var(--text-muted); width:18px;">#${idx + 1}</span>
                            <span style="display:inline-block; width:10px; height:10px; border-radius:50%; background:${color};"></span>
                            <strong style="font-size:0.85rem;">${item.cat}</strong>
                            <span style="font-size:0.72rem; color:var(--text-muted); margin-left:0.2rem;">${item.count} 筆</span>
                        </div>
                        <div style="text-align:right;">
                            <strong class="mono" style="font-size:0.88rem; color:var(--danger);">-$${Math.round(item.total).toLocaleString()}</strong>
                            <span style="font-size:0.75rem; color:var(--text-muted); margin-left:0.35rem;">(${pct}%)</span>
                        </div>
                    </div>
                    <div class="wb-category-rank-item-bar" style="height:6px; background:rgba(255,255,255,0.06); border-radius:3px; margin-top:4px; overflow:hidden;">
                        <div style="width:${pct}%; height:100%; background:${color}; border-radius:3px;"></div>
                    </div>
                </div>`;
            });
        }

        container.innerHTML = `
        <div class="wb-category-analytics-card">
            <div class="wb-section-title" style="margin-bottom:1rem; display:flex; justify-content:space-between; align-items:center;">
                <div style="display:flex; align-items:center; gap:0.5rem;">
                    <span>📊 當月生活消費 Top 5 佔比分析</span>
                    <span class="wb-tag" style="background:rgba(239,68,68,0.12); color:var(--danger); font-weight:700;">月開銷 -$${Math.round(totalExpense).toLocaleString()}</span>
                </div>
                <div style="font-size:0.75rem; color:var(--text-muted);">
                    聚焦核心前 5 大開銷，其餘聚合為其他
                </div>
            </div>
            <div class="wb-category-analytics-grid">
                <!-- 左側：Top 5 甜甜圈圓餅圖 -->
                <div style="height:270px; position:relative; display:flex; justify-content:center; align-items:center;">
                    <canvas id="dailyExpensePieChart"></canvas>
                </div>
                <!-- 右側：Top 5 雙向高亮排行清單 -->
                <div class="wb-category-rank-list">
                    ${rankListHtml}
                </div>
            </div>
        </div>`;

        // 繪製 Chart.js 甜甜圈圖
        if (displayCats.length > 0) {
            const canvas = document.getElementById('dailyExpensePieChart');
            if (canvas && typeof Chart !== 'undefined') {
                if (this.categoryChart) {
                    this.categoryChart.destroy();
                    this.categoryChart = null;
                }

                const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
                const textColor = isDark ? '#94a3b8' : '#64748b';

                const centerPlugin = {
                    id: 'expenseCenterText',
                    beforeDraw: (chart) => {
                        const { width, height, ctx } = chart;
                        ctx.save();
                        ctx.textAlign = 'center';
                        ctx.textBaseline = 'middle';
                        const centerX = width / 2;
                        const chartArea = chart.chartArea;
                        const centerY = chartArea ? (chartArea.top + chartArea.bottom) / 2 : height / 2;

                        ctx.font = '500 12px "Noto Sans TC", sans-serif';
                        ctx.fillStyle = textColor;
                        ctx.fillText('當月生活總開銷', centerX, centerY - 14);

                        ctx.font = '700 18px "Roboto Mono", monospace';
                        ctx.fillStyle = '#f43f5e';
                        ctx.fillText(`-$${Math.round(totalExpense).toLocaleString()}`, centerX, centerY + 14);
                        ctx.restore();
                    }
                };

                const ctx = canvas.getContext('2d');
                this.categoryChart = new Chart(ctx, {
                    type: 'doughnut',
                    plugins: [centerPlugin],
                    data: {
                        labels: displayCats.map(c => c.cat),
                        datasets: [{
                            data: displayCats.map(c => Math.round(c.total)),
                            backgroundColor: displayCats.map((_, i) => palette[i % palette.length]),
                            borderWidth: 2,
                            borderColor: isDark ? '#0f172a' : '#ffffff',
                            hoverOffset: 6
                        }]
                    },
                    options: {
                        responsive: true,
                        maintainAspectRatio: false,
                        cutout: '72%',
                        plugins: {
                            legend: { display: false },
                            tooltip: {
                                callbacks: {
                                    label: (context) => {
                                        const val = context.raw || 0;
                                        const pct = totalExpense > 0 ? ((val / totalExpense) * 100).toFixed(1) : 0;
                                        return ` ${context.label}: ${val.toLocaleString()} (${pct}%)`;
                                    }
                                }
                            }
                        }
                    }
                });
            }
        }
    }

    highlightChartSlice(index) {
        if (!this.categoryChart) return;
        this.categoryChart.setActiveElements([{ datasetIndex: 0, index: index }]);
        this.categoryChart.update();
    }

    resetChartSlice() {
        if (!this.categoryChart) return;
        this.categoryChart.setActiveElements([]);
        this.categoryChart.update();
    }

    // ==========================================
    // 代墊款待核銷中心模組 (Reimbursement Center)
    // ==========================================
    renderReimbursementCenter(records) {
        let centerEl = document.getElementById('reimbursementCenterSection');
        if (!centerEl) {
            const parent = document.getElementById('dailyCategoryAnalytics');
            if (parent && parent.parentNode) {
                centerEl = document.createElement('div');
                centerEl.id = 'reimbursementCenterSection';
                parent.parentNode.insertBefore(centerEl, parent.nextSibling);
            }
        }
        if (!centerEl) return;

        // 篩選所有未結清之代墊款
        const pendingReimbs = records.filter(r => {
            const hasAmt = parseFloat(r.reimbursableAmount) > 0;
            const hasTarget = !!r.reimbursableTarget || (r.note && r.note.includes('[') && r.note.includes(']'));
            return (hasAmt || hasTarget) && !r.reimbursed;
        });

        if (pendingReimbs.length === 0) {
            centerEl.innerHTML = `
            <div class="wb-reimb-center-card" style="text-align:center; padding:1.5rem; color:var(--text-muted);">
                <div style="font-size:1.5rem; margin-bottom:0.5rem;">💳</div>
                <strong>目前尚無待核銷的代墊款項</strong>
                <div style="font-size:0.75rem; margin-top:0.25rem;">手機記帳勾選「含有代墊」時，將自動按對象在此歸集</div>
            </div>`;
            this.updateFloatingReimbBar();
            return;
        }

        // 按對象分組 (家人, 同事, 朋友, 其他)
        const groups = {};
        pendingReimbs.forEach(r => {
            let target = r.reimbursableTarget;
            if (!target && r.note) {
                const match = r.note.match(/\[(.*?)\]/);
                if (match) target = match[1];
            }
            if (!target) target = '待指名對象';

            if (!groups[target]) {
                groups[target] = { target, totalReimb: 0, items: [] };
            }
            const rAmt = parseFloat(r.reimbursableAmount) || parseFloat(r.amount) || 0;
            groups[target].totalReimb += rAmt;
            groups[target].items.push(r);
        });

        let groupsHtml = '';
        Object.values(groups).forEach(g => {
            const isCollapsed = !!this.reimbGroupCollapsed[g.target];
            const itemsHtml = g.items.map(r => {
                const isChecked = this.selectedReimbIds.has(r.id);
                const rAmt = parseFloat(r.reimbursableAmount) || parseFloat(r.amount) || 0;
                return `
                <div class="wb-reimb-item" id="reimb_row_${r.id}">
                    <div class="wb-reimb-item-left">
                        <input type="checkbox" 
                               ${isChecked ? 'checked' : ''} 
                               onchange="app.dailyView.toggleReimbSelect('${r.id}')"
                               style="width:16px; height:16px; cursor:pointer; accent-color:var(--warning);">
                        <div>
                            <div style="font-weight:600; font-size:0.85rem; color:var(--text-main);">
                                ${r.category} ${r.note ? '· ' + r.note : ''}
                            </div>
                            <div style="font-size:0.72rem; color:var(--text-muted);">
                                ${r.date} · 由 ${r.account} 扣款
                            </div>
                        </div>
                    </div>
                    <div style="text-align:right;">
                        <strong class="mono" style="color:var(--warning); font-size:0.9rem;">
                            ${Math.round(rAmt).toLocaleString()}
                        </strong>
                        <div style="font-size:0.7rem; color:var(--text-muted);">代墊款</div>
                    </div>
                </div>`;
            }).join('');

            groupsHtml += `
            <div class="wb-reimb-group">
                <div class="wb-reimb-group-header" onclick="app.dailyView.toggleReimbGroup('${g.target}')">
                    <div style="display:flex; align-items:center; gap:0.5rem;">
                        <span>🤝 ${g.target}</span>
                        <span class="wb-tag" style="background:rgba(245,158,11,0.15); color:var(--warning);">
                            待結清 ${g.items.length} 筆
                        </span>
                    </div>
                    <div style="display:flex; align-items:center; gap:0.75rem;">
                        <strong class="mono" style="color:var(--warning);">
                            ${Math.round(g.totalReimb).toLocaleString()}
                        </strong>
                        <span style="font-size:0.8rem; transform:${isCollapsed ? 'rotate(-90deg)' : 'rotate(0)'}; transition:transform 0.2s;">▾</span>
                    </div>
                </div>
                <div style="display:${isCollapsed ? 'none' : 'block'};">
                    ${itemsHtml}
                </div>
            </div>`;
        });

        centerEl.innerHTML = `
        <div class="wb-reimb-center-card">
            <div class="wb-section-title" style="margin-bottom:1rem; display:flex; justify-content:space-between; align-items:center;">
                <div style="display:flex; align-items:center; gap:0.5rem;">
                    <span>💳 代墊款待核銷中心 (按對象分組)</span>
                    <span class="wb-tag" style="background:rgba(245,158,11,0.15); color:var(--warning); font-weight:700;">
                        共 ${pendingReimbs.length} 筆待結
                    </span>
                </div>
                <div style="font-size:0.75rem; color:var(--text-muted);">
                    勾選多個項目可啟用批次一鍵核銷落盤
                </div>
            </div>
            ${groupsHtml}
        </div>`;

        this.updateFloatingReimbBar();
    }

    toggleReimbGroup(target) {
        this.reimbGroupCollapsed[target] = !this.reimbGroupCollapsed[target];
        this.renderDailyLedger();
    }

    toggleReimbSelect(id) {
        if (this.selectedReimbIds.has(id)) {
            this.selectedReimbIds.delete(id);
        } else {
            this.selectedReimbIds.add(id);
        }
        this.updateFloatingReimbBar();
    }

    updateFloatingReimbBar() {
        let bar = document.getElementById('floatingReimbActionBar');
        if (!bar) {
            bar = document.createElement('div');
            bar.id = 'floatingReimbActionBar';
            bar.className = 'wb-floating-action-bar';
            document.body.appendChild(bar);
        }

        const count = this.selectedReimbIds.size;
        if (count === 0) {
            bar.classList.remove('active');
            return;
        }

        const records = this.data.dailyRecords || [];
        let totalAmt = 0;
        this.selectedReimbIds.forEach(id => {
            const r = records.find(x => x.id === id);
            if (r) {
                totalAmt += (parseFloat(r.reimbursableAmount) || parseFloat(r.amount) || 0);
            }
        });

        bar.innerHTML = `
        <div style="color:#ffffff; font-size:0.9rem; font-weight:600; display:flex; align-items:center; gap:0.5rem;">
            <span>💳 已選取 <strong>${count}</strong> 筆代墊款</span>
            <span class="mono" style="color:#10b981; font-size:1.1rem; font-weight:700;">共 $${Math.round(totalAmt).toLocaleString()}</span>
        </div>
        <button type="button" class="btn-settle" onclick="app.dailyView.settleSelectedReimbursements()">
            ⚡ 一鍵結清落盤
        </button>`;
        bar.classList.add('active');
    }

    async settleSelectedReimbursements() {
        if (this.selectedReimbIds.size === 0) return;
        const count = this.selectedReimbIds.size;
        const records = this.data.dailyRecords || [];
        const app = this.app || (typeof window !== 'undefined' ? window.app : this);

        let totalSettled = 0;
        this.selectedReimbIds.forEach(id => {
            const r = records.find(x => x.id === id);
            if (r) {
                r.reimbursed = true;
                totalSettled += (parseFloat(r.reimbursableAmount) || parseFloat(r.amount) || 0);
                const rowEl = document.getElementById('reimb_row_' + id);
                if (rowEl) rowEl.classList.add('clearing');
            }
        });

        // 儲存資料庫並原子化落盤
        if (typeof app.saveData === 'function') {
            app.saveData();
        }

        setTimeout(() => {
            this.selectedReimbIds.clear();
            this.renderDailyLedger();
            if (typeof app.showToast === 'function') {
                app.showToast(`🎉 已成功結清 ${count} 筆代墊款 (共 $${Math.round(totalSettled).toLocaleString()}) 並落盤！`, 'success');
            }
        }, 300);
    }

    // ==========================================
    // ⚖️ 電腦端「皮夾現金一鍵盤點平帳 (Cash Reconciliation)」模組 (Milestone 2.3)
    // ==========================================
    _getTargetMonthCashCandidates() {
        const app = this.app || (typeof window !== 'undefined' ? window.app : this);
        const curMonth = (this.currentMonth || this.getCurrentMonthStr()).replace('-', '/');
        if (typeof app.ensureBankAssetsForMonth === 'function') {
            app.ensureBankAssetsForMonth(curMonth);
        }

        let monthAssets = (this.data.bankAssets || []).filter(b => (b.date || '').startsWith(curMonth));
        if (monthAssets.length === 0 && typeof app.getLatestBankAssets === 'function') {
            monthAssets = app.getLatestBankAssets() || [];
        }

        // 過濾出非負債/非信用卡之活存與現金帳戶，且將含「現金 / 皮夾 / 零用 / Cash」排在最前面
        const candidates = monthAssets.filter(b => {
            const name = (b.bankName || '').toLowerCase();
            const type = b.accountType || '';
            return type !== '負債' && !name.includes('信用卡') && !name.includes('負債');
        });

        candidates.sort((a, b) => {
            const aIsCash = /現金|皮夾|零用|錢包|cash/i.test(a.bankName || '') ? 0 : 1;
            const bIsCash = /現金|皮夾|零用|錢包|cash/i.test(b.bankName || '') ? 0 : 1;
            return aIsCash - bIsCash;
        });

        return { curMonth, candidates, allMonthAssets: monthAssets };
    }

    openCashReconcileModal() {
        const modal = document.getElementById('modalCashReconcile');
        if (!modal) return;

        const { candidates } = this._getTargetMonthCashCandidates();
        const selectEl = document.getElementById('cashReconAccountSelect');
        if (selectEl) {
            let html = '';
            const hasExplicitCash = candidates.some(b => /現金|皮夾|零用|錢包|cash/i.test(b.bankName || ''));
            if (!hasExplicitCash) {
                html += `<option value="__CREATE_CASH__">✨ 現金 (自動建立「現金」專屬帳戶)</option>`;
            }
            candidates.forEach(b => {
                const bal = Math.round(parseFloat(b.twdAmount) || parseFloat(b.originalAmount) || 0);
                html += `<option value="${b.bankName}">${b.bankName} (帳面: $${bal.toLocaleString()})</option>`;
            });
            selectEl.innerHTML = html;
        }

        const actualInput = document.getElementById('cashReconActualInput');
        if (actualInput) actualInput.value = '';
        const noteInput = document.getElementById('cashReconNoteInput');
        if (noteInput) noteInput.value = '';
        const modeRec = document.getElementById('cashReconModeRecord');
        if (modeRec) modeRec.checked = true;

        this.onCashReconAccountChange();
        modal.classList.add('active');
        setTimeout(() => {
            if (actualInput) actualInput.focus();
        }, 80);
    }

    closeCashReconcileModal() {
        const modal = document.getElementById('modalCashReconcile');
        if (modal) modal.classList.remove('active');
    }

    onCashReconAccountChange() {
        const selectEl = document.getElementById('cashReconAccountSelect');
        const sysBalEl = document.getElementById('cashReconSystemBalance');
        if (!selectEl || !sysBalEl) return;

        const selectedName = selectEl.value;
        if (selectedName === '__CREATE_CASH__') {
            sysBalEl.textContent = '$0';
        } else {
            const { candidates } = this._getTargetMonthCashCandidates();
            const found = candidates.find(b => b.bankName === selectedName);
            const bal = found ? Math.round(parseFloat(found.twdAmount) || parseFloat(found.originalAmount) || 0) : 0;
            sysBalEl.textContent = `$${bal.toLocaleString()}`;
        }
        this.updateCashReconDiffPreview();
    }

    updateCashReconDiffPreview() {
        const selectEl = document.getElementById('cashReconAccountSelect');
        const actualInput = document.getElementById('cashReconActualInput');
        const diffTextEl = document.getElementById('cashReconDiffText');
        const diffBanner = document.getElementById('cashReconDiffBanner');
        const catGroup = document.getElementById('cashReconCategoryGroup');
        const catSelect = document.getElementById('cashReconCategorySelect');
        const modeRecord = document.getElementById('cashReconModeRecord')?.checked !== false;

        if (catGroup) {
            catGroup.style.display = modeRecord ? 'grid' : 'none';
        }
        if (!selectEl || !actualInput || !diffTextEl) return;

        const selectedName = selectEl.value;
        let sysBal = 0;
        if (selectedName !== '__CREATE_CASH__') {
            const { candidates } = this._getTargetMonthCashCandidates();
            const found = candidates.find(b => b.bankName === selectedName);
            sysBal = found ? Math.round(parseFloat(found.twdAmount) || parseFloat(found.originalAmount) || 0) : 0;
        }

        const rawActual = actualInput.value.trim();
        if (rawActual === '' || isNaN(parseFloat(rawActual))) {
            diffTextEl.textContent = '請輸入皮夾實際金額';
            diffTextEl.style.color = 'var(--text-muted)';
            if (diffBanner) diffBanner.style.borderColor = 'var(--card-border)';
            return;
        }

        const actualBal = Math.round(parseFloat(rawActual));
        const delta = actualBal - sysBal;

        if (delta === 0) {
            diffTextEl.textContent = '✨ 帳面與皮夾完全吻合 ($0 誤差)';
            diffTextEl.style.color = '#10b981';
            if (diffBanner) diffBanner.style.borderColor = 'rgba(16,185,129,0.4)';
        } else if (delta < 0) {
            const absDiff = Math.abs(delta);
            diffTextEl.textContent = modeRecord
                ? `🔴 短少 -$${absDiff.toLocaleString()} (將自動補登一筆 $${absDiff.toLocaleString()} 支出)`
                : `🔴 短少 -$${absDiff.toLocaleString()} (將直接修正帳戶餘額為 $${actualBal.toLocaleString()})`;
            diffTextEl.style.color = 'var(--danger)';
            if (diffBanner) diffBanner.style.borderColor = 'rgba(239,68,68,0.4)';
            if (catSelect && catSelect.value === '💵 其他收入') {
                catSelect.value = '📦 其他支出';
            }
        } else {
            diffTextEl.textContent = modeRecord
                ? `🟢 溢餘 +$${delta.toLocaleString()} (將自動補登一筆 +$${delta.toLocaleString()} 收入)`
                : `🟢 溢餘 +$${delta.toLocaleString()} (將直接修正帳戶餘額為 $${actualBal.toLocaleString()})`;
            diffTextEl.style.color = '#10b981';
            if (diffBanner) diffBanner.style.borderColor = 'rgba(16,185,129,0.4)';
            if (catSelect) {
                catSelect.value = '💵 其他收入';
            }
        }
    }

    executeCashReconcile() {
        const selectEl = document.getElementById('cashReconAccountSelect');
        const actualInput = document.getElementById('cashReconActualInput');
        if (!selectEl || !actualInput) return;

        const rawActual = actualInput.value.trim();
        if (rawActual === '' || isNaN(parseFloat(rawActual)) || parseFloat(rawActual) < 0) {
            alert('請輸入大於或等於 0 的皮夾實際金額！');
            actualInput.focus();
            return;
        }

        const actualBal = Math.round(parseFloat(rawActual));
        const modeRecord = document.getElementById('cashReconModeRecord')?.checked !== false;
        const catSelect = document.getElementById('cashReconCategorySelect');
        const customNote = (document.getElementById('cashReconNoteInput')?.value || '').trim();
        const app = this.app || (typeof window !== 'undefined' ? window.app : this);

        const { curMonth, candidates, allMonthAssets } = this._getTargetMonthCashCandidates();
        let targetAccountName = selectEl.value;
        let targetAsset = null;

        if (targetAccountName === '__CREATE_CASH__') {
            targetAccountName = '現金';
            const latestDate = allMonthAssets.length > 0 ? allMonthAssets[0].date : `${curMonth}/01`;
            targetAsset = {
                id: `bank_${Date.now()}_cash`,
                date: latestDate,
                bankName: '現金',
                accountType: '活存',
                currency: 'TWD',
                originalAmount: 0,
                exchangeRate: 1,
                twdAmount: 0,
                includeInTotal: true,
                note: '皮夾現金帳戶'
            };
            this.data.bankAssets = this.data.bankAssets || [];
            this.data.bankAssets.push(targetAsset);
            if (this.data.meta && Array.isArray(this.data.meta.accountList) && !this.data.meta.accountList.includes('現金')) {
                this.data.meta.accountList.unshift('現金');
            }
        } else {
            targetAsset = candidates.find(b => b.bankName === targetAccountName);
        }

        if (!targetAsset) {
            alert('找不到對應的目標帳戶，請重試！');
            return;
        }

        const sysBal = Math.round(parseFloat(targetAsset.twdAmount) || parseFloat(targetAsset.originalAmount) || 0);
        const delta = actualBal - sysBal;

        if (delta === 0) {
            this.closeCashReconcileModal();
            if (typeof app.showToast === 'function') {
                app.showToast(`✨ [${targetAccountName}] 帳面與實盤完全吻合 ($${actualBal.toLocaleString()})，無須調整！`, 'info');
            }
            return;
        }

        const absDiff = Math.abs(delta);
        const defaultNote = `[⚖️ 現金盤點] 帳面 $${sysBal.toLocaleString()} ➔ 實盤 $${actualBal.toLocaleString()}`;
        const finalNote = customNote ? `${defaultNote} (${customNote})` : defaultNote;

        if (modeRecord) {
            // 模式 A：生成記帳流水並透過 applyRecordToBank 同步餘額
            const isShortage = delta < 0;
            const recordType = isShortage ? 'expense' : 'income';
            const chosenCat = isShortage
                ? ((catSelect && catSelect.value !== '💵 其他收入') ? catSelect.value : '📦 其他支出')
                : '💵 其他收入';

            const recDate = this.selectedDate && this.selectedDate.startsWith(curMonth)
                ? this.selectedDate
                : this.getTodayDateStr();

            const newRecord = {
                id: `rec_cash_recon_${Date.now()}`,
                date: recDate,
                type: recordType,
                category: chosenCat,
                amount: absDiff,
                reimbursableAmount: 0,
                reimbursableTarget: '',
                account: targetAccountName,
                toAccount: '',
                note: finalNote
            };

            this.data.dailyRecords = this.data.dailyRecords || [];
            this.data.dailyRecords.unshift(newRecord);
            this.applyRecordToBank(newRecord, false);
        } else {
            // 模式 B：純修正帳戶餘額，不計入當月收支流水
            targetAsset.twdAmount = actualBal;
            targetAsset.originalAmount = actualBal;
        }

        if (typeof app.saveData === 'function') app.saveData();
        this.closeCashReconcileModal();
        this.renderDailyLedger();
        if (typeof app.renderBankTable === 'function') app.renderBankTable();
        if (typeof app.renderMetrics === 'function') app.renderMetrics();

        if (typeof app.showToast === 'function') {
            const modeLabel = modeRecord ? '已自動補登差額流水並平帳' : '已純校正帳戶餘額 (不計收支)';
            app.showToast(`⚖️ [${targetAccountName}] 盤點完成！實盤 $${actualBal.toLocaleString()} (${modeLabel})`, 'success');
        }
    }

    // ==========================================
    // 💳 信用卡「分期雙軌隔離 ＆ 本期帳單校準中心」模組 (Milestone 3.1)
    // ==========================================
    getInstallmentStatsForPlan(plan, targetMonth) {
        if (!plan) return { postedCount: 0, remainingTerms: 0, unbilledAmount: 0, nextTermNum: 1, nextTermAmount: 0, isCompleted: true, isPostedThisMonth: false };
        const totalTerms = Math.max(1, parseInt(plan.totalTerms, 10) || 12);
        const paidBefore = Math.max(0, parseInt(plan.paidTermsBeforeStart ?? plan.priorPaidTerms, 10) || 0);
        const postedMonths = Array.isArray(plan.postedMonths) ? plan.postedMonths : [];
        const postedCount = Math.min(totalTerms, paidBefore + postedMonths.length);
        const remainingTerms = Math.max(0, totalTerms - postedCount);
        const isCompleted = remainingTerms <= 0;

        const regAmt = Math.round(parseFloat(plan.regularTermAmount ?? plan.monthlyAmount) || Math.floor((parseFloat(plan.totalAmount) || 0) / totalTerms));
        const firstAmt = Math.round(parseFloat(plan.firstTermAmount) || regAmt);

        // 計算未到期分期尾款
        let unbilledAmount = 0;
        for (let t = postedCount + 1; t <= totalTerms; t++) {
            unbilledAmount += (t === 1 ? firstAmt : regAmt);
        }

        const nextTermNum = Math.min(totalTerms, postedCount + 1);
        const nextTermAmount = nextTermNum === 1 ? firstAmt : regAmt;
        const curM = (targetMonth || this.currentMonth || this.getCurrentMonthStr()).replace('-', '/');
        const isPostedThisMonth = postedMonths.includes(curM);

        return {
            totalTerms,
            postedCount,
            remainingTerms,
            unbilledAmount,
            nextTermNum,
            nextTermAmount,
            isCompleted,
            isPostedThisMonth
        };
    }

    getCardInstallmentSummary(cardName, targetMonth) {
        const plans = (this.data.installmentPlans || []).filter(p => p.enabled !== false);
        const clean = (cardName || '').trim().toLowerCase();
        let unbilledTotal = 0;
        let activeCount = 0;
        const matchedPlans = [];

        plans.forEach(p => {
            const pCard = (p.cardAccount || '').trim().toLowerCase();
            if (pCard === clean || pCard.includes(clean) || clean.includes(pCard)) {
                const st = this.getInstallmentStatsForPlan(p, targetMonth);
                if (!st.isCompleted) {
                    unbilledTotal += st.unbilledAmount;
                    activeCount++;
                    matchedPlans.push({ plan: p, stats: st });
                }
            }
        });

        return { unbilledTotal, totalUnbilled: unbilledTotal, activeCount, matchedPlans };
    }

    getCreditCardConfig(cardName) {
        const clean = (cardName || '').trim();
        const saved = (this.data.meta && this.data.meta.creditCardConfigs && this.data.meta.creditCardConfigs[clean]) || null;
        const assetItem = (this.data.bankAssets || []).find(b => b.bankName === clean && (b.closingDay || b.dueDay || b.autoPayAccount));

        const defaultClosing = clean.includes('富邦') ? 20 : 24;
        const defaultDue = clean.includes('富邦') ? 5 : 9;
        const defaultAutoPay = clean.includes('台新') ? '台新Richart' : (clean.includes('富邦') ? '富邦' : '');

        return {
            closingDay: Math.max(1, Math.min(31, parseInt(saved?.closingDay ?? assetItem?.closingDay, 10) || defaultClosing)),
            dueDay: Math.max(1, Math.min(31, parseInt(saved?.dueDay ?? assetItem?.dueDay, 10) || defaultDue)),
            autoPayAccount: (saved?.autoPayAccount ?? assetItem?.autoPayAccount ?? defaultAutoPay).trim()
        };
    }

    getCardCycleBreakdown(cardName, targetMonth) {
        const clean = (cardName || '').trim();
        const curMonth = (targetMonth || this.currentMonth || this.getCurrentMonthStr()).replace('-', '/');
        const cfg = this.getCreditCardConfig(clean);
        const { allMonthAssets } = this._getCreditCardAccountsForMonth();
        const found = allMonthAssets.find(b => b.bankName === clean) || (this.data.bankAssets || []).find(b => b.bankName === clean);
        const rawTwd = found ? Math.round(parseFloat(found.twdAmount) || parseFloat(found.originalAmount) || 0) : 0;
        const totalLedgerDebt = rawTwd < 0 ? Math.abs(rawTwd) : 0;

        // 篩選當月「結帳日後 (day > closingDay)」才刷的一般消費 (排除分期派發流水)
        const postClosingRecords = (this.data.dailyRecords || []).filter(r => {
            if (!r || r.type !== 'expense' || r.installmentPlanId) return false;
            if ((r.account || '').trim() !== clean) return false;
            const normDate = (r.date || '').replace(/-/g, '/');
            if (!normDate.startsWith(curMonth)) return false;
            const dayPart = parseInt(normDate.split('/')[2], 10);
            return !isNaN(dayPart) && dayPart > cfg.closingDay;
        });

        const rawPostClosingSpend = Math.round(postClosingRecords.reduce((sum, r) => sum + (parseFloat(r.amount) || 0), 0));
        const unbilledNewSpend = Math.min(totalLedgerDebt, rawPostClosingSpend);
        const statementDue = Math.max(0, totalLedgerDebt - unbilledNewSpend);

        const instSummary = this.getCardInstallmentSummary(clean, curMonth);
        const unbilledInstallments = Math.round(instSummary.totalUnbilled || 0);
        const activeInstallmentCount = instSummary.activeCount || 0;
        const totalCreditUsed = statementDue + unbilledNewSpend + unbilledInstallments;

        return {
            cardName: clean,
            month: curMonth,
            closingDay: cfg.closingDay,
            dueDay: cfg.dueDay,
            autoPayAccount: cfg.autoPayAccount,
            rawTwd,
            totalLedgerDebt,
            statementDue,
            unbilledNewSpend,
            postClosingCount: postClosingRecords.length,
            unbilledInstallments,
            activeInstallmentCount,
            totalCreditUsed
        };
    }

    saveCalibCardCycleConfig() {
        const calibSelect = document.getElementById('calibCardSelect');
        if (!calibSelect || !calibSelect.value) return;
        const cardName = calibSelect.value.trim();

        const closingDay = Math.max(1, Math.min(31, parseInt(document.getElementById('calibClosingDayInput')?.value, 10) || 24));
        const dueDay = Math.max(1, Math.min(31, parseInt(document.getElementById('calibDueDayInput')?.value, 10) || 9));
        const autoPayAccount = (document.getElementById('calibAutoPayBankSelect')?.value || '').trim();

        if (!this.data.meta) this.data.meta = {};
        if (!this.data.meta.creditCardConfigs) this.data.meta.creditCardConfigs = {};
        this.data.meta.creditCardConfigs[cardName] = { closingDay, dueDay, autoPayAccount };

        (this.data.bankAssets || []).forEach(b => {
            if (b.bankName === cardName) {
                b.closingDay = closingDay;
                b.dueDay = dueDay;
                b.autoPayAccount = autoPayAccount;
            }
        });

        const app = this.app || (typeof window !== 'undefined' ? window.app : this);
        if (typeof app.saveData === 'function') app.saveData();

        this.onCalibCardSelectChange();
        if (typeof app.renderBankTable === 'function') app.renderBankTable();
        if (typeof app.showToast === 'function') {
            app.showToast(`🗓️ 已更新 [${cardName}] 每月 ${closingDay} 號結帳 / ${dueDay} 號扣款設定！`, 'info');
        }
    }

    _getCreditCardAccountsForMonth() {
        const app = this.app || (typeof window !== 'undefined' ? window.app : this);
        const curMonth = (this.currentMonth || this.getCurrentMonthStr()).replace('-', '/');
        if (typeof app.ensureBankAssetsForMonth === 'function') {
            app.ensureBankAssetsForMonth(curMonth);
        }

        let monthAssets = (this.data.bankAssets || []).filter(b => (b.date || '').startsWith(curMonth));
        if (monthAssets.length === 0 && typeof app.getLatestBankAssets === 'function') {
            monthAssets = app.getLatestBankAssets() || [];
        }

        const creditCards = monthAssets.filter(b => {
            const name = (b.bankName || '').toLowerCase();
            const type = b.accountType || '';
            const amt = parseFloat(b.twdAmount) || parseFloat(b.originalAmount) || 0;
            return type === '負債' || name.includes('信用卡') || name.includes('負債') || name.includes('卡') || amt < 0;
        });

        return { curMonth, creditCards, allMonthAssets: monthAssets };
    }

    openInstallmentModal(preselectCard = '') {
        const modal = document.getElementById('modalCreditInstallment');
        if (!modal) return;

        const { creditCards, allMonthAssets } = this._getCreditCardAccountsForMonth();
        const calibSelect = document.getElementById('calibCardSelect');
        const instCardSelect = document.getElementById('instCardSelect');

        const listToUse = creditCards.length > 0 ? creditCards : allMonthAssets;
        const optionsHtml = listToUse.map(b => {
            const bal = Math.round(parseFloat(b.twdAmount) || parseFloat(b.originalAmount) || 0);
            const selected = (preselectCard && b.bankName === preselectCard) ? 'selected' : '';
            return `<option value="${b.bankName}" ${selected}>${b.bankName} (目前帳面: ${bal < 0 ? '-$' + Math.abs(bal).toLocaleString() : '$' + bal.toLocaleString()})</option>`;
        }).join('');

        if (calibSelect) calibSelect.innerHTML = optionsHtml;
        if (instCardSelect) instCardSelect.innerHTML = optionsHtml;

        this.onCalibCardSelectChange();
        this.updateInstallmentModalPreview();
        this.renderInstallmentModalList();
        modal.classList.add('active');
    }

    closeInstallmentModal() {
        const modal = document.getElementById('modalCreditInstallment');
        if (modal) modal.classList.remove('active');
    }

    onCalibCardSelectChange() {
        const calibSelect = document.getElementById('calibCardSelect');
        const sysBalInput = document.getElementById('calibCurrentSysBal');
        const targetDueInput = document.getElementById('calibTargetDueInput');
        if (!calibSelect || !sysBalInput) return;

        const cardName = calibSelect.value;
        const { curMonth, allMonthAssets } = this._getCreditCardAccountsForMonth();
        const bd = this.getCardCycleBreakdown(cardName, curMonth);

        // 同步填充結帳日、扣款日、自動扣款活存戶
        const closingInput = document.getElementById('calibClosingDayInput');
        const dueInput = document.getElementById('calibDueDayInput');
        const autoPaySelect = document.getElementById('calibAutoPayBankSelect');
        if (closingInput) closingInput.value = bd.closingDay;
        if (dueInput) dueInput.value = bd.dueDay;
        if (autoPaySelect) {
            const depositAccounts = allMonthAssets.filter(b => b.accountType !== '負債' && !(b.bankName || '').includes('信用卡'));
            let apHtml = `<option value="">-- 自動偵測同名活存戶 --</option>`;
            depositAccounts.forEach(b => {
                const sel = (b.bankName === bd.autoPayAccount) ? 'selected' : '';
                apHtml += `<option value="${b.bankName}" ${sel}>${b.bankName}</option>`;
            });
            autoPaySelect.innerHTML = apHtml;
        }

        if (bd.totalLedgerDebt === 0 && bd.rawTwd >= 0) {
            sysBalInput.value = bd.rawTwd === 0 ? '$0 (✅ 本期已繳清)' : `+$${bd.rawTwd.toLocaleString()} (溢繳)`;
        } else if (bd.unbilledNewSpend > 0) {
            sysBalInput.value = `-$${bd.totalLedgerDebt.toLocaleString()} (含結帳後新刷 $${bd.unbilledNewSpend.toLocaleString()})`;
        } else {
            sysBalInput.value = `-$${bd.totalLedgerDebt.toLocaleString()} (應繳負債)`;
        }

        if (targetDueInput) {
            targetDueInput.value = bd.statementDue;
        }

        // 更新三籃自動分流 ＋ 總佔用額度驗算卡
        const b1El = document.getElementById('calibBasket1Due');
        const b2El = document.getElementById('calibBasket2UnbilledSpend');
        const b3El = document.getElementById('calibBasket3Installments');
        const bTotalEl = document.getElementById('calibBasketTotalCreditUsed');

        if (b1El) {
            b1El.textContent = bd.statementDue === 0 ? '$0 (✅已繳清)' : `-$${bd.statementDue.toLocaleString()}`;
            b1El.style.color = bd.statementDue === 0 ? '#10b981' : 'var(--danger)';
        }
        if (b2El) {
            b2El.textContent = bd.unbilledNewSpend > 0 ? `-$${bd.unbilledNewSpend.toLocaleString()} (${bd.postClosingCount}筆)` : '$0';
        }
        if (b3El) {
            b3El.textContent = `$${bd.unbilledInstallments.toLocaleString()} (${bd.activeInstallmentCount}筆)`;
        }
        if (bTotalEl) {
            bTotalEl.textContent = `$${bd.totalCreditUsed.toLocaleString()}`;
        }
    }

    executeCalibrateCardStatement() {
        const calibSelect = document.getElementById('calibCardSelect');
        const targetDueInput = document.getElementById('calibTargetDueInput');
        if (!calibSelect || !targetDueInput) return;

        const cardName = calibSelect.value;
        const rawDue = targetDueInput.value.trim();
        if (rawDue === '' || isNaN(parseFloat(rawDue)) || parseFloat(rawDue) < 0) {
            alert('請輸入 0 或大於 0 的本期實際應繳金額！');
            return;
        }

        const dueAmt = Math.round(parseFloat(rawDue));
        const { curMonth, allMonthAssets } = this._getCreditCardAccountsForMonth();
        const targetAsset = allMonthAssets.find(b => b.bankName === cardName);
        if (!targetAsset) {
            alert('找不到該信用卡帳戶！');
            return;
        }

        const bd = this.getCardCycleBreakdown(cardName, curMonth);
        // 校準「籃子 1 (本期已出帳應繳)」時，自動保留「籃子 2 (結帳日後未出帳新刷)」在卡上滾入下期！
        const newTotalDebt = dueAmt + bd.unbilledNewSpend;
        const newTwd = newTotalDebt === 0 ? 0 : -Math.abs(newTotalDebt);
        targetAsset.accountType = '負債';
        targetAsset.twdAmount = newTwd;
        targetAsset.originalAmount = newTwd;

        if (!this.data.meta) this.data.meta = {};
        if (!this.data.meta.cardStatementStatus) this.data.meta.cardStatementStatus = {};
        this.data.meta.cardStatementStatus[`${curMonth}_${cardName}`] = {
            calibratedAt: new Date().toISOString(),
            settled: dueAmt === 0,
            statementDue: dueAmt,
            preservedUnbilledSpend: bd.unbilledNewSpend
        };

        const app = this.app || (typeof window !== 'undefined' ? window.app : this);
        if (typeof app.saveData === 'function') app.saveData();

        this.onCalibCardSelectChange();
        this.openInstallmentModal(cardName);
        if (typeof app.renderBankTable === 'function') app.renderBankTable();
        if (typeof app.renderMetrics === 'function') app.renderMetrics();

        if (typeof app.showToast === 'function') {
            if (dueAmt === 0) {
                const extraMsg = bd.unbilledNewSpend > 0 ? `（結帳後新刷 -$${bd.unbilledNewSpend.toLocaleString()} 已自動保留至下期）` : '';
                app.showToast(`✅ 已將 [${cardName}] 本期應繳歸零，標記為「本期帳單已繳清」${extraMsg}！`, 'success');
            } else {
                const extraMsg = bd.unbilledNewSpend > 0 ? ` + 結帳後未出帳 -$${bd.unbilledNewSpend.toLocaleString()}` : '';
                app.showToast(`🎯 已將 [${cardName}] 本期已出帳應繳校準為 -$${dueAmt.toLocaleString()}${extraMsg}！`, 'success');
            }
        }
    }

    updateInstallmentModalPreview() {
        const totalAmt = Math.round(parseFloat(document.getElementById('instTotalAmtInput')?.value) || 0);
        const totalTerms = Math.max(1, parseInt(document.getElementById('instTotalTermsSelect')?.value, 10) || 12);
        const paidTerms = Math.max(0, parseInt(document.getElementById('instPaidTermsInput')?.value, 10) || 0);
        const firstInput = document.getElementById('instFirstTermAmtInput');
        const regInput = document.getElementById('instRegularTermAmtInput');
        const previewEl = document.getElementById('instFormulaPreviewText');

        if (totalAmt <= 0) {
            if (previewEl) previewEl.textContent = '';
            return;
        }

        const regAmt = Math.floor(totalAmt / totalTerms);
        const firstAmt = regAmt + (totalAmt - regAmt * totalTerms);

        if (firstInput) firstInput.value = firstAmt;
        if (regInput) regInput.value = regAmt;
        if (previewEl) {
            const rem = Math.max(0, totalTerms - paidTerms);
            previewEl.textContent = `首期 $${firstAmt.toLocaleString()} / 每期 $${regAmt.toLocaleString()} (剩餘 ${rem} 期)`;
        }
    }

    addInstallmentPlanFromModal() {
        const cardAccount = document.getElementById('instCardSelect')?.value || '';
        const title = (document.getElementById('instTitleInput')?.value || '').trim();
        const category = document.getElementById('instCategorySelect')?.value || '🛍️ 購物';
        const totalAmount = Math.round(parseFloat(document.getElementById('instTotalAmtInput')?.value) || 0);
        const totalTerms = Math.max(2, parseInt(document.getElementById('instTotalTermsSelect')?.value, 10) || 12);
        const paidTerms = Math.max(0, parseInt(document.getElementById('instPaidTermsInput')?.value, 10) || 0);
        const postCurrent = !!document.getElementById('instPostCurrentMonthCheckbox')?.checked;

        if (!cardAccount) {
            alert('請選擇刷卡銀行帳戶');
            return;
        }
        if (!title) {
            alert('請輸入分期品項名稱（例如：iPhone 16、保費分期）');
            return;
        }
        if (totalAmount <= 0) {
            alert('請輸入大於 0 的分期總金額');
            return;
        }
        if (paidTerms >= totalTerms) {
            alert('已繳過期數不可大於或等於總期數');
            return;
        }

        const regDefault = Math.floor(totalAmount / totalTerms);
        const firstDefault = regDefault + (totalAmount - regDefault * totalTerms);
        const firstAmt = Math.round(parseFloat(document.getElementById('instFirstTermAmtInput')?.value) || firstDefault);
        const regAmt = Math.round(parseFloat(document.getElementById('instRegularTermAmtInput')?.value) || regDefault);
        const curMonth = (this.currentMonth || this.getCurrentMonthStr()).replace('-', '/');

        const planId = `inst_${Date.now()}_${Math.floor(Math.random() * 900) + 100}`;
        const newPlan = {
            id: planId,
            cardAccount,
            title,
            category,
            totalAmount,
            totalTerms,
            paidTermsBeforeStart: paidTerms,
            firstTermAmount: firstAmt,
            regularTermAmount: regAmt,
            startMonth: curMonth,
            postedMonths: [],
            enabled: true
        };

        if (!this.data.installmentPlans) this.data.installmentPlans = [];
        this.data.installmentPlans.unshift(newPlan);

        if (postCurrent) {
            this.postInstallmentForCurrentMonth(planId, false);
        }

        // 清空表單
        const titleInput = document.getElementById('instTitleInput');
        const amtInput = document.getElementById('instTotalAmtInput');
        if (titleInput) titleInput.value = '';
        if (amtInput) amtInput.value = '';

        const app = this.app || (typeof window !== 'undefined' ? window.app : this);
        if (typeof app.saveData === 'function') app.saveData();

        this.renderInstallmentModalList();
        this.onCalibCardSelectChange();
        this.renderDailyLedger();
        if (typeof app.renderBankTable === 'function') app.renderBankTable();
        if (typeof app.renderMetrics === 'function') app.renderMetrics();
        if (typeof app.showToast === 'function') {
            app.showToast(`📅 已新增分期合約「${title}」(${totalTerms}期)！`, 'success');
        }
    }

    postInstallmentForCurrentMonth(planId, autoSave = true) {
        const plan = (this.data.installmentPlans || []).find(p => p.id === planId);
        if (!plan) return;

        const curMonth = (this.currentMonth || this.getCurrentMonthStr()).replace('-', '/');
        if (!Array.isArray(plan.postedMonths)) plan.postedMonths = [];
        if (plan.postedMonths.includes(curMonth)) return;

        const st = this.getInstallmentStatsForPlan(plan, curMonth);
        if (st.isCompleted) return;

        const termNum = st.nextTermNum;
        const termAmt = st.nextTermAmount;
        const recDate = this.selectedDate && this.selectedDate.startsWith(curMonth)
            ? this.selectedDate
            : `${curMonth}/01`;

        const newRec = {
            id: `rec_inst_${Date.now()}_${Math.floor(Math.random() * 900) + 100}`,
            date: recDate,
            type: 'expense',
            category: plan.category || '🛍️ 購物',
            amount: termAmt,
            reimbursableAmount: 0,
            reimbursableTarget: '',
            account: plan.cardAccount,
            toAccount: '',
            installmentPlanId: plan.id,
            note: `[分期 ${termNum}/${plan.totalTerms}] ${plan.title}`
        };

        this.data.dailyRecords = this.data.dailyRecords || [];
        this.data.dailyRecords.unshift(newRec);
        this.applyRecordToBank(newRec, false);
        plan.postedMonths.push(curMonth);

        if (autoSave) {
            const app = this.app || (typeof window !== 'undefined' ? window.app : this);
            if (typeof app.saveData === 'function') app.saveData();
            this.renderInstallmentModalList();
            this.onCalibCardSelectChange();
            this.renderDailyLedger();
            if (typeof app.renderBankTable === 'function') app.renderBankTable();
            if (typeof app.renderMetrics === 'function') app.renderMetrics();
            if (typeof app.showToast === 'function') {
                app.showToast(`⚡ 已入帳 [${plan.title}] 第 ${termNum}/${plan.totalTerms} 期 ($${termAmt.toLocaleString()}) 至本期卡費！`, 'success');
            }
        }
    }

    renameInstallmentPlan(planId) {
        const plan = (this.data.installmentPlans || []).find(p => p.id === planId);
        if (!plan) return;
        const newTitle = prompt('請輸入新的分期品項名稱：', plan.title || '');
        if (newTitle === null || !newTitle.trim()) return;
        plan.title = newTitle.trim();
        const app = this.app || (typeof window !== 'undefined' ? window.app : this);
        if (typeof app.saveData === 'function') app.saveData();
        this.renderInstallmentModalList();
        if (typeof app.renderBankTable === 'function') app.renderBankTable();
        if (typeof app.showToast === 'function') app.showToast(`✏️ 已更新分期名稱為「${plan.title}」`, 'success');
    }

    deleteInstallmentPlan(planId) {
        if (!confirm('確定要刪除此筆分期合約嗎？（已入帳的歷史流水將保留，未來期數不再派發）')) return;
        this.data.installmentPlans = (this.data.installmentPlans || []).filter(p => p.id !== planId);
        const app = this.app || (typeof window !== 'undefined' ? window.app : this);
        if (typeof app.saveData === 'function') app.saveData();
        this.renderInstallmentModalList();
        if (typeof app.renderBankTable === 'function') app.renderBankTable();
        if (typeof app.showToast === 'function') app.showToast('🗑️ 已移除分期合約', 'info');
    }

    renderInstallmentModalList() {
        const tbody = document.getElementById('installmentPlansTableBody');
        const activeCountEl = document.getElementById('instActiveCount');
        const totalUnbilledEl = document.getElementById('instTotalUnbilledAmt');
        if (!tbody) return;

        const curMonth = (this.currentMonth || this.getCurrentMonthStr()).replace('-', '/');
        const plans = this.data.installmentPlans || [];
        let activeCount = 0;
        let totalUnbilled = 0;

        if (plans.length === 0) {
            if (activeCountEl) activeCountEl.textContent = '0';
            if (totalUnbilledEl) totalUnbilledEl.textContent = '$0';
            tbody.innerHTML = `<tr><td colspan="8" style="text-align:center; padding:1.75rem; color:var(--text-muted);">目前尚無分期合約，可由上方「步驟 2」中途補登或於日常記帳時勾選分期</td></tr>`;
            return;
        }

        let html = '';
        plans.forEach(p => {
            const st = this.getInstallmentStatsForPlan(p, curMonth);
            if (!st.isCompleted) {
                activeCount++;
                totalUnbilled += st.unbilledAmount;
            }
            const statusBadge = st.isCompleted
                ? `<span class="wb-tag" style="background:rgba(255,255,255,0.08); color:var(--text-muted);">🎉 已滿期結案</span>`
                : (st.isPostedThisMonth
                    ? `<span class="wb-tag success">✅ 本月已入帳</span>`
                    : `<span class="wb-tag warning">⏳ 本月待入帳 ($${st.nextTermAmount.toLocaleString()})</span>`);

            html += `
            <tr style="${st.isCompleted ? 'opacity:0.55;' : ''}">
                <td><strong>${p.cardAccount}</strong></td>
                <td>${p.title} <span style="font-size:0.72rem; color:var(--text-muted);">(${p.category || ''})</span></td>
                <td class="text-right mono">$${Math.round(p.totalAmount || 0).toLocaleString()}</td>
                <td class="text-right mono" style="color:var(--danger); font-weight:600;">-$${Math.round(p.regularTermAmount || 0).toLocaleString()}/期</td>
                <td style="text-align:center;" class="mono">
                    <span class="wb-tag" style="background:rgba(245,158,11,0.14); color:#f59e0b; font-weight:700;">
                        已入帳 ${st.postedCount} / ${st.totalTerms} 期
                    </span>
                </td>
                <td class="text-right mono" style="color:#f59e0b; font-weight:700;">$${Math.round(st.unbilledAmount).toLocaleString()}</td>
                <td style="text-align:center;">${statusBadge}</td>
                <td style="text-align:center; white-space:nowrap;">
                    ${(!st.isCompleted && !st.isPostedThisMonth) ? `<button class="wb-btn sm primary" onclick="app.postInstallmentForCurrentMonth('${p.id}')" style="font-size:0.72rem; padding:0.18rem 0.45rem;">⚡ 入帳本期</button>` : ''}
                    <button class="wb-btn sm" onclick="app.renameInstallmentPlan('${p.id}')" style="font-size:0.72rem; padding:0.18rem 0.45rem;" title="修改分期名稱">✏️</button>
                    <button class="wb-btn sm danger" onclick="app.deleteInstallmentPlan('${p.id}')" style="font-size:0.72rem; padding:0.18rem 0.45rem;" title="刪除分期">🗑️</button>
                </td>
            </tr>`;
        });

        if (activeCountEl) activeCountEl.textContent = String(activeCount);
        if (totalUnbilledEl) totalUnbilledEl.textContent = `$${Math.round(totalUnbilled).toLocaleString()}`;
        tbody.innerHTML = html;
    }
}

if (typeof window !== "undefined") {
    window.DailyLedgerView = DailyLedgerView;
}
if (typeof module !== "undefined" && module.exports) {
    module.exports = DailyLedgerView;
}
