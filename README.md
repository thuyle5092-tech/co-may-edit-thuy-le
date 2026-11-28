# CỖ MÁY EDIT THUỶ LÊ

Trình edit video kiểu CapCut chạy ngay trên máy của bạn (mở bằng trình duyệt), giao diện tiếng Việt. AI (Claude Code hoặc Codex) là bộ não: bạn nói muốn edit gì, AI dựng thành dự án, bạn xem và chỉnh tay trong cỗ máy rồi mới xuất video.
Chạy được trên **Windows, Mac và Linux**. Video của bạn ở lại trên máy, không gửi đi đâu (nhận diện giọng nói chạy ngay trên máy).

## Cài đặt (chỉ một câu lệnh)
1. Mở **Claude Code** hoặc **Codex bản cài trên máy** (phải là công cụ có quyền chạy lệnh trên máy bạn, KHÔNG phải khung chat trên web) trong một thư mục trống.
2. Dán đúng câu này:

   > Tải cỗ máy edit video từ https://github.com/thuyle5092-tech/co-may-edit-thuy-le về thư mục hiện tại bằng git clone (hoặc tải file zip của kho nếu máy chưa có git). Vào thư mục vừa tải, đọc AGENTS.md rồi làm theo để cài cỗ máy và mở cho tôi.

3. AI sẽ **tự kiểm tra máy bạn thiếu gì**, nói cho bạn biết cần tải bao nhiêu và hỏi bạn có đồng ý không. Bạn trả lời "đồng ý" là nó tự cài và mở cỗ máy.
4. Lần sau chỉ cần bấm đúp `Mo-Co-May-Edit.bat` (Windows) hoặc `Mo-Co-May-Edit.command` (Mac), hoặc bảo AI "mở cỗ máy edit".

Cài lần đầu cần mạng và khoảng 1–2,5 GB trống (chủ yếu là mô hình nhận diện giọng nói). Máy có card NVIDIA hoặc Mac chip Apple sẽ chép lời nhanh; máy khác vẫn dùng được nhưng chậm hơn. Nếu dùng skill phong cách dựng ảnh bìa hoặc hiệu ứng, hãy cài thêm **Google Chrome** (miễn phí).

## Dùng
- **Làm bằng tay:** kéo video vào ô "Kéo video vào đây". Bấm ✦ **Phép màu** để cắt khoảng lặng, tạo phụ đề tiếng Việt, tự hạ nhạc khi nói. Thêm chữ, nhạc, hiệu ứng từ thư viện bên trái, xong bấm **Xuất video**.
- **Nhờ AI edit:** mô tả bạn muốn gì ("cắt khoảng lặng, thêm phụ đề, nhạc nhẹ"). AI tạo dự án trong thư mục `du_an/`; bạn mở bằng nút **Mở** để xem và sửa, rồi nói "đồng ý" để xuất.
- **Edit theo một phong cách (skill):** bỏ thư mục hoặc file zip skill phong cách vào thư mục `phong_cach/`, rồi nói *"edit video <tên file> theo phong cách <tên skill>"*. AI sẽ đọc skill và edit theo, kết quả vẫn là các clip bạn sửa được.

## Thư mục
`du_an/` dự án (`.timeline.json`) · `nhap_vao/` video bạn bỏ vào · `xuat_ra/` video đã xuất · `phong_cach/` skill phong cách · `app/` mã nguồn cỗ máy.

## Gặp lỗi?
Nói với AI "cỗ máy không chạy" — nó sẽ chạy lại phần kiểm tra (`cai_dat.bat --kiem-tra` hoặc `./cai_dat.sh --kiem-tra`) và sửa. Phần đã cài xong được giữ nguyên.
