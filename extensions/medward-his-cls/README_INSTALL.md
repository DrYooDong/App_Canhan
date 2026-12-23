# Cài Đặt Tiện Ích Edge: MedWard Pro — HIS CLS Reader

Tiện ích chạy hoàn toàn cục bộ trên trình duyệt Microsoft Edge (hoặc Google Chrome), giúp đọc trực tiếp bảng **`Biểu đồ biến động chỉ số xét nghiệm [F4]`** trên HIS BVĐK Khu vực Thủ Đức, tự động bung các dòng `+`, tóm tắt CLS theo diễn tiến thời gian và đẩy **1-click** sang **MedWard Pro**.

## Cách cài đặt trên Microsoft Edge (30 giây)

1. Mở Microsoft Edge, nhập vào thanh địa chỉ:
   `edge://extensions`
2. Bật công tắc **Developer mode (Chế độ nhà phát triển)** ở góc trái dưới.
3. Bấm nút **Load unpacked (Tải tiện ích đã giải nén)** → chọn đúng thư mục:
   `App_Canhan\extensions\medward-his-cls`
4. Tải lại (`F5`) tab **HIS** và tab **MedWard Pro** đang mở.

## Cách sử dụng hằng ngày

1. **Đồng bộ Danh sách người bệnh nội trú (1-Click, không cần xuất Excel):**
   - Trên HIS, mở màn hình *Danh sách người bệnh nội trú*.
   - Bấm nút **`🏥 Đồng bộ DS NB → MedWard`** ngay cạnh nút *Xuất excel* (hoặc mở popup tiện ích → chọn *Quét Danh sách NB nội trú*).
   - Xem trước số lượng người bệnh → bấm **`🚀 Gửi sang MedWard`** → trên MedWard Pro chọn **Nối tiếp thông minh** (tự bảo toàn y lệnh & CLS cũ) hoặc **Ghi đè toàn bộ** (có hỗ trợ Hoàn tác `Ctrl+Z`).
2. **Đẩy Y lệnh thuốc trong ngày (1-Click):**
   - Mở tờ điều trị / bảng y lệnh thuốc của người bệnh trên HIS → bấm **`💊 Gửi Y lệnh → MedWard`**.
   - Trên MedWard Pro xác nhận đúng người bệnh, chọn đưa vào **Y lệnh chính** hoặc **Thêm thuốc**, chọn Nối thêm / Thay thế rồi bấm Lưu.
3. **Tóm tắt Kết quả Xét nghiệm [F4]:**
   - Mở chi tiết người bệnh nội trú → bấm **`F4`** để mở popup *Biểu đồ biến động chỉ số xét nghiệm*.
   - Bấm **`⚡ Tóm tắt CLS → MedWard`** ngay cạnh nút *Xuất excel* → xem trước (**Gọn lâm sàng** / **Chỉ bất thường** / **Đầy đủ theo nhóm**) → bấm **`🚀 Gửi sang MedWard Pro`**.

## Bảo mật
- Không lưu mật khẩu HIS, không gửi dữ liệu bệnh nhân ra bất kỳ máy chủ ngoài nào.
- Chỉ hoạt động giới hạn trên domain HIS BV Thủ Đức và MedWard Pro.
