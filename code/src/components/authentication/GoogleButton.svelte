<script lang="ts">
	import { goto } from '$app/navigation';
	import { PUBLIC_GOOGLE_CLIENT_ID, PUBLIC_DOMAIN } from '$env/static/public';

	let { action, loading = $bindable() } = $props();
	let popup: Window | null = null;
	let error = $state('');

	/**
	 * Handles Google OAuth authentication flow
	 * Initiates login process with Google identity provider
	 *
	 * @function loginWithGoogle
	 * @returns {void}
	 */
	function loginWithGoogle() {
		error = '';
		const params = new URLSearchParams({
			client_id: PUBLIC_GOOGLE_CLIENT_ID,
			redirect_uri: `${PUBLIC_DOMAIN}/register/callback`,
			response_type: 'code',
			scope: 'openid email profile',
			prompt: 'select_account',
			access_type: 'offline'
		});

		const width = 500;
		const height = 600;
		const left = (screen.width - width) / 2;
		const top = (screen.height - height) / 2;

		popup = window.open(
			`https://accounts.google.com/o/oauth2/v2/auth?${params}`,
			'oauth window',
			`width=${width},height=${height},left=${left},top=${top},scrollbars=yes,resizable=yes`
		);

		if (!popup) error = 'Allow pop-ups to continue with Google.';
	}

	async function finishGoogleLogin(event: MessageEvent) {
		if (
			!popup ||
			event.source !== popup ||
			event.origin !== new URL(PUBLIC_DOMAIN).origin ||
			event.data?.type !== 'GOOGLE_AUTH_SUCCESS' ||
			typeof event.data.code !== 'string' ||
			!event.data.code
		)
			return;

		popup = null;
		const form = new FormData();
		form.append('code', event.data.code);
		loading = true;
		try {
			const response = await fetch('/api/auth/token', { method: 'POST', body: form });
			if (!response.ok) throw new Error('Google exchange failed');
			await goto('/');
		} catch {
			error = 'Google sign-in failed. Try again.';
		} finally {
			loading = false;
		}
	}
</script>

<svelte:window onmessage={finishGoogleLogin} />

{#if error}<p role="alert">{error}</p>{/if}

<button
	type="button"
	disabled={loading}
	class="w-full p-[0.75rem 1rem] flex flex-row items-center justify-center gap-2 cursor-pointer border border-input_border border-solid rounded py-2 px-4 hover:border-google_btn bg-transparent rounded-sm font-medium text-google_btn"
	onclick={() => loginWithGoogle()}
>
	<svg
		xmlns="http://www.w3.org/2000/svg"
		width="15"
		height="15"
		preserveAspectRatio="xMidYMid"
		viewBox="0 0 256 262"
		id="google"
	>
		<path
			fill="#4285F4"
			d="M255.878 133.451c0-10.734-.871-18.567-2.756-26.69H130.55v48.448h71.947c-1.45 12.04-9.283 30.172-26.69 42.356l-.244 1.622 38.755 30.023 2.685.268c24.659-22.774 38.875-56.282 38.875-96.027"
		></path>
		<path
			fill="#34A853"
			d="M130.55 261.1c35.248 0 64.839-11.605 86.453-31.622l-41.196-31.913c-11.024 7.688-25.82 13.055-45.257 13.055-34.523 0-63.824-22.773-74.269-54.25l-1.531.13-40.298 31.187-.527 1.465C35.393 231.798 79.49 261.1 130.55 261.1"
		></path>
		<path
			fill="#FBBC05"
			d="M56.281 156.37c-2.756-8.123-4.351-16.827-4.351-25.82 0-8.994 1.595-17.697 4.206-25.82l-.073-1.73L15.26 71.312l-1.335.635C5.077 89.644 0 109.517 0 130.55s5.077 40.905 13.925 58.602l42.356-32.782"
		></path>
		<path
			fill="#EB4335"
			d="M130.55 50.479c24.514 0 41.05 10.589 50.479 19.438l36.844-35.974C195.245 12.91 165.798 0 130.55 0 79.49 0 35.393 29.301 13.925 71.947l42.211 32.783c10.59-31.477 39.891-54.251 74.414-54.251"
		></path>
	</svg>

	{action + ' with Google'}
</button>
