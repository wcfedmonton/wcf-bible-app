import assert from 'node:assert/strict';
import test from 'node:test';

import { cleanT4TVerse } from '../../src/lib/server/t4tText.ts';

test('cleans T4T John 1:1 while retaining the first wording of each alternative', () => {
	const raw =
		'The one who expresses [ ME T] ◄ God’s character/what God is like ► has always existed ◄from the beginning [ MT Y] of everything/before everything began ►. He has always existed with God, and he has God’s nature.';

	assert.equal(
		cleanT4TVerse(raw),
		'The one who expresses God’s character has always existed from the beginning of everything. He has always existed with God, and he has God’s nature.'
	);
});

test('handles nested alternatives and grouped annotations while preserving bracketed words', () => {
	assert.equal(
		cleanT4TVerse('He said [MTY, ME T] ◄to <them/the crowd>/to the people► [quietly] .'),
		'He said to them [quietly].'
	);
});
