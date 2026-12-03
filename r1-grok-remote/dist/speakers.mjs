// Grok mark for the 240×282 rabbit r1 screen.
// The 2025 emblem is a crescent orbit broken by a diagonal slash.
// One flat white mark on a dark tile. Speaker name and badge still say who is talking.

export const GROK_MARK_PATH = 'M33.79,30.08 C48.66,15.2 70.57,11.45 88.86,18.99 C92.91,20.5 96.44,22.64 99.19,24.63 L83.91,31.69 C69.69,25.72 53.39,29.78 43.45,39.74 C30.01,53.2 27.29,76.53 43.05,91.6 L43.03,91.6 L0,130.08 C2.73,126.32 6.11,122.76 9.49,119.21 C9.9665,118.709 10.442825,118.2082 10.91708,117.707078 L11.4850711,117.105542 C20.269773,107.77831 28.0761,98.2672 22.71,85.21 C14.99,66.42 19.49,44.4 33.79,30.08 Z M135.52,0 C135.18,0.47 134.84,0.94 134.51,1.4 C120.34,20.93 113.43,30.48 118.98,54.38 L118.95,54.35 C122.78,70.62 118.69,88.66 105.47,101.89 C88.81,118.58 62.14,122.3 40.18,107.27 L55.49,100.17 C69.51,105.68 84.84,103.26 95.86,92.23 C106.88,81.19 109.36,65.12 103.82,51.75 C102.77,49.21 99.61,48.58 97.4,50.21 L52.35,83.51 L116.88,18.6 L116.88,18.66 Z';

export function grokMarkSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64" aria-hidden="true" shape-rendering="geometricPrecision"><rect width="64" height="64" rx="16" fill="#101012"/><path fill="#f5f5f6" transform="translate(8 9.05) scale(0.3504) translate(0.6 0.08)" d="${GROK_MARK_PATH}"/></svg>`;
}

const AVATAR = grokMarkSvg();

export const SPEAKERS = {
  leader: { name: '팀장 강록', color: '#3ec7e8', badge: '리더', svg: AVATAR },
  dev: { name: '개발자 강록', color: '#3ddc97', badge: '코드', svg: AVATAR },
  secretary: { name: '비서 강록', color: '#7d8cff', badge: '일정', svg: AVATAR },
  video: { name: '영상전문가 강록', color: '#b07bff', badge: '영상', svg: AVATAR },
  musician: { name: '뮤지션 강록', color: '#e2b657', badge: '음악', svg: AVATAR },
  jupjup: { name: '줍줍 강록', color: '#d6de4a', badge: '찾기', svg: AVATAR },
  shopping: { name: '쇼핑 강록', color: '#ff8a3d', badge: '쇼핑', svg: AVATAR },
  team: { name: '팀장 강록', color: '#FE5000', badge: '팀', svg: AVATAR },
};

export const SPEAKER_KEYS = Object.keys(SPEAKERS);

function compact(value) {
  return String(value).trim().toLowerCase().replace(/\s+/g, '');
}

export function resolveSpeaker(speaker, speakerName) {
  const blobs = [speaker, speakerName].filter(value => typeof value === 'string' && value.trim()).map(compact);
  if (!blobs.length) return 'team';
  const entries = Object.entries(SPEAKERS);
  for (const blob of blobs) {
    for (const [key, spec] of entries) {
      if (key !== 'team' && (blob === key || blob === compact(spec.name))) return key;
    }
  }
  for (const blob of blobs) {
    for (const [key, spec] of entries) {
      const name = compact(spec.name);
      if (key !== 'team' && name.length >= 4 && blob.includes(name)) return key;
    }
  }
  return 'team';
}

export function avatarSvg(key) {
  return (SPEAKERS[key] || SPEAKERS.team).svg;
}
