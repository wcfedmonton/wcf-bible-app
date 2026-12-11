<script lang="ts">
	import Empty from '../../components/sets/Empty.svelte';
	import Populated from '../../components/sets/Populated.svelte';
	import SetsSidebar from '../../components/sets/Sidebar.svelte';
	import GeneralSidebar from '../../components/common/Sidebar.svelte';
	import ImportSet from '../../components/sets/populated/modal/ImportSet.svelte';
	import ExportSet from '../../components/sets/populated/modal/ExportSet.svelte';
	import ShareSet from '../../components/sets/populated/modal/ShareSet.svelte';

	import { setContext, untrack } from 'svelte';
	import { Verse } from '$lib/Verse.js';
	import { VerseSet } from '$lib/VerseSet.js';
	import type { SetMutationState } from '$lib/setMutations';
	import { DraftEditor, draftEditorContext } from '$lib/collaboration/editor.svelte';
	import type { LocalDraft } from '$lib/collaboration/localDraft';

	const { data } = $props();
	const sets: VerseSet[] = [];
	const collaboration = untrack(() => data.collaboration);
	const drafts = new DraftEditor();
	setContext(draftEditorContext, drafts);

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

	$effect(() => {
		const id = selectedVerseSetId.value;
		if (!collaboration || !drafts.isDraft(id)) return;
		return untrack(() =>
			drafts.connect(id, collaboration.url, (set) => {
				verseSets.value = verseSets.value.map((entry) => (entry.id === id ? set : entry));
			})
		);
	});

	function selectDraft(draft: LocalDraft) {
		const set = drafts.register(draft);
		if (!verseSets.value.some(({ id }) => id === set.id)) verseSets.value.push(set);
		selectedVerseSetId.value = set.id;
		searchResults.value = [];
		searchQuery.value = '';
		viewingSearchResults.value = false;
		shareSource = undefined;
	}
</script>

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
					? (set) => {
							shareSource = set;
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
			onClose={() => (shareSource = undefined)}
			onCreate={selectDraft}
		/>
	{/if}
</div>
