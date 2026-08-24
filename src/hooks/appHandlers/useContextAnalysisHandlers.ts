// AI-driven workflows: Smart Start (initial glossary + prompt generation),
// technical-term extraction (glossary), and the individual "refine X"
// follow-ups. Split out of the old monolithic `useAppHandlers.ts` — logic
// unchanged.
import { StoryInfo } from '../../types';
import { generateBasePrompt } from '../../constants';
import { analyzeStoryContext, analyzeNameBatch, optimizePrompt, refineRawContext, refineSummary, refineAdditionalRules } from '../../geminiService';
import { deduplicateDictionary } from '../../utils/text';
import { downloadTextFile, sortFiles, getSmartSampledFiles } from '../../utils/fileHelpers';
import type { CoreApi, UIApi } from '../apiTypes';

export const useContextAnalysisHandlers = (core: CoreApi, ui: UIApi, automation: any) => {
    const handleSmartStartRun = async (useSearch: boolean, additionalRules: string, sampling: { start: number, middle: number, end: number }) => {
        if (!core.storyInfo.title) { ui.addToast("Vui lòng nhập tên tài liệu", 'error'); return; }
        try {
            ui.setSmartStartStep('analyzing');
            ui.addToast("Bắt đầu phân tích ngữ cảnh mẫu...", 'info');
            const glossaryResult = await analyzeStoryContext(core.files, core.storyInfo, core.additionalDictionary, useSearch, additionalRules, sampling, core.enabledModels);
            
            const currentDict = core.additionalDictionary || "";
            const prefix = currentDict.trim() ? "\n\n" : "";
            const newFullDictionary = currentDict.trim() + prefix + glossaryResult;
            const newContextNotes = (core.storyInfo.contextNotes || "") + (core.storyInfo.contextNotes ? "\n\n" : "") + glossaryResult;
            
            core.setAdditionalDictionary(newFullDictionary);
            core.setStoryInfo((prev: StoryInfo) => ({ ...prev, contextNotes: newContextNotes, additionalRules: additionalRules }));
            
            const postAnalysisStoryInfo = { ...core.storyInfo, contextNotes: newContextNotes, additionalRules: additionalRules };
            
            if (ui.autoOptimizePrompt) {
                ui.setSmartStartStep('optimizing');
                ui.addToast("Đang kiến trúc Prompt dựa trên ngữ cảnh vừa tìm được...", 'info');
                const dynamicBasePrompt = generateBasePrompt(postAnalysisStoryInfo.genres, postAnalysisStoryInfo.worldSetting || [], core.storyInfo.enableTitleFormatting !== false);
                const optimized = await optimizePrompt(dynamicBasePrompt, postAnalysisStoryInfo, newContextNotes, newFullDictionary, additionalRules, core.enabledModels);
                core.setPromptTemplate(optimized);
            }
            
            core.saveSession(); // Trigger save
            ui.setSmartStartStep('idle');
            ui.setShowSmartStartModal(false);
            ui.addToast("Đã cập nhật ngữ cảnh & từ điển mới!", 'success');
            ui.setAutomationInitialConfig({ steps: [0,1,2,3,4,5,6,7], rules: additionalRules || "", tier: 'normal' });
            ui.setShowAutomationModal(true);
            
        } catch (e: any) {
            ui.setSmartStartStep('idle');
            ui.addToast(`Lỗi Smart Start: ${e.message}`, 'error');
        }
    };

    // Trích Xuất Thuật Ngữ (trước đây là "Phân Tích Sâu" / Deep Analysis — Series Bible cho
    // truyện convert). Đã bỏ hẳn nhánh 'deep_context' (ma trận xưng hô, cốt truyện, ảnh bìa) vì
    // không áp dụng được cho tài liệu kỹ thuật — chỉ còn lại đúng 1 việc: quét toàn bộ tài liệu
    // và trích xuất thuật ngữ chuyên ngành thành từ điển (xem prompts/technical.ts:
    // TECHNICAL_GLOSSARY_ANALYSIS_PROMPT, services/workflows/analyze/names.ts: analyzeNameBatch).
    const handleNameAnalysis = async (config: { scope: 'smart' | 'range' | 'full'; rangeStart: number; rangeEnd: number; useSearch: boolean; additionalRules?: string; sampling?: {start: number, middle: number, end: number} }) => {
        if (core.files.length === 0) return;
        ui.setIsAnalyzingNames(true);
        ui.setNameAnalysisProgress({ current: 0, total: 1, stage: 'Đang chuẩn bị dữ liệu...' });
        
        let filesToAnalyze = sortFiles([...core.files]);
        const totalFileCount = filesToAnalyze.length;
        
        if (config.scope === 'range') {
            const startIdx = Math.max(0, config.rangeStart - 1);
            const endIdx = Math.min(totalFileCount, config.rangeEnd);
            filesToAnalyze = filesToAnalyze.slice(startIdx, endIdx);
        } else if (config.scope === 'smart' && config.sampling) {
            filesToAnalyze = getSmartSampledFiles(filesToAnalyze, config.sampling);
        }

        const allContent = filesToAnalyze.map(f => f.content).join('\n');
        const chunks = [];
        const CHUNK_SIZE = 950000;
        for (let i = 0; i < allContent.length; i += CHUNK_SIZE) chunks.push(allContent.substring(i, i + CHUNK_SIZE));
        
        ui.setNameAnalysisProgress({ current: 0, total: chunks.length, stage: `Đang chuẩn bị ${chunks.length} phần dữ liệu...` });
        const results: string[] = [];

        try {
            // Lấy engine từ config automation đang chạy (Bước 2 - Trích Xuất Thuật Ngữ). Nếu chạy
            // thủ công ngoài automation (không có config), mặc định Gemini như cũ.
            const activeEngine: 'gemini' | 'deepseek' = automation?.automationState?.config?.engine || 'gemini';
            const dsKey = core.deepseekKey;
            const dsModel = core.deepseekModel;
            // DeepSeek: 1 luồng, 1 phần theo yêu cầu (Gemini giữ nguyên 2 luồng như cũ)
            const CONCURRENCY = activeEngine === 'deepseek' ? 1 : 2;

            // Quy tắc bổ sung: ưu tiên giá trị vừa nhập trong modal, nếu trống thì lấy quy tắc đã lưu trong storyInfo.
            let effectiveAdditionalRules =
                (config.additionalRules && config.additionalRules.trim()) ||
                                core.storyInfo?.additionalRules ||
                "";

            // Bộ lọc theo enabledModels, giữ nguyên thứ tự ưu tiên; nếu lọc ra rỗng thì dùng lại danh sách gốc.
            const filterEnabled = (list: string[]) => {
                const filtered = list.filter(id => core.enabledModels?.includes(id) ?? true);
                return filtered.length > 0 ? filtered : list;
            };

            const QUICK_CHAIN = ['gemini-3.7-flash', 'gemini-3.5-flash', 'gemini-3-flash-preview'];

            const totalBatches = Math.ceil(chunks.length / CONCURRENCY);
            for (let i = 0; i < chunks.length; i += CONCURRENCY) {
                const batchNum = Math.floor(i / CONCURRENCY) + 1;
                const batch = chunks.slice(i, i + CONCURRENCY);
                
                ui.setNameAnalysisProgress({ 
                    current: i + 1, 
                    total: chunks.length, 
                    stage: `Đang phân tích Batch ${batchNum}/${totalBatches} (Phần dữ liệu ${i + 1}-${Math.min(i + CONCURRENCY, chunks.length)})` 
                });
                
                const batchPromises = batch.map(async (chunk, idx) => {
                    if (activeEngine === 'deepseek') {
                        try {
                            return await analyzeNameBatch(chunk, core.storyInfo, 'full', false, effectiveAdditionalRules, undefined, core.enabledModels, 'deepseek', dsKey, dsModel);
                        } catch (e: any) {
                            console.error(`DeepSeek analysis failed for chunk ${i + idx}:`, e);
                            return `\n// [LỖI] Không thể phân tích phần dữ liệu ${i + idx + 1} bằng DeepSeek: ${e.message || e.toString()}`;
                        }
                    }

                    const models = filterEnabled(QUICK_CHAIN);
                    
                    try {
                        return await analyzeNameBatch(chunk, core.storyInfo, 'full', config.useSearch, effectiveAdditionalRules, models, core.enabledModels);
                    } catch (e: any) {
                        console.warn(`Primary models failed for chunk ${i + idx}, falling back to Flash chain for raw analysis.`, e);
                        const rescueModels = filterEnabled(['gemini-3.7-flash', 'gemini-3.5-flash', 'gemini-3-flash-preview']);
                        try {
                            const flashRes = await analyzeNameBatch(chunk, core.storyInfo, 'full', config.useSearch, effectiveAdditionalRules + "\nLƯU Ý: ĐÂY LÀ BẢN PHÂN TÍCH THÔ DO HẾT QUOTA. CHỈ TRÍCH XUẤT NHANH CÁC THUẬT NGỮ.", rescueModels, core.enabledModels);
                            return flashRes + "\n[GHI CHÚ: BẢN PHÂN TÍCH THÔ BẰNG FLASH DO HẾT QUOTA]";
                        } catch (flashError: any) {
                            console.error(`Flash fallback also failed for chunk ${i + idx}:`, flashError);
                            return `\n// [LỖI] Không thể phân tích phần dữ liệu ${i + idx + 1}: ${flashError.message || flashError.toString()}`;
                        }
                    }
                });
                results.push(...await Promise.all(batchPromises));
            }

            ui.setNameAnalysisProgress({ current: chunks.length, total: chunks.length, stage: "Đang lọc trùng và tạo từ điển..." });
            const cleanDictionary = deduplicateDictionary(results.join("\n"));
            core.setAdditionalDictionary((prev: string) => (prev ? prev + '\n' + cleanDictionary : cleanDictionary));
            downloadTextFile(`${core.storyInfo.title}_Dictionary.txt`, cleanDictionary);

            ui.addToast("Trích xuất thuật ngữ hoàn tất!", "success");
            
            // --- FIX AUTOMATION HANG: Resume automation if running ---
            if (automation.automationState.isRunning && automation.automationState.currentStep === 2) {
                automation.resumeAutomationWithCooldown();
            }

        } catch (e: any) {
            ui.addToast(`Lỗi phân tích: ${e.message}`, "error");
        } finally {
            ui.setIsAnalyzingNames(false);
            ui.setShowNameAnalysisModal(false);
        }
    };

    const handleRefineContext = async () => {
        if (!core.storyInfo.contextNotes) return;
        ui.setIsRefiningContext(true);
        try {
            const refined = await refineRawContext(core.storyInfo.contextNotes, core.storyInfo, core.enabledModels);
            core.setStoryInfo((prev: StoryInfo) => ({ ...prev, contextNotes: refined }));
            ui.addToast("Đã hợp nhất ngữ cảnh thành công!", "success");
        } catch (e: any) {
            ui.addToast(`Lỗi hợp nhất: ${e.message}`, "error");
        } finally {
            ui.setIsRefiningContext(false);
        }
    };

    const handleRefineSummary = async () => {
        if (!core.storyInfo.contextNotes) {
            ui.addToast("Không có ngữ cảnh để tạo tóm tắt. Cần phân tích ngữ cảnh trước.", "warning");
            return;
        }
        ui.addToast("Đang tạo tóm tắt...", "info");
        try {
            const refinedSummary = await refineSummary(core.storyInfo.contextNotes, core.storyInfo, core.enabledModels);
            core.setStoryInfo((prev: StoryInfo) => ({ ...prev, summary: refinedSummary }));
            ui.addToast("Tạo tóm tắt thành công!", "success");
        } catch (e: any) {
            ui.addToast(`Lỗi tạo tóm tắt: ${e.message}`, "error");
        }
    };

    const handleRefineAdditionalRules = async () => {
        if (!core.storyInfo.contextNotes) {
            ui.addToast("Không có ngữ cảnh để tạo quy tắc. Cần phân tích ngữ cảnh trước.", "warning");
            return;
        }
        ui.addToast("Đang tinh chỉnh quy tắc bổ sung...", "info");
        try {
            const finalAdditionalRules = await refineAdditionalRules(core.storyInfo.additionalRules || "", core.storyInfo.contextNotes, core.storyInfo, core.enabledModels);
            core.setStoryInfo((prev: StoryInfo) => ({ ...prev, additionalRules: finalAdditionalRules }));
            ui.addToast("Tinh chỉnh quy tắc thành công!", "success");
        } catch (e: any) {
            ui.addToast(`Lỗi tinh chỉnh quy tắc: ${e.message}`, "error");
        }
    };

    return { handleSmartStartRun, handleNameAnalysis, handleRefineContext, handleRefineSummary, handleRefineAdditionalRules };
};
