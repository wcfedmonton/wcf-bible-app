<script lang="ts">
	import Button from '../../Button.svelte';

	import { Verse } from '$lib/Verse';
	import { getContext } from 'svelte';
	import { VerseSet } from '$lib/VerseSet';
	import { getDate, type ContextValue } from '$lib/utils';
	import { draftEditorContext, type DraftEditor } from '$lib/collaboration/editor.svelte';
	const drafts = getContext<DraftEditor>(draftEditorContext);

	const { searchResult, index }: { searchResult: Verse; index: number } = $props();

	const verseSets = getContext<ContextValue<VerseSet[]>>('verseSets');
	const selectedVerseSetId = getContext<ContextValue<string>>('selectedVerseSetId');
	const addState = getContext<{ pending: boolean; error: string }>('addVerseState');
	const searchResults = getContext<ContextValue<VerseSet[]>>('searchResults');
	const showBottomBorder = $derived(index < searchResults.value.length - 1);

	const add = `
        <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" class="bi bi-plus-lg w-[0.6rem] text-[#e0e0e0]" viewBox="0 0 16 16">
            <path fill-rule="evenodd" d="M8 2a.5.5 0 0 1 .5.5v5h5a.5.5 0 0 1 0 1h-5v5a.5.5 0 0 1-1 0v-5h-5a.5.5 0 0 1 0-1h5v-5A.5.5 0 0 1 8 2"/>
        </svg>`;
</script>

<div
	class="flex flex-between px-4 justify-center items-center w-full h-[4.7rem] {showBottomBorder
		? 'border-b border-b-border_accent'
		: ''}"
>
	<div class="w-[97%]">
		<p class="text-[0.9rem] text-[#e05250] font-medium font-serif italic">
			{searchResult.verseReference + ` (${searchResult.translation})`}
		</p>
		<p class="w-[97%] text-[.82rem] text-[#f0e6e6] font-serif">
			{searchResult.text.length > 145
				? searchResult.text.slice(0, 145).trim() + '...'
				: searchResult.text}
		</p>
	</div>

	<div class="flex flex-row justify-end items-center h-[2.6rem]">
		<Button
			icon={add}
			prompt="Add"
			disabledCondition={addState.pending ||
				(drafts.isDraft(searchResult.verseSetId) && !drafts.canSearch(searchResult.verseSetId))}
			eventHandler={async () => {
				const set = verseSets.value.find((entry) => entry.id === selectedVerseSetId.value);
				if (addState.pending || !set || searchResult.verseSetId !== set.id) return;
				if (drafts.isDraft(set.id)) {
					drafts.add(set.id, {
						reference: searchResult.verseReference,
						translation: searchResult.translation
					});
					return;
				}

				addState.pending = true;
				addState.error = '';
				try {
					const verseToAdd = new Verse({
						...searchResult,
						orderId: Math.max(0, ...set.verses.map((entry) => entry.orderId)) + 1
					});
					const replacement = new VerseSet(set.id, set.name, getDate(), [
						...set.verses,
						verseToAdd
					]);
					await verseToAdd.saveVerse();
					try {
						await replacement.saveVerseSet();
					} catch (error) {
						await Promise.allSettled([verseToAdd.deleteFromSet()]);
						throw error;
					}
					verseSets.value = verseSets.value.map((entry) =>
						entry.id === set.id ? replacement : entry
					);
				} catch {
					addState.error = 'Could not add the verse. Try again.';
				} finally {
					addState.pending = false;
				}
			}}
		/>
	</div>
</div>
