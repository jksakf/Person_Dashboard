/**
 * 個人資產一體化工作台 - 收支與轉帳分類全域標準常數模組 (CategoryConstants)
 * 編碼：UTF-8 with BOM
 * 說明：定義手機端 (PWA) 與電腦端 (工作台) 唯一事實來源 (Single Source of Truth) 與歷史映射表
 */

const CategoryConstants = (function () {
    // 💸 支出標準分類 (11項)
    const EXPENSE_CATEGORIES = [
        '🍜 飲食日常',
        '🚗 交通通勤',
        '🛍️ 購物消費',
        '☕ 飲品點心',
        '🏋️ 運動健身',
        '🏠 居住水電',
        '🎬 休閒娛樂',
        '💊 醫療保健',
        '📚 學習教育',
        '📱 通信網路',
        '📦 其他支出'
    ];

    // 💰 收入標準分類 (6項)
    const INCOME_CATEGORIES = [
        '💼 薪資收入',
        '📈 投資理財',
        '🎁 獎金紅利',
        '🤝 兼職外快',
        '🧧 禮金紅包',
        '💸 其他收入'
    ];

    // 🔄 轉帳標準分類 (4項)
    const TRANSFER_CATEGORIES = [
        '🔄 帳戶互轉',
        '💳 信用卡繳款',
        '📉 證券交割',
        '💰 提領現金'
    ];

    // 歷史版本向後相容與平滑映射字典
    const CATEGORY_MIGRATION_MAP = {
        // 支出類別舊值映射
        '🚌 交通': '🚗 交通通勤',
        '🚗 交通': '🚗 交通通勤',
        '交通': '🚗 交通通勤',
        '🍜 飲食': '🍜 飲食日常',
        '飲食': '🍜 飲食日常',
        '☕ 飲品': '☕ 飲品點心',
        '☕ 飲品點心': '☕ 飲品點心',
        '飲品': '☕ 飲品點心',
        '🏠 居住': '🏠 居住水電',
        '🏠 居住水電': '🏠 居住水電',
        '🏠 居家': '🏠 居住水電',
        '居住': '🏠 居住水電',
        '居家': '🏠 居住水電',
        '🎬 娛樂': '🎬 休閒娛樂',
        '🎮 娛樂': '🎬 休閒娛樂',
        '🎬 休閒娛樂': '🎬 休閒娛樂',
        '娛樂': '🎬 休閒娛樂',
        '🩺 醫療': '💊 醫療保健',
        '💊 醫療保健': '💊 醫療保健',
        '醫療': '💊 醫療保健',
        '📚 學習': '📚 學習教育',
        '📚 學習教育': '📚 學習教育',
        '學習': '📚 學習教育',
        '🏋️運動': '🏋️ 運動健身',
        '🏋️ 運動': '🏋️ 運動健身',
        '🏋️ 運動健身': '🏋️ 運動健身',
        '運動': '🏋️ 運動健身',
        '🛍️ 購物': '🛍️ 購物消費',
        '🛍️ 購物消費': '🛍️ 購物消費',
        '購物': '🛍️ 購物消費',
        '📱 通信網路': '📱 通信網路',
        '📱 通訊': '📱 通信網路',
        '通信網路': '📱 通信網路',
        '📦 其他支出': '📦 其他支出',
        '其他支出': '📦 其他支出',

        // 收入類別舊值映射
        '💼 薪資': '💼 薪資收入',
        '💼 薪資收入': '💼 薪資收入',
        '薪資': '💼 薪資收入',
        '📈 投資收益': '📈 投資理財',
        '📈 投資理財': '📈 投資理財',
        '投資收益': '📈 投資理財',
        '投資理財': '📈 投資理財',
        '🎁 獎金': '🎁 獎金紅利',
        '🎁 獎金紅利': '🎁 獎金紅利',
        '獎金': '🎁 獎金紅利',
        '🤝 兼職': '🤝 兼職外快',
        '🤝 兼職外快': '🤝 兼職外快',
        '兼職': '🤝 兼職外快',
        '🧧 紅包': '🧧 禮金紅包',
        '🧧 禮金紅包': '🧧 禮金紅包',
        '紅包': '🧧 禮金紅包',
        '💵 其他收入': '💸 其他收入',
        '💸 其他收入': '💸 其他收入',
        '其他收入': '💸 其他收入',

        // 轉帳類別舊值映射
        '💳 繳卡費': '💳 信用卡繳款',
        '💳 繳信用卡費': '💳 信用卡繳款',
        '💳 信用卡繳款': '💳 信用卡繳款',
        '繳卡費': '💳 信用卡繳款',
        '📉 證券交割存入': '📉 證券交割',
        '📉 證券交割': '📉 證券交割',
        '證券交割': '📉 證券交割',
        '🔄 帳戶互轉': '🔄 帳戶互轉',
        '帳戶互轉': '🔄 帳戶互轉',
        '💰 提領現金': '💰 提領現金',
        '提領現金': '💰 提領現金'
    };

    /**
     * 標準化分類名稱（支援歷史平滑升級，未知自訂值保留原樣）
     * @param {string} rawCat 原始分類字串
     * @param {string} fallback 預設備用分類
     * @returns {string} 標準化後之分類
     */
    function normalizeCategory(rawCat, fallback = '📦 其他支出') {
        if (!rawCat || typeof rawCat !== 'string') return fallback;
        const trimmed = rawCat.trim();
        if (CATEGORY_MIGRATION_MAP[trimmed]) {
            return CATEGORY_MIGRATION_MAP[trimmed];
        }
        return trimmed;
    }

    /**
     * 依據收支類型取得對應分類清單
     * @param {string} type 'expense' | 'income' | 'transfer'
     * @returns {string[]}
     */
    function getCategoriesByType(type) {
        if (type === 'income') return [...INCOME_CATEGORIES];
        if (type === 'transfer') return [...TRANSFER_CATEGORIES];
        return [...EXPENSE_CATEGORIES];
    }

    return {
        EXPENSE_CATEGORIES,
        INCOME_CATEGORIES,
        TRANSFER_CATEGORIES,
        CATEGORY_MIGRATION_MAP,
        normalizeCategory,
        getCategoriesByType
    };
})();

// 支援 Node.js 與瀏覽器雙環境
if (typeof module !== 'undefined' && module.exports) {
    module.exports = CategoryConstants;
}
if (typeof window !== 'undefined') {
    window.CategoryConstants = CategoryConstants;
}
