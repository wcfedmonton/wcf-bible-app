// API.Bible can insert spaces within the translator's three-letter annotation codes.
const annotation = /\[\s*[A-Z]\s*[A-Z]\s*[A-Z](?:\s*,\s*[A-Z]\s*[A-Z]\s*[A-Z])*\s*\]/g;

export function cleanT4TVerse(text: string): string {
	return (
		text
			.replace(annotation, '')
			// The preface marks nested alternatives with angle brackets and outer ones with triangles.
			.replace(/<([^<>/]+)\/[^<>]*>/g, (_, first: string) => first.trim())
			.replace(/[◄◀]([^◄◀►▶/]*)(?:\/[^◄◀►▶]*)?[►▶]/g, (_, first: string) => first.trim())
			.replace(/\s+/g, ' ')
			.replace(/\s+([,.;:!?])/g, '$1')
			.trim()
	);
}
