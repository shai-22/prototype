// @ts-check
import { defineConfig } from 'astro/config';

// https://astro.build/config
export default defineConfig({
	site: 'https://shai-22.github.io',
	base: '/prototype/poultry-supply',
	// The prototype is shown to store owners and partners — keep the Astro dev toolbar out of the demo UI.
	devToolbar: { enabled: false },
});
