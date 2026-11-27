# BND — BitNetDiscord

Bot Discord chạy **LFM2-350M GGUF trực tiếp** bằng `node-llama-cpp`, không dùng API AI bên ngoài. Thiết kế cho Pterodactyl (Node.js 24, 2GB RAM, không cần sudo). Xử lý AI tuần tự, context 2048, độ dài text cho phép **150–1024 token** (mặc định 512).

> ✅ Khi khởi động, bot **tự tải** `LFM2-350M-Q4_K_M.gguf` (~219MB) từ Hugging Face nếu `./models/lfm2-350m.gguf` chưa có, kiểm tra magic `GGUF` rồi load luôn. Có thể tắt bằng `MODEL_AUTO_DOWNLOAD=false` hoặc đổi `MODEL_DOWNLOAD_URL`. Nếu tải lỗi, bot vẫn chạy các lệnh khác và chỉ `/chat` báo lỗi.

## 1. Cài đặt

```bash
npm install
cp .env.example .env
# Điền DISCORD_TOKEN, DISCORD_CLIENT_ID, ADMIN_IDS, API_KEY
# Không cần upload: bot tự tải models/lfm2-350m.gguf lúc khởi động
npm run register
npm start
```

Pterodactyl: Startup Command = `npm start`. Nếu bật HTTP API, mở port `HTTP_PORT` trong panel. `USER_DATA_FILE` nên trỏ vào thư mục persistent. Bot login Discord trước rồi tải/load model trong nền, nên lần đầu vẫn lên mạng ngay; `/chat` sẽ sẵn sàng sau khi tải xong.

## 2. Cấu trúc

```
bot.js                  Event Discord, DM, rate limit, khởi động HTTP API
commands/               Slash command + flow DM (dangky/login/diemanh)
services/
  ai.js                 LFM2 + hàng đợi tuần tự + cache + đo thời gian
  modelManager.js       Tự tải GGUF nếu thiếu (stream, kiểm tra magic GGUF)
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
| `/chat <nội dung>` | Chat LFM2; cũng chat tự nhiên khi nhắn riêng hoặc tag bot |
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
- Không spawn MCP server hay browser ngầm. Mọi request AI đi qua một hàng đợi; cache JSON tự dọn trên `/tmp`.
- Model LFM2 support có trong node-llama-cpp 3.22; chưa test runtime vì thiếu file GGUF.
- Các lệnh game đã bị xóa theo yêu cầu.

## 8. Kiểm tra

```bash
npm run check
npm test
```
