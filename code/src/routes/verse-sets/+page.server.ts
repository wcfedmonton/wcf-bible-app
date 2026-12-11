import type { VerseSet } from '$lib/utils';
import { error } from '@sveltejs/kit';
import { localCollaboration } from '$lib/server/localCollaboration';

export async function load({ fetch, cookies, url, setHeaders }) {
	const { sub: userId } = JSON.parse(atob(cookies.get('idToken')!.split('.')[1]));

	const res = await fetch(`api/users/${userId}/sets`);
	if (!res.ok) error(502, 'Verse sets are temporarily unavailable.');
	const sets: VerseSet[] = await res.json();

	const local = localCollaboration({ url, cookies });
	if (local) setHeaders({ 'cache-control': 'no-store' });
	const drafts = await local?.list().catch(() => null);
	return {
		data: sets,
		collaboration: local
			? { url: local.url, drafts: drafts ?? [], unavailable: drafts === null }
			: null
	};
}
