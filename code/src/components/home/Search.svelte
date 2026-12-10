<script lang="ts">
	import { onDestroy } from 'svelte';
	import { fetchChapterVerses, TranslationUnavailableError } from '$lib/bible/chapterServices';
	import { generateAutoSuggestions } from '$lib/bible/suggestionUtils';
	import { parseQuery } from '$lib/shared/format';
	import type { BibleTranslation } from '$lib/server/bible';

	type Result = { reference: string; text: string; fallbackTranslation?: BibleTranslation };
	const pageSize = 5;

	let {
		fetchChapterData,
		translation
	}: {
		fetchChapterData: (reference: string) => Promise<void>;
		translation: string;
	} = $props();

	let dialog: HTMLDialogElement;
	let input: HTMLInputElement;
	let trigger: HTMLButtonElement;
	let query = $state('');
	let results = $state<Result[]>([]);
	let remaining = $state<string[]>([]);
	let selectedIndex = $state(-1);
	let loading = $state(false);
	let opening = $state(false);
	let error = $state('');
	let timer: ReturnType<typeof setTimeout>;
	let request: AbortController | undefined;

	function cancelSearch() {
		clearTimeout(timer);
		request?.abort();
		loading = false;
	}

	function resetSearch() {
		cancelSearch();
		query = '';
		results = [];
		remaining = [];
		selectedIndex = -1;
		error = '';
	}

	function closeSearch() {
		dialog.close();
		trigger.focus();
		resetSearch();
	}

	onDestroy(cancelSearch);

	async function search(loadMore = false) {
		cancelSearch();
		const term = query.trim();
		if (!term) return;

		const controller = new AbortController();
		request = controller;
		const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]);
		const currentTranslation = translation;
		loading = true;
		error = '';

		try {
			const references = loadMore
				? remaining
				: [...new Set(await generateAutoSuggestions(term, signal, currentTranslation))];
			const previews = await Promise.allSettled(
				references.slice(0, pageSize).map(async (reference) => {
					const osis = parseQuery(reference);
					if (!osis) return;
					const { verses, fallbackTranslation } = await fetchChapterVerses(
						osis,
						currentTranslation,
						fetch,
						signal,
						osis.selectedVerse
					);
					const verse = verses.find(({ id }) => id === osis.selectedVerse);
					if (verse?.text) return { reference, text: verse.text, fallbackTranslation };
					if (!osis.verseProvided) {
						const chapter = await fetchChapterVerses(osis, currentTranslation, fetch, signal);
						const first = chapter.verses[0];
						if (first?.text)
							return {
								reference,
								text: first.text,
								fallbackTranslation: chapter.fallbackTranslation
							};
					}
				})
			);

			if (controller.signal.aborted) return;
			const loaded = previews.flatMap((preview) =>
				preview.status === 'fulfilled' && preview.value ? [preview.value] : []
			);
			results = [...results, ...loaded];
			remaining = references.slice(pageSize);
			if (!results.length) {
				const failed = previews.find((preview) => preview.status === 'rejected');
				if (failed) throw failed.reason;
			}
		} catch (cause) {
			if (!controller.signal.aborted) {
				error =
					cause instanceof TranslationUnavailableError
						? cause.message
						: 'Could not load verses. Try again.';
			}
		} finally {
			if (!controller.signal.aborted) loading = false;
		}
	}

	function queueSearch(value: string) {
		query = value;
		cancelSearch();
		results = [];
		remaining = [];
		selectedIndex = -1;
		error = '';
		if (!query.trim()) return;

		loading = true;
		timer = setTimeout(() => void search(), 250);
	}

	async function selectResult(reference: string) {
		if (opening) return;
		cancelSearch();
		opening = true;
		error = '';
		try {
			await fetchChapterData(reference);
			closeSearch();
		} catch (cause) {
			error =
				cause instanceof TranslationUnavailableError
					? cause.message
					: 'Could not open this verse. Try again.';
		} finally {
			opening = false;
		}
	}

	function handleKeyDown(event: KeyboardEvent) {
		if (event.isComposing || opening) return;
		if (event.key === 'Escape') {
			event.preventDefault();
			closeSearch();
			return;
		}
		if (results.length === 0) return;
		if (event.key === 'Enter') {
			event.preventDefault();
			void selectResult(results[Math.max(selectedIndex, 0)].reference);
		} else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			event.preventDefault();
			const offset = event.key === 'ArrowDown' ? 1 : -1;
			selectedIndex =
				selectedIndex < 0 && offset === -1
					? results.length - 1
					: (selectedIndex + offset + results.length) % results.length;
			document.getElementById(`verse-search-result-${selectedIndex}`)?.scrollIntoView({
				block: 'nearest'
			});
		}
	}
</script>

{#snippet searchIcon()}
	<svg
		aria-hidden="true"
		width="18"
		height="18"
		viewBox="0 0 24 24"
		fill="none"
		stroke="currentColor"
		stroke-width="1.75"
		stroke-linecap="round"
	>
		<circle cx="11" cy="11" r="6.5" />
		<path d="m16 16 4 4" />
	</svg>
{/snippet}

<button
	bind:this={trigger}
	type="button"
	aria-haspopup="dialog"
	onclick={() => {
		resetSearch();
		trigger.focus();
		dialog.showModal();
		input.focus();
	}}
	class="mr-4 flex h-9 min-w-0 flex-1 cursor-pointer items-center gap-2 self-center rounded-sm border border-border_accent bg-[#1a1a1a] px-3 text-left text-sm text-light_grey hover:border-accent_btn_hover focus-visible:outline-2 focus-visible:outline-offset-2"
>
	{@render searchIcon()}
	<span class="truncate">Search by verse or phrase...</span>
</button>

<dialog
	bind:this={dialog}
	aria-labelledby="verse-search-title"
	oncancel={(event) => {
		event.preventDefault();
		if (!opening) closeSearch();
	}}
	class="fixed inset-x-0 top-0 mx-auto my-0 h-dvh max-h-dvh w-full max-w-none overflow-hidden bg-[#191919] text-[#eee8e8] backdrop:bg-black/75 sm:top-[7dvh] sm:h-[82dvh] sm:w-[min(44rem,calc(100%-2rem))] sm:rounded-lg sm:border sm:border-border_accent sm:shadow-2xl"
>
	<div class="flex h-full flex-col">
		<header class="border-b border-border_accent px-5 pt-5 pb-4 sm:px-7">
			<div class="mb-4 flex items-center justify-between gap-4">
				<h2 id="verse-search-title" class="font-serif text-2xl">Search the Bible</h2>
				<button
					type="button"
					aria-label="Close search"
					disabled={opening}
					onclick={closeSearch}
					class="grid size-9 cursor-pointer place-items-center rounded text-xl text-light_grey hover:bg-white/10 focus-visible:outline-2 disabled:opacity-50"
					><span aria-hidden="true">×</span></button
				>
			</div>
			<div
				class="flex items-center gap-3 rounded border border-border_accent bg-[#232323] px-3 text-light_grey focus-within:border-[#e05250]"
			>
				{@render searchIcon()}
				<input
					bind:this={input}
					value={query}
					oninput={(event) => queueSearch(event.currentTarget.value)}
					onkeydown={handleKeyDown}
					disabled={opening}
					type="search"
					aria-label="Search by verse or phrase"
					placeholder="Search by verse or phrase..."
					autocomplete="off"
					class="min-w-0 flex-1 py-3 text-sm text-[#eee8e8] outline-none [&::-webkit-search-cancel-button]:hidden"
				/>
				{#if query && !opening}
					<button
						type="button"
						aria-label="Clear search"
						onclick={() => {
							resetSearch();
							input.focus();
						}}
						class="grid size-8 shrink-0 cursor-pointer place-items-center rounded text-xl leading-none text-extra_light_grey hover:bg-white/10 hover:text-white focus-visible:outline-2"
					>
						<span aria-hidden="true">×</span>
					</button>
				{/if}
				<span class="text-xs" aria-label="Translation">{translation}</span>
			</div>
		</header>

		<div class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4 sm:px-7">
			{#if !query.trim()}
				<p class="py-5 text-sm text-light_grey">
					Try a reference like John 3:16 or a phrase like “be still”.
				</p>
			{:else}
				{#if error}
					<p role="alert" class="py-2 text-sm text-[#ffa4a2]">{error}</p>
				{/if}
				{#if results.length}
					<ul class="divide-y divide-border_accent">
						{#each results as result, index (result.reference)}
							<li>
								<button
									id="verse-search-result-{index}"
									type="button"
									aria-label={result.fallbackTranslation
										? `${result.reference} (${result.fallbackTranslation})`
										: result.reference}
									aria-describedby="verse-search-text-{index}"
									disabled={opening}
									onclick={() => selectResult(result.reference)}
									class={[
										'block w-full cursor-pointer rounded px-3 py-4 text-left hover:bg-white/5 focus-visible:outline-2 focus-visible:outline-inset',
										index === selectedIndex && 'bg-white/10'
									]}
								>
									<span>
										<span class="block text-sm font-semibold text-[#f1807e]">
											{result.reference}
											{#if result.fallbackTranslation}
												<span class="ml-2 font-normal text-extra_light_grey"
													>{result.fallbackTranslation}</span
												>
											{/if}
										</span>
										<span
											id="verse-search-text-{index}"
											class="mt-1 block font-serif text-base leading-relaxed wrap-break-word"
											>{result.text}</span
										>
									</span>
								</button>
							</li>
						{/each}
					</ul>
				{/if}
				{#if loading || opening}
					<p role="status" class="flex items-center gap-2 py-4 text-sm text-light_grey">
						<span
							aria-hidden="true"
							class="size-4 animate-spin rounded-full border border-current border-r-transparent"
						></span>
						{opening ? 'Opening verse…' : 'Searching…'}
					</p>
				{:else if remaining.length}
					<button
						type="button"
						onclick={() => search(true)}
						class="mt-3 cursor-pointer rounded border border-border_accent px-3 py-2 text-sm hover:bg-white/5"
					>
						More results
					</button>
				{:else if !error && !results.length}
					<p role="status" class="py-5 text-sm text-light_grey">No results found.</p>
				{/if}
			{/if}
		</div>
	</div>
</dialog>
