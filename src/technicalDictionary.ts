// Từ điển khởi điểm cho chế độ "Dịch Tài Liệu Kỹ Thuật" (Cơ khí / Xây dựng / Thủy lợi).
// Đây chỉ là bộ mồi nhỏ gồm các ký hiệu/viết tắt chuẩn quốc tế và một số thuật ngữ
// rất phổ biến — KHÔNG nhằm thay thế bước "Trích Xuất Từ Điển Từ Tài Liệu" (xem
// prompts/technical.ts -> TECHNICAL_GLOSSARY_EXTRACT_PROMPT), vốn mới là nguồn chính
// để tự động tìm thuật ngữ chuyên ngành đúng với từng tài liệu cụ thể của người dùng.
// Người dùng nên chạy trích xuất cho mỗi tài liệu mới rồi dán kết quả nối tiếp vào
// đây (ô "Từ Điển Bổ Sung" trong KnowledgePage).

export const TECHNICAL_SEED_DICTIONARY = `# TECHNICAL_DICTIONARY_SEED_V1 (Cơ khí / Xây dựng / Thủy lợi)
# Đây là bộ mồi nhỏ — hãy chạy "Trích Xuất Từ Điển Từ Tài Liệu" để bổ sung thuật ngữ
# đúng với từng tài liệu cụ thể (xem hướng dẫn trong tab Kiến Thức).

# === [Đơn vị & Ký hiệu — GIỮ NGUYÊN, KHÔNG DỊCH] ===
MPa=MPa
kPa=kPa
kN=kN
kN/m2=kN/m2
m3/s=m3/s (mét khối trên giây)
psi=psi
BTCT=bê tông cốt thép (BTCT)
TCVN=TCVN (Tiêu chuẩn Việt Nam)
QCVN=QCVN (Quy chuẩn Việt Nam)

# === [Xây dựng dân dụng/công nghiệp] ===
foundation=móng
footing=móng đơn/đế móng (tùy ngữ cảnh)
reinforced concrete=bê tông cốt thép
formwork=cốp pha/ván khuôn
load-bearing wall=tường chịu lực
beam=dầm
column=cột
slab=sàn
shear wall=vách cứng/tường chịu cắt
settlement=lún (nền móng)

# === [Cơ khí] ===
tolerance=dung sai
fatigue (mechanical)=mỏi (vật liệu)
torque=mô-men xoắn
bearing (mechanical part)=vòng bi/ổ trục
weld/welding=hàn/mối hàn
machining=gia công cơ khí
yield strength=giới hạn chảy
tensile strength=giới hạn bền kéo

# === [Thủy lợi] ===
spillway=tràn xả lũ
reservoir=hồ chứa
sluice gate=cửa cống/cửa van
headrace=kênh dẫn nước (vào)
tailrace=kênh xả nước (ra)
irrigation canal=kênh tưới
discharge (flow rate)=lưu lượng
hydraulic head=cột nước/cột áp
sedimentation=bồi lắng/lắng đọng phù sa
embankment dam=đập đất/đập đắp`;
