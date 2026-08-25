import React from 'react';
import { ArrowRight } from 'lucide-react';
import { APP_FULL_TITLE } from '../changelog';

// GHI CHÚ: bản gốc của app này (trước khi chuyển sang dịch tài liệu kỹ thuật) là 1 công cụ dịch
// truyện được đóng gói/bán theo gói thời hạn (ACCESS_CONFIG.EXPIRY_TS, REQUIRE_CODE/PASSWORD_HASH
// trong constants.ts) — kèm màn hình "Donate" hiển thị số tài khoản ngân hàng + Telegram liên hệ
// CỦA TÁC GIẢ GỐC để gia hạn khi hết hạn. Đây là công cụ CÁ NHÂN của bạn, không có lý do gì để
// giữ ngày hết hạn hay thông tin liên hệ của người khác — đã bỏ hẳn khỏi trang chờ này. Bản thân
// cờ REQUIRE_CODE/PASSWORD_HASH trong constants.ts CHƯA từng được component nào đọc/kiểm tra
// (chỉ khai báo, không có input nhập mã ở đâu) nên không cần xử lý gì thêm ở đây.
export const IntroPage: React.FC<{ onEnter: () => void }> = ({ onEnter }) => {
  return (
    <div className="min-h-[100dvh] w-full bg-zinc-950 text-slate-200 flex flex-col items-center justify-center pt-12 pb-12 p-4 sm:p-8 font-sans selection:bg-emerald-500/30 overflow-y-auto">
      <div className="max-w-2xl w-full grid gap-8 animate-in fade-in slide-in-from-bottom-8 duration-700 pb-8">

        {/* Header */}
        <div className="text-center space-y-3">
          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-white">
            {APP_FULL_TITLE}
          </h1>
          <p className="text-zinc-400 max-w-lg mx-auto">
            Hệ thống hỗ trợ dịch và biên tập tài liệu kỹ thuật chuyên nghiệp bằng AI.
          </p>
        </div>

        {/* Enter Card */}
        <div className="bg-zinc-900 border border-zinc-800 rounded-3xl p-6 sm:p-8 shadow-2xl shadow-black/50">
          <div className="w-full flex flex-col items-center justify-center gap-5">
            <button
              onClick={onEnter}
              className="w-full group relative flex items-center justify-center gap-3 px-8 py-4 bg-white text-zinc-950 hover:bg-zinc-100 rounded-xl font-bold text-lg transition-all hover:scale-[1.02] hover:shadow-[0_0_40px_-10px_rgba(255,255,255,0.5)] active:scale-[0.98] shrink-0"
            >
              Vào Ứng Dụng
              <ArrowRight className="w-5 h-5 group-hover:translate-x-1 transition-transform" />
            </button>
          </div>
        </div>

      </div>
    </div>
  );
};
