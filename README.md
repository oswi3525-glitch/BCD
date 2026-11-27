# BND — BitNetDiscord

Bot Discord chạy **Qwen2.5-0.5B-Instruct GGUF** qua `llama-server` **prebuilt** (không biên dịch llama.cpp, không cần compiler/cmake/sudo). Không dùng API AI bên ngoài. Thiết kế cho Pterodactyl (Node.js 24, 2GB RAM). Xử lý AI tuần tự, context 2048, độ dài text cho phép **150–1024 token** (mặc định 512).

> Đổi từ LFM2-350M sang Qwen2.5-0.5B-Instruct vì LFM2 chỉ hỗ trợ 8 ngôn ngữ (không có tiếng Việt), cho output tiếng Việt kém. Cùng hạ tầng llama-server; muốn đổi model chỉ cần sửa `MODEL_PATH`, `MODEL_DOWNLOAD_URL`, `MODEL_NAME`.

> ✅ Khi khởi động, bot **tự tải** `qwen2.5-0.5b-instruct-q4_k_m.gguf` (~469MB) từ Hugging Face nếu thiếu (kiểm tra magic `GGUF`) và tự tải binary `llama-server` CPU x64 từ GitHub release (~22MB, chọn asset theo tên, không ghi cứng). Giải nén bằng `tar`/`unzip` có sẵn trong image, `chmod +x`, lưu ở `./bin` để dùng lại. Nếu tải lỗi, bot vẫn chạy các lệnh khác và chỉ `/chat` báo lỗi.

## 1. Cài đặt

```bash
npm install --omit=dev
cp .env.example .env
# Điền DISCORD_TOKEN, DISCORD_CLIENT_ID, ADMIN_IDS, API_KEY
# Không cần upload model/binary: bot tự tải lúc khởi động
npm run register
npm start
```

Pterodactyl: có thể dùng Startup Command `npm install --omit=dev && npm run register; npm start`. Mở port `HTTP_PORT` nếu bật HTTP API và giữ `LLAMA_PORT` là cổng nội bộ (127.0.0.1). `USER_DATA_FILE`, `./models`, `./bin` nên nằm ở thư mục persistent. Bot login Discord trước rồi tải model/binary và spawn server trong nền; `/chat` sẵn sàng sau khi `/health` trả OK.

## 2. Cấu trúc

```
bot.js                  Event Discord, DM, rate limit, khởi động HTTP API
commands/               Slash command + flow DM (dangky/login/diemanh)
services/
  ai.js                 HTTP /v1/chat/completions + queue/cache/metrics (giữ export cũ)
  modelManager.js       Tự tải GGUF nếu thiếu (stream, kiểm tra magic GGUF)
  llamaServer.js        Tải binary prebuilt, spawn/health/restart/kill llama-server
  userStore.js          Mã hiệu riêng, mật khẩu băm scrypt, lưu JSON nguyên tử
  eventService.js       Sự kiện lễ, quà theo xác suất + pity
  announce.js           Gửi thông báo webhook và/hoặc kênh Discord
  webhook.js            Gửi webhook + kiểm tra API key constant-time
  httpApi.js            /health, /user/:code, /stats, /announce, /event
  metrics.js            Uptime, RAM, số lệnh, thời gian tb/max
  music.js              yt-dlp-exec + @discordjs/voice (admin only)
  cache.js, weather.js, stock.js, news.js, registerCommands.js
utils/                  config, cooldown, rateLimit, embed, lock
data/users.json         Dữ liệu mã hiệu (đã gitignore, tạo lúc chạy)
tests/                  Test thuần, không cần mạng/model
```

Các service game cũ (`steam.js`, `lol.js`, `lienquan.js`, `pubg.js`, `freefire.js`, `scraper.js`, `summarize.js`) vẫn nằm trong repo nhưng **không còn lệnh nào gọi tới** theo yêu cầu bỏ game.

## 3. Lệnh

| Lệnh | Chức năng |
|---|---|
| `/chat <nội dung>` | Chat Qwen2.5 local; cũng chat tự nhiên khi nhắn riêng hoặc tag bot |
| `/setweather <thành phố>` | Thời tiết + icon + 3 ngày |
| `/stock <mã>` | Giá, biến động, biểu đồ QuickChart |
| `/news` | Tin mới kèm link + thumbnail |
| `/dangky` | Tạo mã hiệu `BND-XXXX-XXXX`, gửi tên/mật khẩu qua DM |
| `/login <mã> <mk>` | Xác thực trong DM để BND nhớ mã hiệu |
| `/diemanh <redeem>` | Điểm danh nhận quà — **chỉ trong DM** |
| `/setmusic`, `/pause`, `/resume`, `/skip`, `/stop`, `/leave` | 🔒 **Admin only** |
| `/event <action> [name]` | 🔒 Admin: mở/đóng sự kiện Giáng sinh / Tết Dương lịch / Tết Âm lịch |
| `/stats` | 🔒 Admin: RAM, uptime, số lệnh, thời gian xử lý |
| `/help` | Danh sách lệnh |

DM hỗ trợ cả lệnh text: `/dangky`, `/login <mã> <mk>`, `/diemanh <redeem>`, `/help`. Câu nhắn khác trong DM được xem là chat với AI.

## 4. Admin, spam, hiệu năng

- Admin = ID trong `ADMIN_IDS` hoặc có quyền `Administrator` trên server. Áp dụng cho nhạc, `/event`, `/stats`.
- Rate limit sliding window: tối đa `RATE_LIMIT_MAX` (12) request / `RATE_LIMIT_WINDOW_MS` (60s) cho mỗi user, cả slash lẫn DM.
- Cooldown riêng: `/chat` 10s, `/dangky` 1 giờ, `/event` 30s.
- `/stats` và log dùng `process.memoryUsage()`, uptime và thời gian xử lý thực tế của từng lệnh (`services/metrics.js`).

## 5. Webhook + HTTP API

- `WEBHOOK_URL`: Discord webhook nhận thông báo sự kiện (ưu tiên webhook, nếu không có thì gửi vào kênh).
- `ENABLE_HTTP_API=true` khởi động server `node:http` (không thêm dependency, không tốn RAM đáng kể):
  - `GET /health` — không cần key.
  - `GET /user/:code`, `GET /stats`, `POST /announce`, `POST /event` — cần `x-api-key: <API_KEY>` hoặc `Authorization: Bearer <API_KEY>`.
  - `POST /event` body `{ "name": "Giáng sinh", "action": "start", "channelId": "..." }`; `action: "end"` để đóng.
  - `POST /announce` body `{ "message": "..." }` gửi lại thông báo sự kiện hiện tại.
- So sánh API key bằng `crypto.timingSafeEqual`, không lưu/log key ra ngoài `.env`.

## 6. Quà dịp lễ

`/event start` tạo mã redeem riêng và thông báo: *"Xin chào toàn bộ ae nhé nay là ngày đặc biệt..."*. User DM `/diemanh <redeem>` để quay, mỗi người một lần mỗi sự kiện.

| Quà | Xác suất | Pity |
|---|---|---|
| Thẻ cào 10k | 10% | sau 5 lần không trúng 10k → chắc trúng |
| 10k tk | 10% | sau 5 lần → chắc trúng |
| Thẻ nạp 10k | 10% | sau 5 lần → chắc trúng |
| Thẻ Garena 50k (cao nhất) | 0.6% | sau 10 lần không trúng → chắc trúng |
| "Chúc bạn may mắn lần sau 😁" | phần còn lại | — |

Xác suất/pity đổi qua `GIFT_RATE_*`, `GIFT_PITY_*`. Kết quả quay lưu theo mã hiệu.

## 7. Bảo mật & giới hạn

- Mật khẩu tạo ngẫu nhiên 16 ký tự, băm `scrypt` + salt 16 byte; chỉ gửi cho user một lần qua DM. File `data/users.json` không chứa mật khẩu plaintext và đã được gitignore.
- Không spawn MCP server hay browser ngầm. Chỉ spawn 1 tiến trình `llama-server` CPU, tự restart nếu chết, kill lúc bot tắt. Mọi request AI đi qua một hàng đợi; cache JSON tự dọn trên `/tmp`.
- Giải nén binary cần `tar` (hoặc `unzip` nếu asset dạng zip) có sẵn trong image; bot báo rõ nếu thiếu. Không cần compiler/cmake. Test dùng HTTP mock nên không cần mạng/model.
- `llamaServer.js` chép **toàn bộ** thư mục chứa binary (mọi `.so*`, giữ symlink/quyền), ghi marker `bin/.installed` (tag + tên asset). Nếu marker mất hoặc `ldd` báo thiếu `.so` của archive, bot xoá `./bin` và tải lại sạch. Spawn với `cwd=./bin` và `LD_LIBRARY_PATH=<đường dẫn tuyệt đối ./bin>:<biến cũ>`.
- Trước khi spawn, chạy `ldd` và log **nguyên dòng** `... => not found`, phân loại thiếu lib của archive hay lib hệ thống (`libgomp`, `libstdc++`, `libcurl`...). Nếu asset lỗi, thử asset CPU x64 khác trong cùng release một lần. Restart tối đa 3 lần cùng một lỗi rồi dừng hẳn: `/chat` báo "AI không khả dụng" kèm lý do, không spam log.

**Log mong đợi khi thành công:**
```
[llama-server] Release b12804 · asset: llama-b12804-bin-ubuntu-x64.tar.gz
[llama-server] Đã giải nén 60 file vào /home/container/bin: llama-server, libllama.so.1, ...
[llama-server] Cài xong llama-b12804-bin-ubuntu-x64.tar.gz
[llama-server] spawn pid=123 cwd=/home/container/bin LD_LIBRARY_PATH=/home/container/bin
[llama-server] health OK tại http://127.0.0.1:8080 (pid=123)
[AI] llama-server http://127.0.0.1:8080 | ctx=2048 | threads=2 | maxTokens=512
```
- Các lệnh game đã bị xóa theo yêu cầu.

## 8. Kiểm tra

```bash
npm run check
npm test
```
