import { createRetroServer } from './server.js';

const server = createRetroServer();

await server.listen();
console.log(`RetroBot backend is running on port ${server.address().port}`);
