#!/usr/bin/env node
// Usage: node scripts/make-qr.mjs <deployed-worker-url>
// Writes docs/install-creation.json (QR payload, no secrets) and prints QR commands.
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const input = process.argv[2];

if (!input) {
  console.error('사용법: node scripts/make-qr.mjs <배포된 Worker 주소>\n예: node scripts/make-qr.mjs https://r1-grok-remote.내서브도메인.workers.dev');
  process.exit(1);
}

let url;
try { url = new URL(input); } catch { console.error(`올바른 URL이 아닙니다: ${input}`); process.exit(1); }
if (url.protocol !== 'https:') { console.error('R1 Creation은 HTTPS 주소만 사용할 수 있습니다.'); process.exit(1); }
if (url.username || url.password) { console.error('URL에 계정 정보를 넣지 마세요.'); process.exit(1); }

const now = new Date();
const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
url.search = '';
url.hash = '';
if (!url.pathname.endsWith('/')) url.pathname += '/';
url.searchParams.set('v', stamp);

const payload = {
  title: 'Grok Bot',
  url: url.toString(),
  description: '팀장 강록 음성 호출: 사이드 버튼으로 말하고 답변을 화면과 소리로 받습니다',
  iconUrl: '',
  themeColor: '#FE5000',
};

const file = resolve(root, 'docs/install-creation.json');
mkdirSync(dirname(file), { recursive: true });
writeFileSync(file, JSON.stringify(payload, null, 2) + '\n');

const compact = JSON.stringify(payload);
console.log(`저장: ${file}\n`);
console.log(JSON.stringify(payload, null, 2));
console.log('\n--- QR 만들기 (아래 중 하나) ---');
console.log('1) macOS/Linux (bash):');
console.log(`   npx --yes qrcode -o docs/install-qr.png '${compact}'`);
console.log('2) Windows (PowerShell):');
console.log('   npx --yes qrcode -o docs/install-qr.png (Get-Content docs/install-creation.json -Raw)');
console.log('3) 브라우저: rabbit 공식 QR 생성기(creations-sdk/qr/final/index_fixed.html)를 열어 위 JSON 값을 붙여 넣기');
console.log('\n생성한 QR을 PC 화면에 띄우고 R1의 Creations > QR로 추가에서 스캔하세요.');
console.log('앱을 수정해 다시 배포했다면 이 스크립트를 다시 실행해 ?v= 값을 바꾼 새 QR로 다시 스캔하세요.');
