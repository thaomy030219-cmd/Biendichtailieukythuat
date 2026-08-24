// Quy trình TỰ ĐỘNG PHÂN TÍCH tài liệu khi mới thêm file (lấy mẫu nội dung, phân tích qua AI,
// trả về title/author/languages/summary). Đây là hàm điều phối lớn — giữ nguyên khối, không
// tách nhỏ nội dung để tránh rủi ro đổi hành vi ở bước refactor thuần vị trí code này.
import { getAiClient, smartExecution, SAFETY_SETTINGS } from '../../api/gemini';
import { StoryInfo, FileItem } from '../../../types';
import { safeJsonParse } from '../../../utils/text';
import { TECHNICAL_AUTO_ANALYZE_PROMPT as AUTO_ANALYZE_PROMPT } from '../../../prompts/technical';
import { AnalysisEngine, runDeepSeekWithFallback } from './engineDispatch';
import { isContentFilterFinishReason } from '../../../utils/contentFilterError';

export const autoAnalyzeStory = async (
    files: FileItem[],
    currentStoryInfo: StoryInfo,
    onProgress: (msg: string) => void,
    enabledModels?: string[],
    engine: AnalysisEngine = 'gemini',
    deepseekKey?: string,
    deepseekModel?: string
): Promise<{ info: any, cover: File | null, imagePrompt: string }> => {
    const sorted = [...files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    let sample = sorted;
    
    // Sampling: 150 chapters total (50 head, 50 mid, 50 tail)
    const SAMPLE_HEAD = 50;
    const SAMPLE_MID = 50;
    const SAMPLE_TAIL = 50;
    const TOTAL_SAMPLE_THRESHOLD = SAMPLE_HEAD + SAMPLE_MID + SAMPLE_TAIL;

    if (sorted.length > TOTAL_SAMPLE_THRESHOLD) {
        onProgress(`Đang lấy mẫu (${SAMPLE_HEAD} đầu, ${SAMPLE_MID} giữa, ${SAMPLE_TAIL} cuối)...`);
        const start = sorted.slice(0, SAMPLE_HEAD);
        const end = sorted.slice(-SAMPLE_TAIL);
        const midIdx = Math.floor(sorted.length / 2);
        const halfMid = Math.floor(SAMPLE_MID / 2);
        const middle = sorted.slice(midIdx - halfMid, midIdx + halfMid);
        
        // Remove duplicates if any overlap
        const uniqueMap = new Map();
        [...start, ...middle, ...end].forEach(f => uniqueMap.set(f.id, f));
        sample = Array.from(uniqueMap.values());
    } else {
        sample = sorted;
        onProgress(`Tổng số chương (${sorted.length}) < ${TOTAL_SAMPLE_THRESHOLD}. Đang phân tích toàn bộ truyện...`);
    }
    
    const content = sample.map(f => f.content).join('\n');
    const chunks = [];
    const MAX_CHUNK = 400000; // Increased to 400k chars per chunk
    for (let i = 0; i < content.length; i += MAX_CHUNK) chunks.push(content.substring(i, i + MAX_CHUNK));

    const results: any[] = [];
    // Concurrency 3 for Safer Analysis (Avoid 429) khi dùng Gemini. Khi Engine = DeepSeek,
    // ép về 1 luồng/1 phần theo yêu cầu (DeepSeek quản lý rate limit khác Gemini).
    const CONCURRENCY = engine === 'deepseek' ? 1 : 3; 
    
    const totalBatches = Math.ceil(chunks.length / CONCURRENCY);

    for (let i = 0; i < chunks.length; i += CONCURRENCY) {
        const batchNum = Math.floor(i / CONCURRENCY) + 1;
        const startPart = i + 1;
        const endPart = Math.min(i + CONCURRENCY, chunks.length);
        
        onProgress(`Đang phân tích Batch ${batchNum}/${totalBatches} (Phần ${startPart} - ${endPart})...`);

        const batch = chunks.slice(i, i + CONCURRENCY);
        const batchPromises = batch.map((chunk) => {
            if (engine === 'deepseek') {
                const performDsAnalysis = async (): Promise<any> => {
                    const rawText = await runDeepSeekWithFallback(deepseekKey || "", deepseekModel || "", AUTO_ANALYZE_PROMPT, chunk, true, onProgress);
                    let parsed = safeJsonParse(rawText || "");
                    if (!parsed) {
                        console.warn("safeJsonParse failed (DeepSeek), attempting AI JSON repair...");
                        const repairedText = await runDeepSeekWithFallback(deepseekKey || "", deepseekModel || "", "Fix this invalid JSON and return ONLY valid JSON without markdown blocks.", rawText || "", true, onProgress);
                        parsed = safeJsonParse(repairedText || "");
                        if (!parsed) throw new Error("AI (DeepSeek) trả về kết quả không phải JSON hợp lệ.");
                    }
                    if (Array.isArray(parsed)) parsed = parsed[0];
                    return parsed;
                };
                return performDsAnalysis().catch(() => null);
            }

            // Use Flash models: 3.5 Flash and 3.0 Flash
            const flashModels = ['gemini-3.7-flash', 'gemini-3.6-flash', 'gemini-3.5-flash', 'gemini-3-flash-preview'].filter(id => enabledModels?.includes(id) ?? true);
            if (flashModels.length === 0) flashModels.push('gemini-3.7-flash', 'gemini-3.6-flash', 'gemini-3.5-flash', 'gemini-3-flash-preview');
            
            // Ưu tiên sử dụng 3.6 Flash làm model chính
            const performAnalysis = async (mid: string) => {
                try {
                    const res = await getAiClient().models.generateContent({ 
                        model: mid, 
                        contents: chunk + "\n" + AUTO_ANALYZE_PROMPT, 
                        config: { responseMimeType: 'application/json', safetySettings: SAFETY_SETTINGS, maxOutputTokens: 65536 } 
                    });
                    
                    if (isContentFilterFinishReason(res.candidates?.[0]?.finishReason)) {
                        throw new Error(`Bị chặn bởi bộ lọc an toàn (Safety Filter). Mặc dù đã dùng lệnh lách luật, nhưng nội dung quá nhạy cảm nên API vẫn từ chối. Vui lòng kiểm tra lại nội dung gốc. Finish Reason: ${res.candidates[0].finishReason}`);
                    }
                    
                    let parsed = safeJsonParse(res.text || "");
                    if (!parsed) {
                        console.warn("safeJsonParse failed, attempting AI JSON repair...");
                        // Attempt to repair JSON using AI
                        const repairRes = await smartExecution(flashModels, async (repairMid) => {
                            return await getAiClient().models.generateContent({
                                model: repairMid,
                                contents: "Fix this invalid JSON and return ONLY valid JSON without markdown blocks:\n\n" + (res.text || ""),
                                config: { responseMimeType: 'application/json', safetySettings: SAFETY_SETTINGS, maxOutputTokens: 65536 }
                            });
                        });
                        parsed = safeJsonParse(repairRes.text || "");
                        if (!parsed) {
                            throw new Error("AI trả về kết quả không phải JSON hợp lệ.");
                        }
                    }
                    if (Array.isArray(parsed)) parsed = parsed[0];
                    return parsed;
                } catch (e) {
                    console.warn(`Analysis failed on ${mid}`, e);
                    throw e;
                }
            };

            return smartExecution(flashModels, performAnalysis, "Phân Tích Ngữ Cảnh", undefined, flashModels[0]).catch(() => null); 
        });
        
        const batchResults = await Promise.all(batchPromises);
        results.push(...batchResults.filter(r => r !== null));
        
        // Add delay between batches to respect rate limits
        if (i + CONCURRENCY < chunks.length) await new Promise(r => setTimeout(r, 4000));
    }

    if (results.length === 0) {
        console.warn("All analysis batches failed. Returning default empty structure.");
        onProgress("Phân tích tự động thất bại. Vui lòng nhập thông tin thủ công.");
        throw new Error("Không thể phân tích dữ liệu (AI trả về kết quả rỗng hoặc lỗi định dạng). Vui lòng thử lại hoặc điền thủ công.");
    }
    
    onProgress(engine === 'deepseek' ? "Đang tổng hợp và tự điền thông tin (DeepSeek)..." : "Đang tổng hợp và tự điền thông tin (Gemini)...");

    const currentMeta = `[THÔNG TIN HIỆN TẠI TỪ NGƯỜI DÙNG]\nTên tài liệu hiện tại: ${currentStoryInfo.title || 'Chưa có'}\nTác giả/Nguồn hiện tại: ${currentStoryInfo.author || 'Chưa có'}\n\n`;
    const synthesisInstruction = `NHIỆM VỤ: Hợp nhất các kết quả JSON thành bản duy nhất chính xác nhất.
LƯU Ý QUAN TRỌNG:
1. TÁC GIẢ/NGUỒN: Nếu [THÔNG TIN HIỆN TẠI TỪ NGƯỜI DÙNG] đã có (khác 'Chưa có'), BẮT BUỘC giữ nguyên, TUYỆT ĐỐI KHÔNG sửa hoặc thay đổi.
2. TÊN TÀI LIỆU: Nếu văn bản gốc là ngoại ngữ, dịch chuẩn sang tiếng Việt. Nếu không xác định được tên rõ ràng, để chuỗi rỗng thay vì bịa ra.`;

    let synthesis: any;
    if (engine === 'deepseek') {
        const dsSynthesisPrompt = currentMeta + JSON.stringify(results) + "\n\n" + AUTO_ANALYZE_PROMPT;
        const rawText = await runDeepSeekWithFallback(deepseekKey || "", deepseekModel || "", synthesisInstruction, dsSynthesisPrompt, true, onProgress);
        let parsed = safeJsonParse(rawText || "");
        if (!parsed) {
            console.warn("safeJsonParse failed for synthesis (DeepSeek), attempting AI JSON repair...");
            const repairedText = await runDeepSeekWithFallback(deepseekKey || "", deepseekModel || "", "Fix this invalid JSON and return ONLY valid JSON without markdown blocks.", rawText || "", true, onProgress);
            parsed = safeJsonParse(repairedText || "");
            if (!parsed) throw new Error("AI (DeepSeek) trả về kết quả tổng hợp không phải JSON hợp lệ.");
        }
        if (Array.isArray(parsed)) parsed = parsed[0];
        synthesis = parsed;
    } else {
        const fallbackModels = ['gemini-3.7-flash', 'gemini-3.6-flash', 'gemini-3.5-flash', 'gemini-3-flash-preview'].filter(id => enabledModels?.includes(id) ?? true);
        if (fallbackModels.length === 0) fallbackModels.push('gemini-3.7-flash', 'gemini-3.6-flash', 'gemini-3.5-flash', 'gemini-3-flash-preview');
        synthesis = await smartExecution(fallbackModels, async mid => {
            const res = await getAiClient().models.generateContent({ 
                model: mid, 
                contents: currentMeta + JSON.stringify(results) + "\n\n" + synthesisInstruction + "\n\n" + AUTO_ANALYZE_PROMPT, 
                config: { responseMimeType: 'application/json', safetySettings: SAFETY_SETTINGS, maxOutputTokens: 65536 } 
            });
            
            if (isContentFilterFinishReason(res.candidates?.[0]?.finishReason)) {
                throw new Error(`Bị chặn bởi bộ lọc an toàn (Safety Filter). Mặc dù đã dùng lệnh lách luật, nhưng nội dung quá nhạy cảm nên API vẫn từ chối. Vui lòng kiểm tra lại nội dung gốc. Finish Reason: ${res.candidates[0].finishReason}`);
            }
            
            let parsed = safeJsonParse(res.text || "");
            if (!parsed) {
                console.warn("safeJsonParse failed for synthesis, attempting AI JSON repair...");
                const repairRes = await getAiClient().models.generateContent({
                    model: 'gemini-3.7-flash',
                    contents: "Fix this invalid JSON and return ONLY valid JSON without markdown blocks:\n\n" + (res.text || ""),
                    config: { responseMimeType: 'application/json', safetySettings: SAFETY_SETTINGS, maxOutputTokens: 65536 }
                });
                parsed = safeJsonParse(repairRes.text || "");
                if (!parsed) {
                    throw new Error("AI trả về kết quả tổng hợp không phải JSON hợp lệ.");
                }
            }
            if (Array.isArray(parsed)) parsed = parsed[0];
            return parsed;
        }, "Tổng Hợp Tự Động", undefined, fallbackModels[0]);
    }

    // Ensure all required fields exist and are of correct type.
    // NGUYÊN TẮC MERGE: ưu tiên giá trị NGƯỜI DÙNG đã nhập trước đó (kể cả rỗng có chủ đích),
    // AI ở bước "Auto Phân Tích" chỉ LẤP CHỖ TRỐNG khi thật sự CHƯA CÓ GÌ. Schema kỹ thuật
    // (TECHNICAL_AUTO_ANALYZE_PROMPT) chỉ còn title/author/language_source/summary — không còn
    // genres/mcPersonality/worldSetting/sectFlow/cover (đã bỏ hẳn cùng lúc dọn EPUB/Dashboard,
    // xem DashboardPage.tsx) nên các field đó không còn được AI trả về hay ghi đè ở đây nữa.
    const finalInfo = {
        title: currentStoryInfo.title || synthesis?.title || "",
        author: currentStoryInfo.author || synthesis?.author || "", // Force keep current author if exists
        languages: (currentStoryInfo.languages && currentStoryInfo.languages.length > 0)
            ? currentStoryInfo.languages
            : (synthesis?.language_source ? [synthesis.language_source] : (currentStoryInfo.languages || [])),
        summary: currentStoryInfo.summary || (typeof synthesis?.summary === 'string' ? synthesis.summary : ""),
        contextNotes: currentStoryInfo.contextNotes || "",
        additionalRules: currentStoryInfo.additionalRules || "",
    };

    return { info: finalInfo, cover: null, imagePrompt: "" };
};
