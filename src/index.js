import { createRetroServer } from './server.js';

const server = createRetroServer();

await server.listen();
console.log(`RetroHorse backend is running on port ${server.address().port}`);
