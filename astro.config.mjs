// @ts-check
import { defineConfig } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';

// Every page is built ahead of time. Only /cal/events.json runs on the server.
// https://astro.build/config
export default defineConfig({
	adapter: cloudflare({ imageService: 'compile', prerenderEnvironment: 'node' }),
	session: false,
});
