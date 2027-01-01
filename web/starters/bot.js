// A Thistledown bot in JavaScript, for Node 18 or newer. Nothing to install.
const ADDR = 'ADDRESS';
const KEY = 'KEY_HERE';

const call = async (path, body) => {
  const r = await fetch(ADDR + path, { method: body ? 'POST' : 'GET', headers: { Authorization: 'Bearer ' + KEY }, body: body && JSON.stringify(body) });
  if (!r.ok) throw new Error((await r.json()).error);
  return r;
};
const reply = (m, text) => call('/send', { channel: m.channel_id, text, reply_to: m.id });

async function heard(m) {
  if (m.type === 'ready') await call('/commands', { hello: 'Say hello', shout: 'Say it louder' });
  else if (m.type === 'command' && m.command === 'hello') await reply(m, `Hello, ${m.from}!`);
  else if (m.type === 'command' && m.command === 'shout') await reply(m, m.args.toUpperCase() || 'WHAT?');
  else if (m.type === 'message' && m.mention) await call('/react', { message: m.id, emoji: '👋' });
}

(async () => {
  const events = await call('/events'), text = new TextDecoder();
  let rest = '';
  console.log('Listening. Ctrl and C stops it.');
  for await (const part of events.body) {
    const lines = (rest + text.decode(part, { stream: true })).split('\n');
    rest = lines.pop();
    for (const l of lines) if (l.trim()) heard(JSON.parse(l)).catch(e => console.log('Thistledown said no:', e.message)); // an empty line only means it's still there
  }
})().catch(e => { console.log(e.message); process.exitCode = 1; });
