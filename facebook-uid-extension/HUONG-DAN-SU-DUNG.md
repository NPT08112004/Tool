# Hướng dẫn sử dụng · User guide

**Export Facebook UID** — extension Chrome (Manifest V3). Tài liệu này áp dụng cho **Windows** và **macOS** (MacBook / iMac).  
This guide covers **Windows** and **macOS** for the same Chrome extension.

> **Bản dễ đọc cho người không chuyên IT:** xem [`HUONG-DAN-NGUOI-DUNG-DON-GIAN.md`](./HUONG-DAN-NGUOI-DUNG-DON-GIAN.md) (cài đặt và dùng cơ bản, từng bước).  
> **Simple non-technical install & usage:** see [`HUONG-DAN-NGUOI-DUNG-DON-GIAN.md`](./HUONG-DAN-NGUOI-DUNG-DON-GIAN.md).

---

## 1. Yêu cầu · Requirements

| | Windows | macOS |
|---|---------|--------|
| Trình duyệt | **Google Chrome** (khuyến nghị) hoặc Chromium: Edge, Brave, Arc… | Cùng như trên — **Safari không chạy extension Chrome** (xem mục 8) |
| Tài khoản | Truy cập được **facebook.com** khi đăng nhập (theo quyền của bạn) | Giống Windows |
| Cài extension | Quyền ghi vào thư mục extension (thường mặc định) | Giống; nếu Chrome tải về `Downloads`, có thể **di chuyển** thư mục extension ra `Documents` cho gọn |

**English:** Use **Google Chrome** or another **Chromium** browser. **Safari cannot install this Chrome extension** as-is.

---

## 2. Cài extension (chế độ nhà phát triển) · Install (unpacked)

Các bước **giống nhau** trên Windows và Mac; chỉ khác đường dẫn thư mục bạn chọn.

### Bước A — Chuẩn bị thư mục

- Giải nén / clone project sao cho có thư mục **`facebook-uid-extension`** chứa file `manifest.json`.
- **Windows:** ví dụ `E:\FacebookLead\facebook-uid-extension`
- **macOS:** ví dụ `/Users/<tên>/Projects/facebook-uid-extension`

### Bước B — Mở trang quản lý extension

1. Mở Chrome.
2. Vào thanh địa chỉ, gõ **`chrome://extensions`** rồi Enter.
3. Bật **Chế độ dành cho nhà phát triển** / **Developer mode** (góc trên phải).

### Bước C — Tải extension

1. Nhấn **Tải tiện ích đã giải nén** / **Load unpacked**.
2. Chọn **thư mục** `facebook-uid-extension` (thư mục có `manifest.json`), **không** chọn thư mục cha lẫn file zip.
3. Khi thành công, bạn sẽ thấy **Export Facebook UID** trong danh sách.

### Biểu tượng trên thanh công cụ · Toolbar pin

- Nhấn **ghim** (pin) icon extension để mở popup nhanh khi đang ở Facebook.

**Mac shortcut:** `⌘ + L` focus thanh địa chỉ; `F12` hoặc `⌥ + ⌘ + I` mở DevTools (khi cần debug).

---

## 3. Sử dụng cơ bản · Basic usage

### 3.1 Mở đúng trang Facebook

1. Vào **`https://www.facebook.com`** (đăng nhập nếu cần).
2. Mở trang có **danh sách người** (ví dụ: bạn bè, thành viên nhóm, dialog reaction…).

### 3.2 Mở popup extension

- Nhấn **icon extension** trên thanh Chrome.

Popup hiển thị:

- Trạng thái kết nối tab Facebook (nếu không phải facebook.com sẽ báo).
- Nút **Quét** — quét lại DOM, gom link profile / UID đang hiển thị.
- Nút **Tự cuộn** — tự cuộn trang hoặc dialog reaction để tải thêm nội dung, rồi quét lại.
- **Quét mục tiêu** — mở rộng: followers, nhóm, sự kiện, URL tùy chỉnh, **Quét BL** (từ khóa trong bình luận)…
- Bảng kết quả, lọc tab (**Tất cả** / **UID số** / **Username** / **Có nhãn**).
- **Xuất:** CSV, JSON, Ads, TXT UID, Copy.

### 3.3 Luồng làm việc gợi ý · Suggested workflow

1. Cuộn hoặc mở dialog (ví dụ danh sách reaction).
2. **Tự cuộn** (nếu cần tải dài danh sách).
3. **Quét** — lặp lại sau khi nội dung mới xuất hiện.
4. Lọc tab **UID số** nếu chỉ cần ID số.
5. **Xuất JSON** hoặc **CSV** để dùng ngoài (Excel, CRM, script).

### 3.4 Quét từ khóa — hai chế độ riêng · Two keyword modes

Extension tách **hai chức năng**:

| Nút | Chế độ | Nội dung quét | Kết quả nổi bật |
|-----|--------|----------------|-----------------|
| **Quét bài** | `posts` | Chỉ **nội dung bài** (không quét text trong khối bình luận UFI) | Danh sách **link bài** khớp từ khóa (panel + Copy / TXT + JSON `keywordPostLinks`) |
| **Quét BL** | `comments` | Chỉ **bình luận** (thread UFI) | **UID / profile** gắn với comment khớp; không lấy nội dung bài làm nguồn khớp |

**Cách dùng:**

1. Mở trang (nhóm, feed, bài…) → **cuộn** để nội dung cần tìm đã hiển thị.
2. Mở **Quét mục tiêu** → nhập từ khóa (phẩy) và từ loại (negative) nếu cần.
3. Chọn **Quét bài** *hoặc* **Quét BL** — đúng một chế độ mỗi lần gửi (sau đó **Quét** / tự cuộn vẫn dùng cùng chế độ đã chọn cho đến khi bạn bấm lại hoặc xóa dữ liệu).
4. Với **Quét bài**: xem panel link bài; **Quét BL**: xem bảng UID và cột bài/comment.
5. **Xuất JSON** có `sourcePage.keywordScanMode` (`posts` / `comments`) và `keywordPostLinks` (khi quét bài có link).

**English:** Use **Scan posts** for keyword matches in **post body only**; use **Scan comments** (**Quét BL**) for matches **inside comment threads only**. Two separate modes.

**Hạn chế (cần biết):**

- Chỉ đọc **HTML đã tải trên tab** — không gọi API Facebook để lục toàn bộ lịch sử nhóm.
- Giao diện Facebook đổi thì selector có thể cần cập nhật trong `content/content.js` (`FB_SELECTORS.commentTextCandidates`).
- Từ khóa **âm** (negative) loại bỏ đoạn text có chứa từ đó (cả bài và comment).

**Legacy note:** Older docs referred to a single combined scan; current UI uses **two explicit modes** as in the table above.

---

## 4. Đồng bộ MongoDB (tùy chọn) · Optional MongoDB sync

Extension **không** kết nối Mongo trực tiếp; cần **server nhỏ** trong thư mục `server/` (Node.js).

### Cài Node.js

- **Windows:** tải từ [nodejs.org](https://nodejs.org/) (LTS), cài đặt bình thường.
- **macOS:** cài từ trang Node hoặc `brew install node` (nếu dùng Homebrew).

### Chạy server

```bash
cd server
npm install
# Tạo file .env từ .env.example — bắt buộc có MONGODB_URI
node index.js
```

Mặc định API lắng nghe **`http://127.0.0.1:3847`** (xem `server/README.md` và `server/index.js`).

### Trong popup extension

1. Mở **MongoDB · API đồng bộ UID đã quét**.
2. Nhập **API base URL** (ví dụ `http://127.0.0.1:3847`).
3. Nếu server bật `API_BEARER`, dán Bearer vào ô token.
4. **Lưu cấu hình**, bật **Đồng bộ** nếu muốn POST UID sau mỗi lần quét.

Khi Chrome hỏi quyền truy cập host API, **chấp nhận**.

**Bản gửi Chrome Web Store:** `manifest.json` chỉ khai báo quyền tùy chọn cho API tại **127.0.0.1** và **localhost** (HTTP/HTTPS). Muốn đồng bộ tới máy chủ khác (ví dụ `https://api.côngty.com`), cần **bản build tự ký** và thêm pattern host đó vào `optional_host_permissions`.

---

## 5. Graph API & Enrich (tùy chọn) · Optional Graph API

**Enrich UID** (tên, ảnh) và màn **Graph API** cần **access token** Facebook.  
Chi tiết lấy token, OAuth, cấu hình App: xem **`SETUP.md`** trong cùng thư mục extension.

---

## 6. Xuất dữ liệu · Export formats

| Định dạng | Gợi ý sử dụng |
|-----------|----------------|
| **JSON** (`fb_uid_export@v1`) | Pipeline, nhập lại vào extension, tự động hóa |
| **CSV** | Excel, Google Sheets, CRM |
| **Ads** | Định dạng gợi ý cho Custom Audience (kiểm tra lại policy Meta trước khi dùng) |
| **TXT / Copy** | Chỉ danh sách UID |

---

## 7. Xử lý sự cố thường gặp · Troubleshooting

| Hiện tượng | Cách xử lý |
|------------|------------|
| Popup báo không kết nối Facebook | Đảm bảo tab đang active là **`https://www.facebook.com/...`** — nhấn **F5** tải lại trang. |
| Quét không ra UID | **Tự cuộn** thêm để nội dung load; thử đổi vùng trang (danh sách bạn bè, nhóm…). |
| Extension vừa cài, không chạy | Tắt/bật extension hoặc khởi động lại Chrome; kiểm tra `chrome://extensions` không báo lỗi đỏ. |
| Đồng bộ Mongo lỗi | Kiểm tra server đang chạy, firewall cho phép localhost, URL và Bearer đúng. |
| Phím tắt DevTools (Mac) | `⌥ + ⌘ + I` hoặc menu **View → Developer → Developer Tools**. |

---

## 8. Safari và iOS · Safari & iOS

- **Safari (Mac)** và **Chrome trên iOS** **không hỗ trợ** cài extension Chrome kiểu này như trên máy tính.
- Dùng **Chrome hoặc Edge trên Windows/macOS** để chạy extension này.

---

## 9. Tuân thủ · Compliance

Chỉ thu thập và xuất dữ liệu mà **bạn có quyền truy cập** theo điều khoản Facebook và luật địa phương. Extension là công cụ **đọc/xuất** từ tab bạn đang mở; bạn chịu trách nhiệm cách sử dụng.

---

*Phiên bản tài liệu phù hợp extension trong repo; nếu tính năng đổi, cập nhật lại mục tương ứng.*
