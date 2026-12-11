<script lang="ts">
	import { onDestroy } from 'svelte';
	import { TranslationUnavailableError } from '$lib/bible/chapterServices';
	import {
		loadSearchPreviews,
		searchErrorMessage,
		type SearchPreview
	} from '$lib/bible/searchPreviews';
	import { generateAutoSuggestions } from '$lib/bible/suggestionUtils';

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
	let results = $state<SearchPreview[]>([]);
	let remaining = $state<string[]>([]);
	let selectedIndex = $state(-1);
	let loading = $state(false);
	let opening = $state(false);
	let error = $state('');
	let retryPage = $state<boolean | undefined>();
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
		retryPage = undefined;
	}

	function closeSearch(restoreFocus = true) {
		dialog.close();
		if (!restoreFocus) {
			// Native dialog dismissal can restore focus to the trigger before the pointer click ends.
			if (document.activeElement === trigger) trigger.blur();
		} else if (document.activeElement !== trigger) {
			trigger.focus({ preventScroll: true });
		}
		resetSearch();
	}

	onDestroy(cancelSearch);

	async function search(loadMore = false) {
		cancelSearch();
		const term = query.trim();
		if (!term) return;

		const controller = new AbortController();
		request = controller;
		const { signal } = controller;
		const currentTranslation = translation;
		loading = true;
		error = '';
		retryPage = undefined;

		try {
			const references = loadMore
				? remaining
				: [...new Set(await generateAutoSuggestions(term, signal, currentTranslation))];
			const loaded = await loadSearchPreviews(
				references.slice(0, pageSize),
				currentTranslation,
				signal
			);

			if (signal.aborted) return;
			results = [...results, ...loaded];
			remaining = references.slice(pageSize);
		} catch (cause) {
			if (!signal.aborted) {
				error = searchErrorMessage(cause, currentTranslation);
				retryPage = loadMore;
			}
		} finally {
			if (!signal.aborted) loading = false;
		}
	}

	function queueSearch(value: string) {
		query = value;
		cancelSearch();
		results = [];
		remaining = [];
		selectedIndex = -1;
		error = '';
		retryPage = undefined;
		if (!query.trim()) return;

		loading = true;
		timer = setTimeout(() => void search(), 250);
	}

	async function selectResult(reference: string, restoreFocus: boolean) {
		if (opening) return;
		cancelSearch();
		opening = true;
		error = '';
		retryPage = undefined;
		try {
			await fetchChapterData(reference);
			closeSearch(restoreFocus);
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
			void selectResult(results[Math.max(selectedIndex, 0)].reference, true);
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
		dialog.showModal();
		input.focus({ preventScroll: true });
	}}
	class="mr-4 flex h-9 w-[min(20.7rem,calc(100%-5.25rem))] cursor-pointer items-center gap-2 self-center rounded-sm border border-border_accent bg-[#1a1a1a] pr-3 pl-1.5 text-left text-sm text-light_grey hover:border-accent_btn_hover focus-visible:border-[#e05250] focus-visible:outline-none forced-colors:focus-visible:border-[Highlight]"
>
	{@render searchIcon()}
	<span class="truncate font-light">Search by verse or phrase...</span>
</button>

<dialog
	bind:this={dialog}
	aria-label="Verse search"
	onpointerdown={(event) => {
		if (!opening && event.target === dialog) {
			event.preventDefault();
			closeSearch(false);
		}
	}}
	oncancel={(event) => {
		event.preventDefault();
		if (!opening) closeSearch();
	}}
	class="fixed inset-auto top-4 right-4 m-0 w-[min(20.7rem,calc(100%-5.25rem))] max-w-none overflow-visible bg-transparent text-[#eee8e8] outline-none backdrop:bg-transparent"
>
	<div class="flex max-h-[min(28rem,calc(100dvh-2rem))] flex-col">
		<header class="shrink-0">
			<div
				class={[
					'flex h-9 items-center gap-2 rounded-t-sm border border-border_accent bg-[#1a1a1a] pr-1 pl-1.5 text-light_grey focus-within:border-[#e05250]',
					!query.trim() && 'rounded-b-sm'
				]}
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
					class="h-full min-w-0 flex-1 appearance-none bg-transparent text-sm text-[#eee8e8] outline-none placeholder:font-light [&::-webkit-search-cancel-button]:hidden"
				/>
				{#if query.trim()}
					<button
						type="button"
						aria-label="Close search"
						disabled={opening}
						onclick={(event) => closeSearch(event.detail === 0)}
						class="grid size-6 shrink-0 cursor-pointer place-items-center rounded border border-transparent hover:bg-white/10 focus-visible:border-[#e05250] focus-visible:outline-none disabled:opacity-50 forced-colors:focus-visible:border-[Highlight]"
						><svg
							aria-hidden="true"
							class="size-4"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							stroke-width="1.5"
							stroke-linecap="round"
						>
							<path d="m6 6 12 12M18 6 6 18" />
						</svg></button
					>
				{/if}
			</div>
		</header>

		{#if query.trim()}
			<div
				class="min-h-0 overflow-y-auto overscroll-contain scrollbar-black rounded-b-sm border border-t-0 border-border_accent bg-[#1a1a1a] px-3 shadow-lg"
			>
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
									onclick={(event) => selectResult(result.reference, event.detail === 0)}
									class={[
										'block w-full cursor-pointer rounded py-2 text-left hover:bg-white/5 focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[#e05250]',
										index === selectedIndex && 'bg-white/10'
									]}
								>
									<span>
										<span class="block text-xs font-semibold text-[#f1807e]">
											{result.reference}
											{#if result.fallbackTranslation}
												<span class="ml-2 font-normal text-extra_light_grey"
													>{result.fallbackTranslation}</span
												>
											{/if}
										</span>
										<span
											id="verse-search-text-{index}"
											class="mt-1 block font-serif text-sm leading-snug wrap-break-word"
											>{result.text}</span
										>
									</span>
								</button>
							</li>
						{/each}
					</ul>
				{/if}
				{#if loading || opening}
					<p role="status" class="flex items-center gap-2 py-2 text-sm text-light_grey">
						<span
							aria-hidden="true"
							class="size-4 animate-spin rounded-full border border-current border-r-transparent"
						></span>
						{opening ? 'Opening verse…' : 'Searching…'}
					</p>
				{:else if retryPage !== undefined || remaining.length}
					<button
						type="button"
						onclick={() => search(retryPage ?? true)}
						class="my-1.5 cursor-pointer rounded border border-border_accent px-2 py-0.5 text-xs hover:bg-white/5"
					>
						{retryPage === undefined ? 'More results' : 'Retry search'}
					</button>
				{:else if !error && !results.length}
					<p role="status" class="py-2 text-xs text-light_grey">No results found.</p>
				{/if}
			</div>
		{/if}
	</div>
</dialog>
