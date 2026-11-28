// Username -> skin. playerdb.co answers browsers; the picture itself comes from Mojang's texture server.

const NAME = /^[A-Za-z0-9_]{1,16}$/;
const TEXTURE = /^https?:\/\/textures\.minecraft\.net\/texture\/[0-9a-f]{20,80}$/;

/** { url, slim, name } from a playerdb answer. Throws an Error with a message for the player. */
export function readAnswer(answer) {
  const player = answer?.data?.player;
  if (!player) throw new Error('No Minecraft Java player has that name.');
  let skin;
  try { skin = JSON.parse(atob(player.properties.find(p => p.name === 'textures').value)).textures.SKIN; } catch { /* no skin set */ }
  // only ever fetch from Mojang, whatever the service says
  if (!TEXTURE.test(skin?.url ?? '')) throw new Error('That player has no custom skin to load.');
  return { url: skin.url.replace(/^http:/, 'https:'), slim: skin.metadata?.model === 'slim', name: String(player.username) };
}

export async function fetchSkin(input) {
  const name = input.trim();
  if (!NAME.test(name)) throw new Error('Usernames are up to 16 letters, numbers or underscores.');
  const options = { signal: AbortSignal.timeout(12000), referrerPolicy: 'no-referrer' };
  let response, picture;
  try {
    response = await fetch(`https://playerdb.co/api/player/minecraft/${name}`, options);
    if (response.status === 429) throw new Error('busy');
    const found = readAnswer(await response.json().catch(() => null));
    picture = await fetch(found.url, options);
    if (!picture.ok) throw new Error('busy');
    return { ...found, blob: new Blob([await picture.arrayBuffer()], { type: 'image/png' }) };
  } catch (e) {
    if (e.message.startsWith('No Minecraft') || e.message.startsWith('That player')) throw e;
    throw new Error('The skin lookup did not answer. Try again in a moment, or upload the PNG.');
  }
}
