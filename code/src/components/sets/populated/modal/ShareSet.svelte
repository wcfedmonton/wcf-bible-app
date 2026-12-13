<script lang="ts">
	import { onMount } from 'svelte';
	import type { DraftAccess, LocalDraft } from '$lib/collaboration/localDraft';
	import type { VerseSet } from '$lib/VerseSet';
	import Modal from './Modal.svelte';
	import FooterButton from './Button.svelte';

	let {
		source,
		shared,
		owner,
		onClose,
		onCreate
	}: {
		source: VerseSet;
		shared: boolean;
		owner: boolean;
		onClose: () => void;
		onCreate: (draft: LocalDraft) => void;
	} = $props();
	let people = $state<DraftAccess[]>([]);
	let email = $state('');
	let pending = $state(false);
	let failure = $state('');
	let announcement = $state('');
	let emailField = $state<HTMLInputElement>();

	async function readAccess() {
		const response = await fetch(`/api/local-drafts/${source.id}/access`);
		if (!response.ok) throw new Error('Could not load access.');
		people = await response.json();
	}
	onMount(() => {
		if (owner) emailField?.focus();
		if (shared)
			void readAccess().catch(() => {
				failure = 'Could not load access. Try again.';
			});
	});

	async function changeAccess(method: 'PUT' | 'DELETE', address: string) {
		if (pending) return;
		pending = true;
		failure = '';
		announcement = '';
		try {
			const response = await fetch(
				shared ? `/api/local-drafts/${source.id}/access` : '/api/local-drafts',
				{
					method: shared ? method : 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ sourceId: source.id, email: address })
				}
			);
			const result = await response.json().catch(() => ({}));
			if (!response.ok) throw new Error(result.message || 'Could not update access. Try again.');
			if (shared) {
				people = [...people.filter(({ role }) => role === 'owner'), ...result];
				email = '';
				announcement = method === 'DELETE' ? 'Editor removed.' : 'Editor access confirmed.';
			} else {
				onCreate(result);
			}
		} catch (error) {
			failure = error instanceof Error ? error.message : 'Could not update access. Try again.';
		} finally {
			pending = false;
		}
	}
</script>

<svelte:window
	onkeydown={(event) => {
		if (event.key === 'Escape' && !pending) onClose();
	}}
/>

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
	{#if shared}
		<p class="mt-2 font-serif text-[0.75rem] text-form_title">People with access</p>
		<ul class="max-h-44 overflow-auto">
			{#each people as person (person.role + ':' + person.email)}
				<li class="flex items-center justify-between gap-2 py-1">
					<span class="min-w-0 break-all">{person.email || 'Email unavailable'}</span>
					<span class="ml-auto capitalize text-extra_light_grey">{person.role}</span>
					{#if owner && person.role === 'editor'}
						<button
							type="button"
							aria-label={`Remove ${person.email}`}
							class="cursor-pointer text-error_red"
							disabled={pending}
							onclick={() => changeAccess('DELETE', person.email)}>Remove</button
						>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}
	{#if owner}
		<label for="share-email" class="font-serif text-[0.75rem] text-form_title">Email address</label>
		<form
			class="flex flex-col gap-2"
			onsubmit={(event) => {
				event.preventDefault();
				void changeAccess('PUT', email);
			}}
		>
			<input
				id="share-email"
				type="email"
				required
				maxlength="254"
				bind:this={emailField}
				bind:value={email}
				class="mb-2 h-11 w-full rounded border border-border_accent bg-light_grey/8 px-3 outline-none"
			/>
			<FooterButton
				type="submit"
				action="Add editor"
				disabledCondition={pending || !email.trim()}
			/>
		</form>
	{/if}
	{#if failure}<p role="alert" class="text-error_red">{failure}</p>{/if}
	<p aria-live="polite" class="sr-only">{announcement}</p>
</Modal>
