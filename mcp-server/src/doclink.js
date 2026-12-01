/* Same encoding as dashboard-v2/print-link.mjs (kept separate because the Docker
   image only ships mcp-server/src). tests/print-link.test.mjs checks they agree. */
export const PRINT_PAGE = 'https://riwaa.me/dashboard-v2/print.html';

const b64url = bytes => Buffer.from(bytes).toString('base64url');
const pipe = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());

export async function encodeDoc(payload) {
  return '1.' + b64url(await pipe(new TextEncoder().encode(JSON.stringify(payload)), new CompressionStream('deflate-raw')));
}

export async function printLink(type, doc, { days = 30, today } = {}) {
  const base = today ? new Date(today + 'T00:00:00Z') : new Date();
  const exp = new Date(base.getTime() + days * 86400000).toISOString().slice(0, 10);
  return `${PRINT_PAGE}#${await encodeDoc({ type, doc, exp })}`;
}
