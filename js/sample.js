// Makes a fictional WhatsApp export (Android format) so people can try the app
// without their own chat. Seeded, so it reads the same every time.

const LINES = {
  Meera: [
    'good morning ☀️', 'did you eat?', 'omg you will not believe what happened at work', 'call me when free',
    'okay wait', 'that is so cute 🥰', 'are you coming tonight?', 'I miss you', 'was in a meeting',
    'send me the photo pls', 'lol no', 'what time is the movie?', 'chai later?', 'I made pasta again 😂',
    'you never reply on time', 'thank you so much!', 'love you ❤️', 'traffic is insane today', 'reached home',
    'can we go to the beach this weekend?', 'mom says hi', 'did you see the match?', 'ugh mondays',
    'I found the cafe we talked about ☕', 'okay goodnight', 'wake up!!', 'haha you are so dramatic',
    'let me check and tell you', 'that playlist is so good', 'remind me to buy milk',
  ],
  Kabir: [
    'gm', 'yes', 'haha', 'lol', 'hahaha 😂', 'lmaooo', 'sorry sorry', 'my bad', 'thanks yaar', 'just woke up', 'in office', 'ok', 'sure', 'will call in 10',
    'that is hilarious 😂', 'sorry was driving', 'what happened?', 'send', 'I am hungry', 'pasta again? 😂',
    'cricket tonight', 'love you too ❤️', 'thanks!', 'coming at 8', 'can not sleep', 'still awake?',
    'watching a documentary about octopuses 🐙', 'deadline tomorrow', 'yes beach plan done', 'hmm',
    'good night', 'on my way', 'lmao', 'you are right', 'chai sounds perfect', 'ok boss',
  ],
};

function rng(seed) {
  return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
}

export function makeSample(now = new Date()) {
  const r = rng(42);
  const pick = a => a[Math.floor(r() * a.length)];
  const out = [];
  const pad = x => String(x).padStart(2, '0');
  const stamp = d => {
    let h = d.getHours(); const ap = h >= 12 ? 'pm' : 'am'; h = h % 12 || 12;
    return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${String(d.getFullYear()).slice(2)}, ${h}:${pad(d.getMinutes())} ${ap}`;
  };
  const push = (d, who, text) => out.push(`${stamp(d)} - ${who}: ${text}`);

  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const start = new Date(end); start.setMonth(start.getMonth() - 14);
  const quietFrom = new Date(start); quietFrom.setMonth(quietFrom.getMonth() + 5);
  const quietTo = new Date(quietFrom.getTime() + 11 * 86400e3);

  out.push(`${stamp(start)} - Messages and calls are end-to-end encrypted. No one outside of this chat, not even WhatsApp, can read or listen to them.`);

  for (let day = new Date(start); day < end; day.setDate(day.getDate() + 1)) {
    if (day >= quietFrom && day < quietTo) continue; // the big fight 🙃
    if (r() < 0.12) continue;
    const sessions = 1 + Math.floor(r() * 3);
    const hours = [8, 13, 18, 21, 23].sort(() => r() - 0.5).slice(0, sessions).sort((a, b) => a - b);
    for (const h of hours) {
      const t = new Date(day); t.setHours(h, Math.floor(r() * 60));
      let who = r() < 0.66 ? 'Meera' : 'Kabir';
      const len = 3 + Math.floor(r() * 18);
      for (let i = 0; i < len; i++) {
        const x = r();
        if (x < 0.04) {
          const y = r();
          push(t, who, who === 'Kabir' && y < 0.45 ? 'PTT-' + stamp(t).slice(0, 8).replace(/\D/g, '') + '-WA0001.opus (file attached)'
            : y < 0.7 ? 'IMG-' + stamp(t).slice(0, 8).replace(/\D/g, '') + '-WA0002.jpg (file attached)'
            : y < 0.8 && who === 'Meera' ? 'View once photo omitted'
            : y < 0.9 ? 'STK-' + stamp(t).slice(0, 8).replace(/\D/g, '') + '-WA0003.webp (file attached)'
            : '<Media omitted>');
        }
        else if (x < 0.05) push(t, who, 'This message was deleted');
        else if (x < 0.06 && who === 'Meera') push(t, who, 'look https://maps.example.com/cafe');
        else push(t, who, pick(LINES[who]) + (who === 'Meera' && r() < 0.08 ? ' ' + pick(LINES.Meera) : ''));
        const same = r() < (who === 'Meera' ? 0.35 : 0.2);
        const next = same ? who : who === 'Meera' ? 'Kabir' : 'Meera';
        const wait = next === 'Kabir' ? 2 + r() * 22 : 0.5 + r() * 4;
        t.setTime(t.getTime() + wait * 60e3 + (same && r() < 0.1 ? 40 * 60e3 : 0));
        who = next;
      }
      // Now and then a call at the end of a session
      if (r() < 0.05) {
        t.setTime(t.getTime() + 60e3);
        const missed = r() < 0.3;
        push(t, r() < 0.6 ? 'Kabir' : 'Meera', missed ? 'Missed voice call' : `${r() < 0.25 ? 'Video' : 'Voice'} call, ${3 + Math.floor(r() * 40)} min`);
      }
      // Kabir stays up late
      if (h === 23 && r() < 0.5) {
        t.setHours(t.getHours() + 1 + Math.floor(r() * 2));
        push(t, 'Kabir', pick(['still awake?', 'can not sleep', 'watching a documentary about octopuses 🐙']));
        t.setTime(t.getTime() + 3 * 60e3);
        push(t, 'Meera', pick(['go to sleep 😂', 'haha goodnight', 'sleep!!']));
      }
    }
  }
  return out.join('\n');
}
