import type { ArtName } from './registry';

const FILES = import.meta.glob<string>('./img/*.webp', { eager: true, query: '?url', import: 'default' });
/** The address of a picture, or undefined when its file is not there. */
export const artUrl = (name: ArtName): string | undefined => FILES[`./img/${name}.webp`];
