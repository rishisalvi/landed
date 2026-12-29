import { generic } from './generic';
import type { Adapter } from './types';

// Most specific first; generic always matches.
const ADAPTERS: Adapter[] = [generic];

export const adapterFor = (url: URL, doc: Document): Adapter => ADAPTERS.find((a) => a.matches(url, doc))!;
