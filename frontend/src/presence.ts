// One connection for every WorkBench tab. The browser ends this worker, and with it
// the connection, when the last tab closes. The server then knows it can quit.
let source: EventSource | undefined;
(self as any).onconnect = () => {
  if (source && source.readyState !== EventSource.CLOSED) return;
  source = new EventSource("/api/presence");
  source.addEventListener("quit", () => source?.close());
};
