export type DraftAccess = { email: string; role: 'owner' | 'editor' };

export type LocalDraft = {
	id: string;
	name: string;
	lastEdited: string;
	role: DraftAccess['role'];
};

export const normalizeDraftEmail = (email: string) => email.trim().toLowerCase();
