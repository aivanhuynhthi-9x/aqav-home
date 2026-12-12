# Trợ lý Zalo — Hướng dẫn cài đặt

Trợ lý dùng **1 acc Zalo riêng**: đọc tin trong các nhóm/cuộc chat mà acc này tham gia, tự ghi việc + hạn, soạn nháp trả lời và **hỏi chị trước khi gửi**, nhắc việc, gửi bản tin mỗi sáng, tóm tắt khi chị hỏi.

> ⚠️ Trợ lý dùng thư viện Zalo **không chính thức** (zca-js). Acc trợ lý có thể bị Zalo khoá — vì vậy chỉ dùng acc phụ, **không** đăng nhập nick chính.
> ⚠️ Khi trợ lý đang chạy, **không mở Zalo Web/PC của acc trợ lý** ở nơi khác (sẽ bị đá kết nối). Điện thoại thì vẫn dùng bình thường.

## 1. Chuẩn bị (làm 1 lần)
1. **Acc Zalo mới** cho trợ lý (SIM phụ). Đặt tên, ví dụ "Trợ lý của chị Aivan".
2. **Cài Node.js** bản LTS: https://nodejs.org → tải → Next liên tục.
3. **Lấy key Claude**: vào https://console.anthropic.com → đăng ký → *Billing* nạp ~5$ → *API Keys* → *Create Key* → copy (dạng `sk-ant-...`). Không gửi key cho ai, kể cả qua chat.
4. Tải thư mục `zalo-assistant` về máy (GitHub → Code → Download ZIP, giải nén).

## 2. Cấu hình
1. Trong thư mục `zalo-assistant`, đổi tên `.env.example` thành `.env`, mở bằng Notepad:
   - `ANTHROPIC_API_KEY=` dán key vào sau dấu `=`
   - `OWNER_PIN=` đổi thành mã riêng của chị
2. Mở `rules.md`, sửa rule theo ý chị (cách xưng hô, khi nào khẩn, cái gì không được hứa…). Sửa lúc nào cũng được, không cần khởi động lại.

## 3. Chạy
1. Bấm đúp `start.bat` (lần đầu sẽ tự cài thư viện, mất 1–2 phút).
2. Lần đầu: mở file **qr.png** vừa xuất hiện trong thư mục → dùng **app Zalo của acc trợ lý** quét → bấm Đăng nhập. Lần sau không cần quét nữa.
3. Từ **nick Zalo chính** của chị: kết bạn với acc trợ lý, nhắn `dangky <PIN>`. Trợ lý chào lại là xong.
4. **Thêm acc trợ lý vào các nhóm làm việc**, hoặc báo mọi người nhắn trực tiếp cho acc này.

Giữ cửa sổ đen mở và máy không ngủ (Windows: *Settings → Power → Sleep: Never*). Nếu cửa sổ tắt hoặc lỗi, trợ lý tự khởi động lại sau 10 giây.
Muốn tự chạy khi bật máy: bấm `Win+R` → gõ `shell:startup` → kéo **lối tắt** (shortcut) của `start.bat` vào đó.

## 4. Dùng hằng ngày (nhắn cho acc trợ lý)
| Lệnh | Tác dụng |
|---|---|
| `viec` | Xem việc đang mở |
| `them gửi báo giá anh Nam 3h chiều thứ 6` | Thêm việc (AI tự hiểu hạn) |
| `xong 5` / `xoa 5` | Xong / xoá việc #5 |
| `ok 3` | Gửi nháp #3 như trợ lý soạn |
| `sua 3 Dạ em gửi trước 5h ạ` | Gửi nội dung chị sửa |
| `bo 3` | Bỏ nháp, không trả lời |
| `nhap` | Xem nháp đang chờ |
| `tomtat` / `tomtat kho` | Tóm tắt các nhóm từ lần trước / nhóm có chữ "kho" (24h) |
| `nhom`, `gui 2 nội dung` | Danh sách cuộc chat / nhắn vào cuộc chat số 2 |
| Hỏi tự do | "Hôm nay chị còn gì chưa làm?", "Anh Nam hỏi gì hôm qua?" |

Trợ lý tự gửi chị: 📌 việc mới, 💬 nháp trả lời, 🔔 nhắc trước hạn (mặc định 60 phút), ⏰ đến hạn, ☀️ bản tin sáng 8h.

## 5. Chi phí AI
Trợ lý gom tin của mỗi cuộc chat, đợi 90 giây sau tin cuối rồi mới đọc một lần để đỡ tốn tiền. Mặc định dùng `claude-opus-5-5`, thông minh nhất. Nếu nhóm đông tin và tốn tiền, đổi trong `.env` thành `CLAUDE_MODEL=claude-haiku-5-5` (rẻ hơn khoảng 40 lần, kém tinh tế hơn). Xem số tiền đã dùng ở console.anthropic.com → Usage.

## Dữ liệu
Toàn bộ dữ liệu nằm trong máy chị, ở `data/` (`db.json`: việc, nháp, tin; `session.json`: phiên đăng nhập, **không chia sẻ**). Xoá `data/session.json` nếu muốn đăng nhập lại bằng QR.
