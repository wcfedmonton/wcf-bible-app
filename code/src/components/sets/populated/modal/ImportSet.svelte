<script lang="ts">
	import { z } from 'zod';
	import Modal from './Modal.svelte';
	import Select from './import/Select.svelte';
	import Selected from './import/Selected.svelte';
	import { fetchVerse } from '$lib/bible/chapterServices';
	import { getDate, getTranslations, legacyTranslations, type VerseSet } from '$lib/utils';

	let { showImportModal = $bindable() } = $props();
	let importedSet = $state<VerseSet | null>(null);
	let fileInput = $state<HTMLInputElement | null>(null);
	let selectedFile = $state<File | null>(null);
	let validFile = $state(true);
	let uploadError = $state('');
	let uploadRevision = 0;

	class InvalidVerseSetFile extends Error {}

	const supportedTranslations = new Set([...getTranslations(), ...legacyTranslations]);
	const verseFile = z.object({
		name: z
			.string()
			.trim()
			.min(1)
			.transform((name) => name.slice(0, 30)),
		verses: z
			.array(
				z.object({
					orderId: z.number().finite(),
					translation: z.string().refine((value) => supportedTranslations.has(value)),
					verseReference: z.string().trim().min(1)
				})
			)
			.refine((verses) => new Set(verses.map((verse) => verse.orderId)).size === verses.length)
	});

	async function readFile(file: File): Promise<VerseSet> {
		let data: unknown;
		try {
			data = JSON.parse(await file.text());
		} catch {
			throw new InvalidVerseSetFile('Choose a valid verse-set JSON file.');
		}
		const parsed = verseFile.safeParse(data);
		if (!parsed.success) throw new InvalidVerseSetFile('Choose a valid verse-set JSON file.');

		const id = crypto.randomUUID();
		const verses = await Promise.all(
			parsed.data.verses.map(async (verse) => {
				const result = await fetchVerse(verse.verseReference, verse.translation);
				if (!result || result.translation !== verse.translation)
					throw new InvalidVerseSetFile('A verse could not be found in the selected translation.');
				return { ...verse, verseSetId: id, text: result.text };
			})
		);
		return {
			id,
			name: parsed.data.name,
			lastEdited: getDate(),
			verses: verses.sort((a, b) => a.orderId - b.orderId)
		};
	}

	async function handleUpload(event: Event) {
		event.preventDefault();
		const revision = ++uploadRevision;
		const file = event instanceof DragEvent ? event.dataTransfer?.files[0] : fileInput?.files?.[0];
		importedSet = null;
		validFile = true;
		uploadError = '';
		selectedFile = file ?? null;
		if (!file) return;

		try {
			const result = await readFile(file);
			if (revision === uploadRevision) importedSet = result;
		} catch (error) {
			if (revision !== uploadRevision) return;
			validFile = false;
			selectedFile = null;
			uploadError =
				error instanceof InvalidVerseSetFile
					? error.message
					: 'Verses could not be loaded. Try importing the file again.';
			if (fileInput) fileInput.value = '';
		}
	}
</script>

<Modal modalTitle="Import Verse Set" bind:showModal={showImportModal}>
	{#if !validFile || !importedSet || !selectedFile}
		<Select {handleUpload} bind:selectedFile bind:fileInput bind:validFile bind:uploadError />
	{:else}
		<Selected bind:importedSet bind:selectedFile bind:showImportModal />
	{/if}
</Modal>
