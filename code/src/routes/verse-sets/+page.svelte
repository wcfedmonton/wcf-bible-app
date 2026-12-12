<script lang="ts">
	import Empty from '../../components/sets/Empty.svelte';
	import Populated from '../../components/sets/Populated.svelte';
	import SetsSidebar from '../../components/sets/Sidebar.svelte';
	import GeneralSidebar from '../../components/common/Sidebar.svelte';
	import ImportSet from '../../components/sets/populated/modal/ImportSet.svelte';
	import ExportSet from '../../components/sets/populated/modal/ExportSet.svelte';
	import ShareSet from '../../components/sets/populated/modal/ShareSet.svelte';
	import Modal from '../../components/sets/populated/modal/Modal.svelte';
	import FooterButton from '../../components/sets/populated/modal/Button.svelte';

	import { onMount, setContext, tick, untrack } from 'svelte';
	import { Verse } from '$lib/Verse.js';
	import { VerseSet } from '$lib/VerseSet.js';
	import type { SetMutationState } from '$lib/setMutations';
	import { DraftEditor, draftEditorContext } from '$lib/collaboration/editor.svelte';
	import type { LocalDraft } from '$lib/collaboration/localDraft';
	import {
		localAccountKey,
		selectedDraftKey,
		readCachedDrafts,
		forgetDraft
	} from '$lib/collaboration/offlineDrafts';
	import { prepareOfflineShell, removeOfflineShell } from '$lib/collaboration/offlineShell';

	const { data } = $props();
	const sets: VerseSet[] = [];
	const collaboration = untrack(() => data.collaboration);
	const drafts = new DraftEditor();
	setContext(draftEditorContext, drafts);
	setContext(
		'atomicSetDeletion',
		untrack(() => data.atomicSetDeletion ?? false)
	);
	let account = $state('');

	// initialize data classes so that user's updates can persist
	untrack(() => data.data).forEach((set) => {
		const versesInSet: Verse[] = [];
		set.verses.forEach((verseData) => versesInSet.push(new Verse(verseData)));

		sets.push(new VerseSet(set.id, set.name, set.lastEdited, versesInSet));
	});
	for (const draft of collaboration?.drafts ?? []) sets.push(drafts.register(draft));

	const verseSets = $state({ value: sets });
	setContext('verseSets', verseSets);
	const setWrite = $state<SetMutationState>({ pending: false, error: '' });
	setContext('setWrite', setWrite);

	const selectedVerseSetId = $state({
		value: verseSets.value.length > 0 ? verseSets.value[0]?.id : ''
	});
	setContext('selectedVerseSetId', selectedVerseSetId);

	setContext('selectedVerseSet', {
		get value() {
			return verseSets.value.find((set) => set.id === selectedVerseSetId.value);
		}
	});

	const searchResults = $state({ value: [] });
	setContext('searchResults', searchResults);

	const searchQuery = $state({ value: '' });
	setContext('searchQuery', searchQuery);

	const queryCopy = $state({ value: '' });
	setContext('queryCopy', queryCopy);

	const empty = $derived(verseSets.value.length === 0);

	const viewingSearchResults = $state({ value: false });
	setContext('viewingSearchResults', viewingSearchResults);

	let showImportModal = $state(false);
	let showExportModal = $state(false);
	let shareSource = $state<VerseSet>();
	let shareTrigger: HTMLElement | undefined;
	let deleting = $state<VerseSet>();
	let deletePending = $state(false);
	let deleteError = $state('');
	let publishing = $state<VerseSet>();
	let publishPending = $state(false);
	let publishError = $state('');
	setContext('confirmDraftPublication', (set: VerseSet) => {
		if (!drafts.canPublish(set.id)) return;
		publishing = set;
		publishError = '';
	});
	setContext('confirmDraftDeletion', (set: VerseSet) => {
		if (!drafts.isOwner(set.id)) return;
		deleting = set;
		deleteError = '';
	});

	onMount(() => {
		if (data.collaborationPaused) void removeOfflineShell().catch(() => {});
		if (!collaboration) return;
		account = collaboration.account || localStorage.getItem(localAccountKey) || '';
		if (!account) return;
		if (!collaboration.offlineShell) {
			localStorage.setItem(localAccountKey, account);
			void prepareOfflineShell().catch(() => {});
		}
		const owner = account;
		const restoreSelection = () => {
			const id = localStorage.getItem(selectedDraftKey(owner));
			if (id && drafts.isDraft(id)) selectedVerseSetId.value = id;
		};
		if (!collaboration.unavailable) restoreSelection();
		void readCachedDrafts(owner)
			.then((records) => {
				if (collaboration.unavailable) {
					for (const { draft } of records) {
						if (!drafts.isDraft(draft.id)) verseSets.value.push(drafts.register(draft));
					}
					restoreSelection();
				} else {
					for (const { draft } of records) {
						if (!drafts.isDraft(draft.id)) void forgetDraft(owner, draft.id).catch(() => {});
					}
				}
			})
			.catch(() => {});
	});

	$effect(() => {
		const id = selectedVerseSetId.value;
		if (!collaboration || !account) return;
		if (!drafts.isDraft(id)) {
			if (id) localStorage.removeItem(selectedDraftKey(account));
			return;
		}
		localStorage.setItem(selectedDraftKey(account), id);
		return untrack(() =>
			drafts.connect(
				id,
				collaboration.url,
				account,
				(set) => {
					verseSets.value = verseSets.value.map((entry) => (entry.id === id ? set : entry));
				},
				() => removeDraft(id)
			)
		);
	});

	function removeDraft(id: string) {
		if (selectedVerseSetId.value === id) {
			selectedVerseSetId.value = verseSets.value.find((set) => set.id !== id)?.id ?? '';
			localStorage.removeItem(selectedDraftKey(account));
		}
		drafts.forget(id, account);
		verseSets.value = verseSets.value.filter((set) => set.id !== id);
		if (shareSource?.id === id) shareSource = undefined;
		if (publishing?.id === id && !publishPending) publishing = undefined;
	}

	async function publish() {
		if (!publishing || publishPending || !drafts.canPublish(publishing.id)) return;
		const id = publishing.id;
		const storageKey = `wcf-publish:${account}:${id}`;
		publishPending = true;
		publishError = '';
		try {
			const key = localStorage.getItem(storageKey) ?? crypto.randomUUID();
			localStorage.setItem(storageKey, key);
			const response = await fetch(`/api/local-drafts/${id}/publish`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ key })
			});
			const outcome = await response.json().catch(() => ({}));
			if (!response.ok) {
				if (response.status === 410) localStorage.removeItem(storageKey);
				throw new Error(
					outcome.message || `Publishing failed (HTTP ${response.status}). Try again.`
				);
			}
			const set = outcome.set as import('$lib/utils').VerseSet;
			const saved = new VerseSet(
				set.id,
				set.name,
				set.lastEdited,
				set.verses.map((verse) => new Verse(verse))
			);
			if (!verseSets.value.some((entry) => entry.id === saved.id)) verseSets.value.push(saved);
			selectedVerseSetId.value = saved.id;
			localStorage.removeItem(storageKey);
			publishing = undefined;
		} catch (error) {
			publishError =
				error instanceof Error ? error.message : 'Could not publish the set. Try again.';
		} finally {
			publishPending = false;
		}
	}

	async function deleteDraft() {
		if (!deleting || deletePending) return;
		const id = deleting.id;
		deletePending = true;
		deleteError = '';
		try {
			const response = await fetch(`/api/local-drafts/${id}`, { method: 'DELETE' });
			if (!response.ok && response.status !== 404) throw new Error('Delete failed.');
			removeDraft(id);
			deleting = undefined;
		} catch {
			deleteError = 'Could not delete the shared draft. Try again.';
		} finally {
			deletePending = false;
		}
	}

	function selectDraft(draft: LocalDraft) {
		const set = drafts.register(draft);
		if (!verseSets.value.some(({ id }) => id === set.id)) verseSets.value.push(set);
		selectedVerseSetId.value = set.id;
		searchResults.value = [];
		searchQuery.value = '';
		viewingSearchResults.value = false;
		shareSource = undefined;
	}

	async function closeShare() {
		shareSource = undefined;
		await tick();
		shareTrigger?.focus();
	}
</script>

<svelte:window
	onstorage={(event) => {
		if (event.key === localAccountKey && account && event.newValue !== account)
			location.assign('/login');
	}}
/>

<div class="relative">
	{#if setWrite.error}<p
			role="alert"
			class="fixed top-3 right-3 z-60 rounded bg-zinc-800 px-4 py-2"
		>
			{setWrite.error}
		</p>{/if}
	<div class="absolute flex items-center min-h-dvh min-w-[100%]">
		<GeneralSidebar />
		<SetsSidebar bind:showImportModal />

		{#if empty}
			<Empty />
		{:else}
			<Populated
				bind:showExportModal
				onShare={collaboration && !collaboration.unavailable
					? (set, trigger) => {
							shareSource = set;
							shareTrigger = trigger;
						}
					: undefined}
			/>
		{/if}
	</div>

	{#if showImportModal}
		<ImportSet bind:showImportModal />
	{/if}

	{#if showExportModal}
		<ExportSet bind:showExportModal />
	{/if}

	{#if shareSource}
		<ShareSet
			source={shareSource}
			shared={drafts.isDraft(shareSource.id)}
			owner={!drafts.isDraft(shareSource.id) || drafts.isOwner(shareSource.id)}
			onClose={closeShare}
			onCreate={selectDraft}
		/>
	{/if}

	{#if deleting}
		<Modal
			modalTitle="Delete Verse Set"
			bind:showModal={
				() => true,
				(open) => {
					if (!open && !deletePending) deleting = undefined;
				}
			}
		>
			<p>Delete {deleting.name}? Collaborators will lose access to this draft.</p>
			{#if deleteError}<p role="alert" class="text-error_red">{deleteError}</p>{/if}
			<FooterButton
				action="Delete set"
				disabledCondition={deletePending}
				eventHandler={deleteDraft}
			/>
		</Modal>
	{/if}

	{#if publishing}
		<Modal
			modalTitle="Publish Verse Set"
			bind:showModal={
				() => true,
				(open) => {
					if (!open && !publishPending) publishing = undefined;
				}
			}
		>
			<p class="font-serif font-semibold italic">{publishing.name}</p>
			<p>{publishing.verses.length} {publishing.verses.length === 1 ? 'verse' : 'verses'}</p>
			<p class="text-extra_light_grey">
				Publish a copy of the synced draft. Offline changes on other devices may arrive later.
			</p>
			{#if publishError}<p role="alert" class="text-error_red">{publishError}</p>{/if}
			<FooterButton
				action="Publish set"
				disabledCondition={publishPending || !drafts.canPublish(publishing.id)}
				eventHandler={publish}
			/>
		</Modal>
	{/if}
</div>
