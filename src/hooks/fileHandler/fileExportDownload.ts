// Nhóm hàm: XUẤT/TẢI file (backup raw, docx, pdf).
import { createMergedFile, downloadTextFile, generateExportFileName, downloadRawAsZip, downloadDocxFile, openPdfPrintWindow } from '../../utils/fileHelpers';
import type { CoreApi, UIApi } from '../apiTypes';

export const useFileExportDownload = (core: CoreApi, ui: UIApi) => {
    const handleDownloadRaw = async (splitCount: number = 1) => {
        if (core.files.length === 0) { ui.addToast("Không có file nào", 'error'); return; }
        try {
            ui.setActionProgress({ current: 0, total: 100, message: "Đang chuẩn bị ZIP Raw (Auto Clean)..." });
            const fileName = generateExportFileName(core.storyInfo.title, core.storyInfo.author, '_Raw.zip');
            await downloadRawAsZip(core.files, fileName, splitCount, (percent, msg) => { ui.setActionProgress({ current: percent, total: 100, message: msg }); }, core.storyInfo.enableTitleFormatting !== false, core.storyInfo.enableAutoFormat !== false);
            ui.addToast("Đã tải xuống file ZIP raw (Đã lọc rác)", 'success');
        } catch (e: any) { ui.addToast(`Lỗi tạo ZIP: ${e.message}`, 'error'); } finally { ui.setActionProgress(null); }
    };


    const handleExportDocx = async () => {
        const readyFiles = core.files.filter(f => !!f.translatedContent);
        if (readyFiles.length === 0) {
            ui.addToast("Không có mục nào đã dịch để xuất DOCX", "warning");
            return;
        }
        ui.setActionProgress({ current: 0, total: 100, message: "Đang tạo file DOCX..." });
        try {
            const fileName = generateExportFileName(core.storyInfo.title, core.storyInfo.author, '.docx');
            await downloadDocxFile(fileName, readyFiles, core.storyInfo, (percent) => {
                ui.setActionProgress({ current: percent, total: 100, message: `Đang tạo DOCX ${percent}%` });
            });
            ui.addToast("Đã xuất bản DOCX thành công!", "success");
        } catch (e: any) {
            ui.addToast(`Lỗi tạo DOCX: ${e.message}`, "error");
        } finally {
            ui.setActionProgress(null);
        }
    };

    const handleExportPdf = () => {
        const readyFiles = core.files.filter(f => !!f.translatedContent);
        if (readyFiles.length === 0) {
            ui.addToast("Không có mục nào đã dịch để xuất PDF", "warning");
            return;
        }
        // Không phải tải file .pdf trực tiếp: app chạy hoàn toàn trên trình duyệt (không có
        // backend để tự tạo file nhị phân), nên mở 1 tab bản in sạch rồi gọi window.print() —
        // người dùng chọn máy in "Lưu dưới dạng PDF" để lưu file thật. Xem chi tiết trong
        // openPdfPrintWindow() (utils/file/exporters.ts).
        const opened = openPdfPrintWindow(readyFiles, core.storyInfo);
        if (!opened) {
            ui.addToast("Trình duyệt đã chặn cửa sổ bản in. Hãy cho phép popup rồi thử lại.", "error");
            return;
        }
        ui.addToast("Đã mở bản xem trước — chọn \"Lưu dưới dạng PDF\" trong hộp thoại in.", "success");
    };


    return { handleDownloadRaw, handleExportDocx, handleExportPdf };
};
