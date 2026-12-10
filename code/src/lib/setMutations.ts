export async function requestSetMutation(
	path: string,
	method: 'POST' | 'DELETE',
	item: object,
	tableName: 'VerseSets' | 'Verses'
) {
	const response = await fetch(path, {
		method,
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ item, tableName })
	});
	if (!response.ok) throw new Error(`Verse set request failed (${response.status}).`);
}

export type SetMutationState = { pending: boolean; error: string };

export async function runSetMutation(
	state: SetMutationState,
	message: string,
	operation: () => Promise<void>
) {
	if (state.pending) return;
	state.pending = true;
	state.error = '';
	try {
		await operation();
	} catch {
		state.error = message;
	} finally {
		state.pending = false;
	}
}
