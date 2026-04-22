# Hướng dẫn cài và dùng (cho người không chuyên máy tính)

Tài liệu này giải thích **từng bước**, dùng từ đơn giản. Bạn **không cần** biết lập trình hay các thuật ngữ kỹ thuật.

**Extension:** *Export Facebook UID* — công cụ trên trình duyệt Chrome giúp **thu thập danh sách người** (mã số tài khoản / đường link) từ **trang Facebook bạn đang xem**, để sau đó lưu ra file hoặc sao chép.

---

## Phần 1. Chuẩn bị

1. **Máy tính** có cài **Google Chrome** (trình duyệt màu đỏ–vàng–xanh–lục).  
   - Nếu chưa có: vào [google.com/chrome](https://www.google.com/chrome/) tải về và cài như cài phần mềm bình thường.

2. **Tài khoản Facebook** — bạn đăng nhập Facebook trên Chrome như mọi ngày.

3. **Thư mục extension** — bạn cần có **một thư mục** trên máy (sau khi giải nén hoặc copy từ người gửi) có tên kiểu `facebook-uid-extension`, **bên trong có file tên `manifest.json`**.  
   - Nếu bạn thấy nhiều thư mục lồng nhau, hãy mở từng lớp cho đến khi thấy đúng thư mục **có** `manifest.json` — đó là thư mục phải chọn khi cài (xem bước dưới).

---

## Phần 2. Cài extension vào Chrome (chế độ nhà phát triển)

Làm **theo đúng thứ tự**:

### Bước 1 — Mở trang quản lý tiện ích

1. Mở Chrome.
2. Nhấn vào **thanh địa chỉ** (ô gõ địa chỉ web), **xóa** chữ đang có.
3. Gõ đúng: `chrome://extensions`
4. Nhấn **Enter** trên bàn phím.

Bạn sẽ thấy trang quản lý các “tiện ích” (extension).

### Bước 2 — Bật chế độ nhà phát triển

- Ở **góc trên bên phải** trang đó, tìm công tắc **“Chế độ dành cho nhà phát triển”** / **Developer mode** và **bật** (gạt sang ON).

### Bước 3 — Tải extension từ thư mục

1. Nhấn nút **“Tải tiện ích đã giải nén”** / **Load unpacked**.
2. Cửa sổ chọn thư mục sẽ mở — **chọn đúng thư mục** `facebook-uid-extension` (thư mục có file `manifest.json`).  
   - **Không** chọn file zip.  
   - **Không** chọn thư mục cha nếu bên trong còn một thư mục con mới là extension — phải chọn **thư mục chứa trực tiếp** `manifest.json`.

3. Nếu thành công, trong danh sách sẽ xuất hiện **Export Facebook UID** kèm **biểu tượng** (ô vuông bo góc màu xanh, chữ **f**).

### Bước 4 — Ghim icon ra thanh công cụ (khuyến nghị)

1. Nhìn **góc trên bên phải** Chrome, có biểu tượng **mảnh ghép** (tiện ích).
2. Nhấn vào → tìm **Export Facebook UID** → nhấn **ghim** (hình ghim) để icon luôn hiện trên thanh, bấm cho nhanh khi dùng Facebook.

---

## Phần 3. Dùng extension trên Facebook (việc thường làm)

### 3.1 Mở đúng trang

1. Vào Facebook (`facebook.com`) và **đăng nhập** nếu cần.
2. Mở một **trang có danh sách người**, ví dụ:
   - Danh sách bạn bè,
   - Thành viên nhóm,
   - Cửa sổ xem **ai đã bấm cảm xúc** (thích, tim…) trên bài viết — sau khi bạn mở danh sách đó ra.

### 3.2 Mở cửa sổ nhỏ của extension

- Nhấn **biểu tượng extension** (ô xanh chữ **f**) trên thanh Chrome.

Bạn sẽ thấy:

- Dòng trạng thái cho biết **đang kết nối tab Facebook** hay chưa (nếu bạn không ở trang Facebook, sẽ có nhắc).
- **Bước 1:** nút **Tự cuộn** (để trang hoặc danh sách tự cuộn xuống, tải thêm người) và **Quét** (đọc lại danh sách trên màn hình).
- Các bước tiếp theo trên giao diện: **mục tiêu / từ khóa**, **xuất file**, v.v.

### 3.3 Quy trình gợi ý (dễ nhớ)

1. **Cuộn** trang hoặc mở **danh sách reaction** nếu bạn cần nhiều người hơn.
2. Nhấn **Tự cuộn** nếu bạn muốn máy **tự cuộn** để tải dài danh sách (chờ một lúc).
3. Nhấn **Quét** để extension **lấy thông tin** từ những gì đang hiện trên màn hình.
4. Xem **bảng** bên dưới (nếu có dữ liệu). Có thể dùng ô **tìm kiếm** và các **tab lọc** (Tất cả / chỉ số / tên người dùng…).
5. Khi ổn, chọn **xuất**:
   - **CSV** — mở được bằng **Excel** (Bảng tính).
   - **Copy** — sao chép nhanh.
   - Các kiểu khác nếu bạn được hướng dẫn thêm (JSON, TXT…).

**Lưu ý:** Extension chỉ thấy **những gì Facebook đã hiển thị** trên trang (đã tải trên màn hình). Nếu danh sách dài, hãy **cuộn** hoặc **Tự cuộn** rồi **Quét** lại.

---

## Phần 4. Khi không chạy được (xử lý đơn giản)

| Hiện tượng | Việc nên làm |
|------------|----------------|
| Báo không kết nối Facebook | Kiểm tra địa chỉ trang có phải **facebook.com** không. Mở lại tab Facebook. |
| Bấm Quét mà không thấy ai | Thử **cuộn** trang xuống để danh sách hiện ra, rồi **Quét** lại. Hoặc nhấn **Tự cuộn** chờ vài giây rồi **Quét** lại. |
| Mọi thứ “đứng” | **Tải lại trang Facebook** (phím F5 hoặc nút làm mới), rồi mở extension lại. |
| Vừa cài extension xong mà lỗi | Tắt extension rồi bật lại trong `chrome://extensions`, hoặc **đóng hết Chrome** rồi mở lại. |

---

## Phần 5. Quyền riêng tư và trách nhiệm

- Dữ liệu bạn **Quét** và **Xuất** liên quan đến **trang bạn đang xem** — hãy dùng **đúng mục đích** và **tôn trọng quy định** của Facebook cũng như luật pháp về bảo vệ dữ liệu cá nhân.
- Extension **không thay thế** Facebook; nó chỉ **đọc thông tin hiển thị** trên trình duyệt của bạn để bạn lưu file / sao chép.

---

## Phần 6. Tiếng Anh (rất ngắn) · Short English

- **Browser:** Google Chrome required (or another Chromium-based browser). **Safari** cannot load this Chrome extension the same way.
- **Install:** `chrome://extensions` → enable **Developer mode** → **Load unpacked** → select the folder that contains **`manifest.json`**.
- **Use:** Open a Facebook page with a visible people list → click the extension icon → **Scan** / **Auto-scroll** → **Export** (CSV, etc.).

---

*Nếu bạn cần hướng dẫn chi tiết hơn (từ khóa, Graph API, đồng bộ máy chủ…), xem thêm file `HUONG-DAN-SU-DUNG.md` trong cùng thư mục.*
