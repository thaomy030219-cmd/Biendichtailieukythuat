
import { AUTO_ANALYZE_PROMPT, GLOSSARY_ANALYSIS_PROMPT, NAME_ANALYSIS_PROMPT, MERGE_CONTEXT_PROMPT, MERGE_GLOSSARY_PROMPT, getPronounModeOverride, getNumberUnitModeOverride } from './prompts/analysis';
import { TECHNICAL_DEFAULT_PROMPT } from './prompts/technical';

// Re-export for Service usage
export { 
    AUTO_ANALYZE_PROMPT, 
    GLOSSARY_ANALYSIS_PROMPT, 
    NAME_ANALYSIS_PROMPT, 
    MERGE_CONTEXT_PROMPT, 
    MERGE_GLOSSARY_PROMPT,
    getPronounModeOverride,
    getNumberUnitModeOverride
};

// --- MAIN PROMPT CONSTRUCTION ---

// App này giờ CHỈ dùng để dịch tài liệu kỹ thuật (cơ khí/xây dựng/thủy lợi), không còn chế độ
// dịch truyện. DEFAULT_PROMPT là prompt KHỞI TẠO của mọi phiên làm việc mới (xem useCoreState.ts:
// useState(DEFAULT_PROMPT)) và cũng là prompt dùng khi bấm "Reset Prompt" — nên phải là bộ prompt
// kỹ thuật (prompts/technical.ts), KHÔNG phải bộ prompt truyện convert (prompts/translation.ts,
// prompts/analysis.ts — vẫn giữ lại 2 file này vì "Sửa Lỗi Theo Yêu Cầu" và "Phân Tích Sâu" còn
// dùng một phần helper của prompts/analysis.ts, nhưng KHÔNG còn được dùng để dựng prompt dịch
// mặc định nữa).
export const DEFAULT_PROMPT = TECHNICAL_DEFAULT_PROMPT;

// Giữ nguyên chữ ký hàm (genres/settings/enableTitleFormatting) để không phải sửa mọi nơi đang
// gọi generateBasePrompt(...) trong app (KnowledgePage, useAutomation...), nhưng nội dung trả về
// giờ LUÔN là bộ prompt kỹ thuật, bỏ qua thể loại truyện — vì app không còn khái niệm "thể loại".
export function generateBasePrompt(_genres: string[] = [], _settings: string[] = [], _enableTitleFormatting: boolean = true): string {
    return TECHNICAL_DEFAULT_PROMPT;
}

export const USER_TRANSLATION_PROMPT_CONTENT = DEFAULT_PROMPT;

// --- DYNAMIC HELPERS ---

// LƯU Ý: Trước đây hàm này chọn preset xưng hô theo thể loại truyện (Cổ Trang/Hiện Đại/Game/
// Phương Tây...) từ GENRE_RULES_PRESETS (prompts/translation.ts). App giờ chỉ dịch tài liệu kỹ
// thuật — không còn khái niệm "thể loại truyện" — nên hàm này không còn tác dụng. Giữ lại chữ ký
// hàm (rỗng, trả về "") để services/workflows/translate/repair.ts (dùng hàm này cho bước "Sửa Lỗi
// Theo Yêu Cầu") không bị lỗi import, nhưng không còn chèn thêm quy tắc xưng hô nào nữa.
export function getPronounRules(_genres: string[] = [], _settings: string[] = []): string {
    return "";
};

/**
 * Helper to replace variables in the template
 */
export function replacePromptVariables(template: string, info: any): string {
    if (!template) return "";
    let result = template;
    const val = (v: any) => {
        if (Array.isArray(v)) return v.join(', ');
        return v ? String(v) : 'Chưa rõ';
    };
    result = result.replace(/\{\{TITLE\}\}/g, val(info.title));
    result = result.replace(/\{\{AUTHOR\}\}/g, val(info.author));
    result = result.replace(/\{\{LANGUAGE\}\}/g, val(info.languages));
    result = result.replace(/\{\{GENRE\}\}/g, val(info.genres));
    result = result.replace(/\{\{PERSONALITY\}\}/g, val(info.mcPersonality));
    result = result.replace(/\{\{SETTING\}\}/g, val(info.worldSetting));
    result = result.replace(/\{\{FLOW\}\}/g, val(info.sectFlow));
    
    // Replace Target Audience if exists
    result = result.replace(/\{\{TARGET_AUDIENCE\}\}/g, "Độc giả Việt Nam");

    // Inject title formatting rule for old prompts if missing
    if (!result.includes("LOẠI BỎ TIỀN TỐ SỐ BÀI ĐĂNG") && result.includes("CHUẨN HÓA TIÊU ĐỀ")) {
        result = result.replace(
            "- **KHÔNG SỬA ĐỔI, THÊM THẮT TIÊU ĐỀ:**", 
            "- **LOẠI BỎ TIỀN TỐ SỐ BÀI ĐĂNG:** Nếu tiêu đề gốc có dính thêm số thứ tự bài đăng ở phía trước (VD: \"1149.第1147章\" hoặc \"596. 第594章\"), BẮT BUỘC bỏ số tiền tố đi và dịch theo đúng số chương thực sự phía sau (Dịch thành \"Chương 1147:\" hoặc \"Chương 594:\"). Tuyệt đối không dịch thành Chương 1149 hay Chương 596.\n  - **KHÔNG SỬA ĐỔI, THÊM THẮT TIÊU ĐỀ:**"
        );
    }

    return result;
};

// --- STORY CONTEXT BLOCK (dùng chung cho tab Sửa Lỗi Theo Yêu Cầu & tab Tìm Hán Việt) ---
// Gộp toàn bộ thông tin bộ truyện (thể loại, tính cách nhân vật chính, bối cảnh, lưu phái,
// tóm tắt, ngữ cảnh bổ sung, quy tắc bổ sung của toàn truyện) + từ điển riêng + prompt dịch
// đang dùng (nếu đã tối ưu) thành 1 khối text duy nhất, để chèn vào các prompt phân tích/quét
// lỗi ở 2 tab trên — giúp AI hiểu đúng bối cảnh bộ truyện thay vì chỉ dựa vào mỗi yêu cầu rời
// rạc của người dùng lúc đó. Hàm thuần, không side-effect; bỏ qua phần nào rỗng.
export function buildStoryContextBlock(storyInfo?: any, dictionary?: string, promptTemplate?: string): string {
    let block = '';

    if (storyInfo) {
        const lines: string[] = [];
        if (storyInfo.title) lines.push(`Tên truyện: ${storyInfo.title}`);
        if (storyInfo.author) lines.push(`Tác giả: ${storyInfo.author}`);
        const tags = [
            ...(storyInfo.genres || []),
            ...(storyInfo.worldSetting || []),
            ...(storyInfo.mcPersonality || []),
            ...(storyInfo.sectFlow || []),
        ].filter(Boolean).join(', ');
        if (tags) lines.push(`Thể loại / Bối cảnh / Tính cách nhân vật chính / Lưu phái: ${tags}`);
        if (storyInfo.summary) lines.push(`Tóm tắt cốt truyện: ${storyInfo.summary}`);
        if (storyInfo.contextNotes) lines.push(`Ngữ cảnh bổ sung: ${storyInfo.contextNotes}`);
        if (storyInfo.additionalRules) lines.push(`Quy tắc bổ sung (áp dụng toàn truyện): ${storyInfo.additionalRules}`);
        if (lines.length > 0) block += `[THÔNG TIN BỘ TRUYỆN]\n${lines.join('\n')}\n`;
    }

    if (dictionary && dictionary.trim()) {
        block += `\n[TỪ ĐIỂN RIÊNG CỦA TRUYỆN]\n${dictionary.trim()}\n`;
    }

    if (promptTemplate && promptTemplate.trim()) {
        block += `\n[PROMPT DỊCH ĐANG DÙNG CHO TRUYỆN NÀY — tham khảo văn phong/quy ước xưng hô/thuật ngữ đã thiết lập, KHÔNG cần tuân theo định dạng thẻ tag kỹ thuật bên trong]\n${promptTemplate.trim()}\n`;
    }

    return block;
};