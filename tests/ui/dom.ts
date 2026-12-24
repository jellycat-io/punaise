// A browser-like global environment (happy-dom) for component tests, preloaded first by
// `bun run test:ui`: Bun links CommonJS dependencies before a module's body runs, so it can't be imported.
import { GlobalRegistrator } from '@happy-dom/global-registrator';

GlobalRegistrator.register({ url: 'http://127.0.0.1:5199/', width: 1280, height: 800 });
