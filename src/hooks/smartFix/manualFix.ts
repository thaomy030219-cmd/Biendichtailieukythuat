// Sửa lỗi thủ công cho 1 file đơn lẻ (bấm nút sửa trên từng dòng file trong danh sách).
import { FileItem, FileStatus } from '../../types';
import { repairTranslations } from '../../geminiService';
import { findLinesWithForeignChars, mergeFixedLines, formatBookStyle, countForeignChars } from '../../utils/text';
import type { CoreApi, UIApi } from '../apiTypes';

export const useManualFix = (core: CoreApi, ui: UIApi, sharedState: any) => {
    const { setProcessingQueue, setStartTime, isFixPhaseRef, scheduledBatchesRef, setIsProcessing, effectiveDictionary, translationTier, isProcessing, isRepairRunningRef } = sharedState;

    const handleManualFixSingle = async (e: React.MouseEvent, fileId: string) => {
        e.stopPropagation();
        const file = core.files.find((f: FileItem) => f.id === fileId);
        if (!file) return;
        const translatedLen = file.translatedContent?.length || 1;
        const ratio = file.remainingRawCharCount / translatedLen;
        
        if (file.remainingRawCharCount > 100 || ratio > 0.15) {
            if (isRepairRunningRef?.current) {
                ui.addToast("Đang có phiên Sửa Lỗi chạy dở, vui lòng đợi hoàn tất rồi thử lại.", 'info');
                return;
            }
            scheduledBatchesRef.current.delete(fileId);
            core.setFiles((prev: FileItem[]) => prev.map((f: FileItem) => f.id === fileId ? { ...f, status: FileStatus.IDLE, retryCount: 0, translatedContent: null, remainingRawCharCount: 0 } : f));
            setProcessingQueue((prev: string[]) => [...prev, fileId]);
            // FIX (nhiễm cờ toàn cục vào phiên dịch đang chạy): trước đây luôn bật
            // isFixPhaseRef=true + setIsProcessing(true) kể cả khi 1 phiên dịch THƯỜNG đang chạy,
            // khiến các batch Gemini còn lại bị đổi tier sang 'pro', tổng kết phiên rẽ vào nhánh
            // fix-phase sai. Giờ chỉ bật cờ khi KHÔNG có phiên nào chạy; nếu đang chạy thì chỉ
            // nối vào hàng đợi hiện tại với tier của phiên đó.
            if (!isProcessing) {
                setIsProcessing(true);
                isFixPhaseRef.current = true;
            } else {
                ui.addLog(`⚠️ Đang có phiên dịch chạy: "${file.name}" được thêm vào hàng đợi hiện tại (giữ nguyên tier của phiên, không chuyển Pro Mode).`, 'warning');
            }
            if (!sharedState.startTime) setStartTime(Date.now());
            ui.addToast(`Phát hiện lỗi nặng: Đã thêm vào hàng đợi dịch lại${isProcessing ? '' : ' (Pro Mode)'}.`, 'info');
        } else {
            if (file.status === FileStatus.REPAIRING || file.status === FileStatus.PROCESSING) return;
            core.setFiles((prev: FileItem[]) => prev.map((f: FileItem) => f.id === fileId ? { ...f, status: FileStatus.REPAIRING } : f));
            ui.addToast("Đang sửa lỗi nhỏ bằng Model Pro (Assistant Mode)...", "info");
            try {
                if (file.translatedContent) {
                    const badLines = findLinesWithForeignChars(file.translatedContent);
                    if (badLines.length > 0) {
                        const fixes = await repairTranslations(badLines, effectiveDictionary, translationTier, core.storyInfo.contextNotes, core.storyInfo, core.promptTemplate, (msg) => ui.addLog(msg, 'info'), core.enabledModels);
                        if (fixes.length > 0) {
                            const fixedContent = mergeFixedLines(file.translatedContent, fixes);
                            const cleanContent = formatBookStyle(fixedContent, file.content, core.storyInfo?.enableTitleFormatting !== false, core.storyInfo?.titleFormat, core.storyInfo?.enableAutoFormat !== false);
                            const remainingRaw = countForeignChars(cleanContent);
                            core.setFiles((prev: FileItem[]) => prev.map((f: FileItem) => f.id === file.id ? { ...f, status: FileStatus.COMPLETED, translatedContent: cleanContent, remainingRawCharCount: remainingRaw, isRescueLocked: false } : f));
                            ui.addToast("Đã sửa xong!", "success");
                        } else {
                            ui.addToast("Không thể sửa tự động.", "error");
                            core.setFiles((prev: FileItem[]) => prev.map((f: FileItem) => f.id === file.id ? { ...f, status: FileStatus.COMPLETED, isRescueLocked: false } : f));
                        }
                    } else {
                        core.setFiles((prev: FileItem[]) => prev.map((f: FileItem) => f.id === file.id ? { ...f, status: FileStatus.COMPLETED, remainingRawCharCount: 0, isRescueLocked: false } : f));
                        ui.addToast("File đã sạch, không cần sửa.", "success");
                    }
                }
            } catch (err: any) {
                ui.addToast(`Lỗi sửa: ${err.message}`, "error");
                core.setFiles((prev: FileItem[]) => prev.map((f: FileItem) => f.id === file.id ? { ...f, status: FileStatus.COMPLETED, isRescueLocked: false } : f));
            }
        }
    };

    return { handleManualFixSingle };
};
