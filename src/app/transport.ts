// The normal application always talks to Spring Boot.
export const presentationMode = false;
export const transport: typeof fetch = globalThis.fetch.bind(globalThis);
