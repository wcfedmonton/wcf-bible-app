<script lang="ts">
	import Option from './Option.svelte';

	import { getContext } from 'svelte';
	import type { ContextValue } from '$lib/utils';
	import type { VerseSet } from '$lib/VerseSet';
	import { runSetMutation, type SetMutationState } from '$lib/setMutations';
	import { draftEditorContext, type DraftEditor } from '$lib/collaboration/editor.svelte';
	const setWrite = getContext<SetMutationState>('setWrite');
	const drafts = getContext<DraftEditor>(draftEditorContext);
	const confirmDelete = getContext<(set: VerseSet) => void>('confirmDraftDeletion');
	const atomicSetDeletion = getContext<boolean>('atomicSetDeletion');
	const confirmPublish = getContext<(set: VerseSet) => void>('confirmDraftPublication');

	const verseSets = getContext<ContextValue<VerseSet[]>>('verseSets');
	const lastSetToOpenEdit = getContext<ContextValue<string>>('lastSetToOpenEdit');
	const setNameInputDisabled = getContext<ContextValue<boolean>>('setNameInputDisabled');
	const currentlySelectedVerseId = getContext<ContextValue<string>>('selectedVerseSetId');
	const verseSetReference = getContext<ContextValue<VerseSet>>('verseSetReference');
	const setId = $derived(verseSetReference.value.id);
	const shared = $derived(drafts.isDraft(setId));
</script>

<div
	class="absolute right-0 z-1 w-[9rem] mt-[-0.5rem] rounded-sm border-solid border-1 border-border_accent bg-[#222222]"
>
	{#if !shared || drafts.canEdit(setId)}
		<Option
			title="Rename"
			eventHandler={() => {
				lastSetToOpenEdit.value = '';
				setNameInputDisabled.value = false;
			}}
		/>
	{/if}
	{#if shared && drafts.isOwner(setId)}
		<Option
			title="Publish set"
			disabled={!drafts.canPublish(setId) || !verseSetReference.value.verses.length}
			eventHandler={() => {
				lastSetToOpenEdit.value = '';
				confirmPublish(verseSetReference.value);
			}}
		/>
	{/if}
	{#if shared && drafts.isOwner(setId) && drafts.canSearch(setId)}
		<Option
			title="Delete"
			eventHandler={() => {
				lastSetToOpenEdit.value = '';
				confirmDelete(verseSetReference.value);
			}}
		/>
	{/if}
	{#if !shared}
		<Option
			title="Delete"
			eventHandler={() =>
				runSetMutation(
					setWrite,
					'Could not delete the verse set. Reload to check its state.',
					async () => {
						const set = verseSetReference.value;
						const verseSetId = set.id;
						const deletedVerseIndex = verseSets.value.findIndex((v) => v.id === verseSetId);
						const isCurrentlySelected = currentlySelectedVerseId.value === verseSetId;

						await set.delete(atomicSetDeletion);
						verseSets.value = verseSets.value.filter((set) => set.id !== verseSetId);

						if (!isCurrentlySelected) return;

						currentlySelectedVerseId.value =
							verseSets.value[Math.max(0, deletedVerseIndex - 1)]?.id ?? '';
					}
				)}
		/>
	{/if}
</div>
