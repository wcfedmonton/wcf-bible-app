<script lang="ts">
	import Edit from './Edit.svelte';
	import Name from './Name.svelte';

	import { getContext, setContext } from 'svelte';
	import { VerseSet } from '$lib/VerseSet';
	import type { ContextValue } from '$lib/utils';

	let { set = $bindable() } = $props<{ set: VerseSet }>();
	setContext('verseSetReference', {
		get value() {
			return set;
		}
	});

	let setNameInputDisabled = $state({ value: true });
	setContext('setNameInputDisabled', setNameInputDisabled);

	const selectedVerseSetId = getContext<ContextValue<string>>('selectedVerseSetId');
	const selected = $derived(set.id === selectedVerseSetId.value);

	const lastSetToOpenEdit = getContext<ContextValue<string>>('lastSetToOpenEdit');
	const searchResults = getContext<ContextValue<unknown[]>>('searchResults');
	const searchQuery = getContext<ContextValue<string>>('searchQuery');
	const viewingSearchResults = getContext<ContextValue<boolean>>('viewingSearchResults');

	function select() {
		if (selected) return;
		selectedVerseSetId.value = set.id;
		searchResults.value = [];
		searchQuery.value = '';
		viewingSearchResults.value = false;
	}
</script>

<svelte:window
	onclick={() => {
		lastSetToOpenEdit.value = '';
		setNameInputDisabled.value = true;
	}}
/>

<div
	role="button"
	tabindex="0"
	onclick={select}
	onkeydown={(e) => {
		if (e.key === 'Enter' && e.target === e.currentTarget) select();
	}}
	class:border-l-2={selected}
	class:border-l-accent_btn={selected}
	class:bg-verse_set_selected={selected}
	class={`flex justify-center items-center cursor-pointer border-solid border-border_accent border-b w-full h-[10%] max-h-19 min-h-19 hover:${selected ? 'bg-verse_set_selected' : 'bg-[#333333]'}`}
>
	<Name {set} />

	<Edit setId={set.id} />
</div>
