// 内蔵の練習曲 (すべて著作権の切れた曲)
const minuetR = ['D5q G4e A4e B4e C5e', 'D5q G4q G4q', 'E5q C5e D5e E5e F#5e', 'G5q G4q G4q', 'C5q D5e C5e B4e A4e', 'B4q C5e B4e A4e G4e'];

export const SONGS = [
  {
    id: 'ode', title: '歓喜の歌', composer: 'ベートーヴェン', level: '接続テスト・指ならし', key: 0, time: [4, 4], bpm: 96, beamHalf: true,
    right: ['E4q E4q F4q G4q', 'G4q F4q E4q D4q', 'C4q C4q D4q E4q', 'E4q. D4e D4h', 'E4q E4q F4q G4q', 'G4q F4q E4q D4q', 'C4q C4q D4q E4q', 'D4q. C4e C4h'],
    left: ['C3+E3+G3w', 'B2+D3+G3w', 'C3+E3+G3w', 'B2+D3+G3w', 'C3+E3+G3w', 'B2+D3+G3w', 'C3+E3+G3w', 'B2+D3+G3h C3+E3+G3h'],
  },
  {
    id: 'minuet', title: 'メヌエット ト長調', composer: 'ペツォールト', level: '両手・中級の入口', key: 1, time: [3, 4], bpm: 112,
    right: [...minuetR, 'F#4q G4e A4e B4e G4e', 'A4h.', ...minuetR, 'A4q B4e A4e G4e F#4e', 'G4h.'],
    left: ['G3+B3+D4h A3q', 'B3h.', 'C4h.', 'B3h.', 'A3h.', 'G3h.', 'D4q B3q G3q', 'D4q D3e C4e B3e A3e', 'B3h A3q', 'G3q B3q G3q', 'C4h.', 'B3q C4e B3e A3e G3e', 'A3h F#3q', 'G3h B3q', 'C4q D4q D3q', 'G3h G2q'],
  },
  {
    id: 'canon', title: 'カノン（左手分散和音の練習用）', composer: 'パッヘルベルの和音進行による', level: '左手の伴奏形・付点リズム', key: 2, time: [4, 4], bpm: 84, beamHalf: true,
    right: ['F#5h E5h', 'D5h C#5h', 'B4h A4h', 'B4h C#5h', 'F#5q. E5e E5q. D5e', 'D5q. C#5e C#5q. B4e', 'B4q. A4e A4q. D5e', 'B4q D5q C#5q E5q', 'D5w'],
    left: ['D3e A3e D4e A3e A2e E3e A3e E3e', 'B2e F#3e B3e F#3e F#2e C#3e F#3e C#3e', 'G2e D3e G3e D3e D3e A3e D4e A3e', 'G2e D3e G3e D3e A2e E3e A3e E3e', 'D3e A3e D4e A3e A2e E3e A3e E3e', 'B2e F#3e B3e F#3e F#2e C#3e F#3e C#3e', 'G2e D3e G3e D3e D3e A3e D4e A3e', 'G2e D3e G3e D3e A2e E3e A3e E3e', 'D3+A3w'],
  },
  {
    id: 'elise', title: 'エリーゼのために（冒頭）', composer: 'ベートーヴェン', level: '左右の受け渡し', key: 0, time: [3, 8], bpm: 60, pickup: true,
    right: ['E5s D#5s', 'E5s D#5s E5s B4s D5s C5s', 'A4e rs C4s E4s A4s', 'B4e rs E4s G#4s B4s', 'C5e rs E4s E5s D#5s', 'E5s D#5s E5s B4s D5s C5s', 'A4e rs C4s E4s A4s', 'B4e rs E4s C5s B4s', 'A4q'],
    left: ['re', 'rq.', 'A2s E3s A3s rs re', 'E2s E3s G#3s rs re', 'A2s E3s A3s rs re', 'rq.', 'A2s E3s A3s rs re', 'E2s E3s G#3s rs re', 'A2s E3s A3s rs'],
  },
];
