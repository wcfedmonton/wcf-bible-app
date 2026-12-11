<script lang="ts">
	import { getContext } from 'svelte';
	import type { ContextValue } from '$lib/utils';
	import { VerseSet } from '$lib/VerseSet';
	import { runSetMutation, type SetMutationState } from '$lib/setMutations';
	import { draftEditorContext, type DraftEditor } from '$lib/collaboration/editor.svelte';
	const setWrite = getContext<SetMutationState>('setWrite');
	const drafts = getContext<DraftEditor>(draftEditorContext);

	let { set = $bindable() }: { set: VerseSet } = $props();

	const verseSets = getContext<ContextValue<VerseSet[]>>('verseSets');

	let newName = $state(set.name);
	const setNameInputDisabled = getContext<ContextValue<boolean>>('setNameInputDisabled');
	$effect(() => {
		if (setNameInputDisabled.value) newName = set.name;
	});
</script>

<div class="flex flex-col items-start w-[88%] min-w-55 h-10">
	{#if !setNameInputDisabled.value}
		<input
			class={` font-serif w-[94%] h-7 mx-1 px-1 rounded-sm outline-none ${!setNameInputDisabled.value ? 'bg-[#222222] border border-solid border-input_focus focus:border-input_focus' : ''}`}
			bind:value={newName}
			minlength={1}
			maxlength={30}
			onclick={(e) => e.stopPropagation()}
			onkeydown={async (e) => {
				e.stopPropagation();

				if (e.key === 'Enter' && newName.trim() !== '') {
					if (drafts.isDraft(set.id)) {
						if (drafts.canEdit(set.id)) drafts.rename(set.id, newName.trim());
						setNameInputDisabled.value = true;
						return;
					}
					const index = verseSets.value.findIndex((s) => s.id === set.id);

					if (index === -1) return;
					await runSetMutation(setWrite, 'Could not rename the verse set. Try again.', async () => {
						await set.saveVerseSet(newName.trim());
						const replacement = new VerseSet(set.id, set.name, set.lastEdited, set.verses);
						verseSets.value[index] = replacement;
						setNameInputDisabled.value = true;
					});
				}
			}}
		/>
	{:else}
		<p
			class={`cursor-pointer font-serif w-[95%] h-7 pl-1 rounded-sm outline-none ${!setNameInputDisabled.value ? 'bg-[#222222] border border-solid border-input_focus focus:border-input_focus' : ''}`}
		>
			{set.name}
		</p>
	{/if}
	<p class="pl-1 text-[0.7rem] text-light_grey">
		{#if drafts.isDraft(set.id)}Shared draft{:else}
			{set.verses.length + `${set.verses.length === 1 ? ' verse' : ' verses'}`}
		{/if}
	</p>
</div>
