import { describe, it, expect } from 'vitest';
import { formatBookStyle } from '../src/utils/text';
import { countForeignChars } from '../src/utils/text/analysis';
import { splitLargeChapter } from '../src/utils/text/chapterSplitter';
import { pickRepairModels } from '../src/services/api/rescueModels';

describe('formatBookStyle — chuẩn hoá dấu nháy (regress #7)', () => {
    it('apostrophe trong từ KHÔNG bị nuốt thành cặp nháy', () => {
        const input = "Jack's knife hit Jill's arm.";
        const out = formatBookStyle(input, input, false);
        expect(out).not.toContain('“s');
        expect(out).toContain("Jack's");
        expect(out).toContain("Jill's");
    });

    it('cặp nháy đơn trích dẫn thật vẫn được chuẩn hoá', () => {
        const input = "'Xin chào!' hắn nói.";
        const out = formatBookStyle(input, input, false);
        expect(out).toContain('“Xin chào!”');
    });

    it('nháy kép ghép cặp gần nhất (lazy), không gộp cả dòng', () => {
        const input = '"A" và "B"';
        const out = formatBookStyle(input, input, false);
        expect(out).toContain('“A”');
        expect(out).toContain('“B”');
        expect(out).not.toContain('"');
    });
});

describe('countForeignChars', () => {
    it('đếm CJK/Kana/Hangul/Cyrillic/Thai', () => {
        expect(countForeignChars('你好')).toBe(2);
        expect(countForeignChars('こんにちは')).toBe(5);
        expect(countForeignChars('tiếng Việt thuần')).toBe(0);
        expect(countForeignChars('mix 你好 text')).toBe(2);
    });
});

describe('splitLargeChapter (regress #20)', () => {
    const makeFile = (content: string): any => ({
        id: 'f1',
        name: 'Chương 1.txt',
        content,
        translatedContent: null,
        status: 'IDLE',
        remainingRawCharCount: 0,
        retryCount: 0,
    });

    it('file ngắn -> trả lại nguyên file', () => {
        const f = makeFile('ngắn');
        expect(splitLargeChapter(f, 10000)).toEqual([f]);
    });

    it('file dài -> tách thành nhiều phần tên "(1)(2)", đủ nội dung', () => {
        const para = 'Nội dung đoạn văn mẫu với vài chục ký tự ở đây.\n\n';
        const big = 'Chương Thử Nghiệm\n\n' + para.repeat(120); // ~7KB
        const parts = splitLargeChapter(makeFile(big), 2000);
        expect(parts.length).toBeGreaterThanOrEqual(2);
        expect(parts[0].name).toContain('(1)');
        expect(parts[1].name).toContain('(2)');
        const joined = parts.map(p => p.content).join('\n');
        for (const line of big.split('\n')) {
            if (!line.trim()) continue;
            expect(joined).toContain(line.trim().slice(0, 12));
        }
        // File chưa dịch: remainingRawCharCount phải là số ký tự CJK (0), KHÔNG phải tổng độ dài
        expect(parts.every(p => p.remainingRawCharCount === countForeignChars(p.content))).toBe(true);
    });
});

describe('pickRepairModels (tái cấu trúc R2)', () => {
    const cfg = {
        enabledModels: ['gemini-3.5-flash'],
        openRouterKey: 'k',
        openRouterModel: 'm1',
        deepseekKey: 'd',
        deepseekModel: 'deepseek-v4-flash',
    };

    it('không có file vệ tinh -> giữ nguyên enabledModels', () => {
        expect(pickRepairModels([{ usedModel: 'gemini-3.5-flash' }], cfg)).toEqual(['gemini-3.5-flash']);
    });

    it('có file OpenRouter -> dùng đúng model đã chọn + gemma free dự phòng', () => {
        const r = pickRepairModels([{ usedModel: 'openrouter:m1' }], cfg);
        expect(r).toEqual(['openrouter:m1', 'openrouter:google/gemma-4-26b-a4b-it:free']);
    });

    it('có file DeepSeek -> map toàn bộ model deepseek đã chọn', () => {
        const r = pickRepairModels([{ usedModel: 'deepseek:deepseek-v4-flash' }], cfg);
        expect(r).toEqual(['deepseek:deepseek-v4-flash']);
    });
});
