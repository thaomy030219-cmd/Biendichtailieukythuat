// Xuất/tải file: backup zip raw, docx, pdf (in trực tiếp từ trình duyệt).
import { FileItem, StoryInfo } from '../../types';
import { cleanContentArtifacts, sanitizeFilename } from './shared';
import { parseFootnoteDefinition, FOOTNOTE_REF_REGEX } from '../regexPatterns';

// NÂNG CẤP (đề xuất mục 4.2): jszip/docx nặng (~734KB chung chunk vendor-docs cùng pdfjs) và
// chỉ dùng khi người dùng XUẤT/TẢI file — chuyển sang dynamic import tại điểm gọi để khỏi tải
// kèm lần đầu mở app. Mỗi loader giữ đúng 1 promise dùng chung cho mọi lời gọi sau đó.
type JsZipModule = typeof import('jszip');
let jszipPromise: Promise<{ default: JsZipModule }> | null = null;
// jszip dùng "export =" nên kết quả dynamic import là { default: JSZipClass }
const loadJsZip = (): Promise<{ default: JsZipModule }> => {
    if (!jszipPromise) jszipPromise = import('jszip') as unknown as Promise<{ default: JsZipModule }>;
    return jszipPromise;
};

type DocxModule = typeof import('docx');
let docxPromise: Promise<DocxModule> | null = null;
const loadDocx = (): Promise<DocxModule> => {
    if (!docxPromise) docxPromise = import('docx');
    return docxPromise;
};

// formatBookStyle() giờ trả về các đoạn cách nhau bằng 1 dòng "\n" (không tự chèn dòng trống —
// giãn cách hiển thị do line-height của UI/DOCX/EPUB đảm nhiệm, xem ghi chú trong bookStyle.ts).
// Riêng file .txt xuất ra là plain text, KHÔNG có CSS line-height, nên vẫn cần 1 dòng trống thật
// giữa các đoạn để đọc được — hàm này chỉ dùng khi ghi nội dung ra .txt (zip file / file gộp).
const toTxtOutput = (content: string): string =>
  content.split('\n').map((l) => l.trim()).filter((l) => l.length > 0).join('\n\n');

export const createMergedFile = (files: FileItem[], enableTitleFormatting: boolean = true, enableAutoFormat: boolean = true): string => {
  const sortedFiles = [...files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
  return sortedFiles.filter((f) => !!f.translatedContent)
    .map((f) => toTxtOutput(cleanContentArtifacts(f.translatedContent || "", enableTitleFormatting, enableAutoFormat)))
    .join('\n\n'); 
};

export const downloadRawAsZip = async (files: FileItem[], filename: string, splitCount: number = 1, onProgress?: (percent: number, msg: string) => void, enableTitleFormatting: boolean = true, enableAutoFormat: boolean = true) => {
    const sortedFiles = [...files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
    if (onProgress) onProgress(0, "Đang chuẩn bị dữ liệu...");
    const { default: JSZip } = await loadJsZip();
    
    if (splitCount <= 1) {
        const zip = new JSZip();
        sortedFiles.forEach((f, index) => {
            let safeName = sanitizeFilename(f.name);
            if (!safeName.toLowerCase().endsWith('.txt')) safeName += '.txt';
            zip.file(safeName, toTxtOutput(cleanContentArtifacts(f.content, enableTitleFormatting, enableAutoFormat)));
            if (onProgress && index % 10 === 0) onProgress(Math.round((index / sortedFiles.length) * 20), `Đang thêm file: ${safeName}`);
        });
        if (onProgress) onProgress(20, "Đang nén file Zip...");
        const blob = await zip.generateAsync({ type: "blob" }, (metadata) => { if (onProgress) onProgress(20 + Math.round(metadata.percent * 0.8), `Đang nén: ${Math.round(metadata.percent)}%`); });
        if (onProgress) onProgress(100, "Tải xuống...");
        const element = document.createElement('a');
        const url = URL.createObjectURL(blob);
        element.href = url;
        element.target = '_blank';
        element.rel = 'noopener';
        element.download = filename.endsWith('.zip') ? filename : `${filename}.zip`;
        document.body.appendChild(element);
        element.click();
        document.body.removeChild(element);
        URL.revokeObjectURL(url);
    } else {
        const masterZip = new JSZip();
        const filesPerPart = Math.ceil(sortedFiles.length / splitCount);
        
        for (let i = 0; i < splitCount; i++) {
            const startIdx = i * filesPerPart;
            const endIdx = Math.min((i + 1) * filesPerPart, sortedFiles.length);
            if (startIdx >= sortedFiles.length) break;
            
            const partFiles = sortedFiles.slice(startIdx, endIdx);
            const partZip = new JSZip();
            
            partFiles.forEach(f => {
                let safeName = sanitizeFilename(f.name);
                if (!safeName.toLowerCase().endsWith('.txt')) safeName += '.txt';
                partZip.file(safeName, toTxtOutput(cleanContentArtifacts(f.content, enableTitleFormatting, enableAutoFormat)));
            });
            
            if (onProgress) onProgress(Math.round(((i + 1) / splitCount) * 40), `Đang nén phần ${i + 1}/${splitCount}`);
            
            const partBlob = await partZip.generateAsync({ type: "blob" });
            const partName = filename.endsWith('.zip') ? `${filename.slice(0, -4)}_Part${i + 1}.zip` : `${filename}_Part${i + 1}.zip`;
            masterZip.file(partName, partBlob);
        }
        
        if (onProgress) onProgress(50, "Đang nén file tổng...");
        const masterBlob = await masterZip.generateAsync({ type: "blob" }, (metadata) => { if (onProgress) onProgress(50 + Math.round(metadata.percent * 0.5), `Đang nén tổng: ${Math.round(metadata.percent)}%`); });
        
        if (onProgress) onProgress(100, "Tải xuống...");
        const element = document.createElement('a');
        const url = URL.createObjectURL(masterBlob);
        element.href = url;
        element.target = '_blank';
        element.rel = 'noopener';
        element.download = filename.endsWith('.zip') ? filename : `${filename}.zip`;
        document.body.appendChild(element);
        element.click();
        document.body.removeChild(element);
        URL.revokeObjectURL(url);
    }
};

export const downloadTranslatedAsZip = async (files: FileItem[], filename: string, onProgress?: (percent: number, msg: string) => void, enableTitleFormatting: boolean = true, enableAutoFormat: boolean = true) => {
    const { default: JSZip } = await loadJsZip();
    const zip = new JSZip();
    const sortedFiles = [...files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
    if (onProgress) onProgress(0, "Đang chuẩn bị...");
    const readyFiles = sortedFiles.filter(f => !!f.translatedContent);
    if (readyFiles.length === 0) throw new Error("Chưa có chương nào được dịch để tải.");
    for (let i = 0; i < readyFiles.length; i++) {
        const f = readyFiles[i];
        let safeName = sanitizeFilename(f.name);
        if (!safeName.toLowerCase().endsWith('.txt')) safeName += '.txt';
        zip.file(safeName, toTxtOutput(cleanContentArtifacts(f.translatedContent!, enableTitleFormatting, enableAutoFormat)));
        if (onProgress && i % 100 === 0) {
            onProgress(Math.round((i / readyFiles.length) * 20), `Đang thêm: ${safeName}`);
            await new Promise(r => setTimeout(r, 0));
        }
    }
    if (onProgress) onProgress(20, "Đang nén file Zip...");
    const blob = await zip.generateAsync({ type: "blob" }, (metadata) => { if (onProgress) onProgress(20 + Math.round(metadata.percent * 0.8), `Đang nén: ${Math.round(metadata.percent)}%`); });
    if (onProgress) onProgress(100, "Tải xuống...");
    const element = document.createElement('a');
    const url = URL.createObjectURL(blob);
    element.href = url;
    element.target = '_blank';
    element.rel = 'noopener';
    element.download = filename.endsWith('.zip') ? filename : `${filename}.zip`;
    document.body.appendChild(element);
    element.click();
    document.body.removeChild(element);
    URL.revokeObjectURL(url);
};

export const createMergedRawFile = (files: FileItem[], enableTitleFormatting: boolean = true, enableAutoFormat: boolean = true): string => {
  const sortedFiles = [...files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
  return sortedFiles.map((f) => toTxtOutput(cleanContentArtifacts(f.content, enableTitleFormatting, enableAutoFormat))).join('\n\n'); 
};

export const downloadTextFile = (filename: string, content: string) => {
  const element = document.createElement('a');
  const file = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(file);
  element.href = url;
  element.target = '_blank';
  element.rel = 'noopener';
  element.download = filename;
  document.body.appendChild(element);
  element.click();
  document.body.removeChild(element);
  URL.revokeObjectURL(url);
};

export const downloadJsonFile = (filename: string, data: any) => {
  const element = document.createElement('a');
  const file = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(file);
  element.href = url;
  element.target = '_blank';
  element.rel = 'noopener';
  element.download = filename;
  document.body.appendChild(element);
  element.click();
  document.body.removeChild(element);
  URL.revokeObjectURL(url);
};

// Tách 1 dòng text có chứa Markdown **đậm**/*nghiêng* (do formatBookStyle giữ lại — **đậm**
// đánh dấu hệ thống/thông báo, *nghiêng* đánh dấu NỘI TÂM nhân vật, xem quy tắc 13 trong
// prompts/translation.ts) thành danh sách TextRun tương ứng cho DOCX, để khi mở file Word
// nội tâm/hệ thống hiển thị in nghiêng/in đậm thật thay vì còn dính dấu * thô.
const buildDocxRunsFromMarkdown = (line: string, TextRun: DocxModule['TextRun']): InstanceType<DocxModule['TextRun']>[] => {
  const runs: InstanceType<DocxModule['TextRun']>[] = [];
  // Token hoá theo **...** trước (đậm), rồi *...* (nghiêng) trong phần còn lại.
  const boldSplit = line.split(/(\*\*[^\n*]+?\*\*)/g);
  for (const chunk of boldSplit) {
    if (!chunk) continue;
    const boldMatch = chunk.match(/^\*\*([^\n*]+?)\*\*$/);
    if (boldMatch) {
      runs.push(new TextRun({ text: boldMatch[1], bold: true }));
      continue;
    }
    const italicSplit = chunk.split(/(\*[^\n*]+?\*)/g);
    for (const sub of italicSplit) {
      if (!sub) continue;
      const italicMatch = sub.match(/^\*([^\n*]+?)\*$/);
      if (italicMatch) {
        runs.push(new TextRun({ text: italicMatch[1], italics: true }));
      } else {
        runs.push(new TextRun(sub));
      }
    }
  }
  return runs.length ? runs : [new TextRun(line)];
};

// Y hệt buildDocxRunsFromMarkdown ở trên nhưng xuất ra HTML (<strong>/<em>) thay vì TextRun của
// docx — dùng chung cho bản xem trước in PDF (xem generatePrintableHtml bên dưới) để 2 định dạng
// xuất (DOCX/PDF) hiển thị nhất quán phần chữ đậm/nghiêng.
const escapeHtml = (s: string): string => s
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const markdownLineToHtml = (line: string): string => {
  const boldSplit = line.split(/(\*\*[^\n*]+?\*\*)/g);
  let html = '';
  for (const chunk of boldSplit) {
    if (!chunk) continue;
    const boldMatch = chunk.match(/^\*\*([^\n*]+?)\*\*$/);
    if (boldMatch) { html += `<strong>${escapeHtml(boldMatch[1])}</strong>`; continue; }
    const italicSplit = chunk.split(/(\*[^\n*]+?\*)/g);
    for (const sub of italicSplit) {
      if (!sub) continue;
      const italicMatch = sub.match(/^\*([^\n*]+?)\*$/);
      html += italicMatch ? `<em>${escapeHtml(italicMatch[1])}</em>` : escapeHtml(sub);
    }
  }
  return html || escapeHtml(line);
};

// Xuất PDF: app chạy hoàn toàn trên trình duyệt (không có backend để tự tạo file .pdf nhị
// phân), nên cách khả thi và đáng tin cậy nhất là dựng 1 trang HTML sạch (đã bỏ hết thẻ định
// dạng thô, có heading/tiêu đề mục rõ ràng — dùng chung resolveChapterDisplay()/
// markdownLineToHtml() với DOCX để nhất quán) rồi gọi window.print() — trình duyệt hiện hộp
// thoại in, người dùng chọn máy in "Lưu dưới dạng PDF" (Save as PDF) để lưu file thật.
export const generatePrintableHtml = (files: FileItem[], storyInfo: StoryInfo): string => {
  const sortedFiles = [...files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
  const sections = sortedFiles.map((file, i) => {
    const content = cleanContentArtifacts(file.translatedContent || file.content, storyInfo.enableTitleFormatting !== false, storyInfo.enableAutoFormat !== false);
    const { displayTitle, bodyLines } = resolveChapterDisplay(content, i);
    const paragraphs = bodyLines.map(line => `<p>${markdownLineToHtml(line.trim())}</p>`).join('\n');
    return `<section class="doc-part"><h2>${escapeHtml(displayTitle)}</h2>${paragraphs}</section>`;
  }).join('\n');

  return `<!DOCTYPE html>
<html lang="vi"><head><meta charset="UTF-8" />
<title>${escapeHtml(storyInfo.title || 'Tai_lieu')}</title>
<style>
  @page { margin: 2.2cm 2cm; }
  body { font-family: "Times New Roman", Georgia, serif; font-size: 13pt; line-height: 1.6; color: #111; max-width: 780px; margin: 0 auto; padding: 24px; }
  h1.doc-title { text-align: center; font-size: 22pt; margin-bottom: 4px; }
  p.doc-author { text-align: center; color: #444; margin-top: 0; margin-bottom: 32px; }
  section.doc-part { break-before: page; }
  section.doc-part:first-of-type { break-before: auto; }
  h2 { font-size: 15pt; border-bottom: 1px solid #ccc; padding-bottom: 6px; margin-top: 0; }
  p { text-align: justify; margin: 0 0 10px 0; }
  em { font-style: italic; }
  strong { font-weight: bold; }
</style>
</head><body>
<h1 class="doc-title">${escapeHtml(storyInfo.title || 'Tài liệu chưa đặt tên')}</h1>
${storyInfo.author ? `<p class="doc-author">Tác giả/Nguồn: ${escapeHtml(storyInfo.author)}</p>` : ''}
${sections}
</body></html>`;
};

export const openPdfPrintWindow = (files: FileItem[], storyInfo: StoryInfo): boolean => {
  const html = generatePrintableHtml(files, storyInfo);
  const printWindow = window.open('', '_blank');
  if (!printWindow) return false; // Bị trình duyệt chặn popup
  printWindow.document.open();
  printWindow.document.write(html);
  printWindow.document.close();
  printWindow.onload = () => {
    printWindow.focus();
    printWindow.print();
  };
  return true;
};

export const downloadDocxFile = async (filename: string, files: FileItem[], storyInfo: StoryInfo, onProgress?: (percent: number) => void) => {
  const { Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType } = await loadDocx();
  const sortedFiles = [...files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
  if (sortedFiles.length === 0) throw new Error("Không có chương nào để xuất DOCX");

  const children = [
    new Paragraph({
      text: storyInfo.title || "Unknown Title",
      heading: HeadingLevel.TITLE,
      alignment: AlignmentType.CENTER,
    }),
    new Paragraph({
      text: `Tác giả: ${storyInfo.author || "Unknown Author"}`,
      alignment: AlignmentType.CENTER,
    }),
    new Paragraph({ text: "" }), // Empty line
  ];

  const CHUNK_SIZE = 100;
  for (let i = 0; i < sortedFiles.length; i++) {
    const file = sortedFiles[i];
    if (onProgress && i % CHUNK_SIZE === 0) {
      onProgress(Math.round((i / sortedFiles.length) * 100));
      await new Promise(r => setTimeout(r, 0));
    }
    const content = cleanContentArtifacts(file.translatedContent || file.content, storyInfo.enableTitleFormatting !== false, storyInfo.enableAutoFormat !== false);
    // FIX (nhất quán với EPUB): trước đây dùng thẳng `file.name` (tên nội bộ, có thể lẫn số thứ
    // tự đệm "0001 ..." hoặc tên chương gốc chưa dịch) làm tiêu đề chương trong DOCX — khác với
    // EPUB (đã tự trích tiêu đề thật từ nội dung), gây tiêu đề chương không nhất quán/không cần
    // thiết giữa 2 định dạng xuất. Nay dùng chung resolveChapterDisplay(): ưu tiên dòng tiêu đề
    // trích từ nội dung, chỉ fallback về "Chương {n}" nếu không nhận diện được, KHÔNG còn dùng
    // file.name để hiển thị.
    const { displayTitle, bodyLines } = resolveChapterDisplay(content, i);
    const paragraphs = bodyLines.map(line => new Paragraph({
      children: buildDocxRunsFromMarkdown(line.trim(), TextRun),
      spacing: { line: 360, lineRule: "auto", after: 360 },
    }));
    children.push(
      new Paragraph({
        text: displayTitle,
        heading: HeadingLevel.HEADING_1,
        pageBreakBefore: i > 0,
      }),
      ...paragraphs
    );
  }

  const doc = new Document({
    creator: storyInfo.author || "Unknown Author",
    title: storyInfo.title || "Unknown Title",
    description: storyInfo.summary || "",
    sections: [{
      properties: {},
      children: children,
    }],
  });

  const blob = await Packer.toBlob(doc);
  const element = document.createElement('a');
  const url = URL.createObjectURL(blob);
  element.href = url;
  element.target = '_blank';
  element.rel = 'noopener';
  element.download = filename;
  document.body.appendChild(element);
  element.click();
  document.body.removeChild(element);
  URL.revokeObjectURL(url);
};

// Cụm số dùng để nhận diện tiêu đề chương trong EPUB: Ả Rập | La Mã (có ranh giới từ) | số đếm
// bằng chữ (có ranh giới từ) — để không sót các chương ghi "Chương IV", "Chương Năm".
const CHAPTER_ALPHA = "a-zA-ZàáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđĐ";
const CHAPTER_NUM_GROUP =
  `(?:thứ\\s+)?\\d+|` +
  `(?<![${CHAPTER_ALPHA}])[ivxlcdm]+(?![${CHAPTER_ALPHA}])|` +
  `(?<![${CHAPTER_ALPHA}])(?:thứ\\s+)?(?:nhất|một|hai|ba|bốn|năm|sáu|bảy|tám|chín|mười|mươi|lăm|linh|lẻ)(?![${CHAPTER_ALPHA}])`;

// Trích tiêu đề chương thật sự (dòng đầu nội dung nếu khớp mẫu "Chương N/Hồi N/..."), dùng
// CHUNG cho cả EPUB lẫn DOCX — trước đây EPUB đã tự trích đúng, còn DOCX lại dùng thẳng
// `file.name` thô (tên nội bộ có thể lẫn số thứ tự đệm "0001 ..." hoặc tên chương gốc chưa
// dịch), khiến 2 định dạng xuất ra hiển thị tiêu đề chương khác nhau/không nhất quán, và DOCX
// có thể lộ tên file nội bộ không cần thiết ra bản đọc cuối cùng. `file.name` chỉ còn dùng khi
// nội dung không khớp được mẫu tiêu đề nào (fallback "Chương {index}", giống EPUB).
const resolveChapterDisplay = (content: string, index: number): { displayTitle: string; bodyLines: string[] } => {
  let displayTitle = `Chương ${index + 1}`;
  const lines = content.split('\n').map(l => l.trim()).filter(l => l);
  let bodyLines = lines;
  const isChapterTitle = lines.length > 0 && new RegExp(
    `^(?:(?:Tập|Quyển)\\s*\\d+\\s*[-:]?\\s*)?(?:(?:Chương|Tiết|Hồi|Phần|Quyển|Tập)\\s+${CHAPTER_NUM_GROUP}|(?:Ngoại\\s*chương|Phụ\\s*chương|Phiên\\s*ngoại)(?:\\s+${CHAPTER_NUM_GROUP})?)`,
    'i'
  ).test(lines[0]);
  if (isChapterTitle) {
    displayTitle = lines[0];
    bodyLines = lines.slice(1);
  }
  return { displayTitle, bodyLines };
};

