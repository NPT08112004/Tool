# Hướng dẫn Setup Facebook Graph API

> **Hướng dẫn sử dụng extension (Windows & macOS):** xem [`HUONG-DAN-SU-DUNG.md`](./HUONG-DAN-SU-DUNG.md).

---

## 🚀 Cách 0: Lấy token từ trình duyệt (KHÔNG cần tài khoản gì — DỄ NHẤT)

Chỉ cần có tài khoản Facebook thường, không cần developer account.

### Bước 1: Mở Facebook và DevTools

1. Mở **https://www.facebook.com** và đăng nhập
2. Nhấn **F12** để mở DevTools
3. Chuyển sang tab **"Network"** (Mạng)
4. Trong ô lọc, gõ: `access_token`

### Bước 2: Kích hoạt request chứa token

5. Nhấn **F5** để tải lại trang Facebook
6. Hoặc click vào trang cá nhân / xem ảnh / like bài viết bất kỳ
7. Trong danh sách Network, tìm các request tới `graph.facebook.com`
8. Click vào một request bất kỳ → tab **"Headers"** hoặc **"Payload"**
9. Tìm tham số `access_token=EAA...` → **Copy giá trị đó**

### Bước 3: Dán vào extension

10. Mở Extension → **Graph API** → tab **"📋 Dán Token thủ công"**
11. Dán token → nhấn **"Xác nhận Token & Kết nối"**

> 💡 **Mẹo nhanh hơn:** Mở Console (F12 → Console) và chạy lệnh:
> ```js
> (document.cookie.match(/c_user=(\d+)/)||[])[1]
> ```
> Lệnh này lấy UID của bạn. Kết hợp với token để tra cứu.

---

## ✅ Cách 1: Dán Token thủ công (KHÔNG cần đăng ký app — KHUYẾN NGHỊ)

Đây là cách đơn giản nhất, **không cần tạo Facebook Developer App**.

### Bước 1: Lấy Access Token từ Graph API Explorer

1. Đăng nhập Facebook trên trình duyệt
2. Truy cập: **https://developers.facebook.com/tools/explorer/**
3. Ở góc trên phải, nhấn nút **"Get Token"**
4. Chọn **"Get User Access Token"**
5. Tích chọn các quyền:
   - ✅ `public_profile`
   - ✅ `email`
   - ✅ `user_friends`
   - ✅ `pages_show_list` ← cần để xem danh sách trang bạn quản lý
   - ✅ `pages_read_engagement` ← cần để xem fan count, followers
6. Nhấn **"Generate Access Token"** → đồng ý cấp quyền
7. **Copy token** (chuỗi dài bắt đầu bằng `EAA...`)

> ⚠️ Token này có hiệu lực **~1–2 giờ**. Khi hết hạn, lặp lại bước trên để lấy token mới.

### Bước 2: Dán vào Extension

1. Mở Extension → nhấn **📈 Graph API**
2. Chọn tab **"📋 Dán Token thủ công"**
3. Dán token vào ô văn bản
4. Nhấn **"Xác nhận Token & Kết nối"**

---

## 🔧 Cách 2: OAuth tự động (Cần tạo Facebook App)

Cách này cho phép đăng nhập bằng 1 click, token tự refresh. Phù hợp khi deploy cho nhiều người dùng.

### Bước 1: Tạo Facebook Developer App

> Yêu cầu: Tài khoản Facebook đã xác minh số điện thoại

1. Truy cập **https://developers.facebook.com/**
2. Nhấn **"My Apps"** → **"Create App"**
3. Chọn loại **"Consumer"** → điền tên app → nhấn **"Create App"**
4. Copy **App ID** từ Dashboard

### Bước 2: Thêm sản phẩm Facebook Login

1. Trong App Dashboard → nhấn **"Add Product"**
2. Tìm **"Facebook Login"** → nhấn **"Set Up"** → chọn **"Web"**
3. Vào **Facebook Login → Settings**
4. Trong **"Valid OAuth Redirect URIs"**, thêm:
   ```
   https://<extension-id>.chromiumapp.org/
   ```

### Bước 3: Lấy Extension ID

1. Mở Chrome → vào `chrome://extensions/`
2. Bật **Developer mode** (góc trên phải)
3. Nhấn **"Load unpacked"** → chọn thư mục `facebook-uid-extension`
4. Copy **Extension ID** (ví dụ: `abcdefghijklmnopqrstuvwxyz123456`)
5. Quay lại Facebook → điền redirect URI:
   ```
   https://abcdefghijklmnopqrstuvwxyz123456.chromiumapp.org/
   ```

### Bước 4: Facebook App ID (khi dùng app riêng)

Repo mặc định dùng cùng một App ID ở ba chỗ — phải khớp nhau:

| File | Trường |
|------|--------|
| `manifest.json` | `oauth2.client_id` |
| `background/background.js` | `FACEBOOK_APP_ID` |
| `graphapi.js` | `FACEBOOK_APP_ID` |

Nếu bạn tạo **Facebook App** mới, thay `1283749983710836` bằng App ID của bạn ở cả ba vị trí trên (và cập nhật redirect URI trong Facebook Developer như bước 3).

---

## Cài Extension vào Chrome

1. Mở Chrome → vào `chrome://extensions/`
2. Bật **Developer mode**
3. Nhấn **"Load unpacked"** → chọn thư mục `facebook-uid-extension`
4. Extension xuất hiện trên thanh công cụ

---

## API Endpoints đang dùng

| Endpoint | Mô tả | Quyền cần |
|----------|-------|-----------|
| `GET /v19.0/me` | Thông tin profile | `public_profile`, `email` |
| `GET /v19.0/me/friends` | Bạn bè đã dùng cùng app | `user_friends` |
| `GET /v19.0/me/accounts` | **Danh sách trang bạn quản lý + Page Token** | `pages_show_list` |
| `GET /v19.0/{page-id}` | Chi tiết trang: fan, follower, rating... | `pages_read_engagement` |
| `GET /v19.0/{uid}` | Tra cứu thông tin public của bất kỳ UID | `public_profile` |

---

## Lưu ý

- Token **Cách 1** (Explorer) hết hạn sau ~1–2 giờ (short-lived token)
- Token **Cách 2** (OAuth) tồn tại ~60 ngày (long-lived token)
- `/me/friends` chỉ trả về bạn bè đã cài cùng app (giới hạn Facebook từ 2015)
