# Sổ Điểm Web (`Quanlydiemso-web`)

Trang web hiển thị bảng điểm, nhật ký và thống kê được đồng bộ trực tiếp từ ứng dụng Android **Sổ Điểm** (`toctizTgt/Quanlydiemso`).

## Cách hoạt động
1. **Đồng bộ tự động từ App Android**: Trong app Sổ Điểm trên điện thoại, chọn biểu tượng **Đồng bộ Web** (hoặc trong menu *Báo cáo & Đồng bộ* → *Gửi sổ điểm lên Web*). App sẽ đẩy file `data/sodiem.json` mới nhất (bao gồm bảng điểm, nhật ký, điểm danh và phần **Tổng hợp Ưu & Nhược điểm từ Gemini AI**) lên repository này qua GitHub API.
2. **Xem trực tuyến**: Mở trang GitHub Pages của repo, web tự động đọc `./data/sodiem.json` và hiển thị **Ưu điểm chung của tổ** (ẩn danh), **Nhược điểm** (nêu tên cá nhân bị trừ điểm), bảng điểm, điểm danh, nhật ký, biểu đồ và các tuần đã chốt.
3. **Xem offline / thủ công**: Có thể bấm **Nhập JSON** trên web để tải trực tiếp file `database_to6.json` xuất từ app.
4. **Chế độ Admin trên Web**: Bấm **Admin** và nhập GitHub Token có quyền ghi vào repo này để tạo/sửa **Ưu & Nhược điểm (Gemini AI)**, thêm ghi chú, xóa log hoặc nhập JSON trực tiếp trên trình duyệt; mọi người khác truy cập trang web vẫn xem được dữ liệu mới nhất ở chế độ chỉ đọc.
