export const FESTIVE_TRACK_MODE = 'daily'; // 'daily' or 'activation'
export const FESTIVE_TRACKS = [
  { id: 'festive-original', src: '../../media/festive-new-year-160k.mp3', title: 'Fortnite — Новый год' },
  { id: 'perry-como', src: '../../media/festive-perry-como-96k.mp3', title: "Perry Como — It's Beginning to Look Like Christmas" },
  { id: 'let-it-snow', src: '../../media/festive-let-it-snow-96k.mp3', title: 'Frank Sinatra — Let It Snow! Let It Snow! Let It Snow!' },
  { id: 'rockin-around', src: '../../media/festive-rockin-around-96k.mp3', title: "Brenda Lee — Rockin’ Around the Christmas Tree" },
  { id: 'jingle-bells', src: '../../media/festive-jingle-bells-96k.mp3', title: 'Frank Sinatra — Jingle Bells' },
  { id: 'mariah-carey', src: '../../media/festive-mariah-carey-96k.mp3', title: 'Mariah Carey — All I Want for Christmas Is You' },
];
export function chooseFestiveTrack(now = Date.now(), activation = 0, mode = FESTIVE_TRACK_MODE, tracks = FESTIVE_TRACKS) {
  if (!tracks.length) return null;
  const moscowDay = Math.floor((Number(now) + 3 * 3600000) / 86400000);
  const index = mode === 'activation' ? Math.max(0, Math.floor(activation)) : moscowDay;
  return tracks[((index % tracks.length) + tracks.length) % tracks.length];
}
