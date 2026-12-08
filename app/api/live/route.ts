import { liveCount, onChange } from '@/lib/db';

// Server-sent events: one long-lived response per open tab. The browser's EventSource reconnects by itself.
// The stream carries no data, only "something changed"; each page then re-reads what its own login or link may see.
const MAX = 2000; // open tabs across everyone; past this a new tab simply goes without live refresh

export async function GET(req: Request) {
  if (liveCount() >= MAX) return new Response('Busy', { status: 503 });
  const enc = new TextEncoder();
  let off = () => {}, beat: ReturnType<typeof setInterval> | undefined;
  const stream = new ReadableStream({
    start(c) {
      const send = (s: string) => { try { c.enqueue(enc.encode(s)); } catch { close(); } };
      const close = () => { off(); clearInterval(beat); try { c.close(); } catch {} };
      send('retry: 3000\n\n');
      off = onChange(() => send('data: changed\n\n'));
      beat = setInterval(() => send(': keep-alive\n\n'), 25000); // proxies drop idle connections
      req.signal.addEventListener('abort', close);
    },
    cancel() { off(); clearInterval(beat); },
  });
  return new Response(stream, { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache, no-transform', 'x-accel-buffering': 'no' } });
}
