import { generateKeyBetween } from 'fractional-indexing';
import * as Y from 'yjs';
import { z } from 'zod';
import apiBible from '../shared/APIBibleTranslations.json' with { type: 'json' };
import openBible from '../shared/OpenBibleTranslations.json' with { type: 'json' };
import youVersion from '../shared/YVTranslations.json' with { type: 'json' };
import { parseQuery } from '../shared/format';

const translations = new Set([
	...Object.keys(apiBible),
	...Object.keys(openBible),
	...Object.keys(youVersion)
]);
const verseSchema = z
	.object({
		reference: z.string().trim().min(1).max(128),
		translation: z.string().trim().min(1).max(32)
	})
	.strict();
const uuid = z.string().uuid();
const positionSchema = z
	.array(
		z
			.object({
				rank: z
					.string()
					.max(256)
					.regex(/^[0-9A-Za-z]+$/),
				tie: uuid
			})
			.strict()
	)
	.min(1)
	.max(32);
const metadataSchema = z
	.object({
		schemaVersion: z.literal('1'),
		name: z.string().trim().min(1).max(128)
	})
	.strict();

/** Check the merged result on a disposable replica before admitting it to the live document. */
export function validateDraftUpdate(document: Y.Doc, update: Uint8Array) {
	if (update.byteLength > 128 * 1024) throw new Error('Draft update is too large.');
	const candidate = new Y.Doc();
	try {
		Y.applyUpdate(candidate, Y.encodeStateAsUpdate(document));
		Y.applyUpdate(candidate, update);
		validateDraftRevision(candidate, document);
	} finally {
		candidate.destroy();
	}
}

export function validateDraftRevision(candidate: Y.Doc, previousDocument?: Y.Doc) {
	const metadata = candidate.getMap('metadata');
	const rows = candidate.getMap('verses');
	if (
		candidate.store.pendingStructs ||
		candidate.store.pendingDs ||
		candidate.share.size !== 2 ||
		rows.size > 500 ||
		!metadataSchema.safeParse(metadata.toJSON()).success
	) {
		throw new Error('Invalid shared draft.');
	}
	const previous = previousDocument?.getMap<Y.Map<unknown>>('verses');
	for (const [id, row] of rows) {
		if (!uuid.safeParse(id).success || !(row instanceof Y.Map) || row.size !== 2) {
			throw new Error('Invalid shared draft entry.');
		}
		const verse = verseSchema.safeParse(row.get('verse'));
		const position = positionSchema.safeParse(row.get('position'));
		if (!verse.success || !position.success) throw new Error('Invalid shared draft entry.');
		// Only newly introduced or modified references need the passage parser.
		const original = previous?.get(id)?.get('verse') as
			| { reference?: string; translation?: string }
			| undefined;
		if (
			original?.translation !== verse.data.translation &&
			!translations.has(verse.data.translation)
		) {
			throw new Error('Invalid shared draft translation.');
		}
		if (
			original?.reference !== verse.data.reference &&
			!parseQuery(verse.data.reference)?.verseProvided
		) {
			throw new Error('Invalid shared draft reference.');
		}
		for (const { rank } of position.data) generateKeyBetween(rank, null);
	}
	if (Y.encodeStateAsUpdate(candidate).byteLength > 1024 * 1024) {
		throw new Error('Shared draft is too large.');
	}
}
