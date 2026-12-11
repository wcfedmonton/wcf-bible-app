<script lang="ts">
	import Search from '../components/home/Search.svelte';
	import Verse from '../components/home/VerseNavigator.svelte';
	import SidebarButton from '../components/home/SidebarButton.svelte';
	import GeneralSidebar from '../components/home/sidebar/general/GeneralSidebar.svelte';
	import AuthenticatedSidebar from '../components/home/sidebar/authenticated/AuthenticatedSidebar.svelte';

	import { setContext } from 'svelte';
	import { fetchChapter, type FetchChapterResult } from '$lib/bible/chapterServices';
	import { getTranslations } from '$lib/utils';
	import type { BibleTranslation } from '$lib/server/bible';

	const { data: initialData } = $props();

	let dataState = $state<FetchChapterResult & { translation: BibleTranslation }>({
		...initialData.initialVerse
	});
	setContext('dataState', { value: dataState });

	const selectedSetIndex = $state({ value: -1 });
	setContext('selectedSetIndex', selectedSetIndex);

	const navigatingSet = $state({ value: false });
	setContext('navigatingSet', navigatingSet);

	const name: string = $derived(initialData.name);
	setContext('name', {
		get value() {
			return name;
		}
	});

	const verseSets = $derived(initialData.sets);
	setContext('verseSets', {
		get value() {
			return verseSets;
		}
	});

	async function fetchChapterData(query: string, translation = dataState.translation) {
		const updatedData = await fetchChapter({
			input: query,
			translation,
			signal: AbortSignal.timeout(8000)
		});
		if (!updatedData) throw new Error('Chapter has no verses');

		selectedSetIndex.value = -1;
		navigatingSet.value = false;
		Object.assign(dataState, updatedData, { translation });
	}

	let showSidebar = $state(false);
</script>

<div class="relative w-full h-dvh flex flex-row">
	{#if showSidebar}
		<div class="absolute top-0 left-0 h-full z-50">
			{#if initialData.authenticated}
				<AuthenticatedSidebar bind:showSidebar />
			{:else}
				<GeneralSidebar bind:showSidebar />
			{/if}
		</div>
	{/if}

	<div class="relative flex-1 h-dvh flex flex-col justify-center items-center">
		<div class="absolute top-0 left-0 flex flex-row justify-between w-full">
			<SidebarButton bind:showSidebar />
			<Search {fetchChapterData} translation={dataState.translation} />
		</div>

		<div class="w-full">
			{#if dataState.verseData.length}
				<Verse bind:dataState {fetchChapterData} />
			{:else}
				<div class="mx-auto max-w-sm px-4 text-center">
					<p role="alert" class="mb-4 text-extra_light_grey">
						The opening verse is unavailable. Search for another verse or change the search
						translation.
					</p>
					<label class="text-sm">
						Search translation
						<select
							value={dataState.translation}
							onchange={(event) =>
								(dataState.translation = event.currentTarget.value as BibleTranslation)}
							class="ml-2 rounded border border-border_accent bg-form_input px-2 py-1"
						>
							{#each getTranslations() as translation (translation)}
								<option value={translation}>{translation}</option>
							{/each}
						</select>
					</label>
				</div>
			{/if}
		</div>

		<p class="absolute bottom-0 pb-3">
			Built by
			<a class="text-[#d3413f]" href="https://sites.google.com/view/wcfedmonton/home">
				Winners Campus Fellowship Edmonton
			</a>
		</p>
	</div>
</div>
