<script lang="ts">
	import type { LocalDraft } from '$lib/collaboration/localDraft';
	import type { VerseSet } from '$lib/VerseSet';
	import Modal from './Modal.svelte';
	import FooterButton from './Button.svelte';

	let {
		source,
		onClose,
		onCreate
	}: {
		source: VerseSet;
		onClose: () => void;
		onCreate: (draft: LocalDraft) => void;
	} = $props();
	let pending = $state(false);
	let failure = $state('');

	async function create() {
		if (pending) return;
		pending = true;
		failure = '';
		try {
			const response = await fetch('/api/local-drafts', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ sourceId: source.id })
			});
			if (!response.ok) throw new Error('Draft request failed.');
			const draft: LocalDraft = await response.json();
			onCreate(draft);
		} catch {
			failure = 'Could not create the shared draft. Try again.';
		} finally {
			pending = false;
		}
	}
</script>

<Modal
	modalTitle="Share Verse Set"
	bind:showModal={
		() => true,
		(open) => {
			if (!open && !pending) onClose();
		}
	}
>
	<div>
		<p class="font-serif text-[0.8rem] text-light_grey">Sharing</p>
		<p class="font-serif text-base font-semibold italic">{source.name}</p>
	</div>
	{#if failure}<p role="alert" class="text-error_red">{failure}</p>{/if}
	<FooterButton action="Create shared draft" disabledCondition={pending} eventHandler={create} />
</Modal>
