<script lang="ts">
	import { getContext, onDestroy } from 'svelte';
	import { VerseSet } from '$lib/VerseSet';
	import { loadSearchPreviews, searchErrorMessage } from '$lib/bible/searchPreviews';
	import { generateAutoSuggestions } from '$lib/bible/suggestionUtils';
	import { getTranslations, type ContextValue, type Verse } from '$lib/utils';
	import { draftEditorContext, type DraftEditor } from '$lib/collaboration/editor.svelte';

	let { selectedTranslation = $bindable() }: { selectedTranslation: string } = $props();

	let open = $state(false);
	let translationControl: HTMLDivElement;
	const translations: string[] = $derived(open ? getTranslations() : [selectedTranslation]);

	let loading = $state(false);
	let error = $state('');
	let request: AbortController | undefined;

	const queryCopy = getContext<ContextValue<string>>('queryCopy');
	const searchQuery = getContext<ContextValue<string>>('searchQuery');
	const searchResults = getContext<ContextValue<Verse[]>>('searchResults');
	const selectedVerseSet = getContext<ContextValue<VerseSet | undefined>>('selectedVerseSet');
	const selectedVerseSetId = getContext<ContextValue<string>>('selectedVerseSetId');
	const drafts = getContext<DraftEditor>(draftEditorContext);
	const searchUnavailable = $derived(
		drafts.isDraft(selectedVerseSetId.value) && !drafts.canSearch(selectedVerseSetId.value)
	);
	const viewingSearchResults = $derived(getContext<ContextValue<boolean>>('viewingSearchResults'));

	function cancelSearch() {
		request?.abort();
		request = undefined;
		loading = false;
	}

	function clearResults() {
		cancelSearch();
		error = '';
		queryCopy.value = '';
		searchResults.value = [];
		viewingSearchResults.value = false;
	}

	$effect(() => {
		if (selectedVerseSetId.value) {
			searchQuery.value = '';
			clearResults();
		}
	});

	onDestroy(cancelSearch);

	async function updateSearchResults() {
		const query = searchQuery.value.trim();
		const set = selectedVerseSet.value;
		if (!query || loading || !set || searchUnavailable) return;
		const translation = selectedTranslation;
		const controller = new AbortController();
		request = controller;
		const { signal } = controller;
		loading = true;
		error = '';
		const isCurrent = () =>
			!signal.aborted &&
			selectedVerseSet.value?.id === set.id &&
			selectedTranslation === translation &&
			searchQuery.value.trim() === query;

		try {
			const suggestions = await generateAutoSuggestions(query, signal, translation);
			const references = suggestions
				.slice(0, 3)
				.map((reference) => (reference.includes(':') ? reference : reference + ':1'));
			const previews = await loadSearchPreviews(references, translation, signal);
			if (!isCurrent()) return;

			const orderId = (set.verses.at(-1)?.orderId ?? 0) + 1;
			searchResults.value = previews.map((preview) => ({
				verseSetId: set.id,
				text: preview.text,
				verseReference: preview.reference,
				translation: preview.fallbackTranslation ?? translation,
				orderId
			}));
			queryCopy.value = query;
			viewingSearchResults.value = true;
		} catch (cause) {
			if (isCurrent()) {
				error = searchErrorMessage(cause, translation);
				searchResults.value = [];
				viewingSearchResults.value = false;
			}
		} finally {
			if (request === controller) cancelSearch();
		}
	}
</script>

<svelte:window
	onclick={(event) => {
		if (event.target instanceof Node && !translationControl?.contains(event.target)) open = false;
	}}
/>

<div class="relative flex flex-row justify-center items-start">
	<div bind:this={translationControl} class="relative w-[7%] mt-[1.2rem]">
		<!-- currently selected translation -->
		<div
			role="button"
			tabindex="0"
			onclick={() => (open = !open)}
			onkeydown={(e) => (e.key === 'Enter' || e.key === ' ' ? (open = !open) : null)}
			class="cursor-pointer h-[2.48rem] w-full rounded-tl rounded-bl border-solid border-l border-y border-accent_btn border-r border-r-border_accent outline-none text-sm text-center bg-form_input flex items-center justify-end pr-2"
		>
			<button class="cursor-pointer flex flex-col justify-center items-center w-full outline-none">
				<p class="text-center">{selectedTranslation}</p>
			</button>

			<svg
				xmlns="http://www.w3.org/2000/svg"
				width="18"
				height="18"
				viewBox="0 0 24 24"
				fill="none"
				stroke="currentColor"
				stroke-width="2"
				stroke-linecap="round"
				stroke-linejoin="round"
			>
				<path stroke="none" d="M0 0h24v24H0z" fill="none" /><path d="M6 9l6 6l6 -6" />
			</svg>
		</div>

		{#if open}
			<!-- display dropdown -->
			<div
				class="absolute top-full left-0 w-full h-60 overflow-y-auto scrollbar-black border border-solid border-border_accent bg-form_input text-sm text-center z-50"
			>
				{#each translations as translation (translation)}
					<button
						onclick={() => {
							open = false;
							if (selectedTranslation === translation) return;
							const refresh = loading || viewingSearchResults.value;
							selectedTranslation = translation;
							error = '';
							if (refresh) {
								cancelSearch();
								void updateSearchResults();
							}
						}}
						class="cursor-pointer flex flex-col justify-center items-center h-[2.48rem] w-full border-b border-b-border_accent hover:bg-[#444444]"
					>
						{translation}
					</button>
				{/each}
			</div>
		{/if}
	</div>

	<input
		bind:value={searchQuery.value}
		oninput={(event) => {
			if (!event.currentTarget.value.trim()) clearResults();
		}}
		disabled={loading || searchUnavailable}
		placeholder={searchUnavailable ? 'Connect to look up verses' : undefined}
		onkeydown={({ key, isComposing }) => {
			if (key === 'Enter' && !isComposing) void updateSearchResults();
		}}
		class="z-0 w-[87%] h-[2.48rem] mt-[1.2rem] pl-3 pr-7 rounded-tr rounded-br border-y border-r border-solid border-accent_btn outline-none bg-form_input"
	/>

	{#if loading}
		<!-- display spinner -->
		<div
			class="absolute z-10 flex flex-start right-10 mr-[0.5%] mt-[1.2rem] items-center h-[2.48rem] animate-spin"
		>
			<svg
				xmlns="http://www.w3.org/2000/svg"
				width="21"
				height="21"
				viewBox="0 0 24 24"
				fill="none"
				stroke="currentColor"
				stroke-width="1"
				stroke-linecap="round"
				stroke-linejoin="round"
				class="icon icon-tabler icons-tabler-outline icon-tabler-loader"
			>
				<path stroke="none" d="M0 0h24v24H0z" fill="none" />
				<path d="M12 6l0 -3" /><path d="M16.25 7.75l2.15 -2.15" /><path d="M18 12l3 0" /><path
					d="M16.25 16.25l2.15 2.15"
				/>
				<path d="M12 18l0 3" /><path d="M7.75 16.25l-2.15 2.15" /><path d="M6 12l-3 0" />
				<path d="M7.75 7.75l-2.15 -2.15" />
			</svg>
		</div>
	{/if}
</div>

{#if error}
	<p role="alert" class="mx-auto mt-3 w-[94%] text-sm text-[#ffa4a2]">{error}</p>
{/if}

<div class="flex justify-center">
	<div class="w-[94%] mt-[1.2rem] border-b border-border_accent"></div>
</div>
