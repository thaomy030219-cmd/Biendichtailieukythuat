// TÁI CẤU TRÚC: class OpenRouterKeyManager (~150 dòng) trước đây là bản sao chép y hệt của
// DeepSeekKeyManager - đã gộp về keyManagerFactory.ts dùng chung. Chỉ giữ lại type alias +
// singleton với đúng tên xuất khẩu cũ để mọi nơi import không phải đổi gì.
import { createKeyManager, ApiKeyStatus } from './keyManagerFactory';

export type OpenRouterKeyStatus = ApiKeyStatus;

export const openRouterKeyManager = createKeyManager(
    'OpenRouter',
    ['429', 'rate limit', 'no credits', 'insufficient credits', 'too many requests']
);

const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

const openRouterModelCache = new Map<string, { context_length: number, max_completion_tokens?: number }>();
let isModelCacheFetching = false;

export const getOpenRouterModelInfo = async (modelId: string): Promise<{ context_length: number, max_completion_tokens?: number } | null> => {
    if (openRouterModelCache.has(modelId)) return openRouterModelCache.get(modelId) || null;
    if (isModelCacheFetching) return null;
    
    isModelCacheFetching = true;
    try {
        const response = await fetch("https://openrouter.ai/api/v1/models");
        if (response.ok) {
            const data = await response.json();
            if (data && data.data && Array.isArray(data.data)) {
                data.data.forEach((m: any) => {
                    openRouterModelCache.set(m.id, {
                        context_length: m.context_length,
                        max_completion_tokens: m.top_provider?.max_completion_tokens
                    });
                });
            }
        }
    } catch (e) {
        console.warn("Failed to fetch OpenRouter models info:", e);
    } finally {
        isModelCacheFetching = false;
    }
    
    return openRouterModelCache.get(modelId) || null;
};

let liveFreeModelsCache: string[] | null = null;
let liveFreeModelsCacheTime = 0;
const CACHE_DURATION = 30 * 60 * 1000;

export const getLiveFreeNonGoogleModels = async (): Promise<string[]> => {
    if (liveFreeModelsCache && Date.now() - liveFreeModelsCacheTime < CACHE_DURATION) {
        return liveFreeModelsCache;
    }
    
    try {
        const response = await fetch("https://openrouter.ai/api/v1/models");
        if (response.ok) {
            const data = await response.json();
            if (data && data.data && Array.isArray(data.data)) {
                const freeModels = data.data.filter((m: any) => {
                    const promptPrice = parseFloat(m.pricing?.prompt || "1");
                    const completionPrice = parseFloat(m.pricing?.completion || "1");
                    return promptPrice === 0 && completionPrice === 0 && !m.id.startsWith('google/');
                });
                
                freeModels.sort((a: any, b: any) => (b.context_length || 0) - (a.context_length || 0));
                
                const top5 = freeModels.slice(0, 5).map((m: any) => m.id);
                liveFreeModelsCache = top5;
                liveFreeModelsCacheTime = Date.now();
                return top5;
            }
        }
    } catch (e) {
        console.warn("Failed to fetch live free OpenRouter models:", e);
    }
    
    return [];
};

export const fetchOpenRouter = async (
    apiKeyStr: string,
    model: string,
    systemInstruction: string,
    prompt: string,
    jsonMode = false,
    onModelInfo?: (model: string) => void
): Promise<string> => {
    openRouterKeyManager.syncKeys(apiKeyStr);
    
    const keys = openRouterKeyManager.getKeys();
    if (keys.length === 0) {
        throw new Error("OpenRouter API Key not provided.");
    }

    const modelsArray = model.split(',').map(m => m.trim()).filter(Boolean);
    const fallbackModels = modelsArray.length > 0 ? modelsArray : ["openrouter/free"];
    
    const primaryModel = fallbackModels[0];
    const modelInfo = await getOpenRouterModelInfo(primaryModel);
    
    // Estimate max tokens
    const estInputTokens = Math.ceil(prompt.length / 2.5) + Math.ceil(systemInstruction.length / 2.5);
    let estimatedOutputTokens = Math.min(Math.ceil(prompt.length / 2.5) + 1000, 16000);
    
    if (modelInfo) {
        const remainingContext = modelInfo.context_length - estInputTokens - 200; // margin
        if (remainingContext > 0) {
            estimatedOutputTokens = Math.min(estimatedOutputTokens, remainingContext);
        }
        if (modelInfo.max_completion_tokens) {
            estimatedOutputTokens = Math.min(estimatedOutputTokens, modelInfo.max_completion_tokens);
        }
    }

    const payload: any = {
        models: fallbackModels,
        messages: [
            { role: "system", content: systemInstruction },
            { role: "user", content: prompt }
        ],
        temperature: 0.2,
        max_tokens: estimatedOutputTokens
    };

    if (jsonMode) {
        payload.response_format = { type: 'json_object' };
    }

    let lastError: Error | null = null;
    const maxRetries = 7;
    let attempt = 0;

    while (attempt < maxRetries) {
        const currentKey = openRouterKeyManager.getCurrentKey();
        try {
            const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
                method: "POST",
                headers: {
                    "Authorization": `Bearer ${currentKey}`,
                    "Content-Type": "application/json"
                },
                body: JSON.stringify(payload)
            });

            if (!response.ok) {
                const errObj = await response.json().catch(() => ({}));
                const errMsg = errObj.error?.message || `OpenRouter API error: ${response.status} ${response.statusText}`;
                throw new Error(errMsg);
            }

            const data = await response.json();
            // FIX (fix41): OpenRouter đôi khi trả HTTP 200 OK nhưng body chứa `error` thay vì
            // `choices` (thường gặp nhất với lỗi "Provider returned error" khi provider đứng sau
            // model free bị lỗi thoáng qua) — trước đây `!response.ok` không bắt được case này nên
            // rơi thẳng xuống `data.choices?.[0]?.message?.content || ""`, coi như THÀNH CÔNG với
            // nội dung rỗng, không hề vào vòng retry bên dưới. Chủ động ném lỗi ở đây để case này
            // đi vào đúng vòng retry (7 lần, cách nhau vài giây/tăng dần) như mọi lỗi OpenRouter khác.
            if (data?.error) {
                throw new Error(data.error.message || "Provider returned error");
            }
            if (onModelInfo && data.model) {
                onModelInfo(data.model);
            }
            openRouterKeyManager.reportSuccess();
            return data.choices?.[0]?.message?.content || "";
        } catch (error: any) {
            lastError = error;
            openRouterKeyManager.reportError(error.message);
            attempt++;
            
            if (attempt >= maxRetries) break;
            
            if (attempt === 1) {
                await delay(3000);
            } else if (attempt === 2) {
                await delay(5000);
            } else if (attempt === 3) {
                await delay(10000);
            } else {
                if (keys.length > 1) {
                    // Already rotated by reportError if 429
                } else {
                    await delay(30000);
                }
            }
        }
    }

    throw new Error(`OpenRouter failed after ${maxRetries} attempts. Last Error: ${lastError?.message}`);
};

export const fetchOpenRouterStream = async (
    apiKeyStr: string,
    model: string,
    systemInstruction: string,
    prompt: string,
    onChunk: (text: string) => void,
    onModelInfo?: (model: string) => void,
    onLog?: (msg: string) => void
): Promise<string> => {
    openRouterKeyManager.syncKeys(apiKeyStr);
    
    const keys = openRouterKeyManager.getKeys();
    if (keys.length === 0) {
        throw new Error("OpenRouter API Key not provided.");
    }

    const modelsArray = model.split(',').map(m => m.trim()).filter(Boolean);
    const fallbackModels = modelsArray.length > 0 ? modelsArray : ["openrouter/free"];

    let lastError: Error | null = null;
    const maxRetries = 7;
    let attempt = 0;
    let fullText = "";
    let isContinuation = false;

    const primaryModel = fallbackModels[0];
    const modelInfo = await getOpenRouterModelInfo(primaryModel);

    let currentPrompt = prompt;
    let continuationAttempts = 0;
    const MAX_CONTINUATIONS = 6;

    while (attempt < maxRetries) {
        const currentKey = openRouterKeyManager.getCurrentKey();
        try {
            if (!isContinuation) {
                fullText = "";
            }
            const estInputTokens = Math.ceil(currentPrompt.length / 2.5) + Math.ceil(systemInstruction.length / 2.5);
            let estimatedOutputTokens = Math.min(Math.ceil(currentPrompt.length / 2.5) + 1000, 16000);
            
            if (modelInfo) {
                const remainingContext = modelInfo.context_length - estInputTokens - 200;
                if (remainingContext > 0) {
                    estimatedOutputTokens = Math.min(estimatedOutputTokens, remainingContext);
                }
                if (modelInfo.max_completion_tokens) {
                    estimatedOutputTokens = Math.min(estimatedOutputTokens, modelInfo.max_completion_tokens);
                }
            }

            const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
                method: "POST",
                headers: {
                    "Authorization": `Bearer ${currentKey}`,
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    models: fallbackModels,
                    messages: [
                        { role: "system", content: systemInstruction },
                        { role: "user", content: currentPrompt }
                    ],
                    stream: true,
                    temperature: 0.2,
                    max_tokens: estimatedOutputTokens
                })
            });

            if (!response.ok) {
                const errObj = await response.json().catch(() => ({}));
                throw new Error(errObj.error?.message || `OpenRouter API error: ${response.status} ${response.statusText}`);
            }

            if (!response.body) {
                throw new Error("No response body from OpenRouter.");
            }

            const reader = response.body.getReader();
            const decoder = new TextDecoder("utf-8");
            let buffer = "";
            let modelReported = false;
            let needsContinuation = false;

            while (true) {
                const { value, done } = await reader.read();
                if (done) break;
                buffer += decoder.decode(value, { stream: true });
                let newlineIdx;
                
                while ((newlineIdx = buffer.indexOf('\n')) !== -1) {
                    const line = buffer.substring(0, newlineIdx).trim();
                    buffer = buffer.substring(newlineIdx + 1);
                    if (line.startsWith('data: ')) {
                        const dataStr = line.substring(6).trim();
                        if (dataStr === '[DONE]') continue;
                        try {
                            const data = JSON.parse(dataStr);

                            // FIX (fix41): lỗi provider giữa chừng stream (vd "Provider returned
                            // error") được OpenRouter gửi về dưới dạng 1 SSE event JSON hợp lệ có
                            // field `error`, KHÔNG phải HTTP error và cũng không khớp field
                            // `choices`/`delta` — trước đây bị bỏ qua âm thầm (rơi qua mọi nhánh if
                            // bên dưới mà không làm gì), khiến stream coi như "xong" với nội dung
                            // dở dang mà không hề retry. Prefix "Lỗi OpenRouter:" để khớp điều kiện
                            // rethrow-ngay ở catch bên dưới, đưa lỗi ra ngoài vòng đọc stream và rơi
                            // đúng vào vòng retry chính (7 lần, delay tăng dần vài giây) thay vì bị nuốt.
                            if (data?.error) {
                                throw new Error(`Lỗi OpenRouter: ${data.error.message || "Provider returned error"}`);
                            }

                            if (onModelInfo && !modelReported && data.model) {
                                onModelInfo(data.model);
                                modelReported = true;
                            }
                            
                            const content = data.choices?.[0]?.delta?.content;
                            if (content) {
                                fullText += content;
                                onChunk(fullText);
                            }
                            
                            if (data.choices?.[0]?.finish_reason === 'length') {
                                if (continuationAttempts < MAX_CONTINUATIONS) {
                                    continuationAttempts++;
                                    currentPrompt = `${prompt}\n\n[ĐÃ DỊCH ĐƯỢC MỘT PHẦN LÀ:\n${fullText}\n]\n\nBẠN HÃY VIẾT TIẾP CHÍNH XÁC TỪ CHỖ BỊ CẮT. KHÔNG LẶP LẠI PHẦN ĐÃ DỊCH, KHÔNG MỞ LẠI THẺ START NỮA.`;
                                    attempt = 0; // reset attempt since it's a new continuation
                                    openRouterKeyManager.reportSuccess();
                                    needsContinuation = true;
                                    isContinuation = true;
                                    if (onLog) onLog(`🔄 OpenRouter bị cắt ngang (max_tokens). Tự động nối tiếp phần ${continuationAttempts}/${MAX_CONTINUATIONS}...`);
                                    break;
                                } else {
                                    throw new Error("Lỗi OpenRouter: Đã đạt giới hạn số lần nối tự động do max_tokens.");
                                }
                            }
                            
                        } catch (e: any) {
                            if (e.message === 'ABORTED' || (e.message && e.message.includes('Lỗi AI lặp từ')) || e.message.includes('Lỗi OpenRouter:')) {
                                throw e; // Abort immediately
                            }
                            // Ignore parse errors
                        }
                    }
                }
                if (needsContinuation) break;
            }
            
            if (needsContinuation) {
                continue; // Continue the outer while (attempt < maxRetries) loop to fetch again
            }

            openRouterKeyManager.reportSuccess();
            return fullText;
        } catch (error: any) {
            isContinuation = false;
            if (error.message === 'ABORTED' || (error.message && error.message.includes('Lỗi AI lặp từ'))) {
                throw error;
            }
            lastError = error;
            openRouterKeyManager.reportError(error.message);
            attempt++;
            
            if (attempt >= maxRetries) break;
            
            if (attempt === 1) {
                await delay(3000);
            } else if (attempt === 2) {
                await delay(5000);
            } else if (attempt === 3) {
                await delay(10000);
            } else {
                if (keys.length > 1) {
                    // rotated
                } else {
                    await delay(30000);
                }
            }
        }
    }

    throw new Error(`OpenRouter stream failed after ${maxRetries} attempts. Last Error: ${lastError?.message}`);
};
