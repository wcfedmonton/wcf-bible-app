<script lang="ts">
	import { goto } from '$app/navigation';
	import {
		clearDrafts,
		localAccountKey,
		readCachedDrafts,
		selectedDraftKey
	} from '$lib/collaboration/offlineDrafts';
</script>

<div class="w-full flex items-center mt-auto h-13 border-t border-t-solid border-t-border_accent">
	<button
		onclick={async () => {
			const account = localStorage.getItem(localAccountKey);
			if (account) {
				const records = await readCachedDrafts(account).catch(() => []);
				if (
					records.some(({ pending }) => pending) &&
					!confirm(
						'Signing out will discard shared draft changes saved only on this device. Sign out?'
					)
				)
					return;
			}
			const response = await fetch('/api/auth/logout', {
				method: 'POST',
				body: JSON.stringify({})
			});

			if (!response.ok) return;
			if (account) {
				localStorage.removeItem(localAccountKey);
				localStorage.removeItem(selectedDraftKey(account));
				await clearDrafts().catch(() => {});
			}
			goto('/login', { invalidateAll: true });
		}}
		class="cursor-pointer pl-6 group"
	>
		<div class="flex flex-row items-center">
			<svg
				xmlns="http://www.w3.org/2000/svg"
				width="15"
				height="15"
				fill="none"
				viewBox="0 0 24 24"
				stroke="currentColor"
				stroke-width="2"
				stroke-linecap="round"
				stroke-linejoin="round"
				class="text-form_title group-hover:text-red-400"
			>
				<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
				<polyline points="16 17 21 12 16 7" />
				<line x1="21" y1="12" x2="9" y2="12" />
			</svg>

			<p class="pl-1 text-form_title group-hover:text-red-400">Sign Out</p>
		</div>
	</button>
</div>
