import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { getUSFMReferences, parseQuery, type OSISReference } from '../../src/lib/shared/format';
import books from '../../src/lib/shared/OSIS.json' with { type: 'json' };
import usfm from '../../src/lib/shared/USFM.json' with { type: 'json' };

describe('Bible reference parsing (BIBLE-01)', () => {
	const examples: [string, OSISReference['book'], number, number, number, boolean][] = [
		['Genesis 1:1', 'Gen', 1, 31, 1, true],
		['Gen 1:31', 'Gen', 1, 31, 31, true],
		['1 Cor 13', '1Cor', 13, 13, 1, false],
		['2 Kings 2:2', '2Kgs', 2, 25, 2, true],
		['John.3.16', 'John', 3, 36, 16, true],
		['  jOhN 3:16  ', 'John', 3, 36, 16, true],
		['Jude 5', 'Jude', 1, 25, 5, true],
		['Philemon 25', 'Phlm', 1, 25, 25, true],
		['Psalm 119:176', 'Ps', 119, 176, 176, true],
		['John 3:16-18', 'John', 3, 36, 16, true],
		['John 3:16; Romans 8:28', 'John', 3, 36, 16, true]
	];

	for (const [query, book, chapter, numVerses, selectedVerse, verseProvided] of examples) {
		it(`normalizes ${JSON.stringify(query)} to the selected verse and chapter`, () => {
			assert.deepEqual(parseQuery(query), {
				book,
				chapter,
				numVerses,
				selectedVerse,
				verseProvided
			});
		});
	}

	for (const query of [
		'',
		'   ',
		'John',
		'a fixture phrase',
		'John 0:1',
		'John 3:37',
		'John 1:0',
		'Psalm 119:177',
		'Psalm 151',
		'Revelation 23:1'
	]) {
		it(`returns null for ${JSON.stringify(query)}`, () => {
			assert.equal(parseQuery(query), null);
		});
	}
});

describe('Bible book mapping (BIBLE-01)', () => {
	it('has one unique USFM code for each of the 66 canonical books', () => {
		assert.equal(Object.keys(books).length, 66);
		assert.deepEqual(Object.keys(usfm).sort(), Object.values(books).sort());
		assert.equal(new Set(Object.values(usfm)).size, 66);
	});

	for (const [book, name] of Object.entries(books)) {
		it(`maps ${book} to provider references for the entire first chapter`, () => {
			const chapter = parseQuery(`${name} 1:1`);
			assert.ok(chapter);
			assert.equal(chapter.book, book);
			const code = usfm[name];
			assert.match(code, /^[A-Z0-9]{3}$/);
			assert.deepEqual(
				getUSFMReferences(chapter),
				Array.from({ length: chapter.numVerses }, (_, index) => `${code}.1.${index + 1}`)
			);
		});
	}

	it('uses canonical provider codes and preserves chapter and verse order', () => {
		const psalm = parseQuery('Psalm 119:176');
		const john = parseQuery('1 John 4:7');
		assert.ok(psalm);
		assert.ok(john);
		const psalmReferences = getUSFMReferences(psalm);
		assert.equal(psalmReferences[0], 'PSA.119.1');
		assert.equal(psalmReferences.at(-1), 'PSA.119.176');
		assert.equal(getUSFMReferences(john)[6], '1JN.4.7');
	});
});
