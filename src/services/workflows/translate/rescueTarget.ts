// Helper dùng chung để quyết định "vệ tinh cứu hộ" (OpenRouter hay DeepSeek) sẽ đảm nhận
// 1 lượt thử lại của tệp bị nghi vấn vi phạm bộ lọc an toàn / lỗi nội dung, dựa trên
// retryCount hiện tại của tệp đó và các API Key đang có.
//
// Quy tắc: OpenRouter đảm nhận `perRescueBudget` lượt đầu tiên -> nếu vẫn lỗi, DeepSeek
// đảm nhận `perRescueBudget` lượt kế tiếp -> hết cả 2 thì cách ly (ERROR).
// Nếu chỉ có 1 trong 2 bên, bên đó đảm nhận toàn bộ `perRescueBudget` lượt (giữ nguyên
// hành vi cũ trước khi có DeepSeek). Nếu không có bên nào, trả về null ngay lập tức.
export type RescueTarget = 'openrouter' | 'deepseek' | null;

export const getRescueTarget = (
    retryCount: number,
    hasOpenRouter: boolean,
    hasDeepSeek: boolean,
    perRescueBudget: number
): RescueTarget => {
    if (hasOpenRouter && retryCount < perRescueBudget) return 'openrouter';
    const deepSeekWindow = perRescueBudget * (hasOpenRouter ? 2 : 1);
    if (hasDeepSeek && retryCount < deepSeekWindow) return 'deepseek';
    return null;
};

// Tổng số lượt cứu hộ khả dụng (dùng để hiển thị "x/y" trong errorMessage).
export const getRescueBudget = (
    hasOpenRouter: boolean,
    hasDeepSeek: boolean,
    perRescueBudget: number
): number => {
    return (hasOpenRouter ? perRescueBudget : 0) + (hasDeepSeek ? perRescueBudget : 0);
};

export const getRescueLabel = (target: RescueTarget): string => {
    if (target === 'openrouter') return 'OpenRouter';
    if (target === 'deepseek') return 'DeepSeek';
    return '';
};

// ============================================================================
// Đề xuất cải thiện tồn đọng "tách ngân sách cứu hộ theo loại lỗi Safety vs Quota tạm" (từ
// fix15/17/18) — Bước 1 (an toàn nhất trước): TÁCH TÊN/CẤU TRÚC riêng cho 2 loại lỗi, GIỮ NGUYÊN
// giá trị số hiện tại (không đổi hành vi), để chuẩn bị sẵn chỗ tinh chỉnh độc lập sau này nếu cần
// mà không phải sửa lại 10 vị trí gọi rải rác trong useTranslator.ts/streamTranslate.ts.
//
// - "Safety" (nghi vấn nội dung nhạy cảm / hậu kiểm phát hiện sai lệch): rescue là hướng DI CƯ dài
//   hạn khỏi Gemini cho riêng file đó (Gemini nhiều khả năng sẽ tiếp tục từ chối file này ở các
//   lần thử sau), nên ngân sách giữ nguyên như cũ.
// - "Quota tạm thời" (toàn bộ model Gemini cùng lúc backoff/hết quota, KHÔNG phải nội dung có vấn
//   đề): rescue chỉ là CẦU NỐI NGẮN HẠN để hoàn tất đúng batch đang dở dang, bản chất khác hẳn
//   Safety (file không có vấn đề gì, chỉ đang "mượn tạm" vệ tinh lúc Gemini nghẽn) - có thể cân
//   nhắc ngân sách khác trong tương lai.
//
// QUYẾT ĐỊNH ở bước này: CHƯA đổi giá trị số (vẫn `isFixPhaseRef ? 1 : 2` cho cả 2 loại) - việc
// có nên cho Quota tạm 1 ngân sách THẤP HƠN Safety hay không là quyết định về hành vi/sản phẩm,
// không phải bug, nên để người dùng xác nhận trước khi đổi số thật (xem đề xuất cuối log).
export const getSafetyRescueBudgetLimit = (isFixPhase: boolean): number => (isFixPhase ? 1 : 2);
export const getQuotaRescueBudgetLimit = (isFixPhase: boolean): number => (isFixPhase ? 1 : 2);
