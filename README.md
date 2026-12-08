# Sổ Điểm Web (`Quanlydiemso-web`)

Trang web hiển thị bảng điểm, nhật ký và thống kê được đồng bộ trực tiếp từ ứng dụng Android **Sổ Điểm** (`toctizTgt/Quanlydiemso`).

## Cách hoạt động
1. **Đồng bộ tự động từ App Android**: Trong app Sổ Điểm trên điện thoại, chọn biểu tượng **Đồng bộ Web** (hoặc trong menu *Báo cáo & Sao lưu* → *Gửi lên Web*). App sẽ đẩy file `data/sodiem.json` mới nhất lên repository này qua GitHub API.
2. **Xem trực tuyến**: Mở trang GitHub Pages của repo, web tự động đọc `./data/sodiem.json` và hiển thị toàn bộ bảng điểm, điểm danh, nhật ký, biểu đồ và các tuần đã chốt.
3. **Xem offline / thủ công**: Có thể bấm **Nhập JSON** trên web để tải trực tiếp file `database_to6.json` xuất từ app.
4. **Chế độ Admin trên Web**: Bấm **Đăng nhập Admin** và nhập GitHub Token có quyền ghi vào repo này để thêm log điểm hoặc xóa log trực tiếp trên trình duyệt; mọi người khác truy cập trang web vẫn xem được dữ liệu mới nhất ở chế độ chỉ đọc.
