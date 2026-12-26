import { search, type Request } from "./search";
self.onmessage = (event: MessageEvent<Request>) =>
  self.postMessage(search(event.data));
