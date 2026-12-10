<script lang="ts">
	import Empty from '../../components/sets/Empty.svelte';
	import Populated from '../../components/sets/Populated.svelte';
	import SetsSidebar from '../../components/sets/Sidebar.svelte';
	import GeneralSidebar from '../../components/common/Sidebar.svelte';
	import ImportSet from '../../components/sets/populated/modal/ImportSet.svelte';
	import ExportSet from '../../components/sets/populated/modal/ExportSet.svelte';

	import { setContext } from 'svelte';
	import { Verse } from '$lib/Verse.js';
	import { VerseSet } from '$lib/VerseSet.js';
	import type { SetMutationState } from '$lib/setMutations';

	const { data } = $props();
	// svelte-ignore state_referenced_locally

	const sets: VerseSet[] = [];

	// initialize data classes so that user's updates can persist
	data.data.forEach((set) => {
		const versesInSet: Verse[] = [];
		set.verses.forEach((verseData) => versesInSet.push(new Verse(verseData)));

		sets.push(new VerseSet(set.id, set.name, set.lastEdited, versesInSet));
	});

	const verseSets = $state({ value: sets });
	setContext('verseSets', verseSets);
	const setWrite = $state<SetMutationState>({ pending: false, error: '' });
	setContext('setWrite', setWrite);

	const selectedVerseSetId = $state({
		value: verseSets.value.length > 0 ? verseSets.value[0]?.id : ''
	});
	setContext('selectedVerseSetId', selectedVerseSetId);

	const selectedVerseSet = $derived({
		value: verseSets.value.find((set) => set.id === selectedVerseSetId.value) ?? []
	});
	setContext('selectedVerseSet', selectedVerseSet);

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
			<Populated bind:showExportModal />
		{/if}
	</div>

	{#if showImportModal}
		<ImportSet bind:showImportModal />
	{/if}

	{#if showExportModal}
		<ExportSet bind:showExportModal />
	{/if}
</div>
