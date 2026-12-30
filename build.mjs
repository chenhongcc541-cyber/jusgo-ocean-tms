// Build client.js from src/client.js and src/styles.css.
import { readFileSync, writeFileSync } from 'node:fs';

const css = readFileSync(new URL('./src/styles.css', import.meta.url), 'utf8');
let client = readFileSync(new URL('./src/client.js', import.meta.url), 'utf8');
if (!client.includes('/*__CSS__*/ ""')) throw new Error('src/client.js is missing the CSS placeholder');
client = client.replace('/*__CSS__*/ ""', () => JSON.stringify(css));
writeFileSync(new URL('./client.js', import.meta.url), client);
console.log('built client.js (%d bytes) with %d bytes CSS', Buffer.byteLength(client), Buffer.byteLength(css));
