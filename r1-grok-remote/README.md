# R1 Grok Remote — 팀장 강록 음성 호출

rabbit r1의 **Creation**으로 팀장 강록 그록 봇과 양방향 음성으로 이야기합니다. 240×282 화면에 맞췄고, 순정 rabbitOS 그대로 사용합니다. 화면에는 **그록 호출**만 남깁니다.

| 동작 | 입력 |
|---|---|
| 그록 호출 | 사이드 버튼 **길게 누르기**(말하고 놓기), 한 번 누르기(`sideClick`), 또는 화면의 호출 버튼 |
| 답변 본문 이동 | 휠 `scrollUp` / `scrollDown`, 또는 본문을 손가락으로 스크롤 |
| 다시 듣기 / 정지 | 답변 화면의 버튼. 탭은 오디오 자동재생 제한을 푸는 제스처로도 쓰입니다 |

- 말하면 Worker가 `requestId`, `callbackUrl`, 서명된 `replyToken`을 그록 웹훅에 함께 보냅니다. `replyToken`은 R1 응답에 넣지 않습니다. 화면은 `팀장 강록이 답변 중...`을 보여 주며 `GET /api/reply?id=`를 약 1.2초마다 확인합니다.
- 답변이 오면 Grok 마크, 말한 강록의 이름 배지와 본문이 뜨고, 같은 `<audio>`로 MP3를 재생합니다. 호출 버튼을 누르는 제스처에서 오디오를 미리 열어둡니다. 봇이 `audioBase64`를 주면 그 파일을 재생하고, 없으면 `GET /api/tts?id=`의 한국어 MP3를 재생합니다. 자동재생이 막히면 버튼이 `탭해서 듣기`로 바뀌고, 그 탭으로 같은 파일을 재생합니다. 파일 자체를 열지 못할 때만 R1 스피커와 `speechSynthesis`로 넘어갑니다.
- 헤더의 **핑** 버튼은 Worker·PIN·시크릿 설정만 확인하며 그록 봇을 호출하지 않습니다. **⚙** 버튼은 PIN 입력용입니다.
- 음성 인식은 R1 기본 음성 브리지(`CreationVoiceHandler`)를 쓰고, 없으면(데스크톱 미리보기 등) 글자 입력창으로 자동 전환됩니다.

## 왜 Cloudflare Worker가 필요한가요?

그록 봇 Webhook은 CORS 사전 요청(OPTIONS)에 `Access-Control-Allow-Origin`을 돌려주지 않아서 R1 WebView나 GitHub Pages에서 `fetch()`로 직접 호출할 수 없습니다. 그래서 이 Worker가 화면(`dist/`)을 제공하고 `/api/trigger`를 서버에서 대신 호출합니다. **Webhook 시크릿은 호스트 시크릿(ChatGPT Sites의 Site Settings 또는 Cloudflare 시크릿)에만 있고 저장소·QR·R1 기기·`.openai/hosting.json`에는 들어가지 않습니다.**

```
R1 ── /api/trigger ──▶ Worker가 requestId · callbackUrl · HMAC replyToken을 그록 웹훅에 전달
그록 봇 ── POST /api/reply (시크릿 또는 replyToken) ──▶ 서명 검증 후 저장 (약 10분, 토큰 폐기)
R1 ── GET /api/reply?id= ──▶ Grok 마크 · 본문 · 음성 재생
```

## 배포

시크릿은 프롬프트나 호스트 설정 화면에만 입력하세요. 파일, 커밋, 채팅, `.openai/hosting.json`에 붙여 넣지 마세요.

### ChatGPT Sites

ChatGPT Sites는 `dist/server/index.js`의 `fetch(request, env, ctx)`로 정적 화면과 API를 함께 제공합니다. Wrangler의 `env.ASSETS` 바인딩과 `wrangler.jsonc`의 `vars`는 주입하지 않습니다.

```bash
node scripts/build.mjs   # 또는 npm run build
```

`dist/`의 `index.html`, `style.css`, `app.mjs`, `speakers.mjs`와 그 밖의 정적 파일을 `dist/server/assets.mjs`에 넣습니다. `dist/server/index.js`는 그 임베드 파일을 **빈 `env.ASSETS`보다 먼저** 제공하고 `/api/health`, `/api/trigger`, `/api/reply`를 처리합니다. 빌드는 `.openai/hosting.json`을 `dist/.openai/hosting.json`에도 넣습니다. `dist/server/`와 `dist/.openai/`는 생성 파일이라 Git에 올리지 않습니다.

ChatGPT Sites는 KV와 Durable Object를 주지 않습니다. `caches.default`는 그 요청이 도착한 데이터센터에만 남습니다. 미국 쪽 `POST /api/reply`가 200을 돌려줘도, 한국 R1의 `GET /api/reply`는 그 메모리와 캐시를 보지 못하고 대기 화면에 머뭅니다. Sites가 실제로 연결해 주는 전역 저장소는 D1과 R2입니다. 답변에는 음성이 들어갈 수 있고, R2는 쓰기가 끝나면 어디서 읽어도 바로 그 값을 보여 줍니다. `.openai/hosting.json`의 `"r2": "REPLY_BLOBS"`가 버킷 이름입니다. 다음 Sites 배포가 버킷을 만들고 Worker의 `env.REPLY_BLOBS`로 연결합니다. 추가 시크릿은 없습니다. `/api/health`의 `replyStore`가 `"r2"`이면 연결된 것입니다. D1은 SQL 한 문이 100KB를 넘지 못하고 다른 지역의 읽기가 쓰기를 잠시 놓칠 수 있어 이 경로에는 쓰지 않습니다.

Site Settings에는 `GROK_WEBHOOK_SECRET`만 넣으면 됩니다. Webhook 주소가 비어 있으면 코드의 기본 공개 주소를 사용합니다. 리모컨 PIN을 쓰려면 `REMOTE_PIN`도 넣고, 다른 Webhook으로 바꿀 때만 `GROK_WEBHOOK_URL`을 넣으세요.

### Cloudflare Wrangler로 직접 호스팅

사전 준비: Node.js 20 이상, 무료 Cloudflare 계정. 이 폴더(`r1-grok-remote`)에서 진행합니다. `env.ASSETS`가 있으면 Wrangler가 `dist/`를 제공하고, 없을 때만 빌드에 포함한 파일을 사용합니다.

### 1. 시크릿 등록

```bash
npm install                      # 또는 npx만 써도 됩니다
npx wrangler login               # 처음 한 번
npx wrangler secret put GROK_WEBHOOK_SECRET   # 그록 봇 Webhook의 API 키를 붙여 넣기
npx wrangler secret put REMOTE_PIN            # (선택) 리모컨 PIN. 설정하면 앱에서 ⚙로 입력해야 동작
```

> `wrangler.jsonc`에는 공개 Webhook 주소(`GROK_WEBHOOK_URL`)만 있고 키는 없습니다. 같은 주소가 Worker 기본값이기도 해서, ChatGPT Sites는 이 변수를 넣지 않아도 됩니다.
> 로컬 시험은 `.dev.vars`(git 제외)에 `GROK_WEBHOOK_SECRET=...`을 넣고 `npm run dev`를 실행하세요.

### 2. 배포

```bash
npx wrangler deploy
```

출력되는 `https://r1-grok-remote.<내서브도메인>.workers.dev` 주소를 복사합니다. 브라우저에서 `<주소>/api/health`를 열어 `{"ok":true,"webhookConfigured":true,"pinRequired":...,"version":"1.5.0","replyStore":"durable"}`가 보이면 정상입니다. Sites 배포는 같은 버전에서 `"replyStore":"r2"`가 보여야 합니다.

`wrangler.jsonc`의 `REPLIES` 바인딩은 배포할 때 `ReplyBucket` Durable Object를 만듭니다. 추가 시크릿은 없습니다. 이 객체가 답변을 데이터센터와 이소레이트 사이에서 공유하므로, R1 폴링과 그록 봇 콜백이 다른 곳에서 실행돼도 화면이 갱신됩니다.

### 3. QR 만들기 → R1에서 스캔

```bash
node scripts/make-qr.mjs https://r1-grok-remote.<내서브도메인>.workers.dev
```

`docs/install-creation.json`(QR에 들어갈 JSON, `?v=YYYYMMDD` 캐시 구분자 포함)이 만들어지고 QR 생성 명령이 출력됩니다. 예:

```bash
npx --yes qrcode -o docs/install-qr.png '<출력된 JSON>'
```

생성한 QR을 PC 화면에 띄우고 R1에서 **Creations → QR로 추가**로 스캔하면 설치됩니다. 앱을 수정해 다시 배포한 뒤에는 스크립트를 다시 실행해 새 `?v=` 값의 QR을 다시 스캔하세요.

QR JSON 형식(`docs/install-creation.example.json`):

```json
{
  "title": "Grok Bot",
  "url": "https://r1-grok-remote.YOUR-SUBDOMAIN.workers.dev/?v=20261202",
  "description": "팀장 강록 음성 호출: 사이드 버튼으로 말하고 답변을 화면과 소리로 받습니다",
  "iconUrl": "",
  "themeColor": "#FE5000"
}
```

## PIN (선택)

`REMOTE_PIN`을 설정하면 Worker가 `X-Remote-Pin` 헤더가 맞는 요청만 허용합니다(없거나 틀리면 401). R1 앱에서 ⚙ → PIN 입력 → 저장하면 `creationStorage.secure`(Base64)와 IndexedDB(`r1_grok_remote` / `config`)에 보관됩니다. PIN을 설정하지 않으면 주소를 아는 누구나 호출할 수 있으니 **PIN 설정을 권장**합니다.

## API

| 경로 | 설명 |
|---|---|
| `GET /api/health` | `{ ok, webhookConfigured, pinRequired, version, replyStore }` (PIN 없이 조회 가능, 시크릿 값은 노출 안 함). `replyStore`는 `r2`, `durable`, `memory` 중 하나입니다. |
| `POST /api/trigger` | 본문 `{ action: "voice"\|"briefing"\|"check"\|"ping", text, requestId? }`. `voice`/`briefing`/`check`는 그록 Webhook으로 `{ action, text, source: "rabbit-r1", sentAt, requestId, callbackUrl, replyToken }`를 보내고 `{ ok, status, action, requestId }`를 돌려줍니다. `replyToken`은 `v1.<만료 unix초 hex>.<hmac>`입니다. HMAC-SHA256 키는 `GROK_WEBHOOK_SECRET`이고, 메시지는 `v1.<requestId>.<만료초>`입니다. 만료는 약 10분입니다. 토큰은 응답에 넣지 않습니다. 같은 `requestId`로 `{ status: "pending", replyToken, createdAt }`를 약 10분 보관합니다. `requestId`가 없거나 형식이 아니면 서버가 만듭니다. `callbackUrl`은 요청 출처의 `/api/reply`입니다. `ping`은 업스트림을 호출하지 않고 토큰도 만들지 않습니다. |
| `POST /api/reply` | 그록 봇 콜백. `Authorization: Bearer <GROK_WEBHOOK_SECRET>` 또는 raw body의 HMAC-SHA256(`X-Webhook-Signature-256`, hex 또는 `sha256=`). 그 대신 `Authorization: Bearer <replyToken>` 또는 본문 `replyToken`도 됩니다. 대기 기록이 보이면 그 토큰과 상수 시간으로 비교하고, 대기 기록이 없는 이소레이트에서는 서명을 검사합니다. 이미 답변이 저장됐으면 토큰은 거절됩니다(1회). 본문 `{ id, speaker, speakerName, text, audioBase64?, audioMime?, replyToken? }`. 답변을 저장하면 대기 기록을 덮어써서 토큰을 지우고 `latest`도 갱신합니다. `REPLIES` Durable Object가 있으면 거기에 저장하고, 없으면 메모리와 Cache API에 저장합니다. |
| `GET /api/reply?id=<requestId>` | 대기 중 `{ ok: true, status: "pending" }`, 도착 후 `{ ok: true, status: "ready", reply }`. `replyToken`은 어느 응답에도 넣지 않습니다. `?latest=1`은 가장 최근 답변입니다. `REMOTE_PIN`이 있으면 `X-Remote-Pin`이 필요합니다. |
| `GET /api/tts?id=<requestId>` | 저장된 답변의 MP3. `audioBase64`가 있으면 그 바이트를, 없으면 한국어 TTS로 만든 `audio/mpeg`을 돌려줍니다. `?text=`는 800자까지입니다. `Cache-Control: no-store`. `REMOTE_PIN`이 있으면 `X-Remote-Pin`이 필요합니다. TTS는 키 없는 Google Translate 음성을 180자 단위로 받아 이어 붙입니다. |
| `OPTIONS /api/*` | CORS 사전 요청. `https://plutoparty1.github.io`만 허용(같은 출처 호스팅은 CORS 불필요) |

R1 화면은 음성 호출만 보여 줍니다. `briefing`/`check`는 예전 클라이언트용으로 Worker에 남아 있습니다. 그록 웹훅을 기다리는 시간은 12초이고, 답변 폴링은 약 90초 뒤 타임아웃됩니다.

## R1 WebView 안정성 규칙 (그대로 지켜 주세요)

- `touchstart` + `preventDefault()` 금지 (몇 초 뒤 앱이 꺼지는 원인). `click`/`pointer*`/키 이벤트만 사용
- `AbortSignal.timeout()` 금지. `AbortController` + `setTimeout` 사용
- `window.creationStorage`는 늦게 주입되므로 5×100ms 재시도 + IndexedDB 백업
- 데스크톱 미리보기 키: `↑/↓` 휠, `Esc` 사이드 버튼, `v` 누르고 있기 = 길게 누르기

## 개발

```bash
npm run build   # ChatGPT Sites용 dist/server/index.js
npm run check   # node --check
npm test        # Worker 단위 테스트 (node:test). 빌드와 임베드 화면도 검증
npm run dev     # 로컬 Worker + 정적 화면 (http://localhost:8792)
```

## 보안 메모

- 저장소에는 시크릿이 없습니다. Cloudflare는 `wrangler secret put`, ChatGPT Sites는 Site Settings의 `GROK_WEBHOOK_SECRET`으로만 등록하세요. `.openai/hosting.json`에는 `project_id`와 `r2` 바인딩 이름만 둡니다. 키가 노출됐다면 그록 봇에서 Webhook 키를 재발급한 뒤 시크릿을 다시 넣으세요.
- 요청마다 만드는 `replyToken`은 웹훅 본문과 서버 저장소에만 있습니다. R1 응답과 `GET /api/reply`에는 넣지 않으며, 답변을 저장하는 순간 폐기됩니다. 봇 쪽에 정적 시크릿을 복사하지 않아도 이 토큰으로 `POST /api/reply`를 호출할 수 있습니다. 토큰은 `GROK_WEBHOOK_SECRET`으로 서명한 값이라, 콜백이 다른 이소레이트에 떨어져도 메모리 맵 없이 검증됩니다.
- PIN 검증은 상수 시간 비교지만 별도 횟수 제한은 없으므로 PIN은 충분히 길게(6자리 이상) 설정하세요. 필요하면 Cloudflare 대시보드의 Rate limiting 규칙을 `/api/trigger`와 `/api/reply`에 추가하세요.
- 답변 본문과 오디오는 메모리와 Cache API에 약 10분만 남습니다. 시크릿은 저장하지 않습니다.
