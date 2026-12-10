import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { normalizePhrase } from '../src/lib/server/phraseSearch.ts';

const editions = { BSB: 'BSB', ASV: 'eng_asv', KJV: 'eng_kjv' };
const bookNames = new Map(
	Object.entries(
		JSON.parse(await readFile(new URL('../src/lib/shared/USFM.json', import.meta.url), 'utf8'))
	).map(([name, code]) => [code, name])
);
const output = new URL('../src/lib/server/phrase-index/', import.meta.url);
await mkdir(output, { recursive: true });

for (const [translation, id] of Object.entries(editions)) {
	const input = process.argv[2];
	const url = 'https://bible.helloao.org/api/' + id + '/complete.simple.json';
	const response = input ? null : await fetch(url);
	if (response && !response.ok) throw new Error(url + ' returned ' + response.status);
	const data = response
		? await response.json()
		: JSON.parse(await readFile(input + '/wcf-' + id + '.json', 'utf8'));
	if (data.translation.id !== id || data.books.length !== 66) {
		throw new Error('Unexpected edition or book count for ' + id);
	}

	const rows = [];
	for (const book of data.books) {
		const name = bookNames.get(book.id);
		if (!name) throw new Error('Unexpected book: ' + book.id);
		for (const { chapter } of book.chapters) {
			for (const entry of chapter.content) {
				if (entry.type !== 'verse' || !Number.isInteger(entry.number)) continue;
				const text = normalizePhrase(entry.text);
				if (text) rows.push(name + ' ' + chapter.number + ':' + entry.number + '\t' + text);
			}
		}
	}
	if (rows.length < 30_000) throw new Error('Incomplete text for ' + id);
	await writeFile(new URL(translation + '.txt', output), rows.join('\n') + '\n');
	console.log(translation + ': ' + rows.length + ' verses');
}
