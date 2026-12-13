import { sveltekit } from '@sveltejs/kit/vite';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

// Allowlist nonsecret deployment settings for hosts that separate build and SSR environments.
const collaborationBootstrap = Object.fromEntries(
	[
		'COLLABORATION_HOSTED_ENABLED',
		'COLLABORATION_APP_ORIGIN',
		'COLLABORATION_CONTROL_URL',
		'COLLABORATION_WEBSOCKET_URL',
		'COLLABORATION_HOSTED_SECRET_ID'
	].map((name) => [name, process.env[name]])
);

export default defineConfig({
	plugins: [sveltekit(), tailwindcss()],
	define: { __WCF_COLLABORATION_BOOTSTRAP__: JSON.stringify(collaborationBootstrap) },
	optimizeDeps: {
		exclude: ['lightningcss', '@tailwindcss/oxide']
	}
});
