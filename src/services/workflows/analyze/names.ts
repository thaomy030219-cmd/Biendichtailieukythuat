// Trích xuất thuật ngữ chuyên ngành (glossary) trong 1 đoạn nội dung tài liệu kỹ thuật.
import { getAiClient, smartExecution, SAFETY_SETTINGS } from '../../api/gemini';
import { StoryInfo } from '../../../types';
import { cleanRepetitiveContent, extractPotentialEntities } from '../../../utils/text';
import { TECHNICAL_GLOSSARY_ANALYSIS_PROMPT } from '../../../prompts/technical';
import { AnalysisEngine, runDeepSeekWithFallback } from './engineDispatch';
import { isContentFilterFinishReason } from '../../../utils/contentFilterError';

export const analyzeNameBatch = async (
    contentChunk: string, storyInfo: StoryInfo, mode: 'only_char' | 'full', useSearch: boolean = false,
    additionalRules: string = "", forcedCandidates?: string[], enabledModels?: string[],
    engine: AnalysisEngine = 'gemini', deepseekKey?: string, deepseekModel?: string
): Promise<string> => {
    let candidates = forcedCandidates || (useSearch ? ['gemini-3.1-pro-preview'] : ['gemini-3.1-pro-preview', 'gemini-3.7-flash', 'gemini-3.6-flash', 'gemini-3.5-flash', 'gemini-3-flash-preview']);
    candidates = candidates.filter(id => enabledModels?.includes(id) ?? true);
    if (candidates.length === 0) candidates = forcedCandidates || ['gemini-3.1-pro-preview', 'gemini-3.7-flash', 'gemini-3.6-flash', 'gemini-3.5-flash', 'gemini-3-flash-preview'];

    const potentialEntities = extractPotentialEntities(contentChunk);
    const hintSection = potentialEntities.length > 0 
        ? `\n\n[GỢI Ý TỪ HỆ THỐNG (LOCAL EXTRACTION)]\nHệ thống đã quét sơ bộ và tìm thấy các cụm từ đáng chú ý sau. Hãy kiểm tra xem chúng là gì, dịch chúng và tìm thêm các thuật ngữ khác mà hệ thống bỏ sót:\n${potentialEntities.join(', ')}` 
        : "";

    const metaHeader = `[METADATA]\nTên tài liệu: ${storyInfo.title}\nNgôn ngữ tài liệu: ${storyInfo.languages.join(', ')}${additionalRules ? `\nQUY TẮC BỔ SUNG: ${additionalRules}` : ''}${hintSection}`;

    if (engine === 'deepseek') {
        let dsText = await runDeepSeekWithFallback(deepseekKey || "", deepseekModel || "", TECHNICAL_GLOSSARY_ANALYSIS_PROMPT, `${metaHeader}\n${contentChunk}`, false);
        dsText = (dsText || "").replace(/->/g, '=').replace(/\\rightarrow/g, '=').replace(/\(\$\s*=\s*\$\)/g, '=').replace(/\(\s*rightarrow\s*\)/gi, '=').replace(/\(\s*\\rightarrow\s*\)/gi, '=');
        return cleanRepetitiveContent(dsText);
    }

    const ai = getAiClient();
    return await smartExecution(candidates, async (modelId) => {
             const config: any = { systemInstruction: TECHNICAL_GLOSSARY_ANALYSIS_PROMPT, temperature: 0.1, safetySettings: SAFETY_SETTINGS, maxOutputTokens: 65536 };
             if (useSearch && (modelId.includes('gemini-3.1-pro') || modelId.includes('gemini-3-pro'))) config.tools = [{googleSearch: {}}];
             const res = await ai.models.generateContent({ model: modelId, contents: `${metaHeader}\n${contentChunk}`, config });
             
             if (isContentFilterFinishReason(res.candidates?.[0]?.finishReason)) {
                 throw new Error(`Bị chặn bởi bộ lọc an toàn (Safety Filter). Mặc dù đã dùng lệnh lách luật, nhưng nội dung quá nhạy cảm nên API vẫn từ chối. Vui lòng kiểm tra lại nội dung gốc. Finish Reason: ${res.candidates[0].finishReason}`);
             }
             
             let text = res.text || "";
             // Fix Gemini Math Mode hallucinations for arrows
             text = text.replace(/->/g, '=').replace(/\\rightarrow/g, '=').replace(/\(\$\s*=\s*\$\)/g, '=').replace(/\(\s*rightarrow\s*\)/gi, '=').replace(/\(\s*\\rightarrow\s*\)/gi, '=');
             return cleanRepetitiveContent(text);
        }, "Trích Xuất Thuật Ngữ", undefined, candidates[0]
    );
};
