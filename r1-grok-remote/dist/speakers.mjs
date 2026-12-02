// Inline character avatars for the 240×282 rabbit r1 screen.
// Keys and Korean names both resolve to the same speaker.

const ear = (skin, inner) => `
  <ellipse cx="22" cy="15" rx="6.2" ry="11" fill="${skin}"/>
  <ellipse cx="42" cy="15" rx="6.2" ry="11" fill="${skin}"/>
  <ellipse cx="22" cy="16" rx="3" ry="7" fill="${inner}"/>
  <ellipse cx="42" cy="16" rx="3" ry="7" fill="${inner}"/>`;

const eyes = (color = '#1b1b1f') => `
  <circle cx="26" cy="35" r="2.15" fill="${color}"/>
  <circle cx="38" cy="35" r="2.15" fill="${color}"/>
  <path d="M28.6 41.2c1.5 1.5 5.3 1.5 6.8 0" fill="none" stroke="${color}" stroke-width="1.6" stroke-linecap="round"/>`;

function frame(bg, body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64" aria-hidden="true"><rect width="64" height="64" rx="18" fill="${bg}"/>${body}</svg>`;
}

export const SPEAKERS = {
  leader: {
    name: '팀장 강록',
    color: '#3ec7e8',
    badge: '리더',
    svg: frame('#08343d', `
      ${ear('#7fe7ff', '#e7fbff')}
      <circle cx="32" cy="37" r="16" fill="#7fe7ff"/>
      ${eyes('#08343d')}
      <circle cx="50" cy="14" r="6" fill="#fff3a8"/>
      <path d="M50 10.4l1 2.1 2.3.3-1.7 1.6.4 2.3L50 15.6l-2 1.1.4-2.3-1.7-1.6 2.3-.3z" fill="#d89a12"/>
      <rect x="40" y="44" width="16" height="12" rx="2" fill="#e8fbff" stroke="#08343d" stroke-width="1.2"/>
      <rect x="42" y="46.5" width="12" height="5" rx="1" fill="#3ec7e8"/>
    `),
  },
  dev: {
    name: '개발자 강록',
    color: '#3ddc97',
    badge: '코드',
    svg: frame('#0e2c22', `
      ${ear('#9cf6c8', '#e7fff4')}
      <circle cx="32" cy="37" r="16" fill="#9cf6c8"/>
      ${eyes('#12382c')}
      <circle cx="26" cy="35" r="5.2" fill="none" stroke="#12382c" stroke-width="1.6"/>
      <circle cx="38" cy="35" r="5.2" fill="none" stroke="#12382c" stroke-width="1.6"/>
      <path d="M31.2 35h1.6" stroke="#12382c" stroke-width="1.4"/>
      <text x="44" y="58" fill="#d9ffe9" font-size="10" font-family="ui-monospace,monospace">&lt;/&gt;</text>
    `),
  },
  secretary: {
    name: '비서 강록',
    color: '#7d8cff',
    badge: '일정',
    svg: frame('#171c3d', `
      ${ear('#c5ccff', '#eef0ff')}
      <circle cx="32" cy="37" r="16" fill="#c5ccff"/>
      ${eyes('#1a2048')}
      <path d="M18 34c1-9 27-9 28 0" fill="none" stroke="#eef1ff" stroke-width="2.4" stroke-linecap="round"/>
      <rect x="15" y="32" width="6" height="9" rx="2" fill="#eef1ff"/>
      <rect x="43" y="32" width="6" height="9" rx="2" fill="#eef1ff"/>
      <rect x="44" y="46" width="14" height="13" rx="2" fill="#eef1ff" stroke="#1a2048" stroke-width="1"/>
      <path d="M47 50h8M47 53h8M47 56h5" stroke="#6d7cff" stroke-width="1.2" stroke-linecap="round"/>
    `),
  },
  video: {
    name: '영상전문가 강록',
    color: '#b07bff',
    badge: '영상',
    svg: frame('#241338', `
      ${ear('#d7b8ff', '#f3e9ff')}
      <circle cx="32" cy="37" r="16" fill="#d7b8ff"/>
      ${eyes('#2a1844')}
      <path d="M8 12c7 1 12 5 14 11-5 1-9-2-13-6-1 5-1 8 2 11-4-6-7-8-3-16z" fill="#efe6ff" opacity=".85"/>
      <g transform="translate(38 44)">
        <path d="M1 5h20L18 0H4z" fill="#b07bff"/>
        <path d="M4 5l3-5M10 5l3-5M16 5l3-5" stroke="#1a1028" stroke-width="1"/>
        <rect y="5" width="22" height="10" rx="1.4" fill="#f4ecff" stroke="#1a1028" stroke-width="1"/>
      </g>
    `),
  },
  musician: {
    name: '뮤지션 강록',
    color: '#e2b657',
    badge: '음악',
    svg: frame('#14110c', `
      <path d="M14 40c0-14 7-22 18-22s18 8 18 22-7 16-18 16-18-4-18-16z" fill="#3a3120"/>
      <ellipse cx="24" cy="16" rx="5" ry="9" fill="#3a3120"/>
      <ellipse cx="40" cy="16" rx="5" ry="9" fill="#3a3120"/>
      <ellipse cx="24" cy="17" rx="2.4" ry="5.5" fill="#e2b657"/>
      <ellipse cx="40" cy="17" rx="2.4" ry="5.5" fill="#e2b657"/>
      <circle cx="26" cy="38" r="2" fill="#f6e7c1"/>
      <circle cx="38" cy="38" r="2" fill="#f6e7c1"/>
      <path d="M28.5 44c1.4 1.4 5.2 1.4 6.6 0" fill="none" stroke="#f6e7c1" stroke-width="1.5" stroke-linecap="round"/>
      <path d="M16 34c2-12 30-12 32 0" fill="none" stroke="#e2b657" stroke-width="3" stroke-linecap="round"/>
      <rect x="13" y="31" width="7" height="11" rx="3" fill="#e2b657"/>
      <rect x="44" y="31" width="7" height="11" rx="3" fill="#e2b657"/>
    `),
  },
  jupjup: {
    name: '줍줍 강록',
    color: '#d6de4a',
    badge: '찾기',
    svg: frame('#2a2c30', `
      ${ear('#d5d8df', '#f4f5f7')}
      <circle cx="30" cy="38" r="15" fill="#d5d8df"/>
      ${eyes('#2a2c30')}
      <g transform="translate(50 14)">
        <circle cx="0" cy="-5" r="3.1" fill="#e6ef6a"/>
        <circle cx="5" cy="0" r="3.1" fill="#e6ef6a"/>
        <circle cx="0" cy="5" r="3.1" fill="#e6ef6a"/>
        <circle cx="-5" cy="0" r="3.1" fill="#e6ef6a"/>
        <circle r="2.1" fill="#fff8d4"/>
      </g>
      <circle cx="46" cy="50" r="6" fill="none" stroke="#f4f7b0" stroke-width="2"/>
      <path d="M50.4 54.4l4.2 4.2" stroke="#f4f7b0" stroke-width="2" stroke-linecap="round"/>
    `),
  },
  shopping: {
    name: '쇼핑 강록',
    color: '#ff8a3d',
    badge: '쇼핑',
    svg: frame('#3a2014', `
      ${ear('#ffc09a', '#ffe6d6')}
      <circle cx="30" cy="38" r="15" fill="#ffc09a"/>
      ${eyes('#3a2014')}
      <path d="M12 14.2l1.1 2.3 2.5.3-1.8 1.7.4 2.5-2.2-1.2-2.2 1.2.4-2.5-1.8-1.7 2.5-.3z" fill="#ffe08a"/>
      <path d="M43 36h16l-2.2 16H45.2z" fill="#fff1e6" stroke="#ff8a3d" stroke-width="1.4"/>
      <path d="M47 36c0-5 8-5 8 0" fill="none" stroke="#ff8a3d" stroke-width="1.8" stroke-linecap="round"/>
      <circle cx="48" cy="44" r="1.1" fill="#ff8a3d"/>
      <circle cx="54" cy="44" r="1.1" fill="#ff8a3d"/>
    `),
  },
  team: {
    name: '팀강록',
    color: '#FE5000',
    badge: '팀',
    svg: frame('#2a1008', `
      ${ear('#FE5000', '#ffd0b8')}
      <circle cx="32" cy="37" r="16" fill="#FE5000"/>
      <circle cx="32" cy="42" r="8" fill="#ffd0b8"/>
      ${eyes('#2a1008')}
      <circle cx="50" cy="16" r="7" fill="#FE5000"/>
      <path d="M50 12.2l1.2 2.4 2.6.4-1.9 1.8.5 2.6-2.4-1.3-2.4 1.3.5-2.6-1.9-1.8 2.6-.4z" fill="#fff4ea"/>
    `),
  },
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
