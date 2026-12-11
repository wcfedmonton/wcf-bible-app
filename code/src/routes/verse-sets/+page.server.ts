import type { VerseSet } from '$lib/utils';
import { error } from '@sveltejs/kit';

export async function load({ fetch, cookies }) {
	const { sub: userId } = JSON.parse(atob(cookies.get('idToken')!.split('.')[1]));

	const res = await fetch(`api/users/${userId}/sets`);
	if (!res.ok) error(502, 'Verse sets are temporarily unavailable.');
	const sets: VerseSet[] = await res.json();

	return { data: sets };
}
