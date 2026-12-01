/* Printable document links: the whole document input travels in the URL fragment
   (#1.<base64url(deflate-raw(JSON))>) of /dashboard-v2/print.html. Fragments are never
   sent to a server, so nothing is stored or logged, and the page needs no ledger access.
   Keep in sync with mcp-server/src/doclink.js (tests/print-link.test.mjs checks both). */
const b64url = bytes => { let s = ''; for (const b of bytes) s += String.fromCharCode(b); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const unb64url = str => { const s = atob(str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4)); return Uint8Array.from(s, c => c.charCodeAt(0)); };
const pipe = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());

export async function encodeDoc(payload) {
  return '1.' + b64url(await pipe(new TextEncoder().encode(JSON.stringify(payload)), new CompressionStream('deflate-raw')));
}

export async function decodeDoc(fragment) {
  const raw = String(fragment || '').replace(/^#/, '');
  if (!raw.startsWith('1.')) throw Error('رابط المستند غير صالح');
  return JSON.parse(new TextDecoder().decode(await pipe(unb64url(raw.slice(2)), new DecompressionStream('deflate-raw'))));
}
