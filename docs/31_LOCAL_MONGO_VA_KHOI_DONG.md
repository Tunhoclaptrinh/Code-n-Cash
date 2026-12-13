# Mongo local và khởi động ổn định — 15/11/2026

## Chạy dự án

Cần Node.js theo `.nvmrc`, pnpm theo `package.json`, Python, Docker và Docker Compose. Sau khi cài dependencies:

```bash
pnpm dev
```

Lệnh này tạo `.env` từ mẫu nếu chưa có cấu hình, kiểm tra cổng, chờ **Mongo replica set có primary**, chạy API và signer, rồi chỉ mở Vite khi API đã sẵn sàng. Nếu một service dừng, supervisor dừng các service còn lại. Ctrl+C dừng các tiến trình ứng dụng; Mongo tiếp tục giữ dữ liệu trong volume Docker.

| Thành phần      | Địa chỉ                            |
| --------------- | ---------------------------------- |
| Web             | http://127.0.0.1:5173              |
| API             | http://127.0.0.1:3000/api/v1       |
| Swagger         | http://127.0.0.1:3000/api/docs     |
| Signer mô phỏng | http://127.0.0.1:3200              |
| Mongo           | 127.0.0.1:27017, replica set `rs0` |

Cấu hình database dev:

```dotenv
STORAGE_DRIVER=mongo
MONGO_URI=mongodb://127.0.0.1:27017/codecash?replicaSet=rs0&directConnection=true
```

Biến của tiến trình được ưu tiên trước `.env.local`, rồi `.env`. API và Vite đều đọc cấu hình tại root monorepo; Vite proxy theo `API_PORT`/`SIGNER_PORT`, hoặc `VITE_API_PROXY`/`VITE_SIGNER_PROXY` nếu có. Không đưa khóa Gemini/JWT/Mongo vào biến `VITE_*`.

`pnpm dev` chỉ chấp nhận Mongo loopback; không tự kết nối Atlas hoặc chuyển sang file khi Mongo lỗi. Chạy riêng vẫn có `pnpm infra:up`, `pnpm dev:api`, `pnpm dev:web`, `pnpm dev:signer`; khi đó người vận hành tự đảm bảo thứ tự sẵn sàng.

## Xem trước DOCX bằng LibreOffice local

Mongo không chuyển đổi tài liệu. Xem trước DOCX cần LibreOffice để tạo PDF; tệp PDF có sẵn không cần bước này.

Nếu máy đã cài LibreOffice, để trống `LIBREOFFICE_BIN` để dùng lệnh `libreoffice`, hoặc đặt đường dẫn tới executable. Với Linux dùng Docker:

```bash
docker build -t local/libreoffice -f infra/Dockerfile.libreoffice .
```

Đặt trong `.env.local` tại root dự án:

```dotenv
LIBREOFFICE_BIN=./scripts/libreoffice-wrapper.sh
```

Khởi động lại API sau khi đổi biến môi trường. Wrapper chạy image có sẵn với mạng tắt, UID/GID của người dùng và chỉ mount thư mục tạm. Nó không tự tải image khi đang xem tài liệu.

Nếu gặp `DOCUMENT_PREVIEW_UNAVAILABLE`, kiểm tra `LIBREOFFICE_BIN` có trỏ tới file tồn tại và có quyền thực thi, Docker đang chạy và image `local/libreoffice` đã được build. Trên máy này cấu hình cũ trỏ tới wrapper chưa tồn tại; script đã được bổ sung vào repository. Log `DocumentPreview` hiển thị mã lỗi chuyển đổi để phân biệt lỗi executable, timeout hoặc không tạo được PDF.

Các yêu cầu cùng nội dung DOCX dùng chung một lượt chuyển đổi. API giữ tối đa 8 PDF thành công, tổng cộng không quá 32 MiB trong bộ nhớ; lỗi không được cache để có thể thử lại. Giao diện hủy request cũ khi đổi tài liệu và có nút **Thử lại** khi chuyển đổi thất bại.

## Dữ liệu

Database local dùng volume `mongo-data` của `infra/compose.yaml`. Không reset, không xóa volume và không chép ngầm dữ liệu từ Atlas. Seed Data Pack giữ cơ chế idempotent hiện có. Bản cấu hình trước khi đổi local được giữ riêng trong `.data/local-config-backups`, quyền file 0600, đã được Git ignore.

Mongo lưu dữ liệu ứng dụng/audit. File upload, PDF cache, khóa ký và store riêng của signer vẫn ở thư mục dữ liệu theo thiết kế; chúng không phải kết nối Atlas. Adapter file còn dành cho các fixture/unit test. Docker Mongo có `restart: unless-stopped`, log tối đa ba file × 10 MiB; trạng thái healthy đòi hỏi primary sẵn sàng cho transaction.

## Những lỗi đã sửa

- `.env` và `.env.local` còn trỏ Atlas làm API chưa mở cổng, nên proxy `/api/v1/auth/demo-accounts` nhận `ECONNREFUSED`. Đã đổi cả hai sang local, đặt timeout chọn/kết nối Mongo 5 giây và chờ readiness trước web.
- Khôi phục phiên từng chờ backoff 1+2+4+8 giây rồi coi lỗi hạ tầng như đăng xuất. Nay chỉ retry ngắn một lần, request có timeout, có loading/error và nút thử lại; giữ credential khi lỗi mạng. Request cũ bị hủy khi có đăng nhập mới; 401 của token cũ không xóa phiên mới.
- Widget ký từ xa từng gọi `/signing/device-session` trong chế độ ký local và nhận 404. Nay đọc `/signing/capabilities`, chỉ tạo session thiết bị khi provider bật remote.
- Các bảng phục vụ read model được đọc song song qua connection pool; các thao tác trong Mongo transaction vẫn tuần tự.
- Poppler có thể tách chữ tiếng Việt liền nhau (`V` + `Ị`) khi font thay thế, làm mất anchor vùng ký. Parser ghép lại glyph dựa trên khoảng cách thực, giữ khoảng trắng giữa các từ và chuẩn hóa Unicode. Không bỏ kiểm tra vùng ký trống/đè nội dung. Layout version 3 cho phép làm mới metadata cũ, giữ slot/proof và ghi audit.
- Trường hợp chưa có file upload thật trả `DOCUMENT_REQUIRED`; file đã có nhưng hash thay đổi vẫn trả `DOCUMENT_CHANGED`.

## Kiểm chứng

- Typecheck, lint, format và build đạt.
- Python: 213 ca; Node foundation: 199 ca; web: 31 ca đều đạt. Các ca mới kiểm tra mất kết nối/khôi phục, hủy request cũ, 401 cũ, capability ký và nhận diện chữ PDF.
- HTTP smoke chạy trên database `codecash_smoke_*` dùng một lần: transaction, auth/RBAC/scope, CRUD/version, audit append-only, workflow/engine, upload/run/download dataset đều đạt. Database kiểm thử đã được xóa riêng; không reset database dev.
- Chromium: đăng nhập demo, tải dashboard, giả lập lỗi `/auth/me` rồi thử lại thành công; giữ token khi lỗi; không gọi remote device-session ở chế độ local; không có lỗi runtime hoặc HTTP lỗi trong luồng thường.

[Bằng chứng runtime](evidence/local-mongo-runtime.json). Thời gian trong report là một lượt dev trên máy hiện tại, không phải benchmark production/LCP. Logs kiểm tra và tiến trình local nằm trong `.data/logs` (Git ignore).
