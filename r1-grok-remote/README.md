# R1 Grok Remote — 그록 봇 호출 리모컨

rabbit r1의 **Creation**으로 그록 봇의 Webhook 루틴을 깨우는 원터치 리모컨입니다. 240×282 화면에 맞췄고, 순정 rabbitOS 그대로 사용합니다.

| 동작 | 입력 | 그록 봇에 보내는 내용 |
|---|---|---|
| 🎤 자유 음성 지시 | 사이드 버튼 **길게 누르기**(말하고 놓기) 또는 카드 선택 후 버튼/탭 | 인식된 문장 (`action: "voice"`) |
| 📅 오늘 일정·메일 브리핑 | 카드 선택 후 `sideClick` 또는 탭 | `오늘 일정과 중요 이메일 브리핑해줘` |
| 🏠 새 매물·이벤트 체크 | 카드 선택 후 `sideClick` 또는 탭 | `경기 광주 새 매물·경매와 오늘 참여 가능한 이벤트 체크해줘` |

- 휠(`scrollUp`/`scrollDown`)로 카드를 고르고, 사이드 버튼 한 번(`sideClick`)이나 카드를 탭해서 실행합니다.
- 하단 상태 바에 `전송 중…` → `전송 완료 ✓ 그록 봇 채팅 확인` 또는 오류 이유가 표시됩니다. 결과는 R1이 아니라 **그록 봇 채팅**으로 옵니다.
- 헤더의 **핑** 버튼은 Worker·PIN·시크릿 설정만 확인하며 그록 봇을 호출하지 않습니다. **⚙** 버튼은 PIN 입력용입니다.
- 음성 인식은 R1 기본 음성 브리지(`CreationVoiceHandler`)를 쓰고, 없으면(데스크톱 미리보기 등) 글자 입력창으로 자동 전환됩니다.

## 왜 Cloudflare Worker가 필요한가요?

그록 봇 Webhook은 CORS 사전 요청(OPTIONS)에 `Access-Control-Allow-Origin`을 돌려주지 않아서 R1 WebView나 GitHub Pages에서 `fetch()`로 직접 호출할 수 없습니다. 그래서 이 Worker가 화면(`dist/`)을 제공하고 `/api/trigger`를 서버에서 대신 호출합니다. **Webhook 시크릿은 Cloudflare 시크릿에만 있고 저장소·QR·R1 기기에는 들어가지 않습니다.**

```
R1 Creation (dist/) ──same-origin──▶ Worker /api/trigger ──Bearer 시크릿──▶ 그록 봇 Webhook
```

## 설치 (3단계)

사전 준비: Node.js 20 이상, 무료 Cloudflare 계정. 이 폴더(`r1-grok-remote`)에서 진행합니다.

### 1. 시크릿 등록

```bash
npm install                      # 또는 npx만 써도 됩니다
npx wrangler login               # 처음 한 번
npx wrangler secret put GROK_WEBHOOK_SECRET   # 그록 봇 Webhook의 API 키를 붙여 넣기
npx wrangler secret put REMOTE_PIN            # (선택) 리모컨 PIN. 설정하면 앱에서 ⚙로 입력해야 동작
```

> 시크릿은 프롬프트에 입력할 때만 쓰고, 파일·커밋·채팅에 붙여 넣지 마세요. `wrangler.jsonc`에는 공개 Webhook 주소(`GROK_WEBHOOK_URL`)만 있고 키는 없습니다.
> 로컬 시험은 `.dev.vars`(git 제외)에 `GROK_WEBHOOK_SECRET=...`을 넣고 `npm run dev`를 실행하세요.

### 2. 배포

```bash
npx wrangler deploy
```

출력되는 `https://r1-grok-remote.<내서브도메인>.workers.dev` 주소를 복사합니다. 브라우저에서 `<주소>/api/health`를 열어 `{"ok":true,"pinRequired":...,"webhookConfigured":true}`가 보이면 정상입니다.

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
  "description": "그록 봇 호출 리모컨: 음성 지시, 일정·메일 브리핑, 매물·이벤트 체크",
  "iconUrl": "",
  "themeColor": "#FE5000"
}
```

## PIN (선택)

`REMOTE_PIN`을 설정하면 Worker가 `X-Remote-Pin` 헤더가 맞는 요청만 허용합니다(없거나 틀리면 401). R1 앱에서 ⚙ → PIN 입력 → 저장하면 `creationStorage.secure`(Base64)와 IndexedDB(`r1_grok_remote` / `config`)에 보관됩니다. PIN을 설정하지 않으면 주소를 아는 누구나 호출할 수 있으니 **PIN 설정을 권장**합니다.

## API

| 경로 | 설명 |
|---|---|
| `GET /api/health` | `{ ok, pinRequired, webhookConfigured }` (PIN 없이 조회 가능, 시크릿 값은 노출 안 함) |
| `POST /api/trigger` | 본문 `{ action: "voice"\|"briefing"\|"check"\|"ping", text }` → 그록 Webhook으로 `{ action, text, source: "rabbit-r1", sentAt }` 전달. 성공 `{ ok: true, status, action }`, 실패 `{ ok: false, error }` |
| `OPTIONS /api/*` | CORS 사전 요청. `https://plutoparty1.github.io`만 허용(같은 출처 호스팅은 CORS 불필요) |

그록 쪽 응답을 기다리는 제한 시간은 12초(`AbortController`)입니다.

## R1 WebView 안정성 규칙 (그대로 지켜 주세요)

- `touchstart` + `preventDefault()` 금지 (몇 초 뒤 앱이 꺼지는 원인). `click`/`pointer*`/키 이벤트만 사용
- `AbortSignal.timeout()` 금지. `AbortController` + `setTimeout` 사용
- `window.creationStorage`는 늦게 주입되므로 5×100ms 재시도 + IndexedDB 백업
- 데스크톱 미리보기 키: `↑/↓` 휠, `Esc` 사이드 버튼, `v` 누르고 있기 = 길게 누르기

## 개발

```bash
npm run check   # node --check
npm test        # Worker 단위 테스트 (node:test)
npm run dev     # 로컬 Worker + 정적 화면 (http://localhost:8792)
```

## 보안 메모

- 저장소에는 시크릿이 없습니다. 키는 `wrangler secret put`으로만 등록하세요. 키가 노출됐다면 그록 봇에서 Webhook 키를 재발급한 뒤 다시 `secret put` 하세요.
- PIN 검증은 상수 시간 비교지만 별도 횟수 제한은 없으므로 PIN은 충분히 길게(6자리 이상) 설정하세요. 필요하면 Cloudflare 대시보드의 Rate limiting 규칙을 `/api/trigger`에 추가하세요.
